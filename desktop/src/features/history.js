// Earlier versions of a file: a list of times, what has changed since each, and a button to bring one back.
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { unifiedMergeView, getChunks } from '@codemirror/merge';

const clock = t => t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function day(t) {
  const d = new Date(t), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}
// Two saves in the same minute need their seconds to be told apart.
const exact = t => t.toLocaleTimeString('en-GB');
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default ctx => {
  const { el, call } = ctx, open = new Map();       // path -> refresh
  async function start(path) {
    const key = 'history:' + path, list = el('div', { className: 'h-list', aria: { role: 'listbox', label: 'Versions' } }), what = el('p', { className: 'h-what', aria: { role: 'status' } }), back = el('button', { className: 'primary', textContent: 'Bring this version back' });
    const frame = el('div', { className: 'h-code' }), node = el('div', { className: 'history' }, el('div', { className: 'h-side' }, el('h2', { textContent: ctx.base(path) }), list), el('div', { className: 'h-main' }, el('div', { className: 'h-head' }, what, back), frame));
    let view = null, chosen = null, versions = [], turn = 0;
    const now = async () => ctx.docs.has(path) ? ctx.textOf(path) : (await call('read', path)).text.replace(/\r\n?/g, '\n');
    async function pick(id) {
      const mine = ++turn, v = versions.find(v => v.id === id) || versions[0]; if (!v) return;
      chosen = v.id; for (const b of list.querySelectorAll('button')) { b.setAttribute('aria-selected', b.dataset.id === chosen); b.tabIndex = b.dataset.id === chosen ? 0 : -1; }
      const [then, text] = await Promise.all([call('historyText', path, v.id), now()]); if (mine !== turn) return;
      view?.destroy(); frame.replaceChildren();
      // Green is what you have now and didn't have then. Red is what was there then.
      view = new EditorView({ parent: frame, state: ctx.editor.state(path, text, [unifiedMergeView({ original: then, mergeControls: false, collapseUnchanged: { margin: 3, minSize: 6 } }), EditorState.readOnly.of(true), EditorView.editable.of(false)]) });
      const same = then === text, n = getChunks(view.state)?.chunks.length || 0;
      what.textContent = same ? 'This is the same as what you have now.' : `${count(n, 'change')} since then. Red lines were in this version. Green lines are new since.`; back.disabled = same;
    }
    async function refresh(id) {
      versions = await call('historyList', path); let last = ''; const minute = v => Math.floor(v.at / 6e4), time = v => (versions.filter(x => minute(x) === minute(v)).length > 1 ? exact : clock)(new Date(v.at));
      list.replaceChildren(...versions.flatMap(v => { const d = day(v.at), b = el('button', { textContent: time(v), title: new Date(v.at).toLocaleString('en-GB'), onclick: () => pick(v.id).catch(e => ctx.say(e.message, true)), aria: { role: 'option', label: `${d}, ${time(v)}` } }); b.dataset.id = v.id; const out = d === last ? [b] : [el('h3', { textContent: d }), b]; last = d; return out; }));
      if (!versions.length) { what.textContent = 'No earlier versions yet. Tinker keeps one each time you save.'; back.hidden = true; return; }
      back.hidden = false; const text = await now(), texts = versions.length > 1 && !id ? await call('historyText', path, versions[0].id) : null;
      await pick(id && versions.some(v => v.id === id) ? id : texts === text ? versions[1].id : versions[0].id);
    }
    list.onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...list.querySelectorAll('button')], b = l[l.indexOf(document.activeElement) + d]; if (b) { b.focus(); b.click(); } };
    back.onclick = ctx.attempt(async () => {
      const id = chosen, v = versions.find(v => v.id === id), text = await call('historyText', path, id);
      await ctx.open(path, 0); if (ctx.active !== path) return;
      const s = ctx.editor.view.state; ctx.editor.view.dispatch({ changes: { from: 0, to: s.doc.length, insert: text }, selection: { anchor: 0 }, scrollIntoView: true, userEvent: 'input' });
      ctx.say(`This is the version from ${day(v.at).toLowerCase().replace(/^\w+day,? \d/, x => x[0].toUpperCase() + x.slice(1))} at ${clock(new Date(v.at))}. Save to keep it, or undo to go back.`);
    });
    open.set(path, () => refresh(chosen).catch(() => {}));
    ctx.openPane(key, path, `${ctx.base(path)} (versions)`, node, () => { open.delete(path); view?.destroy(); });
    await refresh();
  }
  return {
    commands: { history: ctx.attempt(async () => { const d = ctx.cur(), path = d && !(d.label && !ctx.docs.has(d.path) && d.diff && /^commit/.test(ctx.active)) && d.path; if (!path) return ctx.say('Open a file first, to see its earlier versions.'); if (ctx.docs.has('history:' + path)) { ctx.show('history:' + path); return open.get(path)?.(); } await start(path); }) },
    names: [['Earlier Versions', 'history']], needsFolder: ['history'],
    on: { saved: p => open.get(p)?.(), renamed() { for (const k of [...ctx.tabs]) if (k.startsWith('history:')) ctx.drop(k); } },
  };
};
