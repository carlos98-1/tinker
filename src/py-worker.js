import { loadPyodide, version } from 'pyodide';
import { workerSide } from './bridge.js';
import runner from './runner.py';

let shared = null;
const io = workerSide(() => shared);
const base = new URL('pyodide/', self.location.href).href;

const ready = loadPyodide({
  indexURL: base,
  packageBaseUrl: `https://cdn.jsdelivr.net/pyodide/v${version}/full/`,
}).then(py => {
  const stream = name => {
    const dec = new TextDecoder();
    return { write: b => { io.write(name, dec.decode(b, { stream: true })); return b.length; }, isatty: false };
  };
  py.setStdout(stream('out'));
  py.setStderr(stream('err'));
  // Hand over one line per read, like a terminal does.
  let rest = new Uint8Array();
  py.setStdin({ read: buf => {
    if (!rest.length) { const l = io.readLine(); if (l === null) return 0; rest = new TextEncoder().encode(l + '\n'); }
    const n = Math.min(buf.length, rest.length);
    buf.set(rest.subarray(0, n)); rest = rest.slice(n);
    return n;
  }, isatty: false });
  py.runPython(runner);
  io.post('ready');
  return py;
}).catch(e => { io.post('broken', { text: String(e.message || e) }); throw e; });
ready.catch(() => {});

self.onmessage = async ({ data }) => {
  shared = data.shared;
  const py = await ready;
  let code = 1, changed = {}, missing = [];
  try {
    const files = JSON.stringify(data.files);
    py.globals.get('_prepare')(files);
    const wanted = JSON.parse(py.globals.get('_imports')());
    const known = Object.entries(py.loadedPackages);
    const need = wanted.filter(w => !known.some(([k]) => k === w));
    if (need.length) {
      io.post('status', { text: 'Loading packages…' });
      const failed = [];
      await py.loadPackagesFromImports(need.map(n => `import ${n}`).join('\n'),
        { messageCallback() {}, errorCallback: m => failed.push(m) });
      if (failed.length) io.write('err', `Could not download a package. Check your internet connection.\n${failed.join('\n')}\n`);
    }
    io.post('running');
    code = py.globals.get('_run')(data.path, JSON.stringify(data.args));
    [changed, missing] = JSON.parse(py.globals.get('_collect')(files));
  } catch (e) {
    io.write('err', String(e.message || e) + '\n');
  }
  io.post('done', { code, changed, missing });
};
