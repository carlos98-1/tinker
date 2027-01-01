// Runs the student's JUnit tests and says what happened, one JSON event per line. ../main/tests.js compiles this once and starts it twice:
// first to compile the tests, then to run them. Must keep working on JDK 11, so no newer syntax here. JSON and the plainer words come from Check.java.
import org.junit.platform.engine.*;
import org.junit.platform.engine.discovery.DiscoverySelectors;
import org.junit.platform.engine.support.descriptor.*;
import org.junit.platform.launcher.*;
import org.junit.platform.launcher.core.*;
import org.opentest4j.*;
import javax.tools.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.stream.*;

public class Tests {
    static final OutputStream REAL = new FileOutputStream(FileDescriptor.out);
    static String token; static Path root; static List<Path> sources;

    public static void main(String[] args) throws Exception {
        Map<?, ?> q = (Map<?, ?>) new Check.Json(new String(Files.readAllBytes(Paths.get(args[0])), StandardCharsets.UTF_8)).value();
        token = (String) q.get("token"); root = Paths.get((String) q.get("root")); sources = paths(q.get("sources"));
        // Tinker holds the other end of this open. When Tinker goes, for whatever reason, so do the tests.
        InputStream line = new FileInputStream(FileDescriptor.in); System.setIn(InputStream.nullInputStream());
        Thread watch = new Thread(() -> { try { while (line.read() >= 0) { /* nothing is ever sent */ } } catch (IOException e) { /* gone */ } Runtime.getRuntime().halt(9); }); watch.setDaemon(true); watch.start();
        if (q.get("compile") != null) for (Object g : (List<?>) q.get("compile")) compile((Map<?, ?>) g); else run(q);
        say(event("done")); Runtime.getRuntime().halt(0);       // whatever threads the tests left behind end here
    }
    static List<Path> paths(Object l) { return l == null ? List.of() : ((List<?>) l).stream().map(o -> Paths.get((String) o)).collect(Collectors.toList()); }
    static Map<String, Object> event(String name, Object... more) { Map<String, Object> m = new LinkedHashMap<>(); m.put("e", name); for (int i = 0; i < more.length; i += 2) if (more[i + 1] != null) m.put((String) more[i], more[i + 1]); return m; }
    static synchronized void say(Map<String, Object> e) {
        TAP.pass(); try { REAL.write(("\n" + token + Check.Json.write(e) + "\n").getBytes(StandardCharsets.UTF_8)); REAL.flush(); } catch (IOException x) { /* nobody is listening */ }
    }

