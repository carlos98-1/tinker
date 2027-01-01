// The Tests tab, the run marks beside each test, and the note at the end of a line that failed. ../main/tests.js does the finding and running.
import { EditorState, RangeSet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, WidgetType, gutter } from '@codemirror/view';
import { findTests, langOf, runnable } from '../testfind.js';
import { difference, took, unloaded, why } from '../testwords.js';
import { javaPlan } from '../runners.js';

const SHAPE = {      // each state has its own shape, so nothing depends on telling red from green
  none: '<path d="M5 3.200l7.500 4.800L5 12.800z"/>', queued: '<circle cx="4" cy="8" r="1.200"/><circle cx="8" cy="8" r="1.200"/><circle cx="12" cy="8" r="1.200"/>', running: '<path d="M8 2.500a5.500 5.500 0 105.500 5.500"/>',
  passed: '<circle cx="8" cy="8" r="6.500"/><path d="M4.800 8.300l2.200 2.300 4.200-5"/>', failed: '<circle cx="8" cy="8" r="6.500"/><path d="M5.600 5.600l4.800 4.800M10.400 5.600l-4.800 4.800"/>', skipped: '<circle cx="8" cy="8" r="6"/><path d="M5 8h6"/>',
};
const SAID = { none: 'not run', queued: 'waiting', running: 'running', passed: 'passed', failed: 'failed', skipped: 'skipped' };
const sign = state => { const s = document.createElement('span'); s.className = 't-sign t-' + state; s.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${SHAPE[state]}</svg>`; return s; };
const keyOf = (path, cls, name) => [path, cls, name].join('\n'), many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;

/* ---------- in the editor ---------- */
class Mark extends GutterMarker {
  constructor(state, title) { super(); this.state = state; this.title = title; }
  eq(o) { return o.state === this.state && o.title === this.title; }
  toDOM() { const s = sign(this.state); s.title = this.title; return s; }
}
class Note extends WidgetType {
  constructor(text, press) { super(); this.text = text; this.press = press; }
  eq(o) { return o.text === this.text; }
  toDOM() { const s = document.createElement('span'); s.className = 't-note'; s.textContent = this.text; s.title = 'Show more in the Tests tab'; s.onmousedown = e => { e.preventDefault(); this.press(); }; return s; }
  ignoreEvent() { return true; }
}
const lineNotes = (l, doc) => Decoration.set(l.filter(([line]) => line <= doc.lines).map(([line, text, press]) => Decoration.widget({ widget: new Note(text, press), side: 9 }).range(doc.line(line).to)), true);
const setMarks = StateEffect.define(), setNotes = StateEffect.define();
const notes = StateField.define({
  create: () => Decoration.none,
  update(d, tr) {
    if (tr.docChanged) {      // a note goes as soon as its own line is changed
      const lines = new Set(); tr.changes.iterChangedRanges((_a, _b, from, to) => { for (let n = tr.state.doc.lineAt(from).number; n <= tr.state.doc.lineAt(to).number; n++) lines.add(n); });
      d = d.map(tr.changes).update({ filter: from => !lines.has(tr.state.doc.lineAt(from).number) });
    }
    for (const e of tr.effects) if (e.is(setNotes)) d = lineNotes(e.value, tr.state.doc);
    return d;
  },
  provide: f => EditorView.decorations.from(f),
});

export default ctx => {
  const { $, el, call, send, say, attempt, base, dirOf, docs } = ctx;
  let files = [], listed = false, stale = true, results = new Map(), broken = new Map(), classes = new Map(), notices = [], loose = '', run = null, runs = 0, chosen = null, folded = new Set(), timer = 0, drawing = 0;
  const title = t => (t.cls ? t.cls.split('.').pop() + '.' : '') + t.name;

  /* ---------- the tab ---------- */
  const btn = (text, title, onclick, cls = 'small') => el('button', { className: cls, textContent: text, title, onclick });
  const all = btn('Run all', 'Run all the tests (⇧⌘T)', () => start(null), 'primary'), again = btn('Run failed', 'Run only the tests that failed', () => runFailed()), stop = btn('Stop', 'Stop the tests', () => send('testsStop'));
  const sum = el('p', { id: 't-sum', aria: { role: 'status' } }), bar = el('div', { id: 't-bar', hidden: true }, el('i')), about = el('div', { id: 't-about' }), tree = el('ul', { id: 't-tree', aria: { role: 'tree', label: 'Tests' } }), info = el('div', { id: 't-info', hidden: true, aria: { role: 'region', label: 'About this test' } });
  const more = btn('New test file…', 'Make a test file for the open file', () => newTest());
  $('views').append(el('button', { textContent: 'Tests', onclick: () => open(), aria: { role: 'tab', selected: 'false' } })); $('views').lastChild.dataset.view = 'tests';
  $('side').append(el('section', { id: 'v-tests', hidden: true }, el('div', { className: 'pad', id: 't-head' }, el('div', { className: 'row' }, all, again, stop, more), bar, sum), about, tree, info));
  const showing = () => !$('v-tests').hidden;
  function open() { ctx.view('tests'); if (stale) list(); draw(); }

  const list = async () => {
    if (!ctx.folder) return; stale = false; const was = ctx.folder;
    try { const l = await call('testsList'); if (was !== ctx.folder) return; files = l; listed = true; tidy(); draw(); marks(); } catch (e) { if (was === ctx.folder) say(e.message, true); }
  };
  // Forgets the results of tests that are no longer there.
  function tidy() {
    const there = new Set(files.flatMap(f => f.groups.flatMap(g => g.tests.map(t => keyOf(f.path, g.cls, t.name)))));
    for (const k of results.keys()) if (!there.has(k)) results.delete(k);
    for (const p of broken.keys()) if (!files.some(f => f.path === p)) broken.delete(p);
  }
  const testOf = (path, cls, name) => results.get(keyOf(path, cls, name)), stateOf = (path, cls, name) => testOf(path, cls, name)?.state || 'none';
  const sumUp = states => ['running', 'queued', 'failed'].find(s => states.includes(s)) || (states.includes('none') ? 'none' : states.includes('passed') ? 'passed' : states.length ? 'skipped' : 'none');
  const groupState = (f, g) => classes.has(f.path + '\n' + g.cls) ? 'failed' : sumUp(g.tests.map(t => stateOf(f.path, g.cls, t.name)));
  const fileState = f => broken.has(f.path) ? 'failed' : sumUp(f.groups.map(g => groupState(f, g)));
  function counts(only) {
    const n = { passed: 0, failed: 0, skipped: 0, none: 0, left: 0, ms: 0 };
    for (const [k, r] of results) if (!only || only.has(k)) { n[r.state === 'queued' || r.state === 'running' ? 'left' : r.state]++; n.ms += r.ms || 0; }
    return n;
  }
  const words = n => [n.passed || n.failed || !n.none ? `${n.passed} passed` : '', n.failed ? `${n.failed} failed` : '', n.skipped ? `${n.skipped} skipped` : '', n.none ? `${n.none} didn’t run` : ''].filter(Boolean).join(', ');

  // A button must not be swapped for a new one between pressing it and letting go, or the click is lost.
  let held = false; $('v-tests').addEventListener('pointerdown', () => { held = true; }, true);
  for (const e of ['pointerup', 'pointercancel', 'blur']) addEventListener(e, () => { if (held) { held = false; setTimeout(draw); } }, true);
  function draw() {
    if (drawing) return; drawing = requestAnimationFrame(() => { drawing = 0; paint(); });
  }
  function paint() {
    if (!showing() || held) return;
    const n = counts(run?.going), size = run?.going?.size ?? results.size, total = files.reduce((s, f) => s + f.groups.reduce((s, g) => s + g.tests.length, 0), 0), done = n.passed + n.failed + n.skipped + n.none;
    all.disabled = !total || !!run; again.disabled = !!run || !(n.failed + n.none); stop.hidden = !run; more.hidden = !!run;
    sum.setAttribute('aria-live', run ? 'off' : 'polite'); sum.className = !run && n.failed + n.none ? 'bad' : '';
    sum.textContent = run ? (run.stage && !done ? run.stage : `${done} of ${size} done` + (n.failed ? `, ${n.failed} failed` : '')) : done ? words(n) + (n.ms >= 1 ? ` in ${took(n.ms)}` : '') : total ? many(total, 'test') : '';
    bar.hidden = !run && !done; bar.className = n.failed || !run && n.none ? 'failed' : ''; bar.firstChild.style.width = `${size ? done / size * 100 : 0}%`;
    const slow = run && Date.now() - run.heard > 6000 && [...results.values()].find(r => r.state === 'running');
    about.replaceChildren(...[...notices.map(notice), ...(slow ? [el('p', { textContent: `${title(slow)} is still running. If it never ends, press Stop.` })] : []), ...(listed && !total ? [el('p', { textContent: 'No tests found in this folder.' }), el('p', { textContent: 'A test is a small piece of code that checks another piece. Open the file you want to test, then press New test file.' })] : [])]);
    const out = [], had = tree.contains(document.activeElement) && document.activeElement.dataset.key, top = tree.scrollTop;
    const row = (depth, key, state, name, { ms, tip = name, kids = null, go, press, note = '' }) => {
      const b = el('button', { className: 'open', title: tip, onclick: press, aria: { role: 'treeitem', label: [name, note, SAID[state], took(ms)].filter(Boolean).join(', '), ...(kids === null ? {} : { expanded: kids }), ...(chosen === key ? { current: 'true' } : {}) } },
        el('span', { className: 'tw', textContent: kids === null ? '' : kids ? '▾' : '▸' }), sign(state), name, ...(note ? [el('small', { textContent: note })] : []));
      b.style.paddingLeft = 4 + depth * 12 + 'px'; b.dataset.key = key;
      out.push(el('li', { className: 'node' + (chosen === key ? ' on' : '') }, b, ...(ms === undefined ? [] : [el('span', { className: 't-ms', textContent: took(ms) })]), ...(go ? [el('button', { className: 'act', textContent: 'Run', onclick: () => start([go]), aria: { label: `Run ${name}` } })] : [])));
    };
    const fold = key => () => { folded.has(key) ? folded.delete(key) : folded.add(key); draw(); };
    for (const f of files) {
      const key = f.path, twin = files.some(o => o !== f && base(o.path) === base(f.path)), kids = !folded.has(key);
      row(0, key, fileState(f), base(f.path), { tip: f.path, note: twin || dirOf(f.path) ? dirOf(f.path) : '', kids, go: { path: f.path }, press: broken.has(key) ? () => choose(key) : fold(key) });
      if (!kids) continue;
      for (const g of f.groups) {
        const gk = f.path + '\n' + g.cls, inner = g.cls ? 2 : 1, state = groupState(f, g); if (!g.tests.length) continue;
        if (g.cls) { row(1, gk, state, g.cls.replaceAll('.', ' › '), { kids: !folded.has(gk), go: { path: f.path, cls: g.cls }, press: classes.has(gk) ? () => choose(gk) : fold(gk) }); if (folded.has(gk)) continue; }
        for (const t of g.tests) {
          const k = keyOf(f.path, g.cls, t.name), r = results.get(k), state = r?.state || 'none', parts = r?.parts || [], shown = parts.length && folded.has(k) !== (state === 'failed');
          row(inner, k, state, r?.title || t.name, { ms: r?.ms, tip: r?.title ? t.name : title({ cls: g.cls, name: t.name }), kids: parts.length ? !!shown : null, go: { path: f.path, cls: g.cls, name: t.name }, press: () => { if (chosen === k && parts.length) fold(k)(); choose(k); } });
          if (shown) for (const p of parts.slice(0, 200)) row(inner + 1, k + '\n' + p.part, p.state, p.part, { ms: p.ms, press: () => choose(k + '\n' + p.part) });
        }
      }
    }
    tree.replaceChildren(...out); tree.scrollTop = top; tree.hidden = !out.length;
    if (had) [...tree.querySelectorAll('.open')].find(b => b.dataset.key === had)?.focus();
  }
  function notice(x) {
    return el('div', { className: 't-notice' }, el('p', { textContent: x.text }), ...(x.hint ? [el('p', { textContent: x.hint })] : []), ...(x.command ? [command(x.command)] : []), ...(x.full ? [folding(x.label || 'Full message', x.full)] : []));
  }
  const command = c => el('div', { className: 't-command' }, el('code', { textContent: c }), btn('Run this command', 'Types it into the terminal for you', () => ctx.inTerminal('Terminal', c)));
  const folding = (label, text, open) => el('details', { open: !!open }, el('summary', { textContent: label }), el('pre', { textContent: text }));
  tree.onkeydown = e => {
    const at = e.target.closest('.open'); if (!at) return; const rows = [...tree.querySelectorAll('.open')], i = rows.indexOf(at), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); rows[to]?.focus(); }
    else if (e.key === 'ArrowRight' && at.getAttribute('aria-expanded') === 'false' || e.key === 'ArrowLeft' && at.getAttribute('aria-expanded') === 'true') { e.preventDefault(); const k = at.dataset.key; folded.has(k) ? folded.delete(k) : folded.add(k); draw(); }
  };

  /* ---------- one test ---------- */
  // The line in the test itself, and the line in the student's other code that broke, if that is somewhere else.
  const lineIn = (fail, path) => fail?.frames?.find(f => f.path === path) || null, whereOf = r => lineIn(r.fail, r.path) || lineIn(r.fail, r.from) || r.fail?.frames?.[0] || null;
  const link = (at, text = `${base(at.path)}, line ${at.line}`) => el('button', { className: 't-link', textContent: text, onclick: () => ctx.open(at.path, at.line) });
  function values(e, g) {
    const [start, [x, y], end] = difference(e.v, g.v), cut = (s, tail) => s.length > 60 ? tail ? '…' + s.slice(-57) : s.slice(0, 57) + '…' : s;
    const seen = s => s.replace(/ /g, '·').replace(/\t/g, '⇥').replace(/\n/g, '↵\n'), line = (label, mid) => [el('dt', { textContent: label }), el('dd', {}, el('span', { textContent: cut(start, true) }), el('mark', { className: mid ? '' : 'gap', textContent: seen(mid.length > 2000 ? mid.slice(0, 2000) + '…' : mid), title: mid ? 'The part that is different' : 'Nothing here' }), el('span', { textContent: cut(end) }))];
    return el('dl', { className: 't-values' }, ...line('Expected', x), ...line('Got', y));
  }
  function failure(f, lang, path) {
    const w = why(f, lang), here = lineIn(f, path) || f.frames?.[0], deep = f.frames?.[0] && !f.wrong && f.frames[0].path !== here?.path ? f.frames[0] : null;
    return [el('p', { className: 't-why', textContent: w.text }), ...(w.note ? [el('p', { className: 't-own', textContent: `“${w.note}”` })] : []), ...(w.expected && w.actual ? [values(w.expected, w.actual)] : []), ...(w.hint ? [el('p', { textContent: w.hint })] : []),
      ...(here || deep ? [el('p', {}, ...(deep ? ['It went wrong in ', link(deep), ', called from ', link(here)] : [link(here)]))] : [])];
  }
  function choose(key, quiet) {
    chosen = key; const [path, cls, name, part] = key.split('\n'), f = files.find(f => f.path === path), lang = langOf(path), r = name && testOf(path, cls, name), bad = broken.get(path), set = classes.get(path + '\n' + cls), out = []; let at = null;
    if (!name && cls === undefined || name && bad && !r?.fail) {
      out.push(el('h2', { textContent: base(path) }));
      if (bad?.errors) { out.push(el('p', { textContent: bad.errors.every(e => e.path !== path) ? 'These tests couldn’t run, because the code they test has mistakes in it.' : 'These tests couldn’t run, because the file has mistakes in it.' }), ...bad.errors.map(e => el('div', { className: 't-error' }, el('p', { className: 't-why', textContent: e.message }), ...(e.path ? [link(e)] : []))), folding('Java’s own words', bad.errors.map(e => `${e.path}:${e.line}: ${e.original}`).join('\n\n'))); at = bad.errors[0].path ? bad.errors[0] : null; }
      else if (bad?.fail) { const w = unloaded(bad.fail, path); at = bad.fail.frames?.[0]; out.push(el('p', { className: 't-why', textContent: w.text }), ...(w.hint ? [el('p', { textContent: w.hint })] : []), ...(w.command ? [command(w.command)] : []), ...(at ? [el('p', {}, link(at))] : []), folding('Full message', bad.fail.trace || bad.fail.message || '')); }
      else if (bad) out.push(el('p', { className: 't-why', textContent: bad.message }));
    } else if (!name) {
      out.push(el('h2', { textContent: cls.replaceAll('.', ' › ') })); if (set) { out.push(el('p', { textContent: 'The code that runs around these tests went wrong, so some didn’t run.' }), ...failure(set, lang, path), folding('Full message', set.trace || '')); at = lineIn(set, path); }
    } else {
      const one = part && r?.parts.find(p => p.part === part), x = one || r, test = f?.groups.find(g => g.cls === cls)?.tests.find(t => t.name === name), first = !one && r?.parts.find(p => p.fail), fail = x?.fail || first?.fail, state = x?.state || 'none';
      const head = el('h2', {}, sign(state), `${title({ cls, name })}${one ? ': ' + part : ''} `, el('small', { textContent: [SAID[state], took(x?.ms)].filter(Boolean).join(', ') })); out.push(head);
      if (first && !x.fail) out.push(el('p', { textContent: `With ${first.part}:` }));
      if (fail) { out.push(...failure(fail, lang, path)); for (const m of (fail.more || []).slice(1)) out.push(el('div', { className: 't-error' }, ...failure(m, lang, path))); at = lineIn(fail, path) || lineIn(fail, test?.path) || fail.frames?.[0]; }
      if (x?.why) out.push(el('p', { textContent: x.why }));
      if (r?.out) out.push(folding('What it printed', r.out, true));
      if (fail?.trace) out.push(folding('Full message', fail.trace));
      at ||= test && { path: test.path || path, line: test.line };
    }
    info.replaceChildren(el('button', { className: 'x', textContent: '×', onclick: () => { chosen = null; info.hidden = true; draw(); }, aria: { label: 'Close' } }), ...out); info.hidden = false; info.scrollTop = 0; draw();
    if (at && !quiet) ctx.open(at.path, at.line);
  }
  const shown = key => { open(); choose(key, true); };

  /* ---------- running ---------- */
  const start = attempt(async targets => {
    if (!await ctx.saveAll()) return;
    for (const x of results.values()) if (x.state === 'queued' || x.state === 'running') x.state = 'none';
    const id = ++runs; run = { id, heard: Date.now(), stage: 'Getting ready…' }; notices = []; loose = '';
    const within = (path, cls) => !targets || targets.some(t => t.path === path && (t.cls === undefined || cls === undefined || t.cls === cls || cls.startsWith(t.cls + '.')));
    for (const k of broken.keys()) if (within(k)) broken.delete(k); for (const k of classes.keys()) if (within(...k.split('\n'))) classes.delete(k);
    ctx.emit('tests', 'start'); draw();
    clearInterval(timer); timer = setInterval(draw, 1000);
    try {
      const early = run.early = [], r = await call('testsRun', id, targets); if (run?.id !== id) return;
      files = r.list; listed = true; stale = false; tidy();
      if (!targets) results.clear(); run.going = new Set(r.going.map(t => keyOf(t.path, t.cls, t.name))); for (const t of r.going) results.set(keyOf(t.path, t.cls, t.name), { ...t, state: 'queued', parts: [], out: '', from: files.find(f => f.path === t.path)?.groups.find(g => g.cls === t.cls)?.tests.find(x => x.name === t.name)?.path });
      if (!r.going.length) say(targets ? 'That test isn’t there any more.' : 'No tests found in this folder.', true);
      run.early = null; for (const l of early) for (const ev of l) heard(ev);
      info.hidden = true; chosen = null; draw(); marks();
    } catch (e) { if (run?.id === id) finish(true); throw e; }
  });
  ctx.on('tests', (id, l) => { if (run?.id !== id) return; if (run.early) run.early.push(l); else { for (const ev of l) heard(ev); draw(); } });
  function heard(ev) {
    run.heard = ev.e === 'print' ? run.heard : Date.now(); const r = ev.name && testOf(ev.path, ev.cls, ev.name);
    if (ev.e === 'stage') run.stage = ev.text;
    else if (ev.e === 'start' && r) { run.now = r; if (r.state === 'queued') r.state = 'running'; if (ev.title && !ev.part) r.title = ev.title; }
    else if (ev.e === 'print') { const to = run.now; if (to) { if (to.out.length < 3e5) to.out += ev.text; } else if (loose.length < 3e5) loose += ev.text; }
    else if (ev.e === 'end' && r) {
      if (ev.part) { r.parts.push({ part: ev.part, state: ev.state, ms: ev.ms, fail: ev.fail, why: ev.why }); r.ms = (r.ms || 0) + (ev.ms || 0); } else { if (ev.ms !== undefined) r.ms = ev.ms; r.fail = ev.fail; r.why = ev.why; }
      r.state = ev.part || r.parts.length ? r.parts.some(p => p.state === 'failed') || ev.state === 'failed' ? 'failed' : 'passed' : ev.state;
    } else if (ev.e === 'class') { if (ev.state === 'failed') classes.set(ev.path + '\n' + (ev.cls || ''), ev.fail); }
    else if (ev.e === 'broken' || ev.e === 'cannot') for (const p of ev.paths || [ev.path]) { if (ev.e === 'broken') broken.set(p, ev); for (const x of results.values()) if (x.path === p) { x.state = 'none'; x.why = ev.message || ''; } }
    else if (ev.e === 'trouble') { const w = ev.fail.type === 'pytest' ? { text: 'pytest couldn’t start.', hint: 'Check pytest.ini, pyproject.toml or conftest.py in this folder.' } : why(ev.fail, ev.fail.lang || 'java'); notices.push({ odd: true, text: ev.fail.type === 'exit' ? 'The tests ended before the first one could start.' : w.text, hint: ev.fail.type === 'exit' ? 'Run them again. If it keeps happening, the message below says more.' : w.hint, full: ev.fail.trace || ev.fail.message }); }
    else if (ev.e === 'nopytest' && !notices.some(n => n.command)) notices.push({ text: 'Some of these tests are written for pytest, which isn’t installed.', hint: 'Install it with this command, then run the tests again.', command: ev.command });
    if (ev.e === 'cannot' && !notices.some(n => n.text === ev.message)) notices.push({ text: ev.message });
    if (ev.e === 'over') finish(ev.stopped);
  }
  function finish(stopped) {
    clearInterval(timer); const { going } = run; run = null;
    for (const r of results.values()) if (r.state === 'queued' || r.state === 'running') { r.why = r.state === 'running' ? 'You stopped this one before it finished.' : 'Stopped before its turn.'; r.state = 'none'; }
    const n = counts(going || new Set()), bad = n.failed + n.none; if (going?.size) say((stopped ? 'Stopped. ' : 'Tests: ') + words(n) + '.', !stopped && bad > 0);
    const silent = notices.find(n => n.odd); if (loose.trim() && silent) silent.full = [loose.trim(), silent.full].filter(Boolean).join('\n\n'); else if (loose.trim() && broken.size) notices.push({ text: 'Something was printed while the files were being loaded.', label: 'What was printed', full: loose });
    draw(); marks(); ctx.emit('tests', 'end', { passed: n.passed, failed: stopped ? n.failed : bad });
    // With one thing wrong there is no need to go looking for it.
    const first = [...results].filter(([k, r]) => going?.has(k) && r.state === 'failed').map(x => x[1]); if (showing() && !stopped) { if (first.length === 1 && !broken.size) choose(keyOf(first[0].path, first[0].cls, first[0].name), true); else if (!first.length && broken.size === 1) choose([...broken.keys()][0], true); }
  }
  function runFailed() {
    const l = [...results.values()].filter(r => r.state === 'failed' || r.state === 'none'); if (!l.length) return say('No tests have failed.');
    return start(l.map(({ path, cls, name }) => ({ path, cls, name })));
  }

  /* ---------- marks beside the code ---------- */
  const isFile = k => { const d = docs.get(k); return d && !d.diff && !d.pane && !!langOf(d.path); };
  // What can be run in this text as it stands. What a class takes over from another file is known from the last look at the folder.
  function inText(path, text) {
    const raw = findTests(path, text); if (!raw.groups.length) return [];
    const now = runnable(new Map([[path, raw]]))[0]?.groups || [], saved = files.find(f => f.path === path)?.groups || [];
    return raw.groups.map(g => {
      const a = now.find(x => x.cls === g.cls), b = saved.find(x => x.cls === g.cls); if (!a && !b) return null;
      return { ...g, tests: g.tests.filter(t => [a, b].some(x => x?.tests.some(y => y.name === t.name && !y.path))) };
    }).filter(Boolean);
  }
  function marksFor(path, doc) {
    const out = [], put = (line, state, what, target) => out.push({ line, mark: Object.assign(new Mark(state, `${what}${state === 'none' ? '' : ` (${SAID[state]})`}`), { target }) });
    for (const g of inText(path, doc.toString())) {
      const f = files.find(f => f.path === path), known = f?.groups.find(x => x.cls === g.cls);
      if (g.cls) put(g.line, known ? broken.has(path) ? 'none' : known.tests.length ? groupState(f, known) : 'none' : 'none', `Run the tests in ${g.cls}`, { path, cls: g.cls });
      for (const t of g.tests) put(t.line, stateOf(path, g.cls, t.name), `Run ${t.name}`, { path, cls: g.cls, name: t.name });
    }
    const had = new Set(); return RangeSet.of(out.filter(x => !had.has(x.line) && had.add(x.line)).map(x => x.mark.range(doc.line(x.line).from)), true);
  }
  function notesFor(path, doc) {
    const out = new Map(), put = (at, text, key) => { if (at && at.path === path && !out.has(at.line) && at.line <= doc.lines) out.set(at.line, [at.line, text.length > 110 ? text.slice(0, 108) + '…' : text, () => shown(key)]); };
    for (const r of results.values()) if (r.state === 'failed') {
      const key = keyOf(r.path, r.cls, r.name), fails = r.fail ? [[r.fail, key]] : r.parts.filter(p => p.fail).map(p => [p.fail, key + '\n' + p.part]);
      for (const [f, k] of fails) for (const x of f.more?.length ? f.more : [f]) { const w = why(x, langOf(r.path)); put(lineIn(x, r.path) || whereOf(r), w.text, k); if (!x.wrong) put(x.frames?.[0], w.text, k); }
    }
    return [...out.values()];
  }
  const field = path => StateField.define({
    create: state => state.readOnly ? RangeSet.empty : marksFor(path, state.doc),
    update(set, tr) { set = set.map(tr.changes); for (const e of tr.effects) if (e.is(setMarks)) set = e.value; return set; },
    provide: f => EditorView.editorAttributes.from(f, set => set.size ? { class: 'has-tests' } : {}),
  });
  function marks(only) {
    for (const k of ctx.tabs) {
      if (!isFile(k) || only && k !== only) continue; const s = ctx.stateOf(k), { path } = docs.get(k);
      const effects = [setMarks.of(marksFor(path, s.doc)), ...(only ? [] : [setNotes.of(notesFor(path, s.doc))])];
      if (k === ctx.active) ctx.editor.view.dispatch({ effects }); else docs.get(k).state = s.update({ effects }).state;
    }
  }
  let typing = 0; const later = () => { clearTimeout(typing); typing = setTimeout(() => marks(ctx.active), 350); };

  function here() {
    const k = ctx.active; if (!k || !isFile(k)) return say('Open a file with tests in it first.', true);
    const s = ctx.stateOf(k), { path } = docs.get(k), line = s.doc.lineAt(s.selection.main.head).number, l = inText(path, s.doc.toString()); if (!l.length) return say(`There are no tests in ${base(path)}.`, true);
    const inside = x => line >= x.from && line <= x.to, groups = l.filter(g => !g.cls || inside(g)).sort((a, b) => (b.from || 0) - (a.from || 0));
    for (const g of groups) { const t = g.tests.find(inside); if (t) return start([{ path, cls: g.cls, name: t.name }]); }
    const g = groups.find(g => g.cls); return start([g ? { path, cls: g.cls } : { path }]);
  }

  /* ---------- a new test file ---------- */
  const newTest = attempt(async () => {
    const d = ctx.cur(), from = d && !d.diff && langOf(d.path) ? d.path : null; if (!from) return say('Open the Java or Python file you want to test first.', true);
    const lang = langOf(from), dir = dirOf(from), name = base(from).replace(/\.\w+$/, ''), text = ctx.textOf(ctx.active); if (files.some(f => f.path === from)) return say('This file already has tests in it.', true);
    const there = await call('walk'), under = p => there.some(f => f.startsWith(p)), join = (...l) => l.filter(Boolean).join('/'); let path;
    if (lang === 'java') {
      const { root, src } = javaPlan(from, text), up = dirOf(root), places = /(^|\/)src\/main\/java$/.test(root) ? [root.replace(/main\/java$/, 'test/java')] : base(root) === 'src' ? [join(up, 'test'), join(up, 'tests')].filter(p => under(p + '/')) : [];
      path = join(places[0] ?? root, dirOf(src), name + 'Test.java');
    } else path = join(under(join(dir, 'tests') + '/') ? join(dir, 'tests') : dir, `test_${name.replace(/\W+/g, '_')}.py`);
    const r = await ctx.ask({ title: 'New test file', text: `It starts with one empty test for ${base(from)}.`, fields: [{ label: 'Name', value: path }], yes: 'Create', check: n => !n.endsWith('.' + (lang === 'java' ? 'java' : 'py')) ? `End the name with .${lang === 'java' ? 'java' : 'py'}.` : there.includes(n) ? 'There is already a file with that name.' : lang === 'java' && !/^[A-Za-z_$][\w$]*\.java$/.test(base(n)) ? 'Java class names can only have letters, numbers and _ in them.' : '' });
    if (!r) return;
    await call('create', r[0], false); await call('write', r[0], lang === 'java' ? javaTest(base(r[0]).slice(0, -5), javaPlan(from, text).name) : pythonTest(from, name, text), 0);
    await list(); await ctx.open(r[0]); const { doc } = ctx.editor.view.state, line = doc.toString().split('\n').findIndex(l => /Arrange/.test(l)) + 1; ctx.editor.goTo(line);
  });
  const javaTest = (name, full) => `${full.includes('.') ? `package ${full.slice(0, full.lastIndexOf('.'))};\n\n` : ''}import org.junit.jupiter.api.Test;\n\nimport static org.junit.jupiter.api.Assertions.*;\n\nclass ${name} {\n\n    @Test\n    void firstTest() {\n        // Arrange: set up what the test needs\n\n        // Act: call the method you are testing\n\n        // Assert: check the answer, with assertEquals(expected, actual) for example\n\n    }\n}\n`;
  function pythonTest(from, name, text) {
    const ok = /^[A-Za-z_]\w*$/.test(name), like = files.some(f => f.pytest), first = text.match(/^(?:class|def)\s+([A-Za-z]\w*)/m)?.[1], bring = !ok ? `# Rename ${base(from)} so its name has no spaces or dashes, then import it here.\n` : first ? `from ${name} import ${first}\n` : `import ${name}\n`;
    const body = (pad, how) => `${pad}# Arrange: set up what the test needs\n\n${pad}# Act: call the code you are testing\n\n${pad}# Assert: check the answer, with ${how} for example\n${pad}pass\n`, title = name.split(/[^A-Za-z0-9]+/).map(w => w[0]?.toUpperCase() + w.slice(1)).join('');
    return like ? `${bring}\n\ndef test_first():\n${body('    ', 'assert answer == expected')}` : `import unittest\n\n${bring}\n\nclass Test${title}(unittest.TestCase):\n\n    def test_first(self):\n${body('        ', 'self.assertEqual(answer, expected)')}\n\nif __name__ == "__main__":\n    unittest.main()\n`;
  }

  ctx.on('changed', () => { stale = true; if (showing() && !run || ctx.active && isFile(ctx.active) && files.length) list(); });
  return {
    extensions(path) {
      if (!langOf(path)) return []; const f = field(path);
      return [f, notes.init(s => s.readOnly ? Decoration.none : lineNotes(notesFor(path, s.doc), s.doc)), gutter({ class: 'cm-tests', markers: v => v.state.field(f), domEventHandlers: { mousedown(view, line, e) { if (e.button) return false; let hit = null; view.state.field(f).between(line.from, line.from, (_a, _b, m) => { hit = m.target; }); if (hit) start([hit]); return !!hit; } } }),
        EditorView.updateListener.of(u => { if (u.docChanged && !u.state.facet(EditorState.readOnly)) later(); })];
    },
    // JUnit tests have no main method, so for them Run means this.
    runs(path) { if (langOf(path) !== 'java') return false; const text = ctx.textOf(path); if (/\bvoid\s+main\s*\(/.test(text) || !inText(path, text).length) return false; open(); start([{ path }]); return true; },
    commands: { tests: open, testsAll: () => { open(); return start(null); }, testHere: () => here(), testsFailed: () => { open(); return runFailed(); }, testsStop: () => send('testsStop'), newTest },
    names: [['Show Tests', 'tests'], ['Run All Tests', 'testsAll', '⇧⌘T'], ['Run Test at Cursor', 'testHere', '⇧⌘R'], ['Run Failed Tests', 'testsFailed'], ['Stop Tests', 'testsStop'], ['New Test File', 'newTest']],
    needsFolder: ['tests', 'testsAll', 'testHere', 'testsFailed', 'newTest'],
    on: {
      show(k) { if (k && isFile(k) && !listed) list(); },
      folder() { if (run) { clearInterval(timer); run = null; ctx.emit('tests', 'end', { passed: 0, failed: 0 }); } files = []; listed = false; stale = true; results = new Map(); broken = new Map(); classes = new Map(); notices = []; loose = ''; chosen = null; folded = new Set(); info.hidden = true; tree.replaceChildren(); },
    },
  };
};
