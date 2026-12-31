// Compiles .java files to WebAssembly in the browser with javac and TeaVM, then runs the result.
import { load } from '@live-codes/java-wasm/dist/teavm/compiler.wasm-runtime.js';
import { workerSide } from './bridge.js';
import { LAUNCH, HIDE, helper, launcher, swap, unswap, describeCrash } from './java-extras.js';
import scannerSource from './Scanner.java';

Error.stackTraceLimit = 100;   // so stack traces reach the user's own lines
let shared = null, problems = [];
const io = workerSide(() => shared);
const base = new URL('java/', self.location.href).href;

const ready = (async () => {
  const get = async f => { const r = await fetch(base + f); if (!r.ok) throw new Error(`Could not load ${f}.`); return r.arrayBuffer(); };
  const [engine, sdk, lib] = await Promise.all([load(base + 'compiler.wasm'), get('compile-classlib-teavm.bin'), get('runtime-classlib-teavm.bin')]);
  const c = engine.exports.createCompiler();
  c.setSdk(new Int8Array(sdk));
  c.setTeaVMClasslib(new Int8Array(lib));
  c.onDiagnostic(d => problems.push({ severity: d.severity, file: d.fileName, line: d.lineNumber, column: d.columnNumber, message: d.message }));
  io.post('ready');
  return c;
})().catch(e => { io.post('broken', { text: String(e.message || e) }); throw e; });
ready.catch(() => {});

/* ---------- which files belong together ---------- */
const dir = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
const base_ = p => p.slice(p.lastIndexOf('/') + 1);
function packageOf(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  return (code.match(/^\s*package\s+([\w.]+)\s*;/) || [, ''])[1];
}
// The folder a file's package starts from: src/shop/Cart.java in package shop starts from src.
function rootOf(path, text) {
  const d = dir(path), pkg = packageOf(text).replaceAll('.', '/');
  return pkg && (d === pkg || d.endsWith('/' + pkg)) ? d.slice(0, -pkg.length).replace(/\/$/, '') : d;
}
function sources(files, active) {
  const root = rootOf(active, files[active]), out = new Map();
  for (const [p, t] of Object.entries(files)) {
    if (!p.endsWith('.java') || rootOf(p, t) !== root) continue;
    // The compiler reads the package from the code, and wants just the file name here.
    out.set(out.has(base_(p)) ? p : base_(p), p);
  }
  return out;
}

