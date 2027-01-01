// Tinker's Java debugger. It waits for the student's program to connect, then takes one command a line on standard input
// and answers with one line of JSON on standard output. It never calls the student's own methods: every value shown is
// read straight from fields, so looking at a variable can't run code, loop or change anything. Needs Java 11 or later.
import com.sun.jdi.*;
import com.sun.jdi.Field;
import com.sun.jdi.Method;
import com.sun.jdi.connect.*;
import com.sun.jdi.event.*;
import com.sun.jdi.request.*;
import java.io.*;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.stream.Stream;

public class Debugger {
  static final String[] NOT_THEIRS = { "java.*", "javax.*", "jdk.*", "sun.*", "com.sun.*", "javafx.*", "com.apple.*", "apple.laf.*", "apple.security.*" };
  static final int LONG = 160, SYNTHETIC = 0x1000;
  static final PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), false, StandardCharsets.UTF_8);

  final Path classes; final String main;
  volatile VirtualMachine vm; EventRequestManager ask;
  final Map<String, Set<Integer>> wanted = new HashMap<>();              // file -> lines with a dot
  final Map<String, TreeSet<Integer>> code = new HashMap<>();            // file -> lines that have code
  final Map<String, List<BreakpointRequest>> set = new HashMap<>();
  final List<ReferenceType> loaded = new ArrayList<>();
  BreakpointRequest first;                                               // the start of main, when there are no dots
  EventSet stopped; ThreadReference thread; final Deque<EventSet> waiting = new ArrayDeque<>();
  final List<ObjectReference> handles = new ArrayList<>();
  String step = ""; int fromLine, fromDepth; String fromMethod = "";
  final ExecutorService calls = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r); t.setDaemon(true); return t; });

  Debugger(Path classes, String main) { this.classes = classes; this.main = main; }

  public static void main(String[] a) throws Exception {
    Debugger d = a.length > 2 ? new Recorder(Paths.get(a[0]), a[1], Paths.get(a[2])) : new Debugger(Paths.get(a[0]), a[1]);
    ListeningConnector c = Bootstrap.virtualMachineManager().listeningConnectors().stream().filter(x -> x.name().equals("com.sun.jdi.SocketListen")).findFirst().get();
    Map<String, Connector.Argument> args = c.defaultArguments();
    args.get("localAddress").setValue("127.0.0.1"); args.get("port").setValue("0");
    String at = c.startListening(args);
    Thread in = new Thread(d::commands); in.setDaemon(true); in.start();
    say("{\"event\":\"listening\",\"port\":" + at.substring(at.lastIndexOf(':') + 1) + "}");
    VirtualMachine vm = c.accept(args); c.stopListening(args);
    try { d.run(vm); } catch (VMDisconnectedException e) { /* the program ended */ }
    d.over(); System.exit(0);
  }
  static synchronized void say(String json) { out.print(json + "\n"); out.flush(); }

  void over() { }

  /* ---------- commands ---------- */
  void commands() {
    try (BufferedReader r = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
      for (String l; (l = r.readLine()) != null && !l.equals("stop");) {
        String[] p = l.split("\t", -1);
        try { synchronized (this) { command(p); } }
        catch (VMDisconnectedException e) { break; }
        catch (RuntimeException e) { if (p[0].equals("frame") || p[0].equals("kids")) say("{\"reply\":" + p[1] + ",\"rows\":[]}"); }
      }
    } catch (IOException e) { /* the app has gone */ }
    // Stop, or the app has gone: end the program too, even if it is waiting for someone to type.
    try { if (vm != null) vm.exit(130); } catch (RuntimeException e) { /* already ended */ }
    System.exit(0);
  }
  void command(String[] p) {
    switch (p[0]) {
      case "points":
        Set<Integer> lines = new TreeSet<>();
        for (String n : p[2].split(",")) if (!n.isEmpty()) lines.add(Integer.parseInt(n));
        wanted.put(p[1], lines); if (vm != null) place(p[1]); break;
      case "go": if (stopped != null) go(p[1]); break;
      case "frame": say("{\"reply\":" + p[1] + ",\"rows\":" + (stopped == null ? "[]" : locals(Integer.parseInt(p[2]))) + "}"); break;
      case "kids":
        int id = Integer.parseInt(p[2]);
        say("{\"reply\":" + p[1] + "," + (stopped == null || id >= handles.size() ? "\"rows\":[]" : kids(handles.get(id), Math.min(2000, Integer.parseInt(p[3])))) + "}"); break;
      default:
    }
  }

  /* ---------- where it can stop ---------- */
  static boolean theirs(String name) {
    for (String s : NOT_THEIRS) if (name.startsWith(s.substring(0, s.length() - 1))) return false;
    return !name.contains("$$");
  }
  static String source(ReferenceType t) {
    try { String n = t.name(); int i = n.lastIndexOf('.'); return (i < 0 ? "" : n.substring(0, i + 1).replace('.', '/')) + t.sourceName(); } catch (AbsentInformationException e) { return ""; }
  }
  // Reads which lines have code from the compiled files, since most classes aren't loaded yet when the program starts.
  void readLines() {
    try (Stream<Path> files = Files.walk(classes)) {
      for (Path f : (Iterable<Path>) files.filter(p -> p.toString().endsWith(".class"))::iterator) try (DataInputStream in = new DataInputStream(new BufferedInputStream(Files.newInputStream(f)))) { readClass(in, classes.relativize(f)); } catch (IOException e) { /* skip it */ }
    } catch (IOException e) { /* no lines known */ }
  }
  void readClass(DataInputStream in, Path rel) throws IOException {
    in.readInt(); in.readInt();
    int n = in.readUnsignedShort(); String[] text = new String[n];
    for (int i = 1; i < n; i++) {
      int tag = in.readUnsignedByte();
      if (tag == 1) text[i] = in.readUTF(); else if (tag == 5 || tag == 6) { in.readLong(); i++; } else if (tag == 15) { in.readByte(); in.readShort(); } else if (tag == 7 || tag == 8 || tag == 16 || tag == 19 || tag == 20) in.readShort(); else in.readInt();
    }
    boolean hidden = (in.readUnsignedShort() & SYNTHETIC) != 0; in.readInt();
    for (int i = in.readUnsignedShort(); i > 0; i--) in.readShort();
    TreeSet<Integer> lines = new TreeSet<>();
    for (int part = 0; part < 2; part++) for (int k = in.readUnsignedShort(); k > 0; k--) {      // fields, then methods
      int flags = in.readUnsignedShort(); String name = text[in.readUnsignedShort()]; in.readShort();
      for (int a = in.readUnsignedShort(); a > 0; a--) {
        String kind = text[in.readUnsignedShort()]; int size = in.readInt();
        if (!"Code".equals(kind)) { skip(in, size); continue; }
        in.readInt(); skip(in, in.readInt()); skip(in, in.readUnsignedShort() * 8);
        for (int b = in.readUnsignedShort(); b > 0; b--) {
          String sub = text[in.readUnsignedShort()]; int len = in.readInt();
          if (!"LineNumberTable".equals(sub)) { skip(in, len); continue; }
          List<Integer> here = new ArrayList<>();
          for (int e = in.readUnsignedShort(); e > 0; e--) { in.readShort(); here.add(in.readUnsignedShort()); }
          // A constructor Java wrote itself has one entry, on the class's own line, where nobody would expect a stop.
          if (((flags & SYNTHETIC) == 0 || name.startsWith("lambda$")) && !(name.equals("<init>") && here.size() == 1)) lines.addAll(here);
        }
      }
    }
    String file = "";
    for (int a = in.readUnsignedShort(); a > 0; a--) { String kind = text[in.readUnsignedShort()]; int size = in.readInt(); if ("SourceFile".equals(kind)) file = text[in.readUnsignedShort()]; else skip(in, size); }
    if (hidden || file.isEmpty()) return;
    String dir = rel.getParent() == null ? "" : rel.getParent().toString().replace(File.separatorChar, '/') + "/";
    code.computeIfAbsent(dir + file, x -> new TreeSet<>()).addAll(lines);
  }
  static void skip(DataInputStream in, int n) throws IOException { while (n > 0) { int k = in.skipBytes(n); if (k <= 0) throw new EOFException(); n -= k; } }

  // The lines of a file it will really stop at: a dot on a line without code counts for the next line that has some.
  Set<Integer> real(String file) {
    Set<Integer> r = new TreeSet<>(); TreeSet<Integer> has = code.get(file);
    if (has != null) for (int n : wanted.getOrDefault(file, Set.of())) { Integer at = has.ceiling(n); if (at != null) r.add(at); }
    return r;
  }
  void place(String file) {
    for (BreakpointRequest b : set.getOrDefault(file, List.of())) ask.deleteEventRequest(b);
    set.remove(file);
    for (ReferenceType t : loaded) if (source(t).equals(file)) place(t, file);
    TreeSet<Integer> has = code.get(file); List<Integer> none = new ArrayList<>();
    for (int n : wanted.getOrDefault(file, Set.of())) if (has == null || has.ceiling(n) == null) none.add(n);
    if (!none.isEmpty()) say("{\"event\":\"nocode\",\"src\":" + str(file) + ",\"line\":" + none.get(0) + "}");
  }
  void place(ReferenceType t, String file) {
    for (int line : real(file)) {
      Map<Method, Location> at = new LinkedHashMap<>();
      try { for (Location l : t.locationsOfLine(line)) at.merge(l.method(), l, (x, y) -> x.codeIndex() <= y.codeIndex() ? x : y); } catch (AbsentInformationException e) { continue; }
      at.keySet().removeIf(m -> m.isBridge() || m.isSynthetic() && !m.name().startsWith("lambda$"));
      // `list.forEach(x -> show(x))` stops once on the line, not again for each item.
      if (at.keySet().stream().anyMatch(m -> !m.isSynthetic())) at.keySet().removeIf(Method::isSynthetic);
      for (Location l : at.values()) { BreakpointRequest b = ask.createBreakpointRequest(l); b.setSuspendPolicy(EventRequest.SUSPEND_ALL); b.enable(); set.computeIfAbsent(file, x -> new ArrayList<>()).add(b); }
    }
  }
  void started() {
    readLines(); ask = vm.eventRequestManager();
    ClassPrepareRequest c = ask.createClassPrepareRequest(); for (String s : NOT_THEIRS) c.addClassExclusionFilter(s);
    c.setSuspendPolicy(EventRequest.SUSPEND_EVENT_THREAD); c.enable();
    ExceptionRequest x = ask.createExceptionRequest(null, false, true); x.setSuspendPolicy(EventRequest.SUSPEND_ALL); x.enable();
    for (String f : new ArrayList<>(wanted.keySet())) place(f);
    say("{\"event\":\"ready\"}");
  }
  void prepared(ReferenceType t) {
    if (!theirs(t.name())) return;
    loaded.add(t); String file = source(t); place(t, file);
    if (!t.name().equals(main) || wanted.keySet().stream().anyMatch(f -> !real(f).isEmpty())) return;
    t.methodsByName("main").stream().filter(m -> !m.isAbstract() && !m.isNative() && !m.isSynthetic()).max(Comparator.comparing((Method m) -> m.isStatic()).thenComparing(m -> m.argumentTypeNames().size())).ifPresent(m -> {
      first = ask.createBreakpointRequest(m.location()); first.setSuspendPolicy(EventRequest.SUSPEND_ALL); first.enable();
    });
  }

  /* ---------- running and stopping ---------- */
  void run(VirtualMachine v) throws InterruptedException {
    synchronized (this) { vm = v; }
    for (;;) {
      EventSet s = vm.eventQueue().remove();
      synchronized (this) {
        boolean stop = false;
        for (Event e : s) {
          if (e instanceof VMStartEvent) started();
          else if (e instanceof ClassPrepareEvent) prepared(((ClassPrepareEvent) e).referenceType());
          else if (e instanceof VMDeathEvent || e instanceof VMDisconnectEvent) return;
          else stop = true;
        }
        if (!stop) s.resume(); else if (stopped != null) waiting.add(s); else stopAt(s);
      }
    }
  }
  void stopAt(EventSet s) {
    ExceptionEvent x = null; StepEvent st = null; LocatableEvent any = null;
    for (Event e : s) if (e instanceof LocatableEvent) { any = (LocatableEvent) e; if (e instanceof ExceptionEvent) x = (ExceptionEvent) e; if (e instanceof StepEvent) st = (StepEvent) e; }
    if (any == null) { s.resume(); return; }
    thread = any.thread();
    try {
      if (s.size() == 1 && st != null && detour(s, st)) return;
      List<StackFrame> f = frames();
      if (f.isEmpty() || first(f) < 0) { s.resume(); return; }              // entirely inside Java's own code
      if (first != null && any.request() == first) { ask.deleteEventRequest(first); first = null; }
      ask.deleteEventRequests(new ArrayList<>(ask.stepRequests())); step = "";
      stopped = s; handles.clear();
      String[] why = x == null ? null : exception(x.exception(), f.get(first(f)).location());
      say(describe(why));
    } catch (IncompatibleThreadStateException e) { stopped = null; s.resume(); }
  }
  // Steps that end in code Java wrote itself (bridges, the table behind a switch on an enum) carry on by themselves.
  boolean detour(EventSet s, StepEvent e) throws IncompatibleThreadStateException {
    Location l = e.location(); Method m = l.method();
    boolean odd = m.isBridge() || m.isSynthetic() && !m.name().startsWith("lambda$") || l.lineNumber() < 0, table = (l.declaringType().modifiers() & SYNTHETIC) != 0;
    boolean again = step.equals("s") && fromLine == l.lineNumber() && fromDepth == thread.frameCount() && fromMethod.equals(m.toString());
    if (!odd && !table && !(again && detoured)) { detoured = false; return false; }
    detoured = odd || table;
    stepRequest(table ? StepRequest.STEP_OUT : StepRequest.STEP_INTO); s.resume(); return true;
  }
  boolean detoured;
  void stepRequest(int depth) {
    ask.deleteEventRequests(new ArrayList<>(ask.stepRequests()));
    StepRequest r = ask.createStepRequest(thread, StepRequest.STEP_LINE, depth); for (String x : NOT_THEIRS) r.addClassExclusionFilter(x);
    r.setSuspendPolicy(EventRequest.SUSPEND_ALL); r.enable();
  }
  void go(String how) {
    if (!how.equals("c")) try {
      Location l = thread.frame(0).location();
      step = how; fromLine = l.lineNumber(); fromDepth = thread.frameCount(); fromMethod = l.method().toString(); detoured = false;
      stepRequest(how.equals("n") ? StepRequest.STEP_OVER : how.equals("s") ? StepRequest.STEP_INTO : StepRequest.STEP_OUT);
    } catch (IncompatibleThreadStateException | IndexOutOfBoundsException e) { /* the thread is ending: just carry on */ }
    EventSet s = stopped; stopped = null; handles.clear(); s.resume();
    while (stopped == null && !waiting.isEmpty()) stopAt(waiting.poll());   // another thread stopped meanwhile
  }
  // Name, message, and the file and line it was thrown from. A `finally` or try-with-resources throws the exception on
  // from a later line, so the line comes from the exception's own record. `place` is where it began, if that call has finished.
  String[] exception(ObjectReference x, Location here) {
    String name = simple(x.referenceType()), said = null, line = null, place = null;
    Value m = field(x, "detailMessage"); if (m instanceof StringReference) said = text((StringReference) m, 300);
    if (said == null && x.referenceType().name().equals("java.lang.NullPointerException")) { Value v = invoke(x, "getMessage", "()Ljava/lang/String;"); if (v instanceof StringReference) said = text((StringReference) v, 300); }
    Value trace = invoke(x, "getStackTrace", "()[Ljava/lang/StackTraceElement;");
    if (trace instanceof ArrayReference) for (Value v : ((ArrayReference) trace).getValues(0, Math.min(60, ((ArrayReference) trace).length()))) {
      ObjectReference e = (ObjectReference) v; String c = plain(field(e, "declaringClass")), n = plain(field(e, "lineNumber"));
      if (!theirs(c) || n.startsWith("-")) continue;
      if (c.equals(here.declaringType().name()) && plain(field(e, "methodName")).equals(here.method().name())) { line = n; break; }
      if (place == null) place = plain(field(e, "fileName")) + ", line " + n;
    }
    return new String[] { name, said, line, place };
  }
  // Only ever used for the two methods above, which are Java's own. It is given a moment, then left alone.
  Value invoke(ObjectReference o, String name, String sig) {
    ReferenceType t = o.referenceType();
    for (ClassType c = (ClassType) t; c != null; c = c.superclass()) if (c.name().equals("java.lang.Throwable") || c.name().equals("java.lang.NullPointerException")) {
      Method m = c.concreteMethodByName(name, sig); if (m == null) continue;
      Future<Value> f = calls.submit(() -> o.invokeMethod(thread, m, List.of(), ObjectReference.INVOKE_SINGLE_THREADED | ObjectReference.INVOKE_NONVIRTUAL));
      try { return f.get(1500, TimeUnit.MILLISECONDS); } catch (Exception e) { return null; }
    }
    return null;
  }

  /* ---------- the call stack ---------- */
  List<StackFrame> frames() throws IncompatibleThreadStateException { return thread.frames(0, Math.min(300, thread.frameCount())); }
  static boolean shown(Location l) { Method m = l.method(); return theirs(l.declaringType().name()) && l.lineNumber() > 0 && (!m.isSynthetic() || m.name().startsWith("lambda$")); }
  static int first(List<StackFrame> f) { for (int i = 0; i < f.size(); i++) if (shown(f.get(i).location())) return i; return -1; }
  static String called(Location l) {
    String t = simple(l.declaringType()), m = l.method().name();
    if (m.equals("<init>")) return "new " + t;
    if (m.equals("<clinit>")) return t + " (static)";
    if (m.startsWith("lambda$")) { int e = m.lastIndexOf('$'); String in = e > 7 ? m.substring(7, e) : ""; return (in.isEmpty() || in.equals("new") || in.equals("static") ? t : t + "." + in) + " (lambda)"; }
    return t + "." + m;
  }
  String describe(String[] why) throws IncompatibleThreadStateException {
    List<StackFrame> all = frames(); StringBuilder b = new StringBuilder(); int top = -1, n = 0;
    for (int i = 0; i < all.size() && n < 60; i++) {
      Location l = all.get(i).location(); if (!shown(l)) continue;
      String line = top < 0 && why != null && why[2] != null ? why[2] : "" + l.lineNumber();
      if (top < 0) top = i;
      b.append(n++ > 0 ? "," : "").append("{\"i\":" + i + ",\"name\":" + str(called(l)) + ",\"src\":" + str(source(l.declaringType())) + ",\"line\":" + line + "}");
    }
    return "{\"event\":\"stop\"" + (why == null ? "" : ",\"error\":" + str(why[0]) + (why[1] == null ? "" : ",\"text\":" + str(why[1])) + (why[3] == null ? "" : ",\"place\":" + str(why[3])))
      + ",\"depth\":" + thread.frameCount() + ",\"frames\":[" + b + "],\"rows\":" + locals(top) + "}";
  }

  /* ---------- variables ---------- */
  String row(String name, String type, Value v) {
    String shown; boolean opens = false;
    try { shown = show(v, 0); opens = opens(v); } catch (VMDisconnectedException e) { throw e; } catch (RuntimeException e) { shown = "?"; }
    if (opens) handles.add((ObjectReference) v);
    return "{\"name\":" + str(name) + ",\"type\":" + str(type) + ",\"value\":" + str(shown) + (opens ? ",\"id\":" + (handles.size() - 1) : "") + "}";
  }
  String locals(int i) {
    List<String> rows = new ArrayList<>();
    try {
      StackFrame f = thread.frame(i); ReferenceType t = f.location().declaringType();
      if (f.thisObject() != null) rows.add(row("this", simple(t), f.thisObject()));
      try { List<LocalVariable> vars = f.visibleVariables(); Map<LocalVariable, Value> vals = f.getValues(vars); for (LocalVariable v : vars) rows.add(row(v.name(), simple(v.typeName()), vals.get(v))); } catch (AbsentInformationException e) { /* nothing recorded */ }
      for (Field s : t.fields()) if (s.isStatic() && !s.isSynthetic() && !s.isEnumConstant() && theirs(t.name())) rows.add(row(simple(t) + "." + s.name(), simple(s.typeName()), t.getValue(s)));
    } catch (IncompatibleThreadStateException | IndexOutOfBoundsException e) { /* gone */ }
    return "[" + String.join(",", rows) + "]";
  }
  String kids(ObjectReference o, int limit) {
    List<String> rows = new ArrayList<>(); int more = 0; Items s = items(o, limit);
    if (s != null) {
      for (int i = 0; i < s.of.size(); i++) { Value[] e = s.of.get(i); Value v = e[e.length - 1]; rows.add(row(e.length > 1 ? show(e[0], 1) : "" + i, o instanceof ArrayReference ? simple(((ArrayType) o.type()).componentTypeName()) : v == null ? "" : simple(v.type()), v)); }
      more = s.total - s.of.size();
    } else for (Field f : fields(o)) rows.add(row(label(f), simple(f.typeName()), o.getValue(f)));
    return "\"rows\":[" + String.join(",", rows) + "],\"more\":" + Math.max(0, more);
  }
  static String label(Field f) { String n = f.name(); return n.startsWith("this$") ? simple(f.typeName()) + ".this" : n.startsWith("val$") ? n.substring(4) : n; }
  static List<Field> fields(ObjectReference o) {
    List<Field> r = new ArrayList<>(); List<Field> all = o.referenceType().allFields();
    for (Field f : all) if (!f.isStatic() && theirs(f.declaringType().name())) r.add(f);
    return r;
  }
  boolean opens(Value v) {
    if (!(v instanceof ObjectReference) || v instanceof StringReference || v instanceof ClassObjectReference || v.type().name().contains("$$")) return false;
    ObjectReference o = (ObjectReference) v; Items s = items(o, 1);
    return s != null ? s.total > 0 : !simpleValue(o) && !fields(o).isEmpty();
  }
  static boolean simpleValue(ObjectReference o) { return is(o, "java.lang.Enum") && fields(o).isEmpty(); }
  static boolean is(ObjectReference o, String name) { for (ClassType c = o.type() instanceof ClassType ? (ClassType) o.type() : null; c != null; c = c.superclass()) if (c.name().equals(name)) return true; return false; }
  static Value field(ObjectReference o, String name) { for (Field f : o.referenceType().allFields()) if (!f.isStatic() && f.name().equals(name)) return o.getValue(f); return null; }
  static ObjectReference obj(ObjectReference o, String name) { Value v = field(o, name); return v instanceof ObjectReference ? (ObjectReference) v : null; }
  static int num(ObjectReference o, String name) { Value v = field(o, name); return v instanceof PrimitiveValue ? ((PrimitiveValue) v).intValue() : 0; }

  String show(Value v, int deep) {
    if (v == null) return "null";
    if (v instanceof CharValue) return deep == 0 ? "'" + (((CharValue) v).value() < 32 ? String.format("\\u%04x", (int) ((CharValue) v).value()) : v) + "'" : ((CharValue) v).value() == 0 ? "\\0" : v.toString();
    if (v instanceof PrimitiveValue) return v.toString();
    ObjectReference o = (ObjectReference) v; String t = o.type().name();
    if (o instanceof StringReference) return deep == 0 ? '"' + text(o, LONG) + '"' : text(o, 60);
    if (o instanceof ClassObjectReference) return "class " + simple(((ClassObjectReference) o).reflectedType());
    if (t.contains("$$")) return "lambda";
    Items s = items(o, deep == 0 ? 40 : 12);
    if (s != null) {
      if (deep > 2) return s.total == 0 ? s.open + s.close : s.open + "…" + s.close;
      StringBuilder b = new StringBuilder(s.open); int n = 0;
      for (Value[] e : s.of) { if (b.length() > LONG) break; b.append(n++ > 0 ? ", " : ""); if (e.length > 1) b.append(show(e[0], deep + 1)).append('='); b.append(e[e.length - 1] == o ? "(itself)" : show(e[e.length - 1], deep + 1)); }
      return b.append(s.total > n ? (n > 0 ? ", …" : "…") : "").append(s.close).append(deep == 0 && s.total > n ? "  (" + s.total + " items)" : "").toString();
    }
    if (is(o, "java.lang.Enum")) return plain(field(o, "name"));
    switch (t) {
      case "java.lang.Character": return show(field(o, "value"), deep);
      case "java.lang.Integer": case "java.lang.Long": case "java.lang.Double": case "java.lang.Float": case "java.lang.Short": case "java.lang.Byte": case "java.lang.Boolean": case "java.util.concurrent.atomic.AtomicInteger": case "java.util.concurrent.atomic.AtomicLong": return plain(field(o, "value"));
      case "java.util.concurrent.atomic.AtomicBoolean": return num(o, "value") != 0 ? "true" : "false";
      case "java.util.concurrent.atomic.AtomicReference": return show(field(o, "value"), deep + 1);
      case "java.lang.StringBuilder": case "java.lang.StringBuffer": return deep == 0 ? '"' + text(o, LONG) + '"' : text(o, 60);
      case "java.util.Optional": { Value x = field(o, "value"); return x == null ? "Optional.empty" : "Optional[" + show(x, deep + 1) + "]"; }
      case "java.math.BigInteger": return big(o).toString();
      case "java.math.BigDecimal": { long c = ((LongValue) field(o, "intCompact")).value(); ObjectReference i = obj(o, "intVal"); return new BigDecimal(c == Long.MIN_VALUE && i != null ? big(i) : BigInteger.valueOf(c), num(o, "scale")).toString(); }
      case "java.time.LocalDate": return String.format("%04d-%02d-%02d", num(o, "year"), num(o, "month"), num(o, "day"));
      case "java.time.LocalTime": return String.format("%02d:%02d:%02d", num(o, "hour"), num(o, "minute"), num(o, "second"));
      case "java.time.LocalDateTime": return show(obj(o, "date"), 1) + " " + show(obj(o, "time"), 1);
      case "java.io.File": return text(obj(o, "path"), LONG);
      default:
    }
    if (is(o, "java.lang.Throwable")) { Value m = field(o, "detailMessage"); return simple(o.referenceType()) + (m instanceof StringReference ? ": " + text((StringReference) m, LONG) : ""); }
    String name = simple(o.referenceType()); List<Field> own = fields(o);
    if (!theirs(t) || own.stream().allMatch(Field::isSynthetic)) return name;
    if (deep > 1) return name + " {…}";
    StringBuilder b = new StringBuilder(name + " {"); int n = 0;
    for (Field f : own) { if (f.isSynthetic()) continue; if (b.length() > LONG) { b.append(", …"); break; } b.append(n++ > 0 ? ", " : "").append(f.name()).append('=').append(show(o.getValue(f), deep + 1)); }
    return b.append('}').toString();
  }
  static String plain(Value v) { return v == null ? "null" : v instanceof StringReference ? text((StringReference) v, 300) : v.toString(); }
  static BigInteger big(ObjectReference o) {
    ArrayReference mag = (ArrayReference) field(o, "mag"); if (mag == null || mag.length() == 0) return BigInteger.ZERO;
    if (mag.length() > 2000) return BigInteger.valueOf(num(o, "signum"));
    ByteBuffer b = ByteBuffer.allocate(mag.length() * 4); for (Value v : mag.getValues()) b.putInt(((IntegerValue) v).value());
    return new BigInteger(num(o, "signum"), b.array());
  }
  // Reads only the start of a String or StringBuilder, which could be enormous.
  static String text(ObjectReference o, int max) {
    if (o == null) return "";
    ArrayReference a = (ArrayReference) field(o, "value"); int wide = num(o, "coder"), len = a == null ? 0 : o instanceof StringReference ? a.length() >> wide : num(o, "count"), n = Math.min(len, max);
    if (n == 0) return "";
    List<Value> bytes = a.getValues(0, n << wide); StringBuilder b = new StringBuilder();
    for (int i = 0; i < n; i++) b.append(wide == 0 ? (char) (at(bytes, i) & 255) : (char) (at(bytes, 2 * i) & 255 | (at(bytes, 2 * i + 1) & 255) << 8));
    return b.toString().replace("\\", "\\\\").replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t") + (len > n ? "…" : "");
  }
  static int at(List<Value> l, int i) { return ((ByteValue) l.get(i)).value(); }

  // What an array, List, Set, Map or Queue holds: up to `limit` items, or null for anything else. An item is {value} or {key, value}.
  static class Items { String open = "[", close = "]"; int total; final List<Value[]> of = new ArrayList<>(); Items map() { open = "{"; close = "}"; return this; } }
  static Items slice(ArrayReference a, int from, int count, int limit) {
    Items r = new Items(); r.total = count; int n = Math.min(count, limit);
    if (a != null && n > 0 && from + n <= a.length()) for (Value v : a.getValues(from, n)) r.of.add(new Value[] { v });
    return r;
  }
  static Items keys(Items m) { if (m == null) return null; Items r = new Items(); r.total = m.total; for (Value[] e : m.of) r.of.add(new Value[] { e[0] }); return r; }
  static Items items(ObjectReference o, int limit) { try { return o instanceof ArrayReference ? slice((ArrayReference) o, 0, ((ArrayReference) o).length(), limit) : o == null ? null : held(o, limit); } catch (ClassCastException | NullPointerException | IndexOutOfBoundsException e) { return null; } }
  static Items held(ObjectReference o, int limit) {
    for (ClassType c = o.type() instanceof ClassType ? (ClassType) o.type() : null; c != null; c = c.superclass()) {
      String t = c.name(); if (!t.startsWith("java.util.")) continue;
      if (t.startsWith("java.util.Collections$Unmodifiable") || t.startsWith("java.util.Collections$Synchronized") || t.startsWith("java.util.Collections$Checked")) { ObjectReference in = obj(o, "c"); return items(in != null ? in : obj(o, "m"), limit); }
      Items r = new Items();
      switch (t.substring(10)) {
        case "ArrayList": return slice((ArrayReference) field(o, "elementData"), 0, num(o, "size"), limit);
        case "Vector": return slice((ArrayReference) field(o, "elementData"), 0, num(o, "elementCount"), limit);
        case "Arrays$ArrayList": return items(obj(o, "a"), limit);
        case "concurrent.CopyOnWriteArrayList": return items(obj(o, "array"), limit);
        case "PriorityQueue": return slice((ArrayReference) field(o, "queue"), 0, num(o, "size"), limit);
        case "ArrayDeque": {
          ArrayReference a = (ArrayReference) field(o, "elements"); int h = num(o, "head"), n = Math.floorMod(num(o, "tail") - h, a.length());
          r = slice(a, h, Math.min(n, a.length() - h), limit); if (h + n > a.length()) r.of.addAll(slice(a, 0, h + n - a.length(), limit - r.of.size()).of); r.total = n; return r;
        }
        case "LinkedList":
          r.total = num(o, "size"); for (ObjectReference n = obj(o, "first"); n != null && r.of.size() < limit; n = obj(n, "next")) r.of.add(new Value[] { field(n, "item") }); return r;
        case "LinkedHashMap":
          r.total = num(o, "size"); for (ObjectReference n = obj(o, "head"); n != null && r.of.size() < limit; n = obj(n, "after")) r.of.add(new Value[] { field(n, "key"), field(n, "value") }); return r.map();
        case "HashMap": case "concurrent.ConcurrentHashMap": {
          boolean hash = t.endsWith(".HashMap"); r.total = hash ? num(o, "size") : (int) ((LongValue) field(o, "baseCount")).value();
          ArrayReference a = (ArrayReference) field(o, "table"); int len = a == null ? 0 : Math.min(a.length(), 1 << 16);
          for (int i = 0; i < len && r.of.size() < Math.min(limit, r.total); i += 256) for (Value v : a.getValues(i, Math.min(256, len - i))) for (ObjectReference n = (ObjectReference) v; n != null && r.of.size() < limit; n = obj(n, "next")) r.of.add(new Value[] { field(n, "key"), field(n, hash ? "value" : "val") });
          return r.map();
        }
        case "TreeMap": {
          r.total = num(o, "size"); Deque<ObjectReference> up = new ArrayDeque<>(); ObjectReference n = obj(o, "root");
          while ((n != null || !up.isEmpty()) && r.of.size() < limit) { while (n != null) { up.push(n); n = obj(n, "left"); } n = up.pop(); r.of.add(new Value[] { field(n, "key"), field(n, "value") }); n = obj(n, "right"); }
          return r.map();
        }
        case "HashSet": return keys(items(obj(o, "map"), limit));
        case "TreeSet": return keys(items(obj(o, "m"), limit));
        case "ImmutableCollections$ListN": return items(obj(o, "elements"), limit);
        case "ImmutableCollections$List12": case "ImmutableCollections$Set12":
          for (String e : new String[] { "e0", "e1" }) { Value v = field(o, e); if (v != null && !v.type().name().equals("java.lang.Object")) r.of.add(new Value[] { v }); } r.total = r.of.size(); return r;
        case "ImmutableCollections$SetN": case "ImmutableCollections$MapN": {
          boolean map = t.endsWith("MapN"); List<Value> a = ((ArrayReference) field(o, map ? "table" : "elements")).getValues(); r.total = num(o, "size");
          for (int i = 0; i < a.size() && r.of.size() < limit; i += map ? 2 : 1) if (a.get(i) != null) r.of.add(map ? new Value[] { a.get(i), a.get(i + 1) } : new Value[] { a.get(i) });
          return map ? r.map() : r;
        }
        case "ImmutableCollections$Map1": r.total = 1; r.of.add(new Value[] { field(o, "k0"), field(o, "v0") }); return r.map();
        case "Collections$EmptyList": case "Collections$EmptySet": return r;
        case "Collections$EmptyMap": return r.map();
        case "Collections$SingletonList": case "Collections$SingletonSet": r.total = 1; r.of.add(new Value[] { field(o, "element") }); return r;
        default:
      }
    }
    return null;
  }

  /* ---------- names and JSON ---------- */
  static String simple(Type t) {
    String n = t.name();
    if (n.contains("$$")) return "lambda";
    if (t instanceof ClassType && n.matches(".*\\$\\d+")) { ClassType c = (ClassType) t; Type up = c.interfaces().isEmpty() ? c.superclass() : c.interfaces().get(0); if (up != null && !up.name().equals("java.lang.Object")) return simple(up.name()) + " (unnamed)"; }
    return simple(n);
  }
  static String simple(String n) {
    n = n.substring(n.lastIndexOf('.') + 1); int i = n.lastIndexOf('$');
    if (i >= 0 && i < n.length() - 1) { String last = n.substring(i + 1).replaceFirst("^\\d+(?=\\D)", ""); if (!last.matches("\\d+(\\[])*")) return last; }
    return n;
  }
  static String str(String s) {
    StringBuilder b = new StringBuilder("\"");
    for (char c : s.toCharArray()) if (c == '"' || c == '\\') b.append('\\').append(c); else if (c < 32 || c >= 0x7f && c < 0xa0 || c == 0x2028 || c == 0x2029 || Character.isSurrogate(c)) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
    return b.append('"').toString();
  }
}

