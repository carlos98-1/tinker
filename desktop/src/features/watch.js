// Watch It Run: runs a program once in the terminal while writing down every step, then plays it back. Lists, dictionaries and
// objects are drawn, what just changed is marked, and you can go backwards. The recorders are python/charts/tinker_watch.py
// and Recorder in java/Debugger.java.
import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import { javaDebugCommand, javaPlan, quote } from '../runners.js';

const mark = StateEffect.define(), lineAt = (s, n) => s.doc.line(Math.min(Math.max(1, n), s.doc.lines)).from;
const marks = StateField.define({
  create: () => Decoration.none,
  update(v, tr) { for (const e of tr.effects) if (e.is(mark)) { const { now, was, bad } = e.value, l = []; if (was && was !== now) l.push(Decoration.line({ class: 'w-was' }).range(lineAt(tr.state, was))); if (now) l.push(Decoration.line({ class: bad ? 'w-bad' : 'w-now' }).range(lineAt(tr.state, now))); return Decoration.set(l, true); } return v; },
  provide: f => EditorView.decorations.from(f),
});
const SPEEDS = { Slow: 1400, Normal: 700, Fast: 250 }, wait = ms => new Promise(r => setTimeout(r, ms));
// Names people give to places in a list, even where the list itself isn't indexed with them.
const PLACES = new Set('lo low hi high left right mid middle start end first last pivot i j k'.split(' '));
const many = (n, w) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;

