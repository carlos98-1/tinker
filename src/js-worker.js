import { workerSide } from './bridge.js';

let shared = null;
const io = workerSide(() => shared);
const ERR = 'err';

function show(v, depth = 0, seen = new Set()) {
  if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
  if (typeof v === 'bigint') return v + 'n';
  if (typeof v === 'function') return `[${/^class\b/.test(Function.prototype.toString.call(v)) ? 'class' : 'Function'}: ${v.name || 'anonymous'}]`;
  if (v === null || typeof v !== 'object') return Object.is(v, -0) ? '-0' : String(v);
  if (v instanceof Error) return describe(v);
  if (v instanceof Date) return isNaN(v) ? 'Invalid Date' : v.toISOString();
  if (v instanceof RegExp) return String(v);
  if (v instanceof Promise) return 'Promise {}';
  if (seen.has(v)) return '[Circular]';
  if (depth > 3) return Array.isArray(v) ? '[Array]' : '[Object]';
  seen.add(v);
  const go = x => show(x, depth + 1, seen);
  const cap = (a, f) => a.length > 100 ? [...a.slice(0, 100).map(f), `… ${a.length - 100} more`] : a.map(f);
  let name = '', parts, open = '{ ', close = ' }';
  if (Array.isArray(v) || ArrayBuffer.isView(v) && !(v instanceof DataView)) {
    if (!Array.isArray(v)) name = `${v.constructor.name}(${v.length}) `;
    parts = cap(Array.from(v), go); open = '[ '; close = ' ]';
  } else if (v instanceof Map) { name = `Map(${v.size}) `; parts = cap([...v], ([k, x]) => `${go(k)} => ${go(x)}`); }
  else if (v instanceof Set) { name = `Set(${v.size}) `; parts = cap([...v], go); }
  else {
    const c = v.constructor && v.constructor.name;
    if (c && c !== 'Object') name = c + ' ';
    parts = cap(Object.keys(v), k => `${/^[\w$]+$/.test(k) ? k : JSON.stringify(k)}: ${go(v[k])}`);
  }
  seen.delete(v);
  if (!parts.length) return name + open.trim() + close.trim();
  const one = name + open + parts.join(', ') + close;
  if (one.length <= 76 && !one.includes('\n')) return one;
  const pad = '  '.repeat(depth + 1);
  return `${name}${open.trim()}\n${parts.map(p => pad + p).join(',\n')}\n${'  '.repeat(depth)}${close.trim()}`;
}

function describe(e) {
  if (!(e instanceof Error)) return 'Uncaught ' + show(e, 1);
  const head = `${e.name}: ${e.message}`;
  // Keep only the lines about the user's files. Chrome writes "at f (file.js:1:2)", Safari "f@file.js:1:2".
  const lines = (e.stack || '').split('\n').map(l => {
    const m = l.match(/([^\s()@]*project:\/\/\/)([^)]+?):(\d+)(?::\d+)?\)?$/);
    if (!m) return null;
    const fn = (l.match(/^\s*at (?:async )?([\w$.<>]+) \(/) || l.match(/^([\w$.]+)@/) || [])[1];
    return `    at ${decodeURI(m[2])}:${m[3]}${fn && !/^(eval|anonymous|<anonymous>)$/.test(fn) ? ` in ${fn}` : ''}`;
  }).filter(Boolean);
  return [head, ...lines].join('\n');
}

function format(args) {
  if (typeof args[0] === 'string' && /%[sdifoOjc]/.test(args[0])) {
    const rest = args.slice(1);
    const text = args[0].replace(/%([sdifoOjc%])/g, (m, t) => {
      if (t === '%') return '%';
      if (!rest.length) return m;
      const v = rest.shift();
      return t === 'c' ? '' : t === 'd' || t === 'f' ? String(Number(v)) : t === 'i' ? String(parseInt(v)) : t === 's' ? show(v) : show(v, 1);
    });
    return [text, ...rest.map(v => show(v))].join(' ');
  }
  return args.map(v => show(v)).join(' ');
}

