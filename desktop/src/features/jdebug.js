// Debugging Java. The program runs in the "Debug" terminal; ../main/jdebug.js talks to it and says where it stopped.
import { EditorView } from '@codemirror/view';
import { linesOf } from '../breakpoints.js';
import { javaDebugCommand, javaPlan } from '../runners.js';
import { varPanel } from './varpanel.js';

export default ctx => {
  const { $, el, call, send, say, pref, base } = ctx, wait = ms => new Promise(r => setTimeout(r, ms));
  let s = null, starting = false, last = null, seq = 0; const answers = new Map();
  const askFor = (what, i, limit) => new Promise(ok => { const mine = s, n = ++seq; if (!mine) return ok(null); answers.set(n, ok); send('jdebugAsk', mine.id, n, what, i, limit); setTimeout(() => { answers.delete(n); ok(null); }, 4000); });
  const panel = varPanel({
    el, hide: () => toggle(false), kids: async (id, limit) => await askFor('kids', id, limit) || { rows: [], more: 0 },
    async frame(i) { const mine = s, f = s?.frames?.find(f => f.i === i); if (!f) return null; const r = await askFor('frame', i); if (!r || s !== mine || !s.stopped) return null; ctx.stopAt(s, ctx.folder + '/' + pathOf(f.src), f.line); return r.rows; },
  });
  // The panel sits to the right of the terminal.
  const beside = el('div', { id: 'beside' }), box = $('terms'); box.replaceWith(beside); beside.append(box, panel.node);
  const toggle = on => { pref('vars', on); panel.node.hidden = !on; };
  const pathOf = src => s.paths.get(src) || (s.root ? s.root + '/' : '') + src;
  const buttons = off => { for (const b of $('dbg').children) if ('cnsr'.includes(b.dataset.d)) b.disabled = off; };
  const plan = path => javaPlan(path, ctx.textOf(path)), busy = t => call('termBusy', t.id).catch(() => false);

  async function start(path, points) {
    if (starting) return;
    starting = true;
    try {
      if (s && !s.ready) { if (s.t && ctx.terms.has(s.t.id) && await busy(s.t)) return say('Your program is still being compiled.'); cancel(s); }
      const main = plan(path), paths = new Map([[main.src, path]]), by = new Map();
      // Dots in files that belong to another program, such as last week's Main.java, don't count.
      for (const p of points) { const q = plan(p.path); if (q.root !== main.root || p.path !== path && q.src === main.src) continue; paths.set(q.src, p.path); by.set(q.src, [...(by.get(q.src) || []), p.line]); }
      say(by.size ? 'Starting the debugger…' : 'No breakpoints, so it stops at the first line. Click beside a line number to add one.');
      const r = await call('jdebugStart', { name: main.name, points: [...by].map(([src, lines]) => ({ src, lines })) });
      const mine = s = { id: r.id, root: main.root, paths, edited: new Set(), early: [], send: press, end };
      // After Stop, the terminal needs a moment before it can be used again.
      for (let i = 0; last && ctx.terms.has(last.id) && i < 15 && await busy(last); i++) await wait(100);
      if (s !== mine) return;
      const t = await ctx.inTerminal('Debug', javaDebugCommand(path.startsWith('-') ? './' + path : path, main.root, main.name, r));
      if (!t || s !== mine) return cancel(mine);
      mine.t = last = t; watch(mine); for (const e of mine.early) heard(e);
    } finally { starting = false; }
  }
  // The buttons only appear once the program has been compiled and is running. If compiling fails, the terminal says why.
  async function watch(mine) {
    const began = Date.now(); let seen = false, idle = 0;
    while (s === mine && !mine.ready) {
      await wait(150); if (s !== mine || mine.ready) return;
      if (!ctx.terms.has(mine.t.id)) return cancel(mine);
      if (await busy(mine.t)) { seen = true; idle = 0; } else if (++idle >= 4 && (seen || Date.now() - began > 5000)) return cancel(mine);
    }
  }
  function cancel(mine) { send('jdebugEnd', mine.id); if (s === mine) s = null; }
  function ready(mine) {
    if (ctx.debugging) return cancel(mine);
    mine.ready = true; if (/^Starting/.test($('msg').textContent)) say(''); ctx.beginDebug(mine); panel.node.hidden = pref('vars') === false; running();
  }
  // Steps are usually instant, so nothing changes on screen unless one takes a while, such as when the program waits for typing.
  function running() { const mine = s; mine.stopped = false; clearTimeout(mine.timer); mine.timer = setTimeout(() => { if (s !== mine || mine.stopped) return; buttons(true); panel.running('Running. If it asks for something, type in the terminal.'); mine.t.x.focus(); }, 250); }
  function press(k) {
    if (k === 'v') return toggle(panel.node.hidden);
    if (k === 'q') { s.stopping = true; return send('jdebugEnd', s.id); }
    if (!s.stopped) return;
    send('jdebugGo', s.id, k); running();
  }
  // Called when the debug bar goes away, for whatever reason.
  function end() { const was = s; s = null; if (!was) return; clearTimeout(was.timer); buttons(false); panel.node.hidden = true; panel.clear(); send('jdebugEnd', was.id); }
  // Once the terminal has been free, even for a moment, whatever runs there next is not ours to stop.
  async function tidy(t) {
    const until = Date.now() + 1000;
    while (Date.now() < until) { if (!ctx.terms.has(t.id) || !await busy(t)) return; await wait(50); }
    if (!s && !ctx.debugging) send('termWrite', t.id, '\x03');
  }
  function ended(mine) {
    if (ctx.debugging === mine) ctx.endDebug(); else if (s === mine) s = null;
    // Stop normally ends the program at once. If it is still there, do what Ctrl+C does.
    if (mine.stopping && mine.t) tidy(mine.t);
  }
  function stopped(e) {
    s.stopped = true; clearTimeout(s.timer); buttons(false); s.frames = e.frames;
    const error = e.error && `${e.error}${e.text ? ': ' + e.text : ''}`, top = e.frames[0];
    panel.show({ rows: e.rows, depth: e.depth, frames: e.frames.map(f => ({ i: f.i, name: f.name, note: `${base(f.src)}, line ${f.line}` })), error: error && `The program stopped with an error here. ${error}${e.place ? ` (from ${e.place})` : ''}` });
    ctx.stopAt(s, ctx.folder + '/' + pathOf(top.src), top.line);
    if (error) say(`Stopped by an error: ${error}`, true);
  }
  ctx.on('jdebug', (id, e) => {
    if (e.reply) { answers.get(e.reply)?.(e); answers.delete(e.reply); return; }
    if (s?.id === id) s.t || e.event === 'end' ? heard(e) : s.early.push(e);
  });
  function heard(e) {
    if (!s) return;
    if (e.event === 'ready') ready(s);
    else if (e.event === 'stop' && s.ready) stopped(e);
    else if (e.event === 'nocode') say(`There's no code on or after line ${e.line} of ${base(e.src)}, so it won't stop there.`, true);
    else if (e.event === 'end') ended(s);
  }
  function sendPoints(path, lines) {
    if (s.edited.has(path)) return;
    const q = plan(path); if (q.root !== s.root || (s.paths.get(q.src) || path) !== path) return;      // part of another program
    s.paths.set(q.src, path); send('jdebugPoints', s.id, q.src, lines);
  }
  return {
    debuggers: { java: { start } },
    on: { closed: path => { if (s?.ready && path.endsWith('.java') && !path.includes(':')) for (const [src, p] of s.paths) if (p === path) send('jdebugPoints', s.id, src, []); } },
    extensions: path => path.endsWith('.java') ? EditorView.updateListener.of(u => {
      if (!s || ctx.cur()?.diff) return;
      if (u.docChanged) { if (s.ready && !s.edited.size) say('Your changes will be used the next time you press Debug.'); s.edited.add(path); return; }
      const now = linesOf(u.state); if (now.join() !== linesOf(u.startState).join()) sendPoints(path, now);
    }) : [],
  };
};
