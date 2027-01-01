// Problems shown as you type, suggestions after a dot, types on hover and Go to Definition, for Python and Java.
// The checking itself is in ../main/check.js. Without it (no Java installed, say) the plain word suggestions stay.
import { Prec, StateEffect, StateField, RangeSet } from '@codemirror/state';
import { EditorView, GutterMarker, gutterLineClass, hoverTooltip, tooltips } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { autocompletion, insertBracket, pickedCompletion } from '@codemirror/autocomplete';
import { linter, setDiagnostics, forEachDiagnostic, nextDiagnostic } from '@codemirror/lint';

const NEW = 800, HERE = 2000;       // how long typing must pause before a new problem appears, elsewhere and on the line being typed
const langOf = path => /\.py$/i.test(path) ? 'py' : /\.java$/i.test(path) ? 'java' : '';
const mac = /^Mac/.test(navigator.platform), WORD = /[\w$\u00aa-\uffff]*/;

// Problem lines get a coloured line number, so the breakpoint column is left alone.
const marks = Object.fromEntries(['error', 'warning'].map(k => [k, new class extends GutterMarker { elementClass = 'line-' + k; }()]));
const setMarks = StateEffect.define();
const badLines = StateField.define({
  create: () => RangeSet.empty,
  update(set, tr) { set = set.map(tr.changes); for (const e of tr.effects) if (e.is(setMarks)) set = RangeSet.of(e.value.map(([at, k]) => marks[k].range(at)), true); return set; },
  provide: f => gutterLineClass.from(f),
});

function withImport(state, full) {
  const text = state.doc.toString(), pkg = full.slice(0, full.lastIndexOf('.')).replaceAll('.', '\\.');
  if (new RegExp(`^\\s*import\\s+${pkg}\\.(\\*|${full.split('.').pop()})\\s*;`, 'm').test(text)) return null;
  const last = [...text.matchAll(/^[ \t]*import\s[^;\n]*;/gm)].pop(), first = text.match(/^[ \t]*package\s[^;\n]*;/m);
  if (last) return { from: last.index + last[0].length, insert: `\nimport ${full};` };
  return first ? { from: first.index + first[0].length, insert: `\n\nimport ${full};` } : { from: 0, insert: `import ${full};\n\n` };
}

