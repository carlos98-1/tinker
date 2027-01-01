// When you and a teammate changed the same lines: both versions side by side, buttons to choose, and finishing or cancelling the pull.
import { Annotation, EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import { clashes, stray } from '../clash.js';
import { ago } from '../gitwords.js';

const setInfo = StateEffect.define(), choosing = Annotation.define();
export default ctx => {
  const { el, call, docs, base } = ctx;
  const button = (text, onclick, className = 'small') => el('button', { type: 'button', className, textContent: text, onclick });
  const by = side => side?.by ? `${side.by.who}, ${ago(side.by.at)}` : '';
  // The page always says yours and theirs. In a rebase Git's own names are the other way round.
  const sides = (info, c) => info?.swap ? [c.theirs, c.ours] : [c.ours, c.theirs];

  /* ---------- the panels in the editor ---------- */
  class Panel extends WidgetType {
    constructor(c, n, of, info) { super(); this.c = c; this.n = n; this.of = of; this.info = info; [this.mine, this.theirs] = sides(info, c); }
    eq(o) { return o.mine === this.mine && o.theirs === this.theirs && o.n === this.n && o.of === this.of && o.info === this.info; }
    updateDOM(dom) { if (dom.key !== this.mine + '\0' + this.theirs || dom.info !== this.info) return false; dom.querySelector('.clash-title').textContent = this.name; dom.setAttribute('aria-label', this.name); return true; }
    get name() { return `Clash ${this.n} of ${this.of}`; }
    toDOM(view) {
      const [m, t] = sides(this.info, this.info), same = this.mine === this.theirs;
      const side = (name, text, s, mine) => el('section', { className: mine ? 'mine' : 'theirs' }, el('h4', {}, name, el('small', { textContent: by(s) })), text ? el('pre', { tabIndex: 0, textContent: text.replace(/\n$/, ''), aria: { label: name } }) : el('p', { textContent: 'Nothing: these lines were taken out.' }));
      const dom = el('div', { className: 'clash', aria: { role: 'group', label: this.name } }), hand = el('textarea', { spellcheck: false, value: this.mine + this.theirs, aria: { label: 'Your own version of these lines' } });
      const pick = what => () => choose(view, dom, what);
      const row = el('div', { className: 'row' }, button('Keep mine', pick('mine')), button('Keep theirs', pick('theirs')), button('Keep both', pick('both')), button('Edit by hand', () => { row.replaceWith(edit); two.replaceWith(hand); hand.style.height = Math.min(300, 30 + 18 * hand.value.split('\n').length) + 'px'; view.requestMeasure(); hand.focus(); }));
      const edit = el('div', { className: 'row' }, button('Use this', () => choose(view, dom, 'hand', hand.value), 'primary'), button('Back', () => { edit.replaceWith(row); hand.replaceWith(two); view.requestMeasure(); row.lastChild.focus(); }));
      const two = el('div', { className: 'clash-sides' }, side('Your version', this.mine, m, true), side('Their version', this.theirs, t, false));
      dom.key = this.mine + '\0' + this.theirs; dom.info = this.info;
      dom.append(el('div', { className: 'clash-head' }, el('b', { className: 'clash-title', textContent: this.name }), row), ...(same ? [el('p', { textContent: 'These look the same. Only the spaces or line endings differ.' })] : []), two); return dom;
    }
    get estimatedHeight() { return 80 + 18 * Math.max(this.mine.split('\n').length, this.theirs.split('\n').length); }
    ignoreEvent() { return true; }
  }
  const read = (text, info) => clashes(text, info?.ours?.text != null && info.theirs?.text != null ? { ours: info.ours.text, theirs: info.theirs.text } : null);
  const field = StateField.define({
    create: () => ({ info: null, list: [], deco: Decoration.none }),
    update(v, tr) {
      let info = v.info; for (const e of tr.effects) if (e.is(setInfo)) info = e.value; if (!tr.docChanged && info === v.info) return v; if (!info) return { info, list: [], deco: Decoration.none };
      const list = read(tr.newDoc.toString(), info);
      return { info, list, deco: Decoration.set(list.map((c, i) => Decoration.replace({ widget: new Panel(c, i + 1, list.length, info), block: true }).range(c.from, c.to))) };
    },
    provide: f => [EditorView.decorations.from(f, v => v.deco), EditorView.atomicRanges.of(view => view.state.field(f).deco)],
  });
  // Typing can't damage the marks behind a panel. The buttons, Undo and files read again from disk still can change them.
  const guard = EditorState.changeFilter.of(tr => {
    const v = tr.startState.field(field, false); if (!v?.list.length || tr.annotation(choosing) || !['input', 'delete', 'move'].some(k => tr.isUserEvent(k))) return true;
    let fine = true; tr.changes.iterChanges((a, b, _c, _d, put) => { const t = put.toString(); for (const c of v.list) if (b >= c.from && a <= c.to && !(a === b && (a === c.from && t.endsWith('\n') || a === c.to && t.startsWith('\n')))) fine = false; });
    if (!fine) ctx.say('Use the buttons on the clash to choose what to keep.'); return fine;
  });
  const width = EditorView.updateListener.of(u => { if (u.geometryChanged && u.state.field(field).list.length) fit(u.view); });
  const fit = view => view.requestMeasure({ key: 'clash', read: v => v.scrollDOM.clientWidth - (v.contentDOM.getBoundingClientRect().left - v.scrollDOM.getBoundingClientRect().left + v.scrollDOM.scrollLeft), write: (w, v) => v.dom.style.setProperty('--clash', Math.max(220, w - 14) + 'px') });

  function choose(view, dom, what, typed = '') {
    const at = view.posAtDOM(dom), { list, info } = view.state.field(field), i = list.findIndex(c => at >= c.from && at <= c.to), c = list[i]; if (!c) return;
    const [mine, theirs] = sides(info, c), doc = view.state.doc, d = ctx.cur(), end = Math.min(c.to + 1, doc.length);
    let put = { mine, theirs, both: mine + theirs, hand: typed && !typed.endsWith('\n') ? typed + '\n' : typed }[what];
    // Git adds a line break to a last line that had none, and mixes line endings if the two sides differ. Follow the side that was chosen.
    const from = what === 'theirs' ? sides(info, info)[1] : sides(info, info)[0];
    if (end === c.to || end === doc.length && (what === 'both' ? sides(info, info)[1] : from)?.end === false && what !== 'hand') put = put.replace(/\n$/, '');
    if (from?.text != null && info.ours.crlf !== info.theirs.crlf && what !== 'hand') d.crlf = from.crlf;
    view.dispatch({ changes: { from: c.from, to: end, insert: put }, selection: { anchor: c.from }, annotations: choosing.of(true), userEvent: 'clash' });
    const left = view.state.field(field).list; mark(ctx.active); after(ctx.active);
    if (left.length) next(view, Math.min(i, left.length - 1)); else view.focus();
    ctx.say(left.length ? `${left.length} left to choose in this file.` : `All chosen in ${base(d.path)}.`);
  }
  function next(view, i = 0) {
    const c = view.state.field(field, false)?.list[i]; if (!c) return false; view.dispatch({ effects: EditorView.scrollIntoView(c.from, { y: 'start', yMargin: 60 }) });
    requestAnimationFrame(() => requestAnimationFrame(() => [...view.dom.querySelectorAll('.clash')].find(d => d.querySelector('.clash-title').textContent.startsWith(`Clash ${i + 1} `))?.querySelector('button')?.focus({ preventScroll: true }))); return true;
  }
  const after = async k => { await ctx.save(k); ctx.refreshGit(); };

  /* ---------- keeping open files in step ---------- */
  const files = () => ctx.status?.merge?.files || [], fileOf = p => files().find(f => f.path === p);
  const waits = p => { const f = fileOf(p); return f && !f.chosen && f.kind === 'text'; };
  function effect(k, v) { const spec = { effects: setInfo.of(v) }; if (k === ctx.active) ctx.editor.view.dispatch(spec); else docs.get(k).state = docs.get(k).state.update(spec).state; }
  // Tells the checker to stay away while a file has marks.
  function mark(k) { const d = docs.get(k); if (!d || d.diff) return; const on = !!waits(d.path) && !!(read(ctx.textOf(k), ctx.stateOf(k).field(field).info).length || stray(ctx.textOf(k))); if (on !== !!d.clash) { d.clash = on; ctx.emit('clash', k); } }
  function sync() {
    for (const k of ctx.tabs) {
      const d = docs.get(k); if (!d || d.diff) continue; const info = ctx.stateOf(k).field(field, false)?.info;
      if (waits(d.path) && !info && !d.asking) { d.asking = true; call('mergeFile', d.path).then(i => { if (docs.get(k) === d && waits(d.path)) { effect(k, i); mark(k); if (k === ctx.active) { fit(ctx.editor.view); if (d.jump) { d.jump = false; next(ctx.editor.view); } } } }, () => {}).finally(() => { d.asking = false; }); }
      else if (!waits(d.path) && info) effect(k, null);
      mark(k);
    }
  }
  const left = f => { if (f.chosen) return 0; const d = f.path && docs.get(f.path); return f.kind === 'text' && d && !d.diff ? (t => clashes(t).length + (stray(t) ? 1 : 0))(ctx.textOf(f.path)) : f.left; };

  /* ---------- files kept or dropped as a whole ---------- */
  const WHAT = {
    whole: ['You both changed this file, and it can’t be joined line by line.', ['mine', 'Keep mine'], ['theirs', 'Keep theirs']],
    theyDeleted: ['You changed this file, and your teammate deleted it.', ['mine', 'Keep my version'], ['delete', 'Delete the file']],
    youDeleted: ['You deleted this file, and your teammate changed it.', ['theirs', 'Keep their version'], ['delete', 'Delete the file']],
    onlyYours: ['Git isn’t sure whether this file of yours should stay. It was moved or renamed on both sides.', ['mine', 'Keep the file'], ['delete', 'Delete the file']],
    onlyTheirs: ['Git isn’t sure whether this file from your teammate should stay. It was moved or renamed on both sides.', ['theirs', 'Keep the file'], ['delete', 'Delete the file']],
    gone: ['This file was moved or deleted on both sides, so there is nothing to keep under this name.', ['delete', 'OK, leave it out']],
    other: ['This is a project inside your project. Settle it in the terminal.'],
  };
  const paneKey = p => 'choose:' + p;
  const drawPane = ctx.attempt(async (p, node) => {
    const i = await call('mergeFile', p).catch(e => null); if (!i) { ctx.drop(paneKey(p)); return; } const [text, ...ways] = WHAT[i.kind] || WHAT.whole, [mine, theirs] = sides(i, i);
    const act = fn => async () => { for (const b of node.querySelectorAll('button')) b.disabled = true; await ctx.attempt(fn)(); await drawPane(p, node); await ctx.refreshGit(); ctx.refreshOpen(); };
    const size = n => n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
    const show = (name, s, m) => el('section', { className: m ? 'mine' : 'theirs' }, el('h4', {}, name, el('small', { textContent: by(s) })), s.none ? el('p', { textContent: 'No file here.' }) : s.picture ? el('img', { src: s.picture, alt: name + ' of ' + base(p) }) : s.text ? el('pre', { tabIndex: 0, textContent: s.text.slice(0, 20000), aria: { label: name } }) : el('p', { textContent: size(s.size || 0) }));
    node.replaceChildren(el('h2', { textContent: base(p) }), el('p', { textContent: text }), i.chosen ? el('div', { className: 'row' }, el('b', { className: 'done', textContent: '✓ Chosen' }), button('Choose again', act(() => call('mergeAgain', p)))) : el('div', { className: 'row' }, ...ways.map(([what, label]) => button(label, act(() => call('mergeKeep', p, what))))),
      el('div', { className: 'clash-sides' }, show('Your version', mine, true), show('Their version', theirs, false)));
  });
  const openFile = ctx.attempt(async f => {
    if (f.kind === 'text' && !f.chosen) { await ctx.open(f.path, 0); const d = docs.get(f.path); if (!d || ctx.active !== f.path) return; if (!next(ctx.editor.view)) d.jump = true; return sync(); }
    if (f.kind === 'text') return ctx.open(f.path, 0);
    const node = el('div', { className: 'choose' }); await drawPane(f.path, node); ctx.openPane(paneKey(f.path), f.path, `${base(f.path)} (choose)`, node);
  });

  /* ---------- the Git view while a pull is under way ---------- */
  const again = f => ctx.attempt(async () => {
    if (!await call('confirm', `Start ${base(f.path)} again?`, 'This brings back both versions, and undoes what you chose or typed in this file since the pull.', 'Start again', true)) return;
    await ctx.save(f.path); await call('mergeAgain', f.path); const d = docs.get(f.path); if (d && !d.diff) effect(f.path, null); await ctx.refreshGit(); await ctx.refreshOpen(); sync();
  })();
  async function finish(force) {
    for (const f of files()) if (f.path && docs.get(f.path) && !await ctx.save(f.path)) return; let rebase = false, line = null;
    await ctx.doGit('Finish', async () => {
      const r = await ctx.named(() => call('mergeFinish', force)); if (r.line) { line = r; return { say: 'Not finished yet.' }; }
      rebase = r.kind === 'rebase'; return { say: r.kind === 'merge' ? 'All joined up. Push to share it.' : rebase ? 'Your choices are saved. Type "git rebase --continue" in the terminal to go on.' : 'Your choices are saved.' };
    });
    for (const k of [...ctx.tabs]) if (k.startsWith('choose:') && !files().length) ctx.drop(k);
    if (line && await call('confirm', `Finish with a mark left in ${base(line.path)}?`, `Line ${line.line} has a mark that Git uses for clashes (<<<<<<< or >>>>>>>). It would stay in your file.`, 'Finish anyway', true)) return finish(true);
    if (line) ctx.open(line.path, line.line);
  }
  async function cancel(word) {
    if (!await call('confirm', `Cancel the ${word}?`, `Your project goes back to how it was before the ${word}. Your own commits are safe, and you can ${word} again later. What you chose here so far is lost.`, `Cancel the ${word}`, true)) return;
    const mine = files().map(f => f.path).filter(p => p && docs.get(p) && !docs.get(p).diff); for (const p of mine) if (ctx.isDirty(p)) await ctx.save(p);
    await ctx.doGit(`Cancel the ${word}`, () => call('mergeCancel'));
    if (!ctx.status?.merge) { for (const k of [...ctx.tabs]) if (k.startsWith('choose:')) ctx.drop(k); ctx.say(`Your project is back to how it was before the ${word}.`); }
  }
  function gitView(status, btn) {
    const g = status.merge; if (!g) return null; const word = g.pull ? 'pull' : 'merge', counts = g.files.map(left), total = counts.reduce((a, b) => a + b, 0), here = g.files.filter(f => f.path), away = g.files.filter((f, i) => !f.path && counts[i]).length;
    const row = f => { const n = left(f), b = el('button', { className: 'open', title: f.path, onclick: () => openFile(f) }, base(f.path), el('span', { className: n ? 'left' : 'done', textContent: n ? (f.kind === 'text' ? `${n} left` : 'choose') : '✓ chosen' })); return el('li', { className: 'node' }, b, ...(f.kind === 'text' && (!n || f.chosen) ? [button('Start again', () => again(f), 'act')] : [])); };
    const stop = g.kind === 'merge' ? [btn(`Cancel the ${word}…`, () => cancel(word))] : [], done = btn(g.kind === 'merge' ? 'Finish' : 'Mark as settled', () => finish(), true); if (total) done.disabled = true;
    return [el('p', { className: 'clash-say', textContent: !g.files.length ? `A ${word} is waiting to be finished.` : total ? `You and your teammate changed the same thing. Open each file and choose what to keep.` : 'Everything is chosen. Check that your program still runs, then finish.' }),
      ...(g.files.length ? [el('h3', {}, 'Needs your choice', el('span', { textContent: total ? `${total} left` : '✓ all chosen', aria: { role: 'status' } })), el('ul', {}, ...here.map(row))] : []),
      ...(away ? [el('p', { textContent: `${away} more outside this folder. Open the whole project to settle them.` })] : []), ...(g.others ? [el('p', { textContent: `${g.others === 1 ? '1 other file was' : g.others + ' other files were'} joined without trouble.` })] : []),
      ...(g.kind === 'rebase' ? [el('p', { textContent: 'This started in the terminal as a rebase. After choosing, type "git rebase --continue" there. To go back, type "git rebase --abort".' })] : g.kind === 'pick' ? [el('p', { textContent: 'This started in the terminal. After choosing, commit there. To go back, type the same command with --abort.' })] : []),
      el('div', { className: 'row' }, done, ...stop)];
  }
  let was = '', late = 0;
  return {
    extensions: () => [field, guard, width, Prec.low(EditorView.updateListener.of(u => { if (u.docChanged && u.state.field(field).info) queueMicrotask(() => { const k = ctx.active; if (k && docs.has(k)) mark(k); const n = files().map(left).join(); if (n !== was) { was = n; clearTimeout(late); late = setTimeout(() => ctx.refreshGit(), 300); } }); }))],
    commands: { nextClash() { const v = ctx.editor.view, l = v.state.field(field, false)?.list || []; if (l.length) { const at = l.findIndex(c => c.from > v.state.selection.main.head); return next(v, Math.max(0, at)); } const f = files().find(f => f.path && left(f)); if (f) openFile(f); else ctx.say('There is nothing left to choose.'); } },
    names: [['Next Clash', 'nextClash']], needsFolder: ['nextClash'], gitView,
    on: { git: sync, show: sync },
  };
};