// Watch It Run: instead of stopping, it writes down the variables at every line, and Tinker plays them back afterwards.
// What it writes is the same as python/charts/tinker_watch.py.
class Recorder extends Debugger {
  static final int MOST_STEPS = 1000, MOST_THINGS = 350, MOST_FRAMES = 12; static final long MOST_BYTES = 12_000_000;
  final Path to; final List<String> steps = new ArrayList<>(); final StringBuilder output = new StringBuilder(); long size; boolean done, more; int depth; long began = System.nanoTime();
  final Set<ReferenceType> printers = new HashSet<>(); ThreadReference mainThread; String last = "";
  Recorder(Path classes, String main, Path to) { super(classes, main); this.to = to; }

  @Override void started() {
    readLines(); ask = vm.eventRequestManager();
    ClassPrepareRequest c = ask.createClassPrepareRequest(); for (String s : NOT_THEIRS) c.addClassExclusionFilter(s);
    c.setSuspendPolicy(EventRequest.SUSPEND_ALL); c.enable();
    ExceptionRequest x = ask.createExceptionRequest(null, false, true); x.setSuspendPolicy(EventRequest.SUSPEND_ALL); x.enable();
    say("{\"event\":\"ready\"}");
  }
  // What the program prints is taken from the few methods every print ends up in.
  void listen() {
    for (ReferenceType t : vm.classesByName("java.io.PrintStream")) if (printers.add(t)) for (Method m : t.methods()) {
      String k = m.name() + m.signature();
      if (k.equals("write(Ljava/lang/String;)V") || k.equals("writeln(Ljava/lang/String;)V") || k.equals("newLine()V")) { BreakpointRequest b = ask.createBreakpointRequest(m.location()); b.addThreadFilter(mainThread); b.setSuspendPolicy(EventRequest.SUSPEND_ALL); b.enable(); }
    }
  }
  void heard(StackFrame f) {
    if (output.length() > 200_000 || !steps.isEmpty() && steps.get(steps.size() - 1).startsWith("{\"e\":\"error\"")) return;
    String k = f.location().method().name(); List<Value> a = f.getArgumentValues();
    if (!a.isEmpty()) output.append(a.get(0) instanceof StringReference ? ((StringReference) a.get(0)).value() : "null");
    if (k.endsWith("ln") || k.equals("newLine")) output.append('\n');
  }
  @Override void run(VirtualMachine v) throws InterruptedException {
    synchronized (this) { vm = v; } Thread g = new Thread(this::guard); g.setDaemon(true); g.start();
    for (;;) {
      EventSet s = vm.eventQueue().remove(); heardAt = System.nanoTime();
      synchronized (this) {
        for (Event e : s) try {
          if (e instanceof VMStartEvent) started();
          else if (e instanceof VMDeathEvent || e instanceof VMDisconnectEvent) return;
          else if (done) continue;
          else if (e instanceof ClassPrepareEvent) { if (mainThread == null) prepared(((ClassPrepareEvent) e).referenceType()); }
          else if (e instanceof BreakpointEvent && e.request() == first) {
            thread = mainThread = ((BreakpointEvent) e).thread(); ask.deleteEventRequest(first); first = null; listen();
            StepRequest r = ask.createStepRequest(thread, StepRequest.STEP_LINE, StepRequest.STEP_INTO); for (String n : NOT_THEIRS) r.addClassExclusionFilter(n); r.setSuspendPolicy(EventRequest.SUSPEND_ALL); r.enable();
            MethodExitRequest m = ask.createMethodExitRequest(); m.addThreadFilter(thread); for (String n : NOT_THEIRS) m.addClassExclusionFilter(n); m.setSuspendPolicy(EventRequest.SUSPEND_ALL); m.enable();
            line(((BreakpointEvent) e).location());
          }
          else if (e instanceof BreakpointEvent) heard(thread.frame(0));
          else if (e instanceof StepEvent) line(((StepEvent) e).location());
          else if (e instanceof MethodExitEvent) {
            MethodExitEvent m = (MethodExitEvent) e; if (shown(m.location()) && !made(m.method()) && !(m.returnValue() instanceof VoidValue) && !(m.method().isSynthetic() && !m.method().name().startsWith("lambda$"))) snap("back", m.location().lineNumber(), called(m.location()) + " gives back " + show(m.returnValue(), 0));
          }
          else if (e instanceof ExceptionEvent && ((ExceptionEvent) e).thread().equals(mainThread)) {
            List<StackFrame> f = frames(); int i = first(f);
            if (i >= 0) { String[] why = exception(((ExceptionEvent) e).exception(), f.get(i).location()); snap("error", why[2] != null ? Integer.parseInt(why[2]) : thread.frame(i).location().lineNumber(), why[0] + (why[1] == null ? "" : ": " + why[1])); }
          }
        } catch (IncompatibleThreadStateException | InvalidStackFrameException | ObjectCollectedException x) { /* leave this step out */ }
        // Long or endless programs are recorded up to here, then left to run by themselves.
        if (more && !done) { done = true; write(); vm.dispose(); return; }
        s.resume();
      }
    }
  }
  @Override void over() { write(); }
  // A loop on a single line never reaches a new line, so nothing would ever be written. Waiting for someone to type is fine.
  volatile long heardAt = System.nanoTime();
  void guard() {
    for (;;) {
      try { Thread.sleep(1000); } catch (InterruptedException e) { return; }
      synchronized (this) {
        if (done || mainThread == null) { if (done) return; continue; }
        if (System.nanoTime() - heardAt < 6_000_000_000L) continue;
        try {
          vm.suspend(); boolean waits = mainThread.status() != ThreadReference.THREAD_STATUS_RUNNING;
          for (StackFrame f : mainThread.frames(0, Math.min(12, mainThread.frameCount()))) if (f.location().declaringType().name().matches("java\\.io\\.(FileInputStream|Console.*)|sun\\.nio\\..*|java\\.net\\..*")) waits = true;
          vm.resume(); heardAt = System.nanoTime(); if (waits) continue;
          done = more = true; write(); vm.dispose();
        } catch (VMDisconnectedException | IncompatibleThreadStateException e) { /* ending */ }
      }
    }
  }