export default ctx => {
  const { el, call, say } = ctx; let busy = false; const shown = new Map();

  async function record(path) {
    const java = ctx.ext(path) === 'java', token = Math.random().toString(36).slice(2, 12).padEnd(8, '0'), cmdPath = path.startsWith('-') ? './' + path : path;
    let line, plan = null;
    if (java) { plan = javaPlan(path, await textOf(path)); const r = await call('jdebugStart', { name: plan.name, points: [], watch: token }); line = javaDebugCommand(cmdPath, plan.root, plan.name, r); line = { line, id: r.id }; }
    else line = { line: `python3 -m tinker_watch ${token} ${quote(path)}` };
    say('Recording your program. If it asks for something, type in the terminal.');
    const t = await ctx.inTerminal('Run', line.line); if (!t) { if (line.id) ctx.send('jdebugEnd', line.id); return null; }
    ctx.emit('run', t, path); t.x.focus();
    let seen = false, idle = 0; const began = Date.now();
    for (;;) {
      await wait(200); const got = await call('watchRead', token); if (got) return { ...got, path, plan };
      if (!ctx.terms.has(t.id)) break;
      if (await call('termBusy', t.id).catch(() => false)) { seen = true; idle = 0; } else if (++idle >= 8 && (seen || Date.now() - began > 6000)) break;
    }
    if (line.id) ctx.send('jdebugEnd', line.id);
    return null;
  }
  const textOf = async p => ctx.docs.has(p) ? ctx.textOf(p) : (await call('read', p)).text.replace(/\r\n?/g, '\n');

  async function start(path) {
    if (busy) return say('Your program is still being recorded.');
    if (ctx.debugging) return say('Stop the debugger first.');
    if (!await ctx.saveAll()) return;
    busy = true;
    try {
      const r = await record(path); if (!r) return say('The program didn’t start. The terminal says why.', true);
      const full = s => s.file?.startsWith(ctx.folder + '/') ? s.file.slice(ctx.folder.length + 1) : s.file || (s.src === r.plan.src ? r.path : (r.plan.root ? r.plan.root + '/' : '') + s.src), texts = new Map();
      for (const s of r.steps) { s.path = full(s); if (!texts.has(s.path)) texts.set(s.path, s.path.startsWith('/') ? null : await textOf(s.path).catch(() => null)); }
      // Where a class or an import begins isn't something happening.
      const dull = s => s.e === 'line' && /^\s*((public|private|protected|static|abstract|final|sealed)\s+)*(class|enum|interface|record|import|package)\b/.test(texts.get(s.path)?.split('\n')[s.line - 1] ?? '');
      r.steps = r.steps.filter(s => texts.get(s.path) !== null && !dull(s)); if (!r.steps.length) return say('There was nothing to watch: no line of yours ran.');
      say(''); open(path, r, texts);
    } finally { busy = false; }
  }

  function open(path, r, texts) {
    const key = 'watch:' + path, steps = r.steps, java = ctx.ext(path) === 'java'; if (ctx.docs.has(key)) ctx.drop(key);
    let at = 0, timer = 0, view = null, file = null;
    const button = (text, title, go) => el('button', { className: 'small', textContent: text, title, onclick: go, aria: { label: title } });
    const play = button('Play', 'Play (Space)', () => timer ? stop() : begin()); play.className = 'primary w-play';
    const slider = el('input', { type: 'range', min: 0, max: steps.length - 1, value: 0, step: 1, oninput: () => { stop(); go(+slider.value); }, aria: { label: 'Step' } }), where = el('span', { className: 'w-count' });
    const speed = el('select', { onchange: () => { ctx.pref('watchSpeed', speed.value); if (timer) begin(); }, aria: { label: 'Speed' } }, ...Object.keys(SPEEDS).map(s => el('option', { textContent: s, value: s }))); speed.value = SPEEDS[ctx.pref('watchSpeed')] ? ctx.pref('watchSpeed') : 'Normal';
    const back = button('◀ Back', 'Back one step (left arrow)', () => { stop(); go(at - 1); }), next = button('Next ▶', 'Next step (right arrow)', () => { stop(); go(at + 1); });
    const note = el('p', { className: 'w-note', aria: { role: 'status' } }), code = el('div', { className: 'w-code' }), vars = el('div', { className: 'w-vars', tabIndex: 0, aria: { label: 'Variables' } }), out = el('pre', { className: 'w-out', hidden: !r.out, aria: { label: 'Output' } });
    const node = el('div', { className: 'watch', tabIndex: 0 }, el('div', { className: 'w-bar' }, back, play, next, slider, where, speed, button('Record again', 'Run the program again and record it', () => { stop(); start(path); })), note, el('div', { className: 'w-body' }, code, el('div', { className: 'w-side' }, vars, out)));
    node.onkeydown = e => {
      if (e.target.matches('select') || e.metaKey || e.ctrlKey || e.altKey) return;
      const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: steps.length - 1 }[e.key];
      if (to !== undefined) { e.preventDefault(); stop(); go(to); } else if (e.key === ' ' && !e.target.matches('button')) { e.preventDefault(); play.click(); }
    };
    function stop() { clearInterval(timer); timer = 0; play.textContent = 'Play'; play.title = 'Play (Space)'; }
    function begin() { clearInterval(timer); if (at >= steps.length - 1) go(0); timer = setInterval(() => { if (ctx.active !== key) return stop(); go(at + 1); if (at >= steps.length - 1) stop(); }, SPEEDS[speed.value]); play.textContent = 'Pause'; play.title = 'Pause (Space)'; }
    // Which variables are used as places in which lists, from the code itself: in `nums[mid]`, mid is a place in nums.
    const pointers = new Map(); for (const t of texts.values()) for (const m of (t || '').matchAll(/\b([A-Za-z_]\w*)\s*(?:\[|\.(?:get|charAt|set)\(\s*)([A-Za-z_]\w*)\s*(?:[+-]\s*\d+\s*)?[\]),]/g)) pointers.set(m[1], (pointers.get(m[1]) || new Set()).add(m[2]));
    const placesIn = (name, n, frame) => { const named = pointers.get(name); if (!named) return new Map(); const out = new Map(); for (const [k, v] of frame.vars) if ((named.has(k) || PLACES.has(k)) && /^-?\d+$/.test(v.s ?? '') && +v.s >= 0 && +v.s < n) out.set(+v.s, [...(out.get(+v.s) || []), k]); return out; };

    function go(n) {
      at = Math.min(Math.max(0, n), steps.length - 1); const s = steps[at], before = steps[at - 1];
      slider.value = at; slider.setAttribute('aria-valuetext', `Step ${at + 1} of ${steps.length}`); where.textContent = `Step ${at + 1} of ${steps.length}`; back.disabled = !at; next.disabled = at === steps.length - 1;
      if (file !== s.path) { view?.destroy(); code.replaceChildren(); file = s.path; view = new EditorView({ parent: code, state: ctx.editor.state('pane:' + s.path, texts.get(s.path), [marks, EditorState.readOnly.of(true), EditorView.editable.of(false)]) }); }
      const effects = [mark.of({ now: s.line, was: before?.path === s.path ? before.line : 0, bad: s.e === 'error' })], line = view.lineBlockAt(lineAt(view.state, s.line)), box = view.scrollDOM;
      if (line.top < box.scrollTop + 30 || line.bottom > box.scrollTop + box.clientHeight - 30) effects.push(EditorView.scrollIntoView(lineAt(view.state, s.line), { y: 'center' }));
      view.dispatch({ effects });
      const last = at === steps.length - 1;
      note.className = 'w-note' + (s.e === 'error' ? ' bad' : ''); note.textContent = s.e === 'error' ? `The program stopped here. ${s.text}` : s.e === 'back' ? s.text + '.' : last && r.more ? `Tinker records the first ${many(steps.length, 'step')} of a long program. This one went on after this.` : last ? `Line ${s.line} runs, and then the program is finished.` : `Line ${s.line} is about to run.${before ? '' : ' Press Next to run it.'}`;
      draw(s, before);
      const said = r.out.slice(0, last && !r.more ? undefined : s.out); if (out.textContent !== said) { out.textContent = said; out.scrollTop = out.scrollHeight; }
      out.classList.toggle('empty', !said);
    }

    /* ---------- drawing ---------- */
    function draw(s, before) {
      const was = new Map(); if (before) before.frames.forEach((f, i) => { const k = before.depth - i; was.set(k + f.name, true); for (const [n, v] of f.vars) flat(v, k + f.name + '/' + n, was); });
      const kept = vars.scrollTop, frames = s.frames.map((f, i) => {
        const k = s.depth - i + f.name, known = was.has(k), rows = f.vars.map(([n, v]) => el('div', { className: 'w-var' }, el('b', { textContent: n }), shape(v, { key: k + '/' + n, was, known, places: v.k === 'list' ? placesIn(n.replace(/^.*\./, ''), v.n, f) : null })));
        return el('section', { className: 'w-frame' + (i ? '' : ' top') }, el('h3', {}, f.name, el('span', { textContent: i ? `waiting at line ${f.line}` : '' })), ...(rows.length ? rows : [el('p', { className: 'w-none', textContent: 'No variables yet.' })]));
      });
      if (s.depth > s.frames.length) frames.push(el('p', { className: 'w-none', textContent: `and ${many(s.depth - s.frames.length, 'earlier call')}` }));
      vars.replaceChildren(...frames); vars.scrollTop = kept;
    }
    function flat(v, key, out) { out.set(key, v.k ? v.k + v.n : v.same ? '=' + v.same : v.s); for (const [n, x] of v.of || []) flat(x, key + '/' + n, out); }
    function shape(v, at) {
      const text = v.k ? v.k + v.n : v.same ? '=' + v.same : v.s, fresh = at.known && at.was.get(at.key) !== text ? ' new' : '', inside = (n, x) => shape(x, { ...at, key: at.key + '/' + n, places: null });
      if (v.same) return el('span', { className: 'w-same' + fresh, textContent: 'same as ' + v.same, title: `This is the very same ${v.t} as ${v.same}, not a copy. Changing one changes both.` });
      if (!v.k) return el('span', { className: 'w-val' + (/^['"]/.test(v.s) ? ' text' : /^-?[\d.]/.test(v.s) ? ' number' : '') + fresh, textContent: v.s, title: v.t });
      const more = v.n > v.of.length ? [el('span', { className: 'w-none', textContent: `${v.n - v.of.length} more` })] : [], about = el('small', { textContent: v.k === 'obj' ? v.t : `${v.t}, ${v.n ? many(v.n, v.k === 'map' ? 'entry' : 'item').replace('entrys', 'entries') : 'empty'}` });
      if (v.k === 'map' || v.k === 'obj') return el('div', { className: 'w-box ' + v.k + (v.k === 'map' && !v.of.length ? fresh : '') }, about, ...v.of.map(([n, x]) => el('div', { className: 'w-row' }, el('i', { textContent: n }), inside(n, x))), ...more);
      const deep = v.of.some(([, x]) => x.k);
      return el('div', { className: 'w-box ' + v.k + (deep ? ' deep' : '') + (v.of.length ? '' : fresh) }, about, el('div', { className: 'w-cells' }, ...v.of.map(([n, x]) => { const names = at.places?.get(+n); return el('div', { className: 'w-cell' + (names ? ' here' : '') }, ...(v.k === 'list' ? [el('i', { textContent: n })] : []), inside(n, x), ...(at.places?.size ? [el('em', { textContent: names ? '▲ ' + names.join(' ') : '' })] : [])); }), ...more));
    }
    shown.set(key, stop); ctx.openPane(key, path, `${ctx.base(path)} (watching)`, node, () => { stop(); shown.delete(key); view?.destroy(); });
    go(0); node.focus();
  }

  const top = el('button', { id: 'watch', className: 'small', textContent: 'Watch', title: 'Watch this file run, one step at a time (F6)', hidden: true, onclick: () => go() });
  ctx.$('debug').before(top);
  const can = () => { const d = ctx.cur(); return d && !d.diff && !d.clash && /^(py|java)$/.test(ctx.ext(d.path)); };
  const go = ctx.attempt(async () => { const d = ctx.cur(); if (ctx.active?.startsWith('watch:')) return start(d.path); if (!can()) return say('Open a Python or Java file to watch it run.'); await start(d.path); });
  return {
    commands: { watch: go }, names: [['Watch It Run', 'watch', 'F6']], needsFolder: ['watch'],
    on: { show() { top.hidden = !can(); }, folder() { for (const s of shown.values()) s(); top.hidden = true; } },
  };
};