let indent = '';
const print = stream => (...a) => io.write(stream, (indent + format(a)).replace(/\n/g, '\n' + indent) + '\n');
const log = print('out'), err = print(ERR);
const counts = {}, timers = {};
Object.assign(console, {
  log, info: log, debug: log, dir: v => log(v), error: err, warn: err, trace: err,
  table: rows => {
    if (!rows || typeof rows !== 'object') return log(rows);
    const keys = Object.keys(rows);
    const cols = [...new Set(keys.flatMap(k => rows[k] && typeof rows[k] === 'object' ? Object.keys(rows[k]) : ['Value']))];
    const grid = [['', ...cols], ...keys.map(k => [k, ...cols.map(c => {
      const r = rows[k], v = r && typeof r === 'object' ? r[c] : c === 'Value' ? r : undefined;
      return v === undefined ? '' : show(v, 1);
    })])];
    const w = grid[0].map((_, i) => Math.max(...grid.map(r => r[i].length)));
    log(grid.map(r => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd()).join('\n'));
  },
  assert: (ok, ...a) => { if (!ok) err('Assertion failed' + (a.length ? ':' : ''), ...a); },
  group: (...a) => { if (a.length) log(...a); indent += '  '; },
  groupCollapsed: (...a) => console.group(...a),
  groupEnd: () => { indent = indent.slice(2); },
  count: (l = 'default') => log(`${l}: ${counts[l] = (counts[l] || 0) + 1}`),
  countReset: (l = 'default') => { counts[l] = 0; },
  time: (l = 'default') => { timers[l] = performance.now(); },
  timeEnd: (l = 'default') => log(`${l}: ${(performance.now() - timers[l]).toFixed(1)}ms`),
  timeLog: (l = 'default') => log(`${l}: ${(performance.now() - timers[l]).toFixed(1)}ms`),
  clear() {},
});

let code = 0, busy = 1, finished = false;
const settle = () => { if (!busy && !finished) { finished = true; io.post('done', { code, changed: {}, missing: [] }); } };
const free = () => { busy--; setTimeoutRaw(settle, 0); };
const fail = e => { if (finished) return; io.write(ERR, describe(e) + '\n'); code = 1; };

// Count timers, so the run ends when the last one has fired.
const setTimeoutRaw = self.setTimeout.bind(self), clearRaw = self.clearTimeout.bind(self), setIntervalRaw = self.setInterval.bind(self);
const live = new Set();
self.setTimeout = (fn, ms, ...a) => {
  const id = setTimeoutRaw(() => { live.delete(id); try { fn(...a); } finally { free(); } }, ms);
  live.add(id); busy++; return id;
};
self.setInterval = (fn, ms, ...a) => { const id = setIntervalRaw(fn, ms, ...a); live.add(id); busy++; return id; };
self.clearTimeout = self.clearInterval = id => { clearRaw(id); if (live.delete(id)) free(); };
self.addEventListener('error', e => { e.preventDefault(); fail(e.error || new Error(e.message)); });
self.addEventListener('unhandledrejection', e => { e.preventDefault(); fail(e.reason); });

const ask = (q = '') => { if (q) io.write('out', String(q)); return io.readLine(); };
self.prompt = ask;
self.alert = (m = '') => log(m);
self.confirm = q => /^y/i.test(ask(`${q ?? ''} (y/n) `) || '');

self.onmessage = async ({ data }) => {
  self.onmessage = null;
  shared = data.shared;
  const { files, path, args } = data;
  const compile = (p, isMain) => {
    const src = files[p];
    if (/^\s*(import\s+[\w*{"']|export\s)/m.test(src))
      throw new SyntaxError(`${p} uses import/export, which this editor can't run. Use const x = require('./file.js') and module.exports instead.`);
    // Same line as the user's first line, so line numbers in errors stay right.
    return (0, eval)(`(${isMain ? 'async ' : ''}function(require,module,exports,process){${src}\n})\n//# sourceURL=project:///${encodeURI(p)}`);
  };
  const process = { argv: ['node', path, ...args], env: {}, exit(c = 0) { code = c; busy = 0; settle(); throw new Exit(); },
    stdout: { write: s => io.write('out', String(s)) } };
  class Exit {}
  const cache = {};
  const load = (p, isMain) => {
    if (cache[p]) return cache[p].exports;
    const module = cache[p] = { exports: {} };
    if (p.endsWith('.json')) return module.exports = JSON.parse(files[p]);
    const require = name => {
      if (!/^\.{0,2}\//.test(name)) throw new Error(`Can't load "${name}". Only your own files work here, such as require('./${name}.js').`);
      const full = new URL(name, 'x:/' + p).pathname.slice(1);
      const hit = [full, full + '.js', full + '.json', full + '/index.js'].find(f => Object.hasOwn(files, f));
      if (!hit) throw new Error(`Can't find the file "${name}" from ${p}`);
      return load(hit);
    };
    const r = compile(p, isMain).call(module.exports, require, module, module.exports, process);
    return isMain ? r : module.exports;
  };
  io.post('running');
  try { await load(path, true); } catch (e) { if (!(e instanceof Exit)) fail(e); }
  free();
};
io.post('ready');