export default ctx => {
  const { $, el, docs } = ctx, known = new Map();       // path -> { doc, version, list } as last sent for checking
  let version = 0, typed = 0, sending = 0, showing = 0, state = {};
  const file = k => { const d = docs.get(k); return d && !d.diff && !d.pane && !d.clash ? langOf(d.path) : ''; };
  const lang = () => ctx.active ? file(ctx.active) : '';

  /* ---------- keeping the checker up to date ---------- */
  function sync(only) {
    for (const k of ctx.tabs) {
      if (only && k !== only || !file(k)) continue;
      const { doc } = ctx.stateOf(k); if (known.get(k)?.doc === doc) continue;
      known.set(k, { doc, version: ++version, list: null }); ctx.send('checkText', k, version, doc.toString(), ctx.active);
    }
    if (!only) for (const k of [...known.keys()]) if (!ctx.tabs.includes(k) || !file(k)) { known.delete(k); ctx.send('checkClose', k); }
  }
  const soon = (t = 300) => { clearTimeout(sending); sending = setTimeout(sync, t); };
  ctx.on('problems', (k, v, list) => { const d = known.get(k); if (d?.version === v) { d.list = list; apply(k); } });
  ctx.on('checkState', (l, s) => { state[l] = s; draw(); });

  function apply(k) {
    const d = known.get(k), s = file(k) && ctx.stateOf(k); if (!s || !d?.list || s.doc !== d.doc) return;      // older than the text: a newer answer is on its way
    const line = at => s.doc.lineAt(Math.min(at, s.doc.length)).number, quiet = k === ctx.active ? Date.now() - typed : Infinity, here = line(s.selection.main.head), had = new Set();
    let wait = 0; forEachDiagnostic(s, (p, from) => had.add(line(from) + p.message));
    // What is still being typed is nearly always "wrong", so new problems wait for a pause. Fixed ones go at once.
    const list = d.list.filter(p => {
      const need = line(p.from) <= here && line(p.to) >= here ? HERE : NEW;
      if (quiet >= need || had.has(line(p.from) + p.message)) return true;
      wait = Math.min(wait || Infinity, need - quiet); return false;
    }).map(p => ({ from: Math.min(p.from, s.doc.length), to: Math.min(p.to, s.doc.length), severity: p.severity, message: p.message, renderMessage: () => el('div', {}, p.message, ...(p.original ? [el('small', { textContent: 'Java’s words: ' + (p.original.length > 150 ? p.original.slice(0, 147) + '…' : p.original) })] : [])),
      ...(p.import ? { actions: [{ name: 'Import ' + p.import, apply(view) { const c = withImport(view.state, p.import); if (c) view.dispatch({ changes: c }); view.focus(); } }] } : {}) }));
    const bad = new Map(); for (const p of list) { const at = s.doc.lineAt(p.from).from; if (bad.get(at) !== 'error') bad.set(at, p.severity); }
    const specs = [setDiagnostics(s, list), { effects: setMarks.of([...bad]) }];
    if (k === ctx.active) ctx.editor.view.dispatch(...specs); else docs.get(k).state = s.update(...specs).state;
    if (k === ctx.active) { clearTimeout(showing); if (wait) showing = setTimeout(() => apply(k), wait + 20); }
    draw();
  }

  /* ---------- the count in the status bar, and the list ---------- */
  const button = el('button', { id: 'problems', hidden: true, onclick: () => list.hidden ? openList() : closeList(), aria: { haspopup: 'dialog', expanded: 'false' } });
  const list = el('div', { id: 'problem-list', hidden: true, aria: { role: 'dialog', label: 'Problems' } });
  $('branch').after(button); document.body.append(list);
  const NOTE = { missing: ['No Java found', 'To see mistakes as you type, Tinker needs Java on this Mac. Install a JDK, such as the one from adoptium.net, and it starts by itself. Suggestions still use the words in your file.'], stopped: ['Checking has stopped', 'The checker kept stopping, so it was turned off. Open the folder again to restart it.'] };
  function all() {
    const out = [];
    for (const k of [ctx.active, ...ctx.tabs.filter(t => t !== ctx.active)]) if (k && file(k)) { const s = ctx.stateOf(k); forEachDiagnostic(s, (p, from) => out.push({ k, from, line: s.doc.lineAt(from).number, severity: p.severity, message: p.message })); }
    return out;
  }
  function draw() {
    const l = lang(), found = all(), note = NOTE[state[l]], n = found.length; if (!list.hidden && ctx.tabs.length) openList(true);
    button.hidden = !n && !l; button.className = found.some(p => p.severity === 'error') ? 'error' : n ? 'warning' : '';
    button.textContent = n ? `${n} problem${n === 1 ? '' : 's'}` : note ? note[0] : known.get(ctx.active)?.list ? 'No problems' : 'Checking…';
    button.title = n ? 'Show the problems' : note ? note[1] : '';
    if (!l && !n) closeList();
  }
  function openList(again) {
    const found = all(), note = NOTE[state[lang()]], many = new Set(found.map(p => p.k)).size > 1 || found.some(p => p.k !== ctx.active), at = [...list.querySelectorAll('button')].indexOf(document.activeElement);
    list.replaceChildren(...(found.length ? found.map(p => el('button', { className: p.severity, onclick: () => { closeList(); jump(p); } }, el('i', { textContent: p.severity === 'error' ? '✕' : '!', aria: { label: p.severity === 'error' ? 'Error' : 'Warning', role: 'img' } }), el('span', { textContent: p.message }), el('em', { textContent: (many ? ctx.base(p.k) + ', ' : '') + 'line ' + p.line }))) : [el('p', { textContent: note ? note[1] : 'No problems in the open files.' })]));
    list.hidden = false; button.setAttribute('aria-expanded', 'true');
    const r = button.getBoundingClientRect(); list.style.left = Math.max(6, Math.min(r.left, innerWidth - list.offsetWidth - 6)) + 'px'; list.style.bottom = innerHeight - r.top + 4 + 'px';
    if (!again || at >= 0) (list.children[Math.min(Math.max(at, 0), list.children.length - 1)]).focus?.();
  }
  function closeList() { if (list.hidden) return; list.hidden = true; button.setAttribute('aria-expanded', 'false'); }
  list.onkeydown = e => {
    if (e.key === 'Escape') { closeList(); ctx.active ? ctx.editor.view.focus() : button.focus(); }
    const by = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key]; if (by) { e.preventDefault(); document.activeElement[by]?.focus(); }
  };
  addEventListener('pointerdown', e => { if (!list.contains(e.target) && e.target !== button) closeList(); });
  addEventListener('blur', closeList);
  function goTo(pos) { const v = ctx.editor.view, at = Math.min(pos, v.state.doc.length); v.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) }); v.focus(); }
  function jump(p) { if (!docs.has(p.k)) return; if (p.k !== ctx.active) ctx.show(p.k); goTo(p.from); }

  /* ---------- asking about a place in the file ---------- */
  async function ask(op, pos) {
    const k = ctx.active; if (!file(k)) return null; sync(k); const d = known.get(k);
    const r = await ctx.call('checkAsk', op, k, d.version, d.doc.toString(), pos).catch(() => null);
    return k === ctx.active && ctx.stateOf(k).doc === d.doc || op === 'complete' ? r : null;
  }
  const quietPlace = (s, pos) => { const n = syntaxTree(s).resolveInner(pos, -1); return /Comment|^String|String$|TextBlock|CharacterLiteral/.test(n.name) && n.to >= pos && n.from < pos; };

  // The editor's own suggestions: shortcuts such as sout, and words already in the file.
  async function plain(c) {
    const got = (await Promise.all(c.state.languageDataAt('autocomplete', c.pos).map(s => typeof s === 'function' ? s(c) : { from: c.matchBefore(WORD)?.from ?? c.pos, options: s }))).filter(Boolean);
    if (!got.length) return null;
    const had = new Set(), same = got.filter(g => g.from === got[0].from);
    return { from: got[0].from, options: same.flatMap(g => g.options).filter(o => !had.has(o.label) && had.add(o.label)), validFor: /^[\w$\u00aa-\uffff]*$/ };
  }
  function put(o) {      // finishes a chosen Java name: its brackets, and its import if it needs one
    return (view, completion, from, to) => {
      const { state } = view, ref = state.sliceDoc(Math.max(0, from - 2), from) === '::', call = ref || state.sliceDoc(to, to + 1) === '(' ? '' : o.call || '';
      const extra = o.import && withImport(state, o.import), moved = extra ? extra.insert.length : 0, text = o.label + (call.startsWith('<>') ? '<>' : '') + (call === '()' ? '()' : '');
      view.dispatch({ changes: [...(extra ? [extra] : []), { from, to, insert: text }], selection: { anchor: from + moved + text.length }, scrollIntoView: true, userEvent: 'input.complete', annotations: pickedCompletion.of(completion) });
      if (!call.endsWith('(…)')) return;
      const at = view.state.selection.main.head;
      view.dispatch(insertBracket(view.state, '(') || { changes: { from: at, insert: '()' }, selection: { anchor: at + 1 } });
    };
  }
  async function explain(n, label) {
    const r = await ctx.call('checkExplain', n, label).catch(() => null);
    return r && (r.code || r.doc) ? card(r) : null;
  }
  const card = r => el('div', { className: 'about' }, ...(r.code ? [el('code', { textContent: r.code })] : []), ...(r.doc ? [el('p', { textContent: r.doc })] : []));
  async function suggest(c) {
    const l = lang(), word = c.matchBefore(WORD), from = word?.from ?? c.pos, before = c.state.sliceDoc(Math.max(0, from - 40), from), dot = /(\.|::)$/.test(before);
    if (!l || c.state.readOnly) return plain(c);
    if (quietPlace(c.state, c.pos) || /(^|[^\w$.])\d+\.$/.test(before) || /^\d/.test(word?.text || '')) return null;
    if (!word?.text && !dot && !c.explicit) return null;
    const [smart, own] = await Promise.all([Promise.race([ask('complete', c.pos), new Promise(r => setTimeout(r, 1500, null))]), dot ? null : plain(c)]);
    if (c.aborted) return null;
    if (!smart) return dot ? null : own;
    const items = smart.items, had = new Set(items.map(i => i.label)), options = [];
    if (own && !/\bnew\s+$/.test(before)) for (const o of own.options) {
      const shortcut = typeof o.apply === 'function';
      if (shortcut && had.has(o.label)) { const i = items.findIndex(i => i.label === o.label && (i.type === 'keyword' || i.type === 'method' && l === 'java' && o.label === 'main')); if (i < 0) continue; items.splice(i, 1); had.delete(o.label); }
      if (!had.has(o.label) && (shortcut || o.type === 'keyword' || l === 'java' && o.type === 'class')) options.push(o);
    }
    for (const i of items) options.push({ label: i.label, type: i.type, boost: i.boost, detail: i.more ? `${i.detail}  +${i.more.length} more` : i.detail, info: () => explain(i.n, i.label), ...(l === 'java' ? { apply: put(i) } : {}) });
    return options.length ? { from: smart.from, options, validFor: /^[\w$\u00aa-\uffff]*$/ } : null;
  }
  const hover = hoverTooltip(async (view, pos) => {
    if (view.state.readOnly || !lang() || quietPlace(view.state, pos) || !/[\w$\u00aa-\uffff]/.test(view.state.sliceDoc(pos, pos + 1) + view.state.sliceDoc(Math.max(0, pos - 1), pos))) return null;
    const r = await ask('hover', pos); if (!r || !r.code && !r.doc) return null;
    return { pos: r.from, end: r.to, above: true, create: () => ({ dom: card(r) }) };
  }, { hideOnChange: true, hoverTime: 450 });

  // Boxes stay clear of the tabs and toolbar, which would cover them.
  const inside = tooltips({ tooltipSpace: view => ({ top: view.dom.getBoundingClientRect().top, left: 0, right: innerWidth, bottom: innerHeight - 26 }) });

  const define = ctx.attempt(async (pos = ctx.editor.view.state.selection.main.head) => {
    const l = lang(); if (!l) return ctx.say('Go to Definition works in Python and Java files.');
    const r = await ask('define', pos); if (!r) return ctx.say('Tinker can’t tell where this comes from.');
    if (r.outside !== undefined) return ctx.say(`This comes with ${l === 'java' ? 'Java' : 'Python'} or a library, so it isn’t in your project.`);
    if (r.path !== ctx.active) await ctx.open(r.path);
    if (ctx.active !== r.path) return;
    const { doc } = ctx.editor.view.state, line = doc.line(Math.min(r.line + 1, doc.lines)); goTo(Math.min(line.from + r.ch, line.to));
  });
  const held = e => mac ? e.metaKey : e.ctrlKey, point = (view, on) => view.contentDOM.classList.toggle('can-go', on);
  const clicks = EditorView.domEventHandlers({
    mousedown(e, view) {
      if (e.button || !held(e) || e.altKey || e.shiftKey || view.state.readOnly) return false;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }); if (pos === null) return false;
      e.preventDefault(); point(view, false); define(pos); return true;
    },
    mousemove(e, view) { point(view, held(e) && !view.state.readOnly); }, keyup(e, view) { point(view, false); }, mouseleave(e, view) { point(view, false); },
  });

  // For Rename Everywhere, which needs every open file as it is now.
  ctx.recheck = () => soon(50);
  ctx.planRename = async (pos, to) => { const k = ctx.active; sync(); const d = known.get(k); return d ? ctx.call('checkRename', k, d.version, d.doc.toString(), pos, to) : null; };
  ctx.on('changed', () => soon(700));       // files changed by Git or another app are read again just before this
  return {
    extensions: path => langOf(path) ? [autocompletion({ override: [suggest] }), linter(null, { hoverTime: 250 }), hover, badLines, inside, Prec.high(clicks),
      EditorView.updateListener.of(u => { if (u.docChanged && !u.state.readOnly) { typed = Date.now(); clearTimeout(showing); soon(); } })] : [],
    commands: { definition: () => define(), nextProblem: () => { if (lang() && !nextDiagnostic(ctx.editor.view)) ctx.say('No problems in this file.'); ctx.editor.view.focus(); }, problems: () => { if (!button.hidden) openList(); else ctx.say('Open a Python or Java file to see its problems.'); } },
    names: [['Go to Definition', 'definition', 'F12'], ['Next Problem', 'nextProblem', 'F8'], ['Show Problems', 'problems']],
    needsFolder: ['definition', 'nextProblem', 'problems'],
    on: {
      show(k) { typed = 0; clearTimeout(showing); const had = known.get(k)?.doc; sync(); if (k && file(k) && known.get(k)?.doc === had) ctx.send('checkActive', k); draw(); },
      closed() { sync(); draw(); },
      // Git's marks for a clash are not mistakes, so a file with them isn't checked until they are gone.
      clash(k) { known.delete(k); if (docs.get(k)?.clash) { const s = ctx.stateOf(k), specs = [setDiagnostics(s, []), { effects: setMarks.of([]) }]; if (k === ctx.active) ctx.editor.view.dispatch(...specs); else docs.get(k).state = s.update(...specs).state; ctx.send('checkClose', k); } sync(); draw(); }, folder() { known.clear(); state = {}; closeList(); draw(); },
    },
  };
};
