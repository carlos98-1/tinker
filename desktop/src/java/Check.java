// Checks Java as it is typed, with the student's own JDK. Tinker starts it with `java Check.java` and sends one JSON request per line.
// It only reads: nothing is run and no class files are written. Must keep working on JDK 11, so no newer syntax here.
import com.sun.source.tree.*;
import com.sun.source.util.*;
import javax.lang.model.element.*;
import javax.lang.model.type.*;
import javax.tools.*;
import java.io.*;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.regex.*;
import java.util.stream.*;
import java.util.zip.*;

public class Check {
    static final JavaCompiler COMPILER = ToolProvider.getSystemJavaCompiler();
    static final String MARK = "tinker__here";
    static final StandardJavaFileManager DISK = COMPILER.getStandardFileManager(d -> {}, Locale.ENGLISH, StandardCharsets.UTF_8);

    public static void main(String[] args) throws Exception {
        PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), true, "UTF-8");
        System.setOut(System.err);      // nothing else may write between the answers
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        out.println("{\"ready\":true}");
        for (String line; (line = in.readLine()) != null; ) {
            Map<String, Object> answer = new LinkedHashMap<>();
            try {
                Map<?, ?> q = (Map<?, ?>) new Json(line).value();
                answer.put("id", q.get("id"));
                answer.put("value", new Check(q).answer((String) q.get("op")));
            } catch (Throwable e) { answer.put("error", String.valueOf(e)); }
            out.println(Json.write(answer));
        }
    }

    /* ---------- one request ---------- */
    final Map<Path, Source> open = new HashMap<>();
    final Path root, file; final List<Path> roots = new ArrayList<>();       // `root` is where this file's package starts; tests also see the code they test, in the others
    final String text;
    final int pos;
    final Map<?, ?> query;
    final Files files;
    final List<Diagnostic<? extends JavaFileObject>> found = new ArrayList<>();
    JavacTask task; Trees trees; CompilationUnitTree unit; Iterable<? extends CompilationUnitTree> parsed;

    Check(Map<?, ?> q) throws IOException {
        query = q; root = Paths.get((String) q.get("root"));
        roots.add(root); for (String r : strings("more")) roots.add(Paths.get(r));
        for (Map.Entry<?, ?> e : ((Map<?, ?>) q.get("open")).entrySet()) { Path p = Paths.get((String) e.getKey()); open.put(p, new Source(p, (String) e.getValue())); }
        String f = (String) q.get("file"); file = f == null ? null : Paths.get(f);
        text = file == null ? "" : open.get(file).text;
        pos = q.get("pos") == null ? 0 : Math.min(((Number) q.get("pos")).intValue(), text.length());
        DISK.setLocationFromPaths(StandardLocation.SOURCE_PATH, roots);
        DISK.setLocationFromPaths(StandardLocation.CLASS_PATH, strings("jars").stream().map(Paths::get).collect(Collectors.toList()));
        files = new Files();
    }
    List<String> strings(String key) { List<String> l = new ArrayList<>(); if (query.get(key) != null) for (Object o : (List<?>) query.get(key)) l.add((String) o); return l; }

    Object answer(String op) throws Exception {
        switch (op) {
            case "check": return check();
            case "complete": return complete();
            case "hover": return hover();
            case "define": return define();
            case "rename": return rename();
            case "doc": return Docs.shorten(Docs.find((String) query.get("module"), (String) query.get("owner"), (String) query.get("key")));
            default: throw new IllegalArgumentException(op);
        }
    }

    void start(Collection<Source> units) throws IOException {
        // Carrying on after an error is what lets one missing semicolon not hide everything else.
        List<String> options = List.of("-proc:none", "-implicit:none", "-parameters", "-XDshould-stop.ifError=FLOW", "-XDshould-stop.ifNoError=FLOW", "-Xmaxerrs", "300", "-Xmaxwarns", "300", "-Xlint:empty,divzero,removal");
        task = (JavacTask) COMPILER.getTask(new PrintWriter(Writer.nullWriter()), files, found::add, options, null, units);
        trees = Trees.instance(task);
        parsed = task.parse(); for (CompilationUnitTree u : parsed) if (unit == null) unit = u;
    }
    void analyse() { try { task.analyze(); } catch (Exception | StackOverflowError | AssertionError e) { /* very broken code: use what was worked out before that */ } }

    /* ---------- problems ---------- */
    Object check() throws IOException {
        Set<Path> wanted = strings("units").stream().map(Paths::get).collect(Collectors.toCollection(LinkedHashSet::new));
        start(wanted.stream().map(open::get).collect(Collectors.toList()));
        analyse();
        Map<Path, List<Map<String, Object>>> out = new LinkedHashMap<>();
        for (Path p : wanted) out.put(p, new ArrayList<>());
        // When a file can't be read properly, what follows from that is noise, so only the cause is shown (as javac does).
        Set<Path> unreadable = new HashSet<>(); Map<Path, Set<Long>> syntaxLines = new HashMap<>();
        for (Diagnostic<? extends JavaFileObject> d : found) if (d.getSource() instanceof Source && syntax(d)) {
            Path p = ((Source) d.getSource()).path; syntaxLines.computeIfAbsent(p, k -> new HashSet<>()).add(d.getLineNumber());
            if (!simple(d)) unreadable.add(p);
        }
        Map<Path, Set<Long>> shown = new HashMap<>(); Set<Path> caused = new HashSet<>();
        for (Diagnostic<? extends JavaFileObject> d : found) {
            if (!(d.getSource() instanceof Source) || d.getKind() == Diagnostic.Kind.NOTE || d.getKind() == Diagnostic.Kind.OTHER) continue;
            Source s = (Source) d.getSource(); List<Map<String, Object>> list = out.get(s.path);
            if (list == null || d.getPosition() == Diagnostic.NOPOS) continue;
            Set<Long> bad = syntaxLines.getOrDefault(s.path, Set.of());
            if (syntax(d)) { if (!simple(d) && !caused.add(s.path) || !shown.computeIfAbsent(s.path, k -> new HashSet<>()).add(d.getLineNumber())) continue; }
            else if (unreadable.contains(s.path) || bad.contains(d.getLineNumber()) || !unreadable.isEmpty() && d.getCode().contains("cant.resolve")) continue;
            list.add(problem(s, d));
        }
        for (Path p : wanted) if (!unreadable.contains(p)) sameText(p, out.get(p));
        Map<String, Object> r = new LinkedHashMap<>();
        out.forEach((p, l) -> r.put(p.toString(), l));
        return r;
    }
    static final Pattern SYNTAX = Pattern.compile("compiler\\.err\\.(expected\\d?|premature\\.eof|illegal\\.(start\\.of.*|char|nonascii.*|esc\\.char|text.*|unicode.*)|not\\.stmt|unclosed.*|empty\\.char\\.lit|else\\.without\\.if|catch\\.without\\.try|finally\\.without\\.try|try\\.without.*|orphaned|variable\\.not\\.allowed|class\\.not\\.allowed|invalid\\.meth\\.decl.*|initializer.*|array\\.dimension\\.missing|statement\\.not\\.expected|class\\.method\\.or\\.field\\.expected|malformed.*|int\\.number\\.too\\.large|preview.*|restricted.*)");
    static boolean simple(Diagnostic<?> d) { return d.getCode().endsWith(".not.stmt") || d.getCode().endsWith(".variable.not.allowed") || d.getCode().contains(".err.expected") && d.getMessage(Locale.ENGLISH).startsWith("<identifier>") && afterDot(d) || d.getCode().contains(".err.expected") && d.getMessage(Locale.ENGLISH).matches("(?s)'[;)\\]]' .*"); }
    static boolean afterDot(Diagnostic<?> d) { String t = d.getSource() instanceof Source ? ((Source) d.getSource()).text : ""; int at = (int) d.getStartPosition(); return at > 0 && at < t.length() && (t.charAt(at) == '.' || t.charAt(at - 1) == '.'); }
    static boolean syntax(Diagnostic<?> d) { return d.getCode() != null && SYNTAX.matcher(d.getCode()).matches(); }

    Map<String, Object> problem(Source s, Diagnostic<?> d) {
        String t = s.text; int from = (int) Math.max(0, d.getStartPosition()), to = (int) Math.max(d.getEndPosition(), from);
        from = Math.min(from, t.length()); to = Math.min(to, t.length());
        // A whole class or method underlined says little, so only its first line, or the exact spot, is marked.
        if (t.substring(from, to).contains("\n")) { int at = (int) Math.min(d.getPosition(), t.length()); if (at > from && at < to) from = at; int nl = t.indexOf('\n', from); if (nl >= 0 && nl < to) to = nl; if (to > from && t.charAt(to - 1) == '\r') to--; }
        if (d.getCode().endsWith(".premature.eof")) { to = t.stripTrailing().length(); from = Math.max(0, to - 1); }
        if (to <= from) {       // "something is missing here": mark the character before it
            if (!d.getCode().contains(".expected") && from < t.length() && t.charAt(from) != '\n') { to = from + 1; if (d.getCode().contains(".unclosed.str")) { int nl = t.indexOf('\n', from); to = nl < 0 ? t.length() : nl; } else while (word(t.charAt(from)) && to < t.length() && word(t.charAt(to))) to++; }
            else if (from > 0 && t.charAt(from - 1) != '\n') { to = from--; } else to = Math.min(t.length(), from + 1);
            if (from > 0 && from < t.length() && Character.isLowSurrogate(t.charAt(from))) from--;
        }
        String raw = d.getMessage(Locale.ENGLISH);
        Map<String, Object> m = item(from, to, d.getKind() == Diagnostic.Kind.ERROR ? "error" : "warning", Words.plain(d.getCode(), raw, t.substring(from, to), t.substring(t.lastIndexOf('\n', Math.max(0, from - 1)) + 1, from).trim().startsWith("import")));
        m.put("original", raw.replaceAll("\\s*\\n\\s*", ", ").replaceAll("^\\[\\w+] ", ""));
        Matcher c = Pattern.compile("symbol:\\s+(class|variable) (\\w+)").matcher(raw);
        if (d.getCode().contains("cant.resolve") && c.find() && COMMON.containsKey(c.group(2))) m.put("import", COMMON.get(c.group(2)) + "." + c.group(2));
        return m;
    }
    static Map<String, Object> item(long from, long to, String severity, String message) {
        Map<String, Object> m = new LinkedHashMap<>(); m.put("from", from); m.put("to", to); m.put("severity", severity); m.put("message", message); return m;
    }
    // Comparing text with == compiles but rarely does what a beginner means.
    void sameText(Path p, List<Map<String, Object>> list) {
        for (CompilationUnitTree u : parsed) {
            if (!files.path(u.getSourceFile()).equals(p)) continue;
            new TreePathScanner<Void, Void>() {
                boolean text(Tree t) { TypeMirror m = trees.getTypeMirror(new TreePath(getCurrentPath(), t)); return m instanceof DeclaredType && ((DeclaredType) m).asElement().toString().equals("java.lang.String"); }
                @Override public Void visitBinary(BinaryTree b, Void x) {
                    boolean same = b.getKind() == Tree.Kind.EQUAL_TO;
                    if ((same || b.getKind() == Tree.Kind.NOT_EQUAL_TO) && text(b.getLeftOperand()) && text(b.getRightOperand())) {
                        long from = trees.getSourcePositions().getStartPosition(u, b), to = trees.getSourcePositions().getEndPosition(u, b);
                        if (from >= 0 && to > from) list.add(item(from, to, "warning", (same ? "\"==\"" : "\"!=\"") + " doesn't compare the letters in two pieces of text. Use " + (same ? "" : "!") + "first.equals(second) instead."));
                    }
                    return super.visitBinary(b, x);
                }
            }.scan(u, null);
        }
    }
    /* ---------- suggestions ---------- */
    static boolean word(char c) { return Character.isJavaIdentifierPart(c); }
    Object complete() throws IOException {
        int from = pos, to = pos;
        while (from > 0 && word(text.charAt(from - 1))) from--;
        while (to < text.length() && word(text.charAt(to))) to++;
        int dot = from; while (dot > 0 && Character.isWhitespace(text.charAt(dot - 1))) dot--;
        boolean member = dot > 0 && text.charAt(dot - 1) == '.', ref = dot > 1 && text.startsWith("::", dot - 2);
        String head = text.substring(0, from), tail = text.substring(to);
        List<Map<String, Object>> items = null;
        // First with the smallest repair. If Java still can't follow the line, with the line cut down to just the part before the dot.
        String rest = tail.substring(0, tail.indexOf('\n') < 0 ? tail.length() : tail.indexOf('\n')).trim();
        if (member || ref) {
            // Written as a call, because "name.something" alone isn't a whole instruction. Not where a call can't go.
            String before = head.substring(statement(head)).trim(); boolean call = !ref && !rest.startsWith("(") && !before.matches("(?s)import\\b.*|.*\\bnew\\s+[\\w.\\s]*");
            items = members(head + MARK + (call ? "()" : "") + (rest.isEmpty() ? closers(head) + ";" : "") + tail, ref);
            if (items == null) {
                int line = statement(head), begin = expression(head, ref ? dot - 2 : dot - 1);
                int end = rest.endsWith("{") || rest.startsWith("}") ? 0 : rest.length();
                items = members(text.substring(0, line) + (ref ? "Object o = " : "") + text.substring(begin, from) + MARK + ";" + tail.substring(Math.min(tail.length(), tail.indexOf(rest) + end)), ref);
            }
            if (items == null) items = List.of();
        } else {
            boolean made = head.stripTrailing().matches("(?s).*\\bnew");
            items = names(head + MARK + (rest.isEmpty() ? "()" + closers(head) + ";" : "") + tail, made);
        }
        Map<String, Object> r = new LinkedHashMap<>(); r.put("from", from); r.put("member", member || ref); r.put("items", items); return r;
    }
    // The brackets opened on this statement that nothing closes yet.
    static String closers(String head) {
        StringBuilder b = new StringBuilder(); int s = statement(head); char quote = 0;
        for (int i = s; i < head.length(); i++) {
            char c = head.charAt(i);
            if (quote != 0) { if (c == '\\') i++; else if (c == quote || c == '\n') quote = 0; }
            else if (c == '"' || c == '\'') quote = c;
            else if (c == '(') b.insert(0, ')'); else if (c == '[') b.insert(0, ']');
            else if ((c == ')' || c == ']') && b.length() > 0) b.deleteCharAt(0);
        }
        return b.toString();
    }
    static int statement(String head) { int i = Math.max(head.lastIndexOf('{'), Math.max(head.lastIndexOf('}'), head.lastIndexOf(';'))); return i + 1; }
    // Where the value before the dot at `end` begins: names, calls, indexes and text joined by dots.
    static int expression(String s, int end) {
        int i = end;
        while (true) {
            while (i > 0 && Character.isWhitespace(s.charAt(i - 1))) i--;
            if (i == 0) return 0;
            char c = s.charAt(i - 1);
            if (c == ')' || c == ']') {
                int depth = 0;
                do { char k = s.charAt(--i); if (k == ')' || k == ']') depth++; else if (k == '(' || k == '[') depth--; } while (i > 0 && depth > 0);
                if (i > 0 && (word(s.charAt(i - 1)) || s.charAt(i - 1) == ')' || s.charAt(i - 1) == ']')) continue;
            } else if (c == '"') { do i--; while (i > 1 && !(s.charAt(i - 1) == '"' && s.charAt(i - 2) != '\\')); i = Math.max(0, i - 1); }
            else if (word(c)) { while (i > 0 && word(s.charAt(i - 1))) i--; int k = i; while (k > 0 && s.charAt(k - 1) == ' ') k--; if (k > 3 && k < i && s.startsWith("new", k - 3)) i = k - 3; }
            else return i;
            int j = i; while (j > 0 && Character.isWhitespace(s.charAt(j - 1))) j--;
            if (j > 0 && s.charAt(j - 1) == '.') i = j - 1; else return i;
        }
    }
    void restart(String repaired) throws IOException {
        open.put(file, new Source(file, repaired)); found.clear(); unit = null;
        start(List.of(open.get(file))); analyse();
    }
    List<Map<String, Object>> members(String repaired, boolean ref) throws IOException {
        restart(repaired); TreePath[] at = new TreePath[1];
        new TreePathScanner<Void, Void>() {
            @Override public Void visitErroneous(ErroneousTree t, Void x) { return scan(t.getErrorTrees(), x); }
            @Override public Void visitMemberSelect(MemberSelectTree t, Void x) { if (t.getIdentifier().contentEquals(MARK)) at[0] = new TreePath(getCurrentPath(), t.getExpression()); return super.visitMemberSelect(t, x); }
            @Override public Void visitMemberReference(MemberReferenceTree t, Void x) { if (t.getName().contentEquals(MARK)) at[0] = new TreePath(getCurrentPath(), t.getQualifierExpression()); return super.visitMemberReference(t, x); }
        }.scan(unit, null);
        if (at[0] == null) return null;
        Element e = trees.getElement(at[0]); TypeMirror t = trees.getTypeMirror(at[0]);
        if (e instanceof PackageElement) { List<Map<String, Object>> l = inPackage((PackageElement) e); return l.isEmpty() ? null : l; }
        boolean type = e != null && (e.getKind().isClass() || e.getKind().isInterface()) && !(at[0].getLeaf() instanceof NewClassTree);
        while (t instanceof TypeVariable) t = ((TypeVariable) t).getUpperBound();
        if (t == null || t.getKind() == TypeKind.ERROR || t.getKind() == TypeKind.NONE) return null;
        List<Map<String, Object>> out = new ArrayList<>();
        if (type) out.add(option("class", "keyword", "Class", 0));
        if (t.getKind() == TypeKind.ARRAY && !type) { out.add(option("length", "property", "int", 0)); Map<String, Object> c = option("clone", "method", "() : " + show(t), -5); c.put("call", "()"); out.add(c); return out; }
        List<TypeMirror> all = t instanceof IntersectionType ? new ArrayList<>(((IntersectionType) t).getBounds()) : List.of(t);
        for (TypeMirror one : all) if (one instanceof DeclaredType) list((DeclaredType) one, type, ref, scope(at[0]), out);
        return out;
    }
    Scope scope(TreePath p) { try { return trees.getScope(p); } catch (RuntimeException | AssertionError e) { return null; } }
    static final Set<String> USUAL = Set.of("assertEquals assertTrue assertFalse assertThrows length charAt substring equals contains indexOf split toUpperCase toLowerCase trim format add get set remove size isEmpty put containsKey keySet println print printf nextInt nextLine nextDouble hasNext max min abs random sqrt pow append sort asList parseInt parseDouble valueOf".split(" "));
    // One line for each name. The other versions of a method are listed beside it.
    void list(DeclaredType t, boolean fixed, boolean ref, Scope scope, List<Map<String, Object>> out) {
        TypeElement owner = (TypeElement) t.asElement(); Map<String, Map<String, Object>> methods = new LinkedHashMap<>();
        for (Element e : task.getElements().getAllMembers(owner)) {
            boolean still = e.getModifiers().contains(Modifier.STATIC);
            if (e.getKind() == ElementKind.CONSTRUCTOR || e.getKind() == ElementKind.STATIC_INIT || e.getKind() == ElementKind.INSTANCE_INIT || e.getSimpleName().length() == 0) continue;
            if (!ref && still != fixed && !(fixed && (e.getKind().isClass() || e.getKind().isInterface()))) continue;
            try { if (scope != null && !trees.isAccessible(scope, e, t)) continue; } catch (RuntimeException | AssertionError x) { continue; }
            add(e, t, methods, out);
        }
    }
    void add(Element e, DeclaredType in, Map<String, Map<String, Object>> methods, List<Map<String, Object>> out) {
        String name = e.getSimpleName().toString(); boolean object = e.getEnclosingElement().toString().equals("java.lang.Object");
        if (e instanceof ExecutableElement) {
            String detail = signature((ExecutableElement) e, in); Map<String, Object> was = methods.get(name);
            boolean takes = !((ExecutableElement) e).getParameters().isEmpty();
            if (was != null) { @SuppressWarnings("unchecked") List<Object> more = (List<Object>) was.computeIfAbsent("more", k -> new ArrayList<>()); if (!detail.equals(was.get("detail")) && !more.contains(detail)) more.add(detail); if (takes) was.put("call", "(\u2026)"); return; }
            Map<String, Object> o = option(name, "method", detail, object ? -20 : task.getElements().isDeprecated(e) ? -10 : USUAL.contains(name) ? 4 : 0);
            o.put("call", takes ? "(\u2026)" : "()"); doc(o, e); methods.put(name, o); out.add(o);
        } else if (e instanceof VariableElement) {
            TypeMirror t = e.asType(); if (in != null) try { t = task.getTypes().asMemberOf(in, e); } catch (RuntimeException x) { /* keep the plain type */ }
            Map<String, Object> o = option(name, e.getKind() == ElementKind.ENUM_CONSTANT ? "enum" : e.getModifiers().contains(Modifier.FINAL) && e.getModifiers().contains(Modifier.STATIC) ? "constant" : "property", show(t), 1); doc(o, e); out.add(o);
        } else out.add(option(name, "class", "", -2));
    }
    void doc(Map<String, Object> o, Element e) {
        TreePath p = null; try { p = trees.getPath(e); } catch (RuntimeException x) { /* not from a source file */ }
        if (p != null) { String d = Docs.shorten(trees.getDocComment(p)); if (!d.isEmpty()) o.put("doc", d); return; }
        o.put("owner", ownerName(e)); o.put("module", moduleName(e)); o.put("key", Docs.key(e));
    }
    static String ownerName(Element e) { Element c = e; while (!(c instanceof TypeElement)) c = c.getEnclosingElement(); return ((TypeElement) c).getQualifiedName().toString(); }
    String moduleName(Element e) { ModuleElement m = task.getElements().getModuleOf(e); return m == null ? "" : m.getQualifiedName().toString(); }
    static Map<String, Object> option(String label, String kind, String detail, int boost) {
        Map<String, Object> m = new LinkedHashMap<>(); m.put("label", label); m.put("type", kind); m.put("detail", detail); m.put("boost", boost); return m;
    }
    List<Map<String, Object>> inPackage(PackageElement p) {
        List<Map<String, Object>> out = new ArrayList<>(); String prefix = p.getQualifiedName() + "."; Set<String> deeper = new TreeSet<>();
        for (Element e : p.getEnclosedElements()) if (e.getModifiers().contains(Modifier.PUBLIC)) out.add(option(e.getSimpleName().toString(), e.getKind().isInterface() ? "interface" : "class", "", 0));
        for (ModuleElement m : task.getElements().getAllModuleElements()) if (m.getQualifiedName().toString().startsWith("java."))
            for (ModuleElement.Directive d : m.getDirectives()) if (d instanceof ModuleElement.ExportsDirective && ((ModuleElement.ExportsDirective) d).getTargetModules() == null) {
                String n = ((ModuleElement.ExportsDirective) d).getPackage().getQualifiedName().toString();
                if (n.startsWith(prefix)) deeper.add(n.substring(prefix.length()).split("\\.")[0]);
            }
        for (String d : deeper) out.add(option(d, "namespace", "package", -1));
        return out;
    }
    static final Map<String, String> COMMON = new TreeMap<>();
    static {
        String[] all = { "java.util", "ArrayList List Map HashMap Set HashSet Scanner Arrays Collections Random LinkedList Queue Deque ArrayDeque Stack Vector TreeMap TreeSet Iterator Comparator Optional Objects PriorityQueue LinkedHashMap LinkedHashSet Collection StringJoiner UUID BitSet NoSuchElementException InputMismatchException ConcurrentModificationException EmptyStackException",
            "java.util.stream", "Collectors Stream IntStream", "java.util.function", "Function Predicate Supplier Consumer BiFunction UnaryOperator BinaryOperator",
            "java.io", "File IOException FileReader FileWriter BufferedReader BufferedWriter InputStreamReader PrintWriter FileNotFoundException Serializable", "java.nio.file", "Files Path Paths",
            "java.time", "LocalDate LocalTime LocalDateTime Duration", "java.math", "BigDecimal BigInteger", "java.text", "DecimalFormat", "java.util.concurrent", "ConcurrentHashMap ExecutorService Executors TimeUnit ThreadLocalRandom", "java.util.concurrent.atomic", "AtomicInteger",
            "org.junit.jupiter.api", "Test BeforeEach AfterEach BeforeAll AfterAll DisplayName Nested Disabled Assertions" };
        for (int i = 0; i < all.length; i += 2) for (String n : all[i + 1].split(" ")) COMMON.put(n, all[i]);
    }
    List<Map<String, Object>> names(String repaired, boolean made) throws IOException {
        restart(repaired); TreePath[] at = new TreePath[1]; Set<String> imported = new HashSet<>(), types = new TreeSet<>();
        for (ImportTree i : unit.getImports()) if (!i.isStatic()) imported.add(i.getQualifiedIdentifier().toString());
        new TreePathScanner<Void, Void>() {
            @Override public Void visitErroneous(ErroneousTree t, Void x) { return scan(t.getErrorTrees(), x); }
            @Override public Void visitIdentifier(IdentifierTree t, Void x) { if (t.getName().contentEquals(MARK)) at[0] = getCurrentPath(); return null; }
            @Override public Void visitClass(ClassTree t, Void x) { if (t.getSimpleName().length() > 0) types.add(t.getSimpleName().toString()); return super.visitClass(t, x); }
        }.scan(unit, null);
        List<Map<String, Object>> out = new ArrayList<>(); Set<String> had = new HashSet<>();
        for (Path p : open.keySet()) types.add(p.getFileName().toString());
        String[] near = file.getParent().toFile().list(); if (near != null) types.addAll(Arrays.asList(near));
        for (String n : types) {
            boolean f = n.endsWith(".java"); String name = f ? n.substring(0, n.length() - 5) : n;
            if (f && !java.nio.file.Files.exists(file.resolveSibling(n)) || !name.matches("[A-Za-z_$][\\w$]*") || name.equals(MARK) || !had.add(name)) continue;
            Map<String, Object> o = option(name, "class", "", 2); if (made) o.put("call", "(\u2026)"); out.add(o);
        }
        for (String i : imported) { String n = i.substring(i.lastIndexOf('.') + 1); if (!COMMON.containsKey(n) && n.matches("\\w+") && had.add(n)) { Map<String, Object> o = option(n, "class", i.substring(0, i.lastIndexOf('.')), 2); if (made) o.put("call", "(\u2026)"); out.add(o); } }
        for (Map.Entry<String, String> c : COMMON.entrySet()) {
            String full = c.getValue() + "." + c.getKey(); boolean has = imported.contains(full) || imported.contains(c.getValue() + ".*");
            if (had.contains(c.getKey()) || imported.stream().anyMatch(i -> i.endsWith("." + c.getKey()) && !i.equals(full))) continue;
            TypeElement t = task.getElements().getTypeElement(full); if (t == null || made && (t.getModifiers().contains(Modifier.ABSTRACT) || t.getKind().isInterface())) continue;
            Map<String, Object> o = option(c.getKey(), t.getKind().isInterface() ? "interface" : "class", c.getValue(), has ? 1 : -1);
            if (made) o.put("call", t.getTypeParameters().isEmpty() ? "(\u2026)" : "<>(\u2026)");
            if (!has) o.put("import", full); out.add(o);
        }
        if (made || at[0] == null) return out;
        boolean fixed = false; Map<String, Map<String, Object>> methods = new HashMap<>(); TypeElement was = null;
        for (Scope s = scope(at[0]); s != null && s.getEnclosingClass() != null; s = s.getEnclosingScope()) {
            if (s.getEnclosingMethod() != null) fixed |= s.getEnclosingMethod().getModifiers().contains(Modifier.STATIC);
            for (Element e : s.getLocalElements()) {
                String n = e.getSimpleName().toString();
                if (e instanceof VariableElement && !n.equals("this") && !n.equals("super") && !n.isEmpty() && !e.getKind().isField() && had.add(n)) out.add(option(n, "variable", show(e.asType()), 5));
            }
            TypeElement c = s.getEnclosingClass(); if (c.equals(was)) continue; was = c;
            for (Element e : task.getElements().getAllMembers(c)) {
                String n = e.getSimpleName().toString(); boolean isMethod = e.getKind() == ElementKind.METHOD;
                if (!isMethod && !e.getKind().isField() || n.equals(MARK) || fixed && !e.getModifiers().contains(Modifier.STATIC) || had.contains(n)) continue;
                try { if (!trees.isAccessible(s, e, (DeclaredType) c.asType())) continue; } catch (RuntimeException | AssertionError x) { continue; }
                add(e, (DeclaredType) c.asType(), methods, out); if (!isMethod) had.add(n);
            }
            had.addAll(methods.keySet());
        }
        // Methods brought in with "import static", such as JUnit's assertEquals.
        for (ImportTree i : unit.getImports()) if (i.isStatic() && i.getQualifiedIdentifier() instanceof MemberSelectTree) {
            MemberSelectTree t = (MemberSelectTree) i.getQualifiedIdentifier(); TypeElement c = task.getElements().getTypeElement(t.getExpression().toString()); if (c == null) continue;
            Map<String, Map<String, Object>> some = new HashMap<>();
            for (Element e : task.getElements().getAllMembers(c)) {
                String n = e.getSimpleName().toString(); if (!e.getModifiers().containsAll(Set.of(Modifier.STATIC, Modifier.PUBLIC)) || !e.getKind().isField() && e.getKind() != ElementKind.METHOD || had.contains(n) || !t.getIdentifier().contentEquals("*") && !t.getIdentifier().contentEquals(n)) continue;
                add(e, (DeclaredType) c.asType(), some, out);
            }
            had.addAll(some.keySet());
        }
        return out;
    }

    /* ---------- about a name ---------- */
    int[] span() { int a = pos, b = pos; while (a > 0 && word(text.charAt(a - 1))) a--; while (b < text.length() && word(text.charAt(b))) b++; return new int[] { a, b }; }
    TreePath under(int from, int to) {
        String name = text.substring(from, to); TreePath[] best = new TreePath[1]; SourcePositions where = trees.getSourcePositions();
        new TreePathScanner<Void, Void>() {
            @Override public Void scan(Tree t, Void x) {
                if (t == null) return null;
                long a = where.getStartPosition(unit, t), b = where.getEndPosition(unit, t);
                if (a >= 0 && b >= 0 && (a > from || b < to)) return null;
                return super.scan(t, x);
            }
            void hit(Tree t, CharSequence n) { if (name.contentEquals(n)) best[0] = getCurrentPath(); }
            @Override public Void visitErroneous(ErroneousTree t, Void x) { return scan(t.getErrorTrees(), x); }
            @Override public Void visitIdentifier(IdentifierTree t, Void x) { hit(t, t.getName()); return super.visitIdentifier(t, x); }
            @Override public Void visitMemberSelect(MemberSelectTree t, Void x) { if (where.getEndPosition(unit, t.getExpression()) < from) hit(t, t.getIdentifier()); return super.visitMemberSelect(t, x); }
            @Override public Void visitMemberReference(MemberReferenceTree t, Void x) { if (where.getEndPosition(unit, t.getQualifierExpression()) < from) hit(t, t.getName()); return super.visitMemberReference(t, x); }
            @Override public Void visitVariable(VariableTree t, Void x) { hit(t, t.getName()); return super.visitVariable(t, x); }
            @Override public Void visitMethod(MethodTree t, Void x) { hit(t, t.getName().contentEquals("<init>") ? name : t.getName()); return super.visitMethod(t, x); }
            @Override public Void visitClass(ClassTree t, Void x) { hit(t, t.getSimpleName()); return super.visitClass(t, x); }
            @Override public Void visitTypeParameter(TypeParameterTree t, Void x) { hit(t, t.getName()); return super.visitTypeParameter(t, x); }
        }.scan(unit, null);
        return best[0];
    }
    Object hover() throws IOException {
        int[] w = span(); if (w[0] == w[1]) return null;
        start(List.of(open.get(file))); analyse();
        TreePath p = under(w[0], w[1]); Element e = p == null ? null : trees.getElement(p);
        if (e == null || e.asType().getKind() == TypeKind.ERROR) return null;
        String code, doc; TypeMirror t = trees.getTypeMirror(p);
        if (e instanceof ExecutableElement) {
            ExecutableElement m = (ExecutableElement) e; boolean made = m.getKind() == ElementKind.CONSTRUCTOR;
            String s = signature(m, null, t instanceof ExecutableType ? (ExecutableType) t : (ExecutableType) m.asType()); int cut = s.lastIndexOf(" : ");
            code = (m.getModifiers().contains(Modifier.STATIC) ? "static " : "") + (made ? m.getEnclosingElement().getSimpleName() + s : s.substring(cut + 3) + " " + m.getEnclosingElement().getSimpleName() + "." + m.getSimpleName() + s.substring(0, cut));
            if (!m.getThrownTypes().isEmpty()) code += " throws " + m.getThrownTypes().stream().map(Check::show).collect(Collectors.joining(", "));
        } else if (e instanceof VariableElement) code = show(t == null || t.getKind() == TypeKind.ERROR ? e.asType() : t) + " " + (e.getKind().isField() ? e.getEnclosingElement().getSimpleName() + "." : "") + e.getSimpleName();
        else if (e instanceof TypeElement) { TypeElement c = (TypeElement) e; String up = c.getSuperclass().getKind() == TypeKind.NONE ? "" : show(c.getSuperclass());
            code = c.getKind().toString().toLowerCase(Locale.ENGLISH).replace("annotation_type", "@interface") + " " + show(c.asType()) + (up.isEmpty() || up.matches("Object|Record|Enum<.*") ? "" : " extends " + up); }
        else if (e instanceof PackageElement) code = "package " + e; else return null;
        TreePath src = trees.getPath(e);
        doc = e instanceof PackageElement ? "" : src != null ? Docs.shorten(trees.getDocComment(src)) : e.getKind() == ElementKind.LOCAL_VARIABLE || e.getKind() == ElementKind.PARAMETER ? "" : Docs.shorten(inherited(e));
        Map<String, Object> r = new LinkedHashMap<>(); r.put("from", w[0]); r.put("to", w[1]); r.put("code", code); r.put("doc", doc); return r;
    }
    // Methods such as ArrayList.contains often take their explanation from List.
    String inherited(Element e) {
        String d = Docs.find(moduleName(e), ownerName(e), Docs.key(e));
        if (!d.isEmpty() && !d.trim().equals("{@inheritDoc}") || !(e instanceof ExecutableElement)) return d;
        for (TypeMirror up : task.getTypes().directSupertypes(e.getEnclosingElement().asType())) for (Element o : ((DeclaredType) up).asElement().getEnclosedElements())
            if (o instanceof ExecutableElement && o.getSimpleName().equals(e.getSimpleName()) && task.getElements().overrides((ExecutableElement) e, (ExecutableElement) o, (TypeElement) e.getEnclosingElement())) { String s = inherited(o); if (!s.isEmpty()) return s; }
        return "";
    }
    Object define() throws IOException {
        int[] w = span(); if (w[0] == w[1]) return null;
        start(List.of(open.get(file))); analyse();
        TreePath p = under(w[0], w[1]); Element e = p == null ? null : trees.getElement(p); if (e == null) return null;
        if (p.getLeaf() instanceof IdentifierTree && p.getParentPath().getLeaf() instanceof NewClassTree) { Element made = trees.getElement(p.getParentPath()); if (made != null && trees.getPath(made) != null && trees.getSourcePositions().getEndPosition(trees.getPath(made).getCompilationUnit(), trees.getPath(made).getLeaf()) >= 0 && !implied(made)) e = made; }
        Map<String, Object> r = new LinkedHashMap<>(); TreePath d = trees.getPath(e);
        if (d == null) { r.put("outside", ownerNameOr(e)); return r; }
        CompilationUnitTree u = d.getCompilationUnit(); Tree t = d.getLeaf(); SourcePositions where = trees.getSourcePositions();
        String name = e.getKind() == ElementKind.CONSTRUCTOR ? e.getEnclosingElement().getSimpleName().toString() : e.getSimpleName().toString(), src = u.getSourceFile().getCharContent(true).toString();
        long from = where.getStartPosition(u, t);
        for (Tree before : t instanceof MethodTree ? Arrays.asList(((MethodTree) t).getModifiers(), ((MethodTree) t).getReturnType()) : t instanceof VariableTree ? Arrays.asList(((VariableTree) t).getModifiers(), ((VariableTree) t).getType()) : t instanceof ClassTree ? Arrays.asList(((ClassTree) t).getModifiers()) : List.<Tree>of())
            if (before != null) from = Math.max(from, where.getEndPosition(u, before));
        Matcher m = Pattern.compile("(?<![\\w$])" + Pattern.quote(name) + "(?![\\w$])").matcher(src); int at = m.find((int) Math.max(0, from)) ? m.start() : (int) Math.max(0, from);
        String before = src.substring(0, at); int nl = before.lastIndexOf('\n');
        r.put("path", files.path(u.getSourceFile()).toString()); r.put("line", before.chars().filter(c -> c == '\n').count()); r.put("ch", at - nl - 1); r.put("length", name.length()); return r;
    }
    /* ---------- every place a name is used ---------- */
    Object problem(String what, String about) { Map<String, Object> r = new LinkedHashMap<>(); r.put("problem", what); r.put("about", about); return r; }
    Object rename() throws IOException {
        int[] w = span(); if (w[0] == w[1]) return null; String name = text.substring(w[0], w[1]);
        List<Source> all = new ArrayList<>(List.of(open.get(file))); for (String u : strings("units")) { Source s = open.get(Paths.get(u)); if (s != null && !all.contains(s)) all.add(s); }
        start(all); analyse();
        for (Diagnostic<? extends JavaFileObject> d : found) if (d.getSource() instanceof Source && syntax(d)) return problem("broken", ((Source) d.getSource()).path.toString());
        TreePath p = under(w[0], w[1]); Element e = p == null ? null : whole(trees.getElement(p));
        if (e == null || e.asType().getKind() == TypeKind.ERROR) return null;
        if (e instanceof PackageElement) return problem("package", name);
        Set<Element> family = new HashSet<>(List.of(e)); record(e, name, family);
        if (e instanceof ExecutableElement && name.equals("main") && e.getModifiers().contains(Modifier.STATIC)) return problem("main", "");
        overrides(name, family);
        for (Element x : family) { TreePath d = trees.getPath(x); if (d == null && !isRecordPart(x) || d != null && !open.containsKey(files.path(d.getCompilationUnit().getSourceFile()))) return problem("outside", ownerNameOr(x)); }
        Map<String, Object> places = new LinkedHashMap<>();
        for (CompilationUnitTree u : parsed) { Set<Integer> at = new Places(u, name, family).at; if (!at.isEmpty()) places.put(files.path(u.getSourceFile()).toString(), new ArrayList<>(at)); }
        Map<String, Object> r = new LinkedHashMap<>(); r.put("places", places);
        if (e instanceof TypeElement && e.getEnclosingElement() instanceof PackageElement) r.put("home", files.path(trees.getPath(e).getCompilationUnit().getSourceFile()).toString());
        return r;
    }
    static Element whole(Element e) { return e != null && e.getKind() == ElementKind.CONSTRUCTOR ? e.getEnclosingElement() : e; }
    static boolean isRecord(Element e) { return e != null && e.getKind().name().equals("RECORD"); }
    static boolean isRecordPart(Element e) { return isRecord(e.getEnclosingElement()) || e.getKind() == ElementKind.PARAMETER && isRecord(e.getEnclosingElement().getEnclosingElement()); }
    // One name in a record's heading is its field, its method and the constructor's parameter all at once.
    static void record(Element e, String name, Set<Element> family) {
        Element r = e.getEnclosingElement(); if (e.getKind() == ElementKind.PARAMETER && r.getKind() == ElementKind.CONSTRUCTOR) r = r.getEnclosingElement();
        if (!isRecord(r)) return;
        long parts = r.getEnclosedElements().stream().filter(x -> x.getKind().name().equals("RECORD_COMPONENT")).count();
        List<Element> out = new ArrayList<>(); boolean component = false;
        for (Element x : r.getEnclosedElements()) {
            if (x.getKind().name().equals("RECORD_COMPONENT") && x.getSimpleName().contentEquals(name)) { component = true; out.add(x); }
            if (x.getKind() == ElementKind.FIELD && !x.getModifiers().contains(Modifier.STATIC) && x.getSimpleName().contentEquals(name)) out.add(x);
            if (x.getKind() == ElementKind.METHOD && x.getSimpleName().contentEquals(name) && ((ExecutableElement) x).getParameters().isEmpty()) out.add(x);
            if (x.getKind() == ElementKind.CONSTRUCTOR && ((ExecutableElement) x).getParameters().size() == parts) for (Element q : ((ExecutableElement) x).getParameters()) if (q.getSimpleName().contentEquals(name)) out.add(q);
        }
        if (component && out.contains(e)) family.addAll(out);
    }
    // A method shares its name with the ones it overrides and the ones that override it.
    void overrides(String name, Set<Element> family) {
        if (family.stream().noneMatch(x -> x.getKind() == ElementKind.METHOD)) return;
        List<ExecutableElement[]> pairs = new ArrayList<>();
        for (CompilationUnitTree u : parsed) new TreePathScanner<Void, Void>() {
            @Override public Void visitClass(ClassTree t, Void x) {
                Element c = trees.getElement(getCurrentPath());
                if (c instanceof TypeElement) {
                    Set<Element> up = new LinkedHashSet<>(); above(c.asType(), up); List<ExecutableElement> ms = new ArrayList<>();
                    for (Element s : up) for (Element m : s.getEnclosedElements()) if (m.getKind() == ElementKind.METHOD && m.getSimpleName().contentEquals(name)) ms.add((ExecutableElement) m);
                    for (ExecutableElement a : ms) for (ExecutableElement b : ms) if (a != b && task.getElements().overrides(a, b, (TypeElement) c)) pairs.add(new ExecutableElement[] { a, b });
                }
                return super.visitClass(t, x);
            }
        }.scan(u, null);
        for (boolean more = true; more; ) { more = false; for (ExecutableElement[] q : pairs) if (family.contains(q[0]) != family.contains(q[1])) { family.add(q[0]); family.add(q[1]); more = true; } }
    }
    void above(TypeMirror t, Set<Element> out) { if (!(t instanceof DeclaredType) || !out.add(((DeclaredType) t).asElement())) return; for (TypeMirror s : task.getTypes().directSupertypes(t)) above(s, out); if (out.size() == 1 || ((DeclaredType) t).asElement().getKind().isInterface()) above(task.getElements().getTypeElement("java.lang.Object").asType(), out); }
    class Places extends TreePathScanner<Void, Void> {
        final CompilationUnitTree u; final String name, src; final Set<Element> family; final Set<Integer> at = new TreeSet<>(); final SourcePositions where = trees.getSourcePositions(); final Pattern whole;
        Places(CompilationUnitTree u, String name, Set<Element> family) throws IOException { this.u = u; this.name = name; this.family = family; src = u.getSourceFile().getCharContent(true).toString(); whole = Pattern.compile("(?<![\\w$])" + Pattern.quote(name) + "(?![\\w$])"); scan(u, null); }
        long from(Tree t) { return where.getStartPosition(u, t); }
        long to(Tree t) { return t == null ? -1 : where.getEndPosition(u, t); }
        boolean ours() { return family.contains(whole(trees.getElement(getCurrentPath()))); }
        void add(long i) { if (i >= 0 && src.startsWith(name, (int) i) && (i == 0 || !word(src.charAt((int) i - 1))) && (i + name.length() >= src.length() || !word(src.charAt((int) i + name.length())))) at.add((int) i); }
        // The name being declared: after the type and everything else in front, and before the value or the body.
        void declared(Tree t, long after, long before, boolean last) {
            long a = from(t), b = to(t); if (a < 0 || b < 0) return;
            int hit = find((int) Math.max(a, after), (int) Math.min(b, before < 0 ? b : before), last); if (hit < 0) hit = find((int) a, (int) b, false);
            if (hit >= 0) at.add(hit);
        }
        int find(int a, int b, boolean last) { if (a >= b) return -1; Matcher m = whole.matcher(src).region(a, b).useTransparentBounds(true); int hit = -1; while (m.find()) { hit = m.start(); if (!last) break; } return hit; }
        @Override public Void visitIdentifier(IdentifierTree t, Void x) { if (t.getName().contentEquals(name) && ours()) add(from(t)); return super.visitIdentifier(t, x); }
        @Override public Void visitMemberSelect(MemberSelectTree t, Void x) { if (t.getIdentifier().contentEquals(name) && ours()) add(to(t) - name.length()); return super.visitMemberSelect(t, x); }
        @Override public Void visitMemberReference(MemberReferenceTree t, Void x) { if (t.getName().contentEquals(name) && ours()) add(to(t) - name.length()); return super.visitMemberReference(t, x); }
        @Override public Void visitVariable(VariableTree t, Void x) {
            if (t.getName().contentEquals(name) && ours()) { Element e = trees.getElement(getCurrentPath()); boolean constant = e.getKind() == ElementKind.ENUM_CONSTANT; long v = t.getInitializer() == null || constant ? -1 : from(t.getInitializer()); declared(t, Math.max(to(t.getModifiers()), constant ? -1 : to(t.getType())), v, !constant); }
            return super.visitVariable(t, x);
        }
        @Override public Void visitMethod(MethodTree t, Void x) {
            boolean made = t.getName().contentEquals("<init>");
            if ((made || t.getName().contentEquals(name)) && ours()) { long a = Math.max(to(t.getModifiers()), to(t.getReturnType())); for (Tree p : t.getTypeParameters()) a = Math.max(a, to(p)); declared(t, a, t.getBody() == null ? -1 : from(t.getBody()), false); }
            return super.visitMethod(t, x);
        }
        @Override public Void visitClass(ClassTree t, Void x) { if (t.getSimpleName().contentEquals(name) && ours()) declared(t, to(t.getModifiers()), -1, false); return super.visitClass(t, x); }
        @Override public Void visitTypeParameter(TypeParameterTree t, Void x) { if (t.getName().contentEquals(name) && ours()) declared(t, -1, -1, false); return super.visitTypeParameter(t, x); }
        @Override public Void visitImport(ImportTree t, Void x) {
            if (t.isStatic() && t.getQualifiedIdentifier() instanceof MemberSelectTree) {
                MemberSelectTree q = (MemberSelectTree) t.getQualifiedIdentifier();
                if (q.getIdentifier().contentEquals(name)) { Element owner = trees.getElement(new TreePath(new TreePath(getCurrentPath(), q), q.getExpression())); if (owner instanceof TypeElement && task.getElements().getAllMembers((TypeElement) owner).stream().anyMatch(family::contains)) add(to(q) - name.length()); }
            }
            return super.visitImport(t, x);
        }
    }

    // A constructor nobody wrote sits at the class itself.
    boolean implied(Element made) { return trees.getSourcePositions().getStartPosition(trees.getPath(made).getCompilationUnit(), trees.getPath(made).getLeaf()) == trees.getSourcePositions().getStartPosition(trees.getPath(made).getCompilationUnit(), trees.getTree(made.getEnclosingElement())); }
    static String ownerNameOr(Element e) { try { return ownerName(e); } catch (RuntimeException x) { return ""; } }

    /* ---------- writing types ---------- */
    static String show(TypeMirror t) { return t.toString().replaceAll("@[\\w.]+(\\([^)]*\\))? ?", "").replaceAll("\\b(?:[a-z_][\\w]*\\.)+(?=[A-Z])", "").replaceAll("capture#\\d+ of ", "").replace(",", ", ").replaceAll(",  +", ", "); }
    String signature(ExecutableElement e, DeclaredType in) {
        TypeMirror t = e.asType(); if (in != null) try { t = task.getTypes().asMemberOf(in, e); } catch (RuntimeException x) { /* keep the plain type */ }
        return signature(e, in, (ExecutableType) t);
    }
    static String signature(ExecutableElement e, DeclaredType in, ExecutableType t) {
        List<String> l = new ArrayList<>(); List<? extends VariableElement> ps = e.getParameters(); List<? extends TypeMirror> ts = t.getParameterTypes();
        for (int i = 0; i < ts.size(); i++) {
            String type = show(ts.get(i)), name = i < ps.size() ? ps.get(i).getSimpleName().toString() : "";
            if (e.isVarArgs() && i == ts.size() - 1) type = type.replaceAll("\\[\\]$", "...");
            l.add(name.isEmpty() || name.matches("arg\\d+") ? type : type + " " + name);
        }
        return "(" + String.join(", ", l) + ")" + (e.getKind() == ElementKind.CONSTRUCTOR ? "" : " : " + show(t.getReturnType()));
    }

    /* ---------- files: what is typed wins over what is saved ---------- */
    static class Source extends SimpleJavaFileObject {
        final Path path; final String text;
        Source(Path p, String t) { super(p.toUri(), Kind.SOURCE); path = p; text = t; }
        @Override public CharSequence getCharContent(boolean x) { return text; }
        @Override public long getLastModified() { return Long.MAX_VALUE; }
    }
    class Files extends ForwardingJavaFileManager<StandardJavaFileManager> {
        Files() { super(DISK); }
        Path path(JavaFileObject f) { if (f instanceof Source) return ((Source) f).path; try { return DISK.asPath(f); } catch (RuntimeException e) { return Paths.get(f.toUri()); } }
        // The closest of the folders it is in, as src/test may be inside src.
        Path home(Path p) { Path best = null; for (Path r : roots) if (p.startsWith(r) && (best == null || r.getNameCount() > best.getNameCount())) best = r; return best; }
        @Override public Iterable<JavaFileObject> list(Location l, String pkg, Set<JavaFileObject.Kind> kinds, boolean deep) throws IOException {
            Iterable<JavaFileObject> all = super.list(l, pkg, kinds, deep); if (l != StandardLocation.SOURCE_PATH) return all;
            List<JavaFileObject> out = new ArrayList<>(); for (JavaFileObject f : all) { Source s = open.get(path(f)); out.add(s != null ? s : f); } return out;
        }
        @Override public String inferBinaryName(Location l, JavaFileObject f) { if (!(f instanceof Source)) return super.inferBinaryName(l, f); String s = home(((Source) f).path).relativize(((Source) f).path).toString(); return s.substring(0, s.length() - 5).replace(File.separatorChar, '.'); }
        @Override public boolean isSameFile(FileObject a, FileObject b) { return a instanceof Source || b instanceof Source ? a instanceof JavaFileObject && b instanceof JavaFileObject && path((JavaFileObject) a).equals(path((JavaFileObject) b)) : super.isSameFile(a, b); }
        @Override public boolean contains(Location l, FileObject f) throws IOException { return f instanceof Source ? l == StandardLocation.SOURCE_PATH && home(((Source) f).path) != null : super.contains(l, f); }
        @Override public JavaFileObject getJavaFileForOutput(Location l, String n, JavaFileObject.Kind k, FileObject s) { throw new UnsupportedOperationException(); }
        @Override public void close() { /* shared by every request */ }
    }

    /* ---------- the JDK's own explanations, from the source that comes with most JDKs ---------- */
    static class Docs {
        static final Map<String, Map<String, String>> SEEN = new HashMap<>();
        static String key(Element e) { return e instanceof TypeElement ? "" : e.getSimpleName() + (e instanceof ExecutableElement ? ((ExecutableElement) e).getParameters().stream().map(p -> bare(p.asType().toString())).collect(Collectors.joining(",", "(", ")")) : ""); }
        static String bare(String t) { return t.replaceAll("@[\\w.]+ ?", "").replaceAll("<.*>", "").replace("...", "[]").replaceAll("\\b(?:\\w+\\.)+", "").trim(); }
        static String find(String module, String owner, String key) {
            if (owner == null || module == null || module.isEmpty()) return "";
            Map<String, String> all = SEEN.computeIfAbsent(owner, o -> read(module, o)); String d = all.get(key);
            if (d == null && key.contains("(")) { String start = key.substring(0, key.indexOf('(') + 1); long n = key.chars().filter(c -> c == ',').count();       // a type parameter may be spelt differently
                d = all.entrySet().stream().filter(e -> e.getKey().startsWith(start) && e.getKey().chars().filter(c -> c == ',').count() == n).map(Map.Entry::getValue).findFirst().orElse(null); }
            return d == null ? "" : d;
        }
        static Map<String, String> read(String module, String owner) {
            Map<String, String> out = new HashMap<>(); Path zip = Paths.get(System.getProperty("tinker.src", System.getProperty("java.home") + "/lib/src.zip"));
            Matcher top = Pattern.compile("(?:[a-z_]\\w*\\.)*[A-Z]\\w*").matcher(owner); if (!java.nio.file.Files.isRegularFile(zip) || !top.lookingAt()) return out;
            try (ZipFile z = new ZipFile(zip.toFile())) {
                ZipEntry e = z.getEntry(module + "/" + top.group().replace('.', '/') + ".java"); if (e == null) return out;
                String src = new String(z.getInputStream(e).readAllBytes(), StandardCharsets.UTF_8);
                JavacTask t = (JavacTask) COMPILER.getTask(new PrintWriter(Writer.nullWriter()), DISK, d -> {}, List.of("-proc:none"), null, List.of(new SimpleJavaFileObject(URI.create("string:///X.java"), JavaFileObject.Kind.SOURCE) { @Override public CharSequence getCharContent(boolean x) { return src; } }));
                DocTrees docs = DocTrees.instance(t); String inner = owner.substring(top.end());
                for (CompilationUnitTree u : t.parse()) new TreePathScanner<Void, String>() {
                    void put(String at, String key) { if (at.equals(inner)) { String d = docs.getDocComment(getCurrentPath()); if (d != null) out.putIfAbsent(key, d); } }
                    @Override public Void visitClass(ClassTree c, String at) { String me = at == null ? "" : at + "." + c.getSimpleName(); put(me, ""); return super.visitClass(c, me); }
                    @Override public Void visitMethod(MethodTree m, String at) { put(at, m.getName() + m.getParameters().stream().map(p -> bare(p.getType().toString())).collect(Collectors.joining(",", "(", ")"))); return null; }
                    @Override public Void visitVariable(VariableTree v, String at) { put(at, v.getName().toString()); return null; }
                }.scan(u, null);
            } catch (IOException | RuntimeException e) { /* no explanation then */ }
            return out;
        }
        static String shorten(String d) {
            if (d == null) return "";
            d = d.split("(?m)^\\s*@\\w")[0].replaceAll("(?s)<(h\\d|pre|table|blockquote)[^>]*>.*?</\\1>", " ").replaceAll("\\{@(?:code|literal|value|index)\\s+([^{}]*)}", "$1").replaceAll("\\{@link(?:plain)?\\s+\\S+\\s+([^{}]+)}", "$1").replaceAll("\\{@link(?:plain)?\\s+([^{}]*)}", "$1")
                .replaceAll("\\{@\\w+[^{}]*}", "").split("(?i)<p>")[0].replaceAll("<[^>]+>", "").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ").replace("&quot;", "\"").replace("&amp;", "&").replaceAll(" ?\\(?&\\w+;\\)?", "").replaceAll("(?<![\\w#])#(?=\\w)", "").replaceAll("\\s+", " ").trim();
            Matcher m = Pattern.compile("(?<=[.!?]) (?=[A-Z])").matcher(d); int end = d.length();
            while (m.find()) { if (m.start() > 60) { end = m.start(); break; } }
            d = d.substring(0, end); return d.length() > 320 ? d.substring(0, 317).trim() + "\u2026" : d;
        }
    }

    /* ---------- plainer words for the errors beginners meet most ---------- */
    static class Words {
        static String g(Matcher m, int i) { return m.group(i).trim(); }
        static String type(String t) { return t.replaceAll("\\b(?:[a-z_]\\w*\\.)+(?=[A-Z])", ""); }
        static String an(String t) { t = type(t); if (t.matches("<null(type)?>")) return "null"; return (t.matches("(?i)[aeio].*") ? "an " : "a ") + t; }
        static Matcher in(String s, String re) { Matcher m = Pattern.compile(re).matcher(s); return m.find() ? m : null; }
        static String plain(String code, String raw, String marked, boolean importing) {
            String c = code.replaceFirst("^compiler\\.(err|warn|misc)\\.", ""), one = raw.replaceAll("\\s*\\n\\s*", " ").trim(); Matcher m;
            if (c.startsWith("expected")) {
                if ((m = in(raw, "^'(.)' expected")) != null) return "A \"" + g(m, 1) + "\" is missing here.";
                if (raw.startsWith("<identifier> expected") && marked.equals(".")) return "Something is missing after the dot.";
                if (raw.startsWith("<identifier> expected")) return "A name is missing here. If this is a line of code, it needs to be inside a method.";
                return "Something is missing here: " + one.replaceAll("'(\\S+)'", "\"$1\"") + ".";
            }
            if (c.equals("premature.eof")) return "The file ends too soon. A \"}\" is probably missing.";
            if (c.equals("variable.not.allowed")) return "A variable can't be declared here on its own. Put { } around it.";
            if (c.equals("not.stmt")) return "This isn't a complete instruction. Did you mean to store it or call a method?";
            if (c.startsWith("illegal.start.of") && marked.matches("public|private|protected|static")) return "\"" + marked + "\" can't be used inside a method. Close the method above with a \"}\" first.";
            if (c.startsWith("illegal.start.of")) return "Java didn't expect this here. Check the line for something missing or extra, such as a bracket.";
            if (c.equals("class.method.or.field.expected") || c.startsWith("statement.not.expected")) return "This code is outside a class or method. There may be one \"}\" too many above.";
            if (c.equals("unclosed.str.lit")) return "This text never ends. Add a \" to close it.";
            if (c.equals("unclosed.char.lit")) return "A single character goes in '\u2026'. For longer text use \"\u2026\".";
            if (c.equals("unclosed.comment")) return "This comment never ends. Add */ to close it.";
            if (c.equals("else.without.if")) return "This else has no if. Check the { } just above it.";
            if (c.equals("orphaned")) return "This case or default isn't inside a switch.";
            if (c.equals("invalid.meth.decl.ret.type.req")) return "This method needs a return type, such as void, before its name.";
            if (c.equals("int.number.too.large")) return "This number is too big for an int. Add an L to the end to make it a long.";
            if (c.startsWith("cant.resolve")) {
                Matcher s = in(raw, "symbol:\\s+(\\w+) ([^\\n]+)"), l = in(raw, "location:\\s+([^\\n]+)");
                if (s == null) return "Java can't find this name. Check the spelling.";
                String kind = g(s, 1), name = g(s, 2), where = ""; Matcher v;
                if (l != null) { v = in(g(l, 1), "of type (.+)$"); if (v == null) v = in(g(l, 1), "^(?:class|interface|enum) (.+)$"); if (v != null) where = type(g(v, 1)); }
                if (kind.equals("class")) return "Java doesn't know a class called \"" + name + "\". Check the spelling" + (COMMON.containsKey(name) ? ", or import it." : ".");
                if (kind.equals("variable")) return l != null && g(l, 1).startsWith("variable") ? "\"" + name + "\" doesn't exist in " + where + ". Check the spelling." : "Nothing called \"" + name + "\" exists here. Check the spelling, or declare it first.";
                if (kind.equals("method") || kind.equals("constructor")) { return (where.isEmpty() ? "There is no" : where + " has no") + " method called \"" + name.replaceAll("\\(.*", "") + "\". Check the spelling."; }
                return "Java can't find \"" + name + "\". Check the spelling.";
            }
            if (c.startsWith("doesnt.exist") && !importing) return marked.equals(".") ? "Java can't follow this line. Something may be missing after the dot." : "Java can't find \"" + one.replaceAll("package (\\S+) .*", "$1") + "\". Check the spelling.";
            if (c.startsWith("doesnt.exist")) return "There is no package called \"" + one.replaceAll("package (\\S+) .*", "$1") + "\". Check the import.";
            if (c.startsWith("prob.found.req") || c.startsWith("cant.apply")) {
                if (c.startsWith("prob") || !raw.contains("reason:")) {
                    if ((m = in(raw, "lossy conversion from (\\S+) to (\\S+)")) != null) return "This is " + an(g(m, 1)) + ", which may not fit in " + an(g(m, 2)) + ". Write (" + g(m, 2) + ") in front if you want to cut it down.";
                    if ((m = in(one, "incompatible types: (.+?) cannot be converted to (.+)$")) != null) return g(m, 1).equals("<null>") ? an(g(m, 2)).replaceFirst("^a", "A") + " can't be null." : "This is " + an(g(m, 1)) + ", but " + an(g(m, 2)) + " is needed here.";
                    if (raw.contains("missing return value")) return "This return needs a value after it.";
                    if (raw.contains("unexpected return value")) return "This method is void, so it can't return a value.";
                }
                if ((m = in(one, "^(method|constructor) (\\S+) in (?:class|interface|enum|record) (\\S+?) cannot be applied to given types;.*required: (.+?) found: +(.+?) reason:")) != null) {
                    String need = type(g(m, 4)).replace(",", ", "), got = type(g(m, 5)).replace(",", ", ");
                    return (g(m, 1).equals("method") ? "\"" + g(m, 2) + "\"" : "Making " + an(g(m, 3))) + (need.startsWith("no arg") ? " takes nothing in its brackets" : " needs (" + need + ")") + ", but it was given " + (got.startsWith("no arg") ? "nothing" : "(" + got + ")") + ".";
                }
                if ((m = in(one, "no suitable (method|constructor) found for ([^(]+)\\((.*?)\\)")) != null) return "\"" + g(m, 2) + "\" can't be used with " + (g(m, 3).equals("no arguments") ? "nothing in its brackets." : "(" + type(g(m, 3)).replace(",", ", ") + ").");
            }
            if (c.startsWith("type.found.req") && (m = in(one, "required: reference found: +(\\w+)")) != null) return "Lists and other collections can't hold a plain " + g(m, 1) + ". Use " + (g(m, 1).equals("int") ? "Integer" : g(m, 1).equals("char") ? "Character" : Character.toUpperCase(g(m, 1).charAt(0)) + g(m, 1).substring(1)) + " instead.";
            if (c.startsWith("unexpected.type")) return "Only a variable can go here, not a value.";
            if (c.equals("missing.ret.stmt")) return "This method must always return a value, but it can reach the end without one.";
            if (c.startsWith("var.might.not.have.been.init")) return "\"" + one.replaceAll("variable (\\S+) .*", "$1") + "\" might not have a value yet. Give it one when you declare it.";
            if (c.startsWith("var.might.already")) return "\"" + one.replaceAll("variable (\\S+) .*", "$1") + "\" is final and may already have a value.";
            if (c.equals("unreachable.stmt")) return "This line can never run, because the code above always leaves first.";
            if (c.startsWith("already.defined") && (m = in(one, "^(\\w+) (\\S+) is already defined")) != null) return "There is already a " + g(m, 1) + " called \"" + type(g(m, 2)) + "\" here. Pick another name, or leave out the type to change the first one.".replace(g(m, 1).equals("variable") ? "\0" : ", or leave out the type to change the first one", "");
            if (c.startsWith("unreported.exception") && (m = in(one, "exception (\\S+?);? ")) != null) { String x = type(g(m, 1)); return "This can fail with " + an(x) + ". Put it in try { } catch (" + x + " e) { }, or add \"throws " + x + "\" to the method."; }
            if (c.startsWith("non-static") && (m = in(one, "non-static (\\w+) (.+?) cannot")) != null) return "\"" + g(m, 2) + "\" belongs to an object, so a static method can't use it directly. Make an object first, or make it static.";
            if (c.startsWith("class.public.should") && (m = in(one, "(\\w+) (\\S+) is public, should be declared in a file named (\\S+)")) != null) return "A public " + g(m, 1) + " called " + g(m, 2) + " must be in a file called " + g(m, 3) + ".";
            if (c.startsWith("does.not.override.abstract") && (m = in(one, "^(.+?) is not abstract and does not override abstract method (.+?) in (.+)$")) != null) return type(g(m, 1)) + " still needs the method " + type(g(m, 2)) + ", which " + type(g(m, 3)) + " asks for.";
            if (c.startsWith("method.does.not.override")) return "This doesn't replace a method from a parent class. Check its name and what goes in the brackets.";
            if (c.startsWith("operator.cant.be.applied") && (m = in(one, "bad operand types? .*?'?(\\S+?)'? ?first type: (.+?) second type: (.+)$|bad operand types for binary operator '(.+?)' first type: (.+?) second type: (.+)$")) != null) return "You can't use \"" + (m.group(4) != null ? g(m, 4) : g(m, 1)) + "\" with " + an(m.group(5) != null ? g(m, 5) : g(m, 2)) + " and " + an(m.group(6) != null ? g(m, 6) : g(m, 3)) + ".";
            if (c.startsWith("incomparable.types") && (m = in(one, "types: (.+?) (?:and|cannot be converted to) (.+)$")) != null) return "You can't compare " + an(g(m, 1)) + " with " + an(g(m, 2)) + ".";
            if (c.startsWith("cant.assign") && (m = in(one, "(?:final|static final) variable (\\S+)")) != null) return "\"" + g(m, 1) + "\" is final, so its value can't change.";
            if (c.equals("cant.deref")) return "This is " + an(one.replaceAll(" cannot be.*", "")) + ", which has no methods or fields to use with a dot.";
            if (c.equals("report.access") && (m = in(one, "^(.+?) has (\\w+) access in (.+)$")) != null) return "\"" + type(g(m, 1)) + "\" is " + g(m, 2) + " in " + type(g(m, 3)) + ", so it can't be used here.";
            if (c.equals("array.req.but.found")) return "Only arrays can use [ ]. This is " + an(one.replaceAll(".*but (.+) found", "$1")) + ".";
            if (c.equals("illegal.char")) return "This character isn't allowed here. It may have been pasted from somewhere else: type it again.";
            if (c.equals("empty.if")) return "The ; ends this if straight away, so it does nothing. Remove the ;";
            if (c.equals("div.zero")) return "This divides by zero, which stops the program.";
            one = one.replaceAll("^\\[\\w+] ", ""); return type(Character.toUpperCase(one.charAt(0)) + one.substring(1)) + (one.matches(".*[.!?]$") ? "" : ".");
        }
    }

    /* ---------- just enough JSON ---------- */
    static class Json {
        final String s; int i = 0;
        Json(String s) { this.s = s; }
        void gap() { while (i < s.length() && s.charAt(i) <= ' ') i++; }
        Object value() {
            gap(); char c = s.charAt(i);
            if (c == '{') { Map<String, Object> m = new LinkedHashMap<>(); i++; gap(); if (s.charAt(i) == '}') { i++; return m; } while (true) { gap(); String k = string(); gap(); i++; m.put(k, value()); gap(); if (s.charAt(i++) == '}') return m; } }
            if (c == '[') { List<Object> l = new ArrayList<>(); i++; gap(); if (s.charAt(i) == ']') { i++; return l; } while (true) { l.add(value()); gap(); if (s.charAt(i++) == ']') return l; } }
            if (c == '"') return string();
            if (s.startsWith("true", i)) { i += 4; return true; } if (s.startsWith("false", i)) { i += 5; return false; } if (s.startsWith("null", i)) { i += 4; return null; }
            int a = i; while (i < s.length() && "+-.eE0123456789".indexOf(s.charAt(i)) >= 0) i++; return Double.valueOf(s.substring(a, i));
        }
        String string() {
            StringBuilder b = new StringBuilder(); i++;
            for (char c; (c = s.charAt(i++)) != '"'; ) {
                if (c != '\\') { b.append(c); continue; }
                c = s.charAt(i++); int k = "nrtbf".indexOf(c);
                if (c == 'u') { b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; } else b.append(k >= 0 ? "\n\r\t\b\f".charAt(k) : c);
            }
            return b.toString();
        }
        static String write(Object o) { StringBuilder b = new StringBuilder(); write(o, b); return b.toString(); }
        static void write(Object o, StringBuilder b) {
            if (o instanceof Map) { b.append('{'); boolean more = false; for (Map.Entry<?, ?> e : ((Map<?, ?>) o).entrySet()) { if (more) b.append(','); more = true; write(e.getKey(), b); b.append(':'); write(e.getValue(), b); } b.append('}'); }
            else if (o instanceof Collection) { b.append('['); boolean more = false; for (Object x : (Collection<?>) o) { if (more) b.append(','); more = true; write(x, b); } b.append(']'); }
            else if (o == null || o instanceof Boolean || o instanceof Number) b.append(o);
            else { b.append('"'); for (char c : o.toString().toCharArray()) if (c == '"' || c == '\\') b.append('\\').append(c); else if (c < ' ' || c > 126) b.append(String.format("\\u%04x", (int) c)); else b.append(c); b.append('"'); }
        }
    }
}