    /* ---------- compiling ---------- */
    static void compile(Map<?, ?> g) throws IOException {
        List<Path> units = new ArrayList<>(paths(g.get("units")));
        Path out = Paths.get((String) g.get("out")); Files.createDirectories(out);
        // A test that doesn't compile yet shouldn't stop the others, so it is reported and left out, and the rest get another go.
        while (!units.isEmpty()) {
            Map<Path, List<Map<String, Object>>> bad = javac(g, units, out); if (bad.isEmpty()) return;
            List<Path> mine = units.stream().filter(bad::containsKey).collect(Collectors.toList());
            if (mine.isEmpty()) {       // the mistake is in a file the tests use: find out which tests need it
                if (units.size() == 1) { broken(units.get(0), bad); return; }
                for (Path u : units) { Map<Path, List<Map<String, Object>>> b = javac(g, List.of(u), out); if (!b.isEmpty()) broken(u, b); }
                return;
            }
            for (Path u : mine) broken(u, Map.of(u, bad.get(u)));
            units.removeAll(mine);
        }
    }
    static void broken(Path unit, Map<Path, List<Map<String, Object>>> bad) { say(event("broken", "path", rel(unit), "errors", bad.values().stream().flatMap(List::stream).limit(10).collect(Collectors.toList()))); }
    static String rel(Path p) { return p.startsWith(root) ? root.relativize(p).toString() : null; }
    static Map<Path, List<Map<String, Object>>> javac(Map<?, ?> g, List<Path> units, Path out) throws IOException {
        List<Diagnostic<? extends JavaFileObject>> found = new ArrayList<>(); boolean ok; StringWriter other = new StringWriter();
        try (StandardJavaFileManager disk = Check.COMPILER.getStandardFileManager(null, Locale.ENGLISH, StandardCharsets.UTF_8)) {
            disk.setLocationFromPaths(StandardLocation.CLASS_OUTPUT, List.of(out)); disk.setLocationFromPaths(StandardLocation.SOURCE_PATH, paths(g.get("sources"))); disk.setLocationFromPaths(StandardLocation.CLASS_PATH, paths(g.get("jars")));
            // Everything goes on the class path. A module-info.java would hide JUnit from the tests, so it is not looked at.
            JavaFileManager files = new ForwardingJavaFileManager<JavaFileManager>(disk) {
                boolean module(String n) { return n.equals("module-info"); }
                @Override public JavaFileObject getJavaFileForInput(Location l, String n, JavaFileObject.Kind k) throws IOException { return module(n) && !l.isModuleOrientedLocation() && l instanceof StandardLocation ? null : super.getJavaFileForInput(l, n, k); }
                @Override public Iterable<JavaFileObject> list(Location l, String pkg, Set<JavaFileObject.Kind> kinds, boolean deep) throws IOException {
                    Iterable<JavaFileObject> all = super.list(l, pkg, kinds, deep); if (l != StandardLocation.SOURCE_PATH) return all;
                    List<JavaFileObject> some = new ArrayList<>(); for (JavaFileObject f : all) if (!f.isNameCompatible("module-info", JavaFileObject.Kind.SOURCE)) some.add(f); return some;
                }
            };
            ok = Check.COMPILER.getTask(other, files, found::add, List.of("-g", "-proc:none", "-parameters", "-nowarn"), null, disk.getJavaFileObjectsFromPaths(units)).call();
        } catch (RuntimeException | StackOverflowError e) { ok = false; other.write(String.valueOf(e)); }
        Map<Path, List<Map<String, Object>>> bad = new LinkedHashMap<>(); if (ok) return bad;
        Set<String> had = new HashSet<>(); boolean unreadable = found.stream().anyMatch(d -> d.getKind() == Diagnostic.Kind.ERROR && Check.syntax(d));
        for (Diagnostic<? extends JavaFileObject> d : found) {
            if (d.getKind() != Diagnostic.Kind.ERROR || d.getSource() == null || unreadable && !Check.syntax(d)) continue;
            Path p = Paths.get(d.getSource().toUri()); if (!had.add(p + ":" + d.getLineNumber())) continue;
            String t = d.getSource().getCharContent(true).toString(), raw = d.getMessage(Locale.ENGLISH); int from = (int) Math.max(0, Math.min(d.getStartPosition(), t.length())), to = (int) Math.max(from, Math.min(d.getEndPosition(), t.length()));
            bad.computeIfAbsent(p, k -> new ArrayList<>()).add(event("error", "path", rel(p), "line", d.getLineNumber(), "message", Check.Words.plain(d.getCode(), raw, t.substring(from, to), t.substring(t.lastIndexOf('\n', Math.max(0, from - 1)) + 1, from).trim().startsWith("import")), "original", raw));
        }
        if (bad.isEmpty()) bad.put(units.get(0), List.of(event("error", "path", rel(units.get(0)), "line", 1, "message", "Java could not compile this file.", "original", found.isEmpty() ? other.toString() : found.get(0).getMessage(Locale.ENGLISH))));
        return bad;
    }

    /* ---------- what the tests print ---------- */
    static final Tap TAP = new Tap();
    // Passed on in small pieces, a few times a second, so a test that never ends still shows what it prints.
    static class Tap extends OutputStream {
        static final int MOST = 200_000;
        byte[] held = new byte[0]; int sent = 0; final ByteArrayOutputStream now = new ByteArrayOutputStream();
        @Override public void write(int b) { write(new byte[] { (byte) b }, 0, 1); }
        @Override public void write(byte[] b, int off, int len) { synchronized (Tests.class) { if (sent > MOST) return; now.write(b, off, len); if (now.size() > 8000) pass(); } }
        void fresh() { synchronized (Tests.class) { pass(); sent = 0; } }
        void pass() {
            if (now.size() == 0) return;
            byte[] all = now.toByteArray(); int end = all.length, back = 1; now.reset();
            while (back <= 3 && back <= end && (all[end - back] & 0xC0) == 0x80) back++;       // don't cut a letter such as é in half
            if (back <= 4 && back <= end) { int lead = all[end - back] & 0xFF, need = lead >= 0xF0 ? 4 : lead >= 0xE0 ? 3 : lead >= 0xC0 ? 2 : 1; if (need > back) { now.write(all, end - back, back); end -= back; } }
            if (end == 0) return; sent += end;
            say(event("print", "text", new String(all, 0, end, StandardCharsets.UTF_8) + (sent > MOST ? "\n… and more, which isn’t shown." : "")));
        }
    }

