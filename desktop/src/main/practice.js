// Practice problems: runs a problem's tests against the person's file, in their own Python or Java. The problems are in ../problems.js.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { className, codeFor, problemAt, same, starter, fileOf, PROBLEMS } from '../problems.js';

const KIT = `  static void tell(String s) { OUT.print("\\n" + TOKEN + s + "\\n"); OUT.flush(); }
  static String q(Object o) { String s = String.valueOf(o); StringBuilder b = new StringBuilder("\\""); for (int i = 0; i < s.length() && i < 400; i++) { char c = s.charAt(i); if (c == '"' || c == '\\\\') b.append('\\\\').append(c); else if (c < 32 || c > 126) b.append(String.format("\\\\u%04x", (int) c)); else b.append(c); } return b.append('"').toString(); }
  static String json(Object v) {
    if (v == null || v instanceof Boolean || v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof Byte) return String.valueOf(v);
    if (v instanceof Number) { double d = ((Number) v).doubleValue(); if (Double.isNaN(d) || Double.isInfinite(d)) throw new IllegalArgumentException(); return String.valueOf(d); }
    if (v instanceof String || v instanceof Character) return q(v); StringBuilder b = new StringBuilder();
    if (v.getClass().isArray()) { for (int i = 0; i < java.lang.reflect.Array.getLength(v); i++) b.append(i > 0 ? "," : "").append(json(java.lang.reflect.Array.get(v, i))); return "[" + b + "]"; }
    if (v instanceof java.util.List) { for (Object o : (java.util.List<?>) v) b.append(b.length() > 0 ? "," : "").append(json(o)); return "[" + b + "]"; }
    if (v instanceof java.util.Map) { for (java.util.Map.Entry<?, ?> e : ((java.util.Map<?, ?>) v).entrySet()) b.append(b.length() > 0 ? "," : "").append(q(e.getKey())).append(":").append(json(e.getValue())); return "{" + b + "}"; }
    throw new IllegalArgumentException();
  }
  static class Said extends java.io.OutputStream { java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); public void write(int c) { if (b.size() < 2000) b.write(c); } public String toString() { String s = b.toString(); return s.length() > 400 ? s.substring(0, 400) : s; } }
  interface Test { Object run() throws Throwable; }
  static void test(int i, Test t) {
    Said said = new Said(); java.io.PrintStream p = new java.io.PrintStream(said, true); System.setOut(p); System.setErr(p); String end;
    try { Object v = t.run(); try { end = ",\\"value\\":" + json(v); } catch (IllegalArgumentException e) { end = ",\\"other\\":" + q(v) + ",\\"type\\":" + q(v.getClass().getSimpleName()); } }
    catch (Throwable e) { int line = 0; for (StackTraceElement f : e.getStackTrace()) if (FILE.equals(f.getFileName())) { line = f.getLineNumber(); break; } end = ",\\"error\\":" + q(e.getClass().getSimpleName()) + ",\\"text\\":" + q(e.getMessage() == null ? "" : e.getMessage()) + ",\\"line\\":" + (line > 0 ? line : "null"); }
    p.flush(); tell("{\\"i\\":" + i + ",\\"said\\":" + q(said) + end + "}");
  }
`;
export default m => {
  let now = null; const stop = () => { const r = now; now = null; if (r) { r.stopped = true; try { process.kill(-r.child.pid, 'SIGKILL'); } catch { r.child?.kill('SIGKILL'); } } };
  const env = async () => { const e = { ...process.env, PATH: await m.tools.userPath(), LANG: process.env.LANG || 'en_GB.UTF-8', MPLBACKEND: 'Agg', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' }; for (const k of ['CLASSPATH', 'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'TINKER_DATA', 'TINKER_CHARTS', 'TINKER_VARS']) delete e[k]; return e; };
  // Runs a program to the end, or for `most` milliseconds.
  async function go(run, cmd, args, { cwd, input = '', most }) {
    const e = await env(); if (run.stopped) return {};
    return new Promise((ok, no) => {
      const c = run.child = spawn(cmd, args, { cwd, env: e, detached: true, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', err = '', late = false, over = false; const kill = () => { try { process.kill(-c.pid, 'SIGKILL'); } catch {} }, t = setTimeout(() => { late = true; kill(); }, most), end = () => { if (over) return; over = true; clearTimeout(t); ok({ out, err, late, code: c.exitCode }); };
      c.stdout.setEncoding('utf8').on('data', d => { if (out.length < 2e6) out += d; }); c.stderr.setEncoding('utf8').on('data', d => { if (err.length < 2e5) err += d; }); c.stdin.on('error', () => {}); c.on('error', e => { clearTimeout(t); no(e); }); c.on('close', end); c.on('exit', () => setTimeout(end, 300)); c.stdin.end(input);
    });
  }
  const read = (out, token) => out.split('\n').filter(l => l.startsWith(token)).map(l => { try { return JSON.parse(l.slice(token.length)); } catch { return null; } }).filter(Boolean);
  async function python(run, file, tests) {
    const exe = await m.tools.python(); if (!exe) throw new Error('Python isn’t installed on this Mac. Get it free from python.org, then try again.');
    const token = run.token, r = await go(run, exe, [path.join(m.dir, 'python/practice.py')], { cwd: path.dirname(file), input: JSON.stringify({ path: file, token, tests }), most: 8000 }), lines = read(r.out || '', token), bad = lines.find(l => l.load); if (bad) return { broken: bad };
    if (!lines.some(l => l.ready)) return r.late ? { broken: { stuck: true } } : { broken: { error: 'Python', text: (r.err || '').trim().split('\n').pop() || 'It stopped early.', line: null } }; return { lines: lines.filter(l => 'i' in l), late: r.late };
  }
  async function java(run, file, p, tests) {
    const home = await m.tools.jdk(); if (!home) throw new Error('Java isn’t installed on this Mac. Get it free from adoptium.net, then try again.');
    await fsp.mkdir(m.tempDir(), { recursive: true }); const dir = await fsp.mkdtemp(path.join(m.tempDir(), 'practice-')), me = 'TinkerPracticeTests', quick = ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1'];
    try {
      const src = path.join(dir, me + '.java');
      await fsp.writeFile(src, `public class ${me} {\n  static final java.io.PrintStream OUT = System.out; static final String TOKEN = "${run.token}", FILE = "${path.basename(file)}";\n${KIT}  public static void main(String[] args) {\n    tell("{\\"ready\\":true}"); System.setIn(new java.io.ByteArrayInputStream(new byte[0]));\n${tests.map((t, i) => `    test(${i}, () -> { ${t.before.join(' ')} return ${t.call}; });`).join('\n')}\n    System.exit(0);\n  }\n}\n`);
      const c = await go(run, home + '/bin/javac', ['-J-XX:TieredStopAtLevel=1', '-encoding', 'UTF-8', '-nowarn', '-proc:none', '-Xmaxerrs', '20', '-d', dir, '-sourcepath', path.dirname(file), file, src], { cwd: dir, most: 30000 }); if (run.stopped) return {};
      if (c.code !== 0) {
        const all = [...c.err.matchAll(/^(.+?\.java):(\d+): error: (.*)$/gm)].map(x => ({ file: x[1], line: +x[2], text: x[3] })), own = all.find(x => path.basename(x.file) !== me + '.java'); if (own) return { broken: { error: 'Java', text: own.text, line: path.basename(own.file) === path.basename(file) ? own.line : null } };
        return { broken: all.length ? { shape: true } : { error: 'Java', text: c.late ? 'Compiling took too long.' : c.err.trim().split('\n')[0] || 'It didn’t compile.', line: null } };
      }
      const r = await go(run, home + '/bin/java', [...quick, '-cp', dir, me], { cwd: path.dirname(file), most: 9000 }), lines = read(r.out || '', run.token); return { lines: lines.filter(l => 'i' in l), late: r.late };
    } finally { await fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }
  return {
    menu: { Go: [['Practice Problems', undefined, 'practice']] }, folder: stop, quit: stop,
    api: {
      // Makes the file for a problem, or finds the one that is already there.
      async practiceStart(id, lang) {
        const p = PROBLEMS.find(p => p.id === id); if (!p || !['py', 'java'].includes(lang)) throw new Error('Not allowed.'); const rel = fileOf(p, lang), full = m.inside(rel); await fsp.mkdir(path.dirname(full), { recursive: true });
        const fresh = await fsp.writeFile(full, starter(p, lang), { flag: 'wx' }).then(() => true, e => { if (e.code === 'EEXIST') return false; throw e; }); return { path: rel, fresh };
      },
      async practiceCheck(rel) {
        const at = problemAt(rel); if (!at) throw new Error('This file isn’t for a practice problem.'); const { problem: p, lang } = at, file = m.inside(rel), text = await fsp.readFile(file, 'utf8').catch(() => { throw new Error('That file is no longer there.'); }); stop();
        const run = now = { token: randomBytes(9).toString('hex'), stopped: false, child: null }, tests = p.cases.map(c => codeFor(p, c, lang));
        try {
          const r = lang === 'java' ? await java(run, file, p, tests) : await python(run, file, tests); if (run.stopped) return { stopped: true }; if (r.broken) return { broken: r.broken };
          const by = new Map(r.lines.map(l => [l.i, l])), stuck = r.lines.length < p.cases.length ? p.cases.findIndex((_, i) => !by.has(i)) : -1;
          const results = p.cases.map((c, i) => { const l = by.get(i); if (!l) return { ok: false, [i === stuck ? r.late ? 'stuck' : 'quit' : 'none']: true }; return { ok: 'value' in l && same(l.value, c.want), ...l }; }), code = text.replace(lang === 'java' ? /\/\*[\s\S]*?\*\/|\/\/.*/g : /#.*/g, '');
          return { results, banned: !!p.ban && results.every(x => x.ok) && new RegExp(p.ban).test(code) };
        } finally { if (now === run) now = null; }
      },
      practiceStop: stop,
    },
  };
};
