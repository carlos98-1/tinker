// Finds and runs JUnit, unittest and pytest tests with the person's own Java and Python. The page gets what happened as `tests` events.
// Each run is a child process with its own group, so Stop can end it and everything it started.
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { findTests, langOf, runnable } from '../testfind.js';
import { librariesFor, packageOf, resourcesFor, sourcesFor, topOf } from './javaproject.js';

const NOJAVA = 'Java isn’t installed on this Mac. Get it free from adoptium.net, then run the tests again.', NOPYTHON = 'Python isn’t installed on this Mac. Get it free from python.org, then run the tests again.';
const OLDJAVA = 'This copy of Java can’t be used for tests. Get a newer one free from adoptium.net, then run them again.';
const MOST = 2e5, dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';

export default m => {
  let now = null, building = null, cache = new Map();

  /* ---------- finding them ---------- */
  async function scan() {
    const root = m.root, all = await m.walk(), next = new Map();
    const env = all.filter(p => p.endsWith('pyvenv.cfg')).map(dirOf).filter(Boolean);      // a set of libraries, whatever it is called
    for (const p of all) {
      if (!langOf(p) || /(^|\/)site-packages\//.test(p) || env.some(d => p.startsWith(d + '/'))) continue;
      try {
        const file = m.inside(p), st = await fsp.stat(file), key = st.mtimeMs + ':' + st.size, was = cache.get(p); if (st.size > 4e5) continue;
        if (was?.key === key) { next.set(p, was); continue; }
        const text = await fsp.readFile(file, 'utf8'); next.set(p, { key, found: findTests(p, text), pkg: langOf(p) === 'java' ? packageOf(text) : '' });
      } catch { /* gone again */ }
    }
    if (m.root !== root) throw new Error('The folder was closed.');
    cache = next; return runnable(new Map([...next].map(([p, f]) => [p, f.found])));
  }
  // What to run, as path -> class -> names. No targets means everything.
  function choose(files, targets) {
    const out = new Map();
    for (const f of files) for (const g of f.groups) for (const t of g.tests) {
      if (targets && !targets.some(w => w.path === f.path && (typeof w.cls !== 'string' || w.cls === g.cls || !w.name && g.cls.startsWith(w.cls + '.')) && (!w.name || w.name === t.name))) continue;
      if (!out.has(f.path)) out.set(f.path, { ...f, wanted: {} });
      (out.get(f.path).wanted[g.cls] ??= []).push(t.name);
    }
    return [...out.values()];
  }

  /* ---------- a child process that talks back ---------- */
  const env = async () => { const e = { ...process.env, PATH: await m.tools.userPath(), LANG: process.env.LANG || 'en_GB.UTF-8', MPLBACKEND: 'Agg' }; for (const k of ['CLASSPATH', 'JAVA_TOOL_OPTIONS', '_JAVA_OPTIONS', 'JDK_JAVA_OPTIONS', 'TINKER_DATA']) delete e[k]; return e; };
  async function child(run, cmd, args, spec, heard) {
    const token = randomBytes(12).toString('hex'), file = path.join(run.dir, `spec-${++run.specs}.json`), e = await env();
    await fsp.writeFile(file, JSON.stringify({ ...spec, token, root: run.root })); if (run.stopped) return true;
    return new Promise(ok => {
      const c = run.child = spawn(cmd, [...args, file], { cwd: run.root, env: e, detached: true, stdio: ['pipe', 'pipe', 'pipe'] }); let rest = '', done = false, stray = 0;
      const print = text => { if (!text || stray > MOST) return; stray += text.length; heard({ e: 'print', text: text.slice(0, MOST) }); };
      c.stdin.on('error', () => {});
      c.stdout.setEncoding('utf8').on('data', d => {
        rest += d;
        for (;;) {      // events look like "\n<token>{…}\n". Anything around them was written by the tests themselves.
          const at = rest.indexOf('\n' + token);
          if (at < 0) { const keep = token.length + 1; if (rest.length > keep) { print(rest.slice(0, -keep)); rest = rest.slice(-keep); } return; }
          if (at) { print(rest.slice(0, at)); rest = rest.slice(at); }
          const end = rest.indexOf('\n', 1); if (end < 0) return;
          let ev = null; try { ev = JSON.parse(rest.slice(1 + token.length, end)); } catch {} rest = rest.slice(end + 1);
          if (ev?.e === 'done') done = true; else if (ev && !run.stopped) heard(ev);
        }
      });
      c.stderr.setEncoding('utf8').on('data', print);
      const over = () => { if (!c.over) { c.over = true; killGroup(c); print(rest.trim() && !rest.startsWith('\n' + token) ? rest : ''); if (run.child === c) run.child = null; ok(done); } };
      // Something the tests started may hold the output open, so the end of the process itself is what counts.
      c.on('error', over); c.on('close', over); c.on('exit', () => setTimeout(over, 300));
    });
  }
  const killGroup = c => { if (c.pid) try { process.kill(-c.pid, 'SIGKILL'); } catch {} };
  function stop() { const r = now; if (!r) return; r.stopped = true; if (r.child) killGroup(r.child); }

  // Compiled once for each version of Java, so later runs are quick.
  async function helper(home) {
    const src = ['Tests.java', 'Check.java'].map(f => path.join(m.dir, 'java', f)), jar = path.join(m.dir, 'java', 'junit.jar'), hash = createHash('sha1');
    for (const f of src) hash.update(await fsp.readFile(f));
    const key = hash.update(home).update(await fsp.readFile(home + '/release').catch(() => '')).digest('hex').slice(0, 12), all = m.app.getPath('userData'), dir = path.join(all, 'tests-' + key);
    if (fs.existsSync(dir)) return dir;
    for (const f of await fsp.readdir(all)) if (/^tests-[0-9a-f]{12}/.test(f)) await fsp.rm(path.join(all, f), { recursive: true, force: true });
    // In a package of their own, as the student may well have a class called Tests or Check.
    const tmp = `${dir}.new-${process.pid}`, code = tmp + '/src'; await fsp.mkdir(code, { recursive: true }); const e = await env();
    for (const f of src) await fsp.writeFile(path.join(code, path.basename(f)), 'package tinker.helper; ' + await fsp.readFile(f, 'utf8'));
    await new Promise((ok, no) => execFile(home + '/bin/javac', ['-encoding', 'UTF-8', '-nowarn', '-proc:none', '-cp', jar, '-d', tmp, ...src.map(f => path.join(code, path.basename(f)))], { timeout: 60000, env: e }, (x, _o, err) => { if (!x) return ok(); console.error(err || x.message); no(new Error(OLDJAVA)); }));
    await fsp.rename(tmp, dir).catch(async e => { if (!fs.existsSync(dir)) throw e; await fsp.rm(tmp, { recursive: true, force: true }); }); return dir;      // another copy of Tinker may have got there first
  }

  /* ---------- running ---------- */
  // Runs a set of tests to the end. If one of them ends the whole program (System.exit, say), the ones after it get a new start.
  async function through(run, files, once, lang) {
    const left = new Map(files.map(f => [f.path, Object.fromEntries(Object.entries(f.wanted).map(([c, n]) => [c, new Set(n)]))])), why = new Map(); let at = null, last = null, trouble = false;
    const heard = ev => {
      if (ev.e === 'start') at = last = ev;
      else if (ev.e === 'end' && ev.name) { left.get(ev.path)?.[ev.cls]?.delete(ev.name); if (!ev.part || !at?.part) at = null; }
      else if (ev.e === 'end') { for (const c in left.get(ev.path) || {}) if (!ev.cls || c === ev.cls || c.startsWith(ev.cls + '.')) why.set(ev.path + '\n' + c, ev); run.tell({ ...ev, e: 'class' }); return; }
      else if (ev.e === 'trouble') trouble = true;
      else if (ev.e === 'broken') { left.delete(ev.path); at = null; }
      run.tell(ev);
    };
    for (let tries = 0; tries < 20 && !run.stopped; tries++) {
      last = at = null; const wanted = Object.fromEntries([...left].map(([p, cs]) => [p, Object.fromEntries(Object.entries(cs).filter(([c, n]) => n.size && !why.has(p + '\n' + c)).map(([c, n]) => [c, [...n]]))]).filter(([, cs]) => Object.keys(cs).length));
      if (!Object.keys(wanted).length) break;
      const good = await once(wanted, heard); if (good || run.stopped) break;
      const cut = at || last; if (!cut) { run.tell({ e: 'trouble', fail: { type: 'exit', lang } }); break; }
      left.get(cut.path)?.[cut.cls]?.delete(cut.name); run.tell({ e: 'end', path: cut.path, cls: cut.cls, name: cut.name, state: 'failed', fail: { type: 'exit', lang, frames: [] } });
    }
    if (!run.stopped) for (const [p, cs] of left) for (const [c, names] of Object.entries(cs)) for (const name of names) {
      const w = why.get(p + '\n' + c); run.tell({ e: 'end', path: p, cls: c, name, state: w?.state === 'skipped' ? 'skipped' : 'none', why: w?.state === 'skipped' ? w.why : w ? 'It didn’t run, because the setup before it went wrong.' : trouble ? 'It didn’t run.' : lang === 'java' ? 'JUnit didn’t run this. A test method can’t be private or static, and it must be void.' : 'Python didn’t find this test when it ran the file.' });
    }
  }
  async function java(run, files) {
    const home = await m.tools.jdk(); if (!home) return run.tell({ e: 'cannot', paths: files.map(f => f.path), message: NOJAVA });
    let dir; try { dir = await (building ||= helper(home).finally(() => { building = null; })); } catch (e) { return run.tell({ e: 'cannot', paths: files.map(f => f.path), message: e.message }); }
    const jar = path.join(m.dir, 'java', 'junit.jar'), quick = ['-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1'], sets = new Map();
    // Files that share a source folder run together. Last week's project may well use the same class names, so it runs on its own.
    for (const f of files) { const top = topOf(run.root, f.path, f.pkg); if (!sets.has(top)) sets.set(top, { top, files: [], out: path.join(run.dir, 'classes' + sets.size) }); sets.get(top).files.push(f); }
    for (const s of sets.values()) {
      s.sources = sourcesFor(run.root, s.top); const libs = librariesFor(run.root, s.top).filter(j => !/^(junit|opentest4j|apiguardian|hamcrest-core-1)/.test(path.basename(j)));      // Tinker's own JUnit takes the place of these
      s.jars = [...libs.filter(j => /hamcrest/.test(path.basename(j))), jar, ...libs.filter(j => !/hamcrest/.test(path.basename(j)))];
    }
    run.tell({ e: 'stage', text: 'Compiling…' });
    const broken = new Set(), ok = await child(run, home + '/bin/java', [...quick, '-cp', [dir, jar].join(':'), 'tinker.helper.Tests'], { compile: [...sets.values()].map(s => ({ units: s.files.map(f => path.join(run.root, f.path)), sources: s.sources, jars: s.jars, out: s.out })) }, ev => { if (ev.e === 'broken') broken.add(ev.path); if (ev.e !== 'print') run.tell(ev); });
    if (run.stopped) return; if (!ok) return run.tell({ e: 'cannot', paths: files.map(f => f.path), message: OLDJAVA });
    for (const s of sets.values()) {
      const good = s.files.filter(f => !broken.has(f.path)), full = (f, c) => (f.pkg ? f.pkg + '.' : '') + c.replaceAll('.', '$'), names = new Map(good.flatMap(f => f.groups.map(g => [full(f, g.cls), { path: f.path, cls: g.cls }]))); if (!good.length || run.stopped) continue;
      const by = Object.fromEntries(good.map(f => [f.path, f])), cp = [s.out, dir, ...s.jars, ...resourcesFor(run.root, s.top), ...s.sources].join(':');
      await through(run, good, (wanted, heard) => child(run, home + '/bin/java', [...quick, '-ea', '-Dapple.awt.UIElement=true', '-cp', cp, 'tinker.helper.Tests'], { sources: s.sources, wanted: Object.fromEntries(Object.entries(wanted).flatMap(([p, cs]) => Object.entries(cs).map(([c, n]) => [full(by[p], c), n]))) },
        ev => { if (!ev.cls) return heard(ev); const it = names.get(ev.cls); if (it) heard({ ...ev, ...it }); }), 'java');
    }
  }
  async function python(run, files) {
    const exe = await m.tools.python(); if (!exe) return run.tell({ e: 'cannot', paths: files.map(f => f.path), message: NOPYTHON });
    // One start for each folder, as two folders may both have a test_main.py, or a stack.py to test.
    const sets = new Map(); for (const f of files) { const k = dirOf(f.path) + '\n' + f.pytest; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(f); }
    for (const set of sets.values()) {
      if (run.stopped) return; let none = null; const pytest = set[0].pytest, unit = Object.fromEntries(set.map(f => [f.path, f.groups.filter(g => g.unit).map(g => g.cls)]));
      if (pytest) set.forEach(f => { f.rest = Object.fromEntries(Object.entries(f.wanted).filter(([c]) => !unit[f.path].includes(c))); });
      await through(run, set, (wanted, heard) => child(run, exe, ['-u', path.join(m.dir, 'python/run_tests.py')], { pytest, unit, wanted }, ev => {
        const needs = (f, all) => { for (const [cls, names] of Object.entries(all)) for (const name of names) heard({ e: 'end', path: f.path, cls, name, state: 'none', why: 'This test needs pytest, which isn’t installed.' }); };
        if (none && ev.e === 'broken' && ev.fail.missing === 'pytest') { const f = set.find(f => f.path === ev.path); return needs(f, f.wanted); }
        if (ev.e !== 'nopytest') return heard(ev);
        if (!none) { none = ev; run.tell({ e: 'nopytest', command: ev.command }); for (const f of set) needs(f, f.rest); }
      }), 'py');
    }
  }
  // The temp folder is shared by every copy of Tinker that is open, so each has its own part of it. Parts left by a copy that crashed are cleared.
  const mine = () => path.join(m.tempDir(), 'tests-' + process.pid), lives = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  async function sweep() {
    for (const f of await fsp.readdir(m.tempDir()).catch(() => [])) { const pid = +f.match(/^tests-(\d+)$/)?.[1]; if (pid && (pid === process.pid || !lives(pid))) await fsp.rm(path.join(m.tempDir(), f), { recursive: true, force: true }).catch(() => {}); }
  }
  async function begin(id, targets) {
    if (!m.root) throw new Error('No folder is open.');
    while (now) { stop(); await now.over; }
    const run = now = { id, root: m.root, dir: path.join(mine(), String(id)), specs: 0, stopped: false, child: null }; let finish, timer = 0, queue = [];
    run.over = new Promise(ok => { finish = ok; });
    const flush = () => { clearTimeout(timer); timer = 0; if (queue.length) m.send('tests', id, queue); queue = []; };
    run.tell = ev => { if (m.root !== run.root) return; queue.push(ev); if (queue.length > 500) flush(); else timer ||= setTimeout(flush, 40); };
    const end = () => { run.tell({ e: 'over', stopped: run.stopped }); flush(); if (now === run) now = null; finish(); fsp.rm(run.dir, { recursive: true, force: true }).catch(() => {}); };
    try {
      await sweep(); await fsp.mkdir(run.dir, { recursive: true });
      const list = await scan(), files = choose(list, targets), of = l => files.filter(f => f.lang === l);
      (async () => { if (of('java').length) await java(run, of('java')); if (of('py').length && !run.stopped) await python(run, of('py')); })().catch(e => { console.error(e); run.tell({ e: 'trouble', fail: { type: 'Tinker', message: e.message, frames: [] } }); }).finally(end);
      return { list, going: files.flatMap(f => Object.entries(f.wanted).flatMap(([cls, names]) => names.map(name => ({ path: f.path, cls, name })))) };
    } catch (e) { end(); throw e; }
  }
  const text = s => s === undefined || s === null || typeof s === 'string' && s.length < 2000;
  return {
    menu: { Run: [['Run All Tests', 'CmdOrCtrl+Shift+T', 'testsAll'], ['Run Test at Cursor', 'CmdOrCtrl+Shift+R', 'testHere'], ['Run Failed Tests', undefined, 'testsFailed'], ['New Test File…', undefined, 'newTest']], View: [['Tests', undefined, 'tests']] },
    api: {
      testsList: () => scan(),
      testsRun(id, targets) {
        if (!Number.isInteger(id) || targets && !(Array.isArray(targets) && targets.length < 20000 && targets.every(t => typeof t?.path === 'string' && text(t.path) && text(t.cls) && text(t.name)))) throw new Error('Not allowed.');
        return begin(id, targets);
      },
    },
    messages: { testsStop: () => stop() },
    folder: () => { stop(); cache = new Map(); },
    quit: () => { stop(); try { fs.rmSync(mine(), { recursive: true, force: true }); } catch {} },
  };
};