function report(names, files) {
  const seen = new Set();
  let n = 0;
  for (const d of problems) {
    if (d.severity !== 'error') continue;
    const file = names.get(String(d.file || '').replace(/^\//, '')) || [...names].find(([k]) => base_(k) === base_(String(d.file || '')))?.[1];
    const line = file && d.line > 0 ? files[file].split('\n')[d.line - 1] : undefined;
    let text = (file && d.line > 0 ? `${file}:${d.line}: ` : '') + 'error: ' + unswap(d.message || '');
    if (line !== undefined) text += `\n    ${line.trim()}` + (d.column > 0 ? `\n    ${' '.repeat(Math.max(0, d.column - 1 - (line.length - line.trimStart().length)))}^` : '');
    if (seen.has(text)) continue;
    seen.add(text); n++;
    io.write('err', text + '\n');
  }
  io.write('err', n ? `${n} error${n === 1 ? '' : 's'}\n` : 'Java could not build this program.\n');
}

function addSources(c, names, files) {
  c.clearSourceFiles(); c.clearOutputFiles();
  const ownScanner = names.has('Scanner.java') || [...names.values()].some(p => /\b(class|record|interface)\s+Scanner\b/.test(files[p]));
  if (!ownScanner && [...names.values()].some(p => /\bScanner\b/.test(files[p]))) c.addSourceFile('Scanner.java', scannerSource);
  for (const [name, p] of names) c.addSourceFile(name, swap(files[p], ownScanner));
  [...new Set([...names.values()].map(p => packageOf(files[p])))].forEach((pkg, i) => c.addSourceFile(`Stdin__${i}.java`, helper(pkg)));
}

/* ---------- console ---------- */
function consoleFor() {
  const buf = { out: '', err: '' };
  let failed = false, timer = 0, input = new Uint8Array(), at = 0, over = false;
  const flush = () => { clearTimeout(timer); timer = 0; for (const s of ['out', 'err']) if (buf[s]) { io.write(s, buf[s].replace(HIDE, '')); buf[s] = ''; } };
  const put = s => c => {
    if (c === 1 && s === 'err') { failed = true; return; }
    const other = s === 'out' ? 'err' : 'out';
    if (buf[other]) flush();
    buf[s] += String.fromCharCode(c & 65535);
    if (c === 10 || buf[s].length > 4000) flush(); else timer ||= setTimeout(flush, 0);
  };
  return { flush, failed: () => failed, hooks: { putcharStdout: put('out'), putcharStderr: put('err'), readStdin() {
    if (at >= input.length) {
      if (over) return -1;
      flush();
      const l = io.readLine();
      if (l === null) { over = true; return -1; }
      input = new TextEncoder().encode(l + '\n'); at = 0;
    }
    return input[at++];
  } } };
}

/* ---------- files the program reads and writes ---------- */
const enc = new TextEncoder(), dec = new TextDecoder();
const bytes = v => v == null ? new Uint8Array() : v instanceof ArrayBuffer ? new Uint8Array(v) : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array();
const clean = v => dec.decode(bytes(v)).replace(/^(\.?\/)+/, '');
function fileHooks(disk) {
  const results = new Map(); let next = 0;
  const reply = (status, b) => { const r = new Int8Array(b.length + 1); r[0] = status; r.set(b, 1); return r; };
  const ok = (b = new Uint8Array()) => reply(0, b), bad = m => reply(1, enc.encode(m));
  const keep = b => { results.set(++next, b); return next; };
  const open = (path, mode) => {
    const p = clean(path), m = dec.decode(bytes(mode)) || 'read', b = disk.get(p);
    return b ? ok(b) : m === 'write' || m === 'append' ? ok() : bad('File not found: ' + p);
  };
  const put = (path, b) => { disk.set(clean(path), bytes(b).slice()); };
  const done = (id, r) => self.__teavmActiveProgram?.instance?.exports.teavm_file_open_complete?.(id | 0, keep(r) | 0);
  return {
    loadFileSystem: () => null, saveFileSystem() {}, setActiveProgram(p) { self.__teavmActiveProgram = p; },
    errorResult: e => bad(String(e?.message ?? e)), storeOperationBytes: b => keep(bytes(b)),
    operationBytes: b => typeof b === 'number' ? results.get(b) ?? bad('Released') : bytes(b),
    operationByteLength: b => (results.get(b) ?? []).length | 0, operationByteAt: (b, i) => (results.get(b) ?? [])[i] | 0,
    releaseOperationBytes: b => { results.delete(b | 0); },
    open, openAsyncStart: (id, path, mode) => done(id, open(path, mode)),
    write: (p, b) => (put(p, b), ok()), writeSync: (p, b) => (put(p, b), keep(ok())),
    close: (p, m, b) => (b != null && put(p, b), ok()), closeSync: (p, m, b) => (b != null && put(p, b), keep(ok())),
    loadImageAsyncStart: id => done(id, bad('Images are not supported')), loadFontAsyncStart: id => done(id, bad('Fonts are not supported')),
  };
}

self.onmessage = async ({ data }) => {
  shared = data.shared;
  const { files, path, args } = data;
  const c = await ready;
  let code = 1, changed = {};
  try {
    io.post('status', { text: 'Compiling…' });
    const names = sources(files, path);
    problems = [];
    addSources(c, names, files);
    if (!c.compile()) return report(names, files);
    const mains = [...c.detectMainClasses()].map(m => m.replaceAll('/', '.'));
    const own = [packageOf(files[path]), base_(path).slice(0, -5)].filter(Boolean).join('.');
    const main = mains.includes(own) ? own : mains.length === 1 ? mains[0] : null;
    if (!main) {
      io.write('err', mains.length ? `${path} has no main method. Open one that does and press Run: ${mains.join(', ')}.\n`
        : 'There is no main method to run. Add this to one of your classes:\n    public static void main(String[] args) { }\n');
      return;
    }
    const pkg = main.includes('.') ? main.slice(0, main.lastIndexOf('.')) : '';
    c.addSourceFile(LAUNCH + '.java', launcher(pkg, main.slice(pkg ? pkg.length + 1 : 0).replaceAll('$', '.')));
    c.clearOutputFiles();
    let entry = (pkg ? pkg + '.' : '') + LAUNCH;
    if (!c.compile()) {            // for example a main method the launcher can't call; run it directly
      problems = []; entry = main;
      addSources(c, names, files);
      c.compile();
    }
    if (!await c.generateWebAssembly({ outputName: 'app', mainClass: entry, optimizationLevel: 'SIMPLE' })) return report(names, files);

    const disk = new Map(Object.entries(files).map(([p, t]) => [p, enc.encode(t)]));
    const con = consoleFor();
    const hooks = fileHooks(disk);
    self.teavmFile = hooks;
    const program = await load(c.getWebAssemblyOutputFile('app.wasm'), {
      stackDeobfuscator: { enabled: true, infoLocation: 'embedded', path: base + 'compiler.wasm-deobfuscator.wasm' },
      installImports(i) { Object.assign(i.teavmConsole ??= {}, con.hooks); i.teavmFile = hooks; },
    });
    self.__teavmActiveProgram = program;
    const wasm = program.instance.exports;
    io.post('running');
    try {
      let over = false;
      program.exports.main(args, e => { over = true; if (e) throw e; });
      while (!over && !wasm.teavm_stopped?.()) await new Promise(r => setTimeout(r, 4));
      code = con.failed() ? 1 : 0;
    } catch (e) { con.flush(); io.write('err', await describeCrash(e, program.module, base)); }
    try { wasm.teavm_fs_snapshot?.(); } catch {}
    con.flush();
    for (const [p, b] of disk) {
      try {
        const t = new TextDecoder('utf-8', { fatal: true }).decode(b);
        if (p && !t.includes('\0') && files[p] !== t) changed[p] = t;
      } catch {}
    }
  } catch (e) {
    io.write('err', `Java stopped unexpectedly. ${e?.message || e}\n`);
  } finally {
    io.post('done', { code, changed, missing: [] });
  }
};