    /* ---------- running ---------- */
    static void run(Map<?, ?> q) throws Exception {
        PrintStream out = new PrintStream(TAP, true, "UTF-8"); System.setOut(out); System.setErr(out);
        Thread often = new Thread(() -> { while (true) { try { Thread.sleep(80); } catch (InterruptedException e) { return; } synchronized (Tests.class) { TAP.pass(); } } }); often.setDaemon(true); often.start();
        JUNIT.setLevel(java.util.logging.Level.OFF);       // its remarks about the tests would look like something they printed
        Map<?, ?> wanted = (Map<?, ?>) q.get("wanted");
        PostDiscoveryFilter only = d -> {
            MethodSource m = method(d); if (m == null) return FilterResult.included(""); Object names = wanted.get(m.getClassName());
            return FilterResult.includedIf(names != null && ((List<?>) names).contains(m.getMethodName().replaceAll("\\[.*", "")));
        };
        LauncherDiscoveryRequest request = LauncherDiscoveryRequestBuilder.request().selectors(wanted.keySet().stream().map(c -> DiscoverySelectors.selectClass((String) c)).collect(Collectors.toList())).filters(only).build();
        try { LauncherFactory.create().execute(request, new Told()); }
        catch (Throwable t) { Throwable c = t; while (c.getCause() != null && c.getCause() != c) c = c.getCause(); say(event("trouble", "fail", fail(c, 0))); }
    }
    static final java.util.logging.Logger JUNIT = java.util.logging.Logger.getLogger("org.junit");
    static MethodSource method(TestDescriptor d) { for (Optional<TestDescriptor> x = Optional.of(d); x.isPresent(); x = x.get().getParent()) { TestSource s = x.get().getSource().orElse(null); if (s instanceof MethodSource) return (MethodSource) s; if (s instanceof ClassSource) return null; } return null; }

    static class Told implements TestExecutionListener {
        TestPlan plan; final Map<String, Long> began = new HashMap<>();
        @Override public void testPlanExecutionStarted(TestPlan p) { plan = p; }
        // Which test this is. Tests with several sets of values, and ones made while running, also say which one of them they are.
        Map<String, Object> about(String event, TestIdentifier id) {
            List<String> part = new ArrayList<>();
            for (TestIdentifier x = id; x != null; x = plan.getParent(x).orElse(null)) {
                TestSource s = x.getSource().orElse(null); TestIdentifier up = plan.getParent(x).orElse(null);
                if (s instanceof MethodSource) {
                    MethodSource m = (MethodSource) s; TestSource above = up == null ? null : up.getSource().orElse(null); String name = m.getMethodName(), plain = name.replaceAll("\\[.*", "");
                    if (above instanceof MethodSource && ((MethodSource) above).getMethodName().equals(name)) { part.add(0, x.getDisplayName()); continue; }
                    if (x.getDisplayName().startsWith(plain + "[")) part.add(x.getDisplayName().substring(plain.length()));       // JUnit 4
                    return event(event, "cls", m.getClassName(), "name", plain, "part", part.isEmpty() ? null : String.join(", ", part), "title", x.getDisplayName().startsWith(plain) ? null : x.getDisplayName());
                }
                if (s instanceof ClassSource) return event(event, "cls", ((ClassSource) s).getClassName());
                part.add(0, x.getDisplayName());
            }
            return null;
        }
        @Override public void executionStarted(TestIdentifier id) {
            Map<String, Object> e = about("start", id); if (e == null) return;
            if (e.containsKey("name")) { TAP.fresh(); say(e); } began.put(id.getUniqueId(), System.nanoTime());
        }
        @Override public void executionSkipped(TestIdentifier id, String why) { Map<String, Object> e = about("end", id); if (e == null) return; e.put("state", "skipped"); e.put("why", why); say(e); }
        @Override public void executionFinished(TestIdentifier id, TestExecutionResult r) {
            Map<String, Object> e = about("end", id); boolean good = r.getStatus() == TestExecutionResult.Status.SUCCESSFUL; if (e == null || good && !e.containsKey("name")) return;
            e.put("state", good ? "passed" : r.getStatus() == TestExecutionResult.Status.ABORTED ? "skipped" : "failed"); e.put("ms", (System.nanoTime() - began.getOrDefault(id.getUniqueId(), System.nanoTime())) / 1e6);
            Throwable t = r.getThrowable().orElse(null);
            if (t != null && !good) { if (r.getStatus() == TestExecutionResult.Status.ABORTED) e.put("why", t.getMessage()); else e.put("fail", fail(t, 0)); }
            say(e);
        }
    }