  void line(Location l) throws IncompatibleThreadStateException {
    int was = depth; depth = thread.frameCount();
    if (depth < was || !shown(l) || made(l.method())) return;            // coming back into a line that has already been shown
    snap("line", l.lineNumber(), "");
  }
  // Every enum has a few methods nobody wrote.
  static boolean made(Method m) { return m.declaringType() instanceof ClassType && ((ClassType) m.declaringType()).isEnum() && m.name().matches("values|valueOf|\\$values|<clinit>"); }
  void snap(String kind, int line, String text) throws IncompatibleThreadStateException {
    List<StackFrame> all = frames(); int total = 0; StringBuilder b = new StringBuilder(); String src = ""; int[] left = { MOST_THINGS }; Map<Long, String> seen = new HashMap<>(); List<Location> at = new ArrayList<>(); List<Integer> which = new ArrayList<>();
    for (int i = 0; i < all.size(); i++) { Location l = all.get(i).location(); if (shown(l)) { total++; at.add(l); which.add(i); } }
    if (total == 0) return;
    src = source(at.get(0).declaringType());
    for (int i = 0; i < Math.min(total, MOST_FRAMES); i++) b.append(i > 0 ? "," : "").append("{\"name\":" + str(called(at.get(i))) + ",\"line\":" + at.get(i).lineNumber() + ",\"vars\":" + vars(which.get(i), left, seen) + "}");
    String step = "{\"e\":" + str(kind) + ",\"src\":" + str(src) + ",\"line\":" + line + ",\"depth\":" + total + ",\"frames\":[" + b + "],\"out\":" + output.length() + (text.isEmpty() ? "" : ",\"text\":" + str(text)) + "}";
    if (steps.size() >= MOST_STEPS || size + step.length() > MOST_BYTES || System.nanoTime() - began > 60_000_000_000L && steps.size() > 50) { more = true; return; }
    size += step.length(); steps.add(step);
  }
  String vars(int i, int[] left, Map<Long, String> seen) {
    List<String> rows = new ArrayList<>();
    try {
      StackFrame f = thread.frame(i); ReferenceType t = f.location().declaringType();
      if (f.thisObject() != null && !fields(f.thisObject()).isEmpty()) rows.add(pair("this", f.thisObject(), left, seen, "this", 0));
      try { List<LocalVariable> vars = f.visibleVariables(); Map<LocalVariable, Value> vals = f.getValues(vars); for (LocalVariable v : vars) if (!(v.name().equals("args") && vals.get(v) instanceof ArrayReference && ((ArrayReference) vals.get(v)).length() == 0)) rows.add(pair(v.name(), vals.get(v), left, seen, v.name(), 0)); } catch (AbsentInformationException e) { /* nothing recorded */ }
      for (Field s : t.fields()) if (s.isStatic() && !s.isSynthetic() && !s.isEnumConstant() && theirs(t.name())) { Value v = t.getValue(s); if (!(v instanceof ObjectReference) || theirs(v.type().name()) || items((ObjectReference) v, 1) != null || v instanceof StringReference) rows.add(pair(simple(t) + "." + s.name(), v, left, seen, s.name(), 0)); }
    } catch (IncompatibleThreadStateException | IndexOutOfBoundsException | InvalidStackFrameException e) { /* gone */ }
    return "[" + String.join(",", rows) + "]";
  }
  String pair(String name, Value v, int[] left, Map<Long, String> seen, String path, int level) { String d; try { d = draw(v, left, seen, path, level); } catch (VMDisconnectedException e) { throw e; } catch (RuntimeException e) { d = "{\"s\":\"?\",\"t\":\"\"}"; } return "[" + str(name) + "," + d + "]"; }
  String draw(Value v, int[] left, Map<Long, String> seen, String path, int level) {
    left[0]--; String type = v == null ? "" : simple(v.type());
    ObjectReference o = v instanceof ObjectReference ? (ObjectReference) v : null; Items held = o == null || o instanceof StringReference || o instanceof ClassObjectReference ? null : items(o, level < 2 ? 60 : 20);
    boolean own = o != null && held == null && theirs(o.type().name()) && !simpleValue(o) && !o.type().name().contains("$$") && !is(o, "java.lang.Throwable") && !fields(o).isEmpty();
    if (held == null && !own) return "{\"s\":" + str(show(v, 0)) + ",\"t\":" + str(type) + "}";
    if (seen.containsKey(o.uniqueID())) return "{\"same\":" + str(seen.get(o.uniqueID())) + ",\"t\":" + str(type) + "}";
    if (level > 6 || left[0] <= 0) return "{\"s\":" + str(show(v, 1)) + ",\"t\":" + str(type) + "}";
    seen.put(o.uniqueID(), path); List<String> kids = new ArrayList<>(); String kind; int total;
    if (held != null) {
      total = held.total; kind = held.open.equals("{") ? "map" : o.type().name().contains("Set") ? "set" : "list";
      for (int i = 0; i < held.of.size() && left[0] > 0; i++) { Value[] e = held.of.get(i); String k = e.length > 1 ? show(e[0], 1) : "" + i; kids.add(pair(k, e[e.length - 1], left, seen, path + "[" + k + "]", level + 1)); }
    } else {
      List<Field> fs = new ArrayList<>(); for (Field f : fields(o)) if (!f.isSynthetic()) fs.add(f);
      total = fs.size(); kind = "obj"; for (Field f : fs) { if (left[0] <= 0) break; kids.add(pair(label(f), o.getValue(f), left, seen, path + "." + label(f), level + 1)); }
    }
    return "{\"k\":\"" + kind + "\",\"t\":" + str(type) + ",\"n\":" + total + ",\"of\":[" + String.join(",", kids) + "]}";
  }
  boolean wrote;
  synchronized void write() {
    if (wrote) return; wrote = true;
    try {
      Path t = to.resolveSibling(to.getFileName() + ".tmp");
      try (Writer w = Files.newBufferedWriter(t, StandardCharsets.UTF_8)) { w.write("{\"steps\":["); for (int i = 0; i < steps.size(); i++) { if (i > 0) w.write(','); w.write(steps.get(i)); } w.write("],\"out\":" + str(output.toString()) + ",\"more\":" + more + "}"); }
      Files.move(t, to, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    } catch (IOException e) { /* Tinker has gone */ }
  }
}