    /* ---------- what went wrong ---------- */
    static Map<String, Object> value(String text, Object o) {
        Map<String, Object> m = new LinkedHashMap<>(); boolean s = o instanceof CharSequence; m.put("v", cut(o instanceof Character ? "'" + o + "'" : text, 20000)); if (s) m.put("s", true); return m;
    }
    static Map<String, Object> value(ValueWrapper w) { Object o = w.getValue(); Map<String, Object> m = value(w.getStringRepresentation(), o); if (o != null) m.put("type", w.getType().getName()); return m; }
    static String cut(String s, int most) { return s != null && s.length() > most ? s.substring(0, most) + "…" : s; }
    static Map<String, Object> fail(Throwable t, int deep) {
        if (t instanceof ExceptionInInitializerError && t.getCause() != null) t = t.getCause();
        String message = null; try { message = t.getMessage(); } catch (RuntimeException e) { /* the student's own exception */ }
        Map<String, Object> f = event("fail", "type", t.getClass().getName(), "message", cut(message, 20000), "wrong", t instanceof AssertionError || t.getClass().getName().equals("junit.framework.AssertionFailedError"));
        if (t instanceof AssertionFailedError) { AssertionFailedError a = (AssertionFailedError) t; if (a.isExpectedDefined() && a.isActualDefined()) { f.put("expected", value(a.getExpected())); f.put("actual", value(a.getActual())); } }
        else if (t instanceof org.junit.ComparisonFailure) { f.put("expected", value(((org.junit.ComparisonFailure) t).getExpected(), "")); f.put("actual", value(((org.junit.ComparisonFailure) t).getActual(), "")); }
        else if (t instanceof junit.framework.ComparisonFailure) { f.put("expected", value(((junit.framework.ComparisonFailure) t).getExpected(), "")); f.put("actual", value(((junit.framework.ComparisonFailure) t).getActual(), "")); }
        if (t instanceof MultipleFailuresError && deep == 0) f.put("more", ((MultipleFailuresError) t).getFailures().stream().limit(20).map(x -> fail(x, 1)).collect(Collectors.toList()));
        List<Object> frames = new ArrayList<>(); StringBuilder trace = new StringBuilder(); Set<Throwable> had = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Throwable c = t; c != null && had.add(c) && had.size() < 6; c = c.getCause()) {
            StackTraceElement[] all = c.getStackTrace(); int last = -1, shown = 0;
            for (int i = 0; i < all.length; i++) { String p = file(all[i]); if (p != null) { last = i; if (c == t && frames.size() < 12) frames.add(event("at", "path", p, "line", all[i].getLineNumber(), "name", all[i].getMethodName())); } }
            String head; try { head = c.toString(); } catch (RuntimeException e) { head = c.getClass().getName(); }
            trace.append(c == t ? "" : "Caused by: ").append(cut(head, 20000)).append('\n');
            // JUnit's own part of the trace is left off.
            for (int i = 0; i < all.length && (last < 0 ? i < 8 : i <= last); i++) if (++shown <= 40) trace.append("    at ").append(all[i]).append('\n'); else { trace.append("    … ").append(last + 1 - i).append(" more\n"); break; }
        }
        if (message == null && t instanceof AssertionError && !frames.isEmpty()) try {       // JUnit 4's assertTrue doesn't say what it looked at
            Map<?, ?> at = (Map<?, ?>) frames.get(0); f.put("code", Files.readAllLines(root.resolve((String) at.get("path"))).get((Integer) at.get("line") - 1).trim());
        } catch (IOException | RuntimeException e) { /* then it stays unsaid */ }
        f.put("frames", frames); f.put("trace", trace.toString().trim()); return f;
    }
    static final Map<String, String> KNOWN = new HashMap<>();
    // The student's own file that a line of a stack trace is about, or null for anyone else's code.
    static String file(StackTraceElement e) {
        if (e.getFileName() == null || e.getLineNumber() < 1 || e.getModuleName() != null) return null;
        String c = e.getClassName(), pkg = c.contains(".") ? c.substring(0, c.lastIndexOf('.')).replace('.', '/') + "/" : "", p = pkg + e.getFileName();
        return KNOWN.computeIfAbsent(p, k -> sources.stream().map(s -> s.resolve(k)).filter(Files::isRegularFile).findFirst().map(Tests::rel).orElse(""))
            .isEmpty() ? null : KNOWN.get(p);
    }
}
