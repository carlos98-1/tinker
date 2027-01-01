// Jupyter notebooks (.ipynb): text and code in cells, with what each cell printed, drew or worked out underneath.
import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { marked } from 'marked';

const isBook = p => /\.ipynb$/i.test(p), joined = s => Array.isArray(s) ? s.join('') : String(s ?? ''), linesOf = s => s ? s.match(/[^\n]*\n|[^\n]+$/g) : [];
const plainText = s => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
// A line that redraws itself, such as a progress bar, only shows how it ended.
const settle = s => s.replace(/\r\n/g, '\n').replace(/[^\n]*\r(?=[^\n])/g, '');

// Notebooks come from anywhere, so only plain formatting gets through: no scripts, styles, forms, or pictures from the internet.
const TAGS = new Set('P H1 H2 H3 H4 H5 H6 UL OL LI B STRONG I EM U S DEL CODE PRE KBD BLOCKQUOTE TABLE THEAD TBODY TFOOT TR TH TD CAPTION A IMG HR BR SPAN DIV SUB SUP DL DT DD CENTER FONT'.split(' '));
function safe(html) {
  const from = new DOMParser().parseFromString(html, 'text/html').body, to = document.createElement('div');
  (function copy(a, b) {
    for (const n of a.childNodes) {
      if (n.nodeType === 3) b.append(n.data); if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|IFRAME|OBJECT|SVG|MATH|TITLE|HEAD)$/i.test(n.tagName)) continue;
      if (!TAGS.has(n.tagName)) { copy(n, b); continue; }
      const e = document.createElement(n.tagName), src = n.getAttribute('src') || '', href = n.getAttribute('href') || '';
      if (n.tagName === 'IMG') { if (!/^data:image\/(png|jpeg|gif|webp);base64,/.test(src)) { b.append(n.getAttribute('alt') ? `[Picture: ${n.getAttribute('alt')}]` : '[Picture]'); continue; } e.src = src; e.alt = n.getAttribute('alt') || ''; }
      if (n.tagName === 'A' && /^(https?:|mailto:)/i.test(href)) { e.href = href; e.target = '_blank'; e.title = href; }
      for (const k of ['colspan', 'rowspan']) if (/^\d{1,3}$/.test(n.getAttribute(k) || '')) e.setAttribute(k, n.getAttribute(k));
      copy(n, e); b.append(e);
    }
  })(from, to);
  return to;
}
const written = (text, pictures = {}) => safe(marked.parse(text.replace(/\]\(attachment:([^)\s]+)\)/g, (x, name) => { const p = pictures[decodeURIComponent(name)], kind = p && Object.keys(p)[0]; return kind ? `](data:${kind};base64,${joined(p[kind]).replace(/\s/g, '')})` : x; }), { async: false }));

export default ctx => {
  const { el, call, send, say } = ctx, books = new Map(), runningBooks = new Map();      // path -> book, Python's number -> book
  const button = (text, title, go, more = {}) => el('button', { className: 'small', textContent: text, title, onclick: go, ...more });

  async function open(path) {
    const key = 'file:' + path; if (ctx.docs.has(key)) return ctx.show(key);
    const { text, mtime } = await call('read', path); let nb;
    try { nb = text.trim() ? JSON.parse(text) : { cells: [], metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5 }; } catch { nb = null; }
    if (!Array.isArray(nb?.cells)) { say(`${ctx.base(path)} isn’t a notebook Tinker can read, so here it is as text.`, true); return asText(path); }
    const book = make(path, key, nb, mtime); books.set(path, book);
    ctx.openPane(key, path, undefined, book.node, () => { book.end(); books.delete(path); }, book.saver); book.first();
  }
  const texts = new Set(); async function asText(path) { texts.add(path); if (ctx.docs.has('file:' + path)) { if (ctx.isDirty('file:' + path) && !await ctx.save('file:' + path)) return; ctx.drop('file:' + path); } await ctx.open(path, 0); }

  function make(path, key, nb, mtime) {
    let cells = [], on = null, dirty = false, py = null, starting = null, count = 0, queue = [], now = null, removed = null;
    const list = el('div', { className: 'n-list' }), status = el('span', { className: 'n-status', aria: { role: 'status' } });
    const undoDelete = button('Undo delete', 'Put the deleted cell back', () => { const r = removed; removed = null; undoDelete.hidden = true; put(r.cell, r.at); touched(); focus(r.cell); }, { hidden: true });
    const stopButton = button('Stop', 'Stop the cell that is running', () => { queue = []; if (py) send('nbStop', py.id); paint(); }), again = button('Start fresh', 'Forget all variables and start Python again', () => { end(); count = 0; say('Python will start again with nothing remembered.'); paint(); });
    const node = el('div', { className: 'notebook' }, el('div', { className: 'n-bar' }, button('Run all', 'Run every cell from the top', () => { end(); count = 0; for (const c of cells) if (c.code) run(c); }), stopButton, again, el('i'), button('+ Code', 'Add a code cell below this one', () => add('code')), button('+ Text', 'Add a text cell below this one', () => add('markdown')), undoDelete, el('span', { className: 'grow' }), status, button('Edit as text', 'Open the file behind this notebook', () => asText(path))), list);
    const touched = () => { if (!dirty) { dirty = true; ctx.drawTabs(); } };

    /* ---------- cells ---------- */
    function cell(raw) {
      const c = { raw, code: raw.cell_type === 'code', text: joined(raw.source), outputs: Array.isArray(raw.outputs) ? raw.outputs : [], state: '' };
      c.mark = el('button', { className: 'n-mark', onclick: () => c.state === 'busy' ? stopButton.click() : run(c) }); c.area = el('div', { className: 'n-area' }); c.out = el('div', { className: 'n-out' });
      c.node = el('div', { className: 'n-cell ' + (c.code ? 'code' : 'text'), onpointerdown: () => choose(c), onfocusin: () => choose(c) }, c.code ? c.mark : el('span', { className: 'n-mark' }), el('div', { className: 'n-in' }, c.area, c.out),
        el('div', { className: 'n-acts' }, button('↑', 'Move up', () => move(c, -1)), button('↓', 'Move down', () => move(c, 1)), button('×', 'Delete this cell', () => remove(c))));
      if (c.code) editor(c); else raw.cell_type === 'markdown' ? read(c) : c.area.append(el('pre', { textContent: c.text }));
      outputs(c); return c;
    }
    function editor(c) {
      const keys = Prec.highest(keymap.of([
        { key: 'Shift-Enter', run: () => { runAnd(c); return true; } }, { key: 'Alt-Enter', run: () => { runAnd(c, true); return true; } },
        { key: 'ArrowUp', run: v => v.state.selection.main.head <= v.state.doc.line(1).to && v.state.selection.main.empty ? beside(c, -1) : false }, { key: 'ArrowDown', run: v => v.state.selection.main.head >= v.state.doc.line(v.state.doc.lines).from && v.state.selection.main.empty ? beside(c, 1) : false },
        ...(c.code ? [] : [{ key: 'Escape', run: () => { read(c); return true; } }]),
      ]));
      c.area.replaceChildren(); c.view = new EditorView({ parent: c.area, state: ctx.editor.state(c.code ? 'pane:cell.py' : 'pane:cell.md', c.text, [keys, EditorView.contentAttributes.of({ 'aria-label': c.code ? 'Code' : 'Text' }), EditorView.updateListener.of(u => { if (u.docChanged) { c.text = u.state.doc.toString(); touched(); } })]) });
    }
    function read(c) {
      c.view?.destroy(); c.view = null; const shown = c.text.trim() ? written(c.text, c.raw.attachments) : el('p', { className: 'n-empty', textContent: 'Empty text. Double-click to write.' }); shown.className += ' n-read'; shown.tabIndex = 0;
      shown.ondblclick = () => edit(c); shown.onkeydown = e => { if (e.key === 'Enter' && !e.target.closest('a')) { e.preventDefault(); e.shiftKey ? beside(c, 1) : edit(c); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); beside(c, e.key === 'ArrowDown' ? 1 : -1); } };
      c.area.replaceChildren(shown);
    }
    const edit = c => { editor(c); c.view.focus(); };
    function choose(c) { if (on === c) return; if (on && !on.code && on.view) read(on); on?.node.classList.remove('on'); on = c; c.node.classList.add('on'); }
    function focus(c) { if (!c) return; choose(c); if (c.view) c.view.focus(); else c.area.querySelector('.n-read')?.focus(); c.node.scrollIntoView({ block: 'nearest' }); }
    function beside(c, by) { const o = cells[cells.indexOf(c) + by]; if (!o) return false; focus(o); if (o.view) o.view.dispatch({ selection: { anchor: by > 0 ? 0 : o.view.state.doc.length } }); return true; }
    function put(c, at) { cells.splice(at, 0, c); list.insertBefore(c.node, list.children[at] || null); }
    const blank = type => ({ cell_type: type, ...((nb.nbformat_minor ?? 0) >= 5 ? { id: Math.random().toString(16).slice(2, 10).padEnd(8, '0') } : {}), metadata: {}, source: [], ...(type === 'code' ? { execution_count: null, outputs: [] } : {}) });
    function add(type, after = on) { const c = cell(blank(type)); put(c, after ? cells.indexOf(after) + 1 : cells.length); touched(); if (type === 'markdown') { choose(c); edit(c); } focus(c); return c; }
    function move(c, by) { const at = cells.indexOf(c), to = at + by; if (to < 0 || to >= cells.length) return; cells.splice(at, 1); c.node.remove(); put(c, to); touched(); focus(c); }
    function remove(c) { const at = cells.indexOf(c); cells.splice(at, 1); c.node.remove(); queue = queue.filter(x => x !== c); removed = { cell: c, at }; undoDelete.hidden = false; if (on === c) on = null; if (!cells.length) add('code', null); else focus(cells[Math.min(at, cells.length - 1)]); touched(); }

    /* ---------- running ---------- */
    async function start() {
      if (py) return py; status.textContent = 'Starting Python…';
      return starting ||= call('nbStart', path).then(r => { py = r; runningBooks.set(r.id, { heard }); return r; }).finally(() => { starting = null; paint(); });
    }
    function end() { queue = []; if (now) { now.state = ''; now = null; } if (py) { runningBooks.delete(py.id); send('nbEnd', py.id); py = null; } for (const c of cells) if (c.state) c.state = ''; paint(); }
    async function run(c) {
      if (!c.code) return; if (queue.includes(c) || now === c) return;
      c.state = 'waiting'; queue.push(c); paint();
      try { await start(); } catch (e) { queue = []; for (const x of cells) x.state = ''; paint(); return say(e.message, true); }
      pump();
    }
    function pump() {
      if (now || !queue.length || !py) return paint();
      const c = now = queue.shift(); c.state = 'busy'; c.outputs = []; c.raw.execution_count = ++count; outputs(c); touched(); paint(); send('nbRun', py.id, cells.indexOf(c), count, c.text);
    }
    function runAnd(c, fresh) { if (c.code) run(c); else read(c); const next = cells[cells.indexOf(c) + 1]; if (fresh || !next) add('code', c); else focus(next); }
    const LONGEST = 300000;
    function heard(ev) {
      const c = now;
      if (ev.e === 'gone') { py = null; if (c) { c.outputs.push({ output_type: 'error', ename: 'Python stopped', evalue: '', traceback: ['Python stopped unexpectedly. It may have run out of memory.'] }); c.state = ''; outputs(c); } now = null; queue = []; for (const x of cells) x.state = ''; count = 0; return paint(); }
      if (!c) return;
      if (ev.e === 'out') {
        let o = c.outputs.at(-1); if (o?.output_type !== 'stream' || o.name !== ev.name) c.outputs.push(o = { output_type: 'stream', name: ev.name, text: '' });
        if (o.text.length > LONGEST) return; o.text = settle(o.text + ev.text); if (o.text.length > LONGEST) o.text += '\nThere was more, which Tinker left out.\n'; later(c);
      } else if (ev.e === 'show') { c.outputs.push({ output_type: 'display_data', data: ev.data, metadata: {} }); later(c); }
      else if (ev.e === 'result') { c.outputs.push({ output_type: 'execute_result', execution_count: c.raw.execution_count, data: ev.data, metadata: {} }); later(c); }
      else if (ev.e === 'error') { c.outputs.push({ output_type: 'error', ename: ev.name, evalue: ev.text, traceback: ev.lines }); later(c); if (ev.name !== 'KeyboardInterrupt') ctx.emit('crash', { name: ev.name, message: ev.text, lang: 'py', where: null }); }
      else if (ev.e === 'ask') question(c, ev.prompt);
      else if (ev.e === 'done') { clearTimeout(c.timer); c.timer = 0; c.state = ''; now = null; outputs(c); if (!ev.fine) { for (const x of queue) x.state = ''; queue = []; } pump(); }
    }
    // A cell that prints in a loop is drawn a few times a second, not for every line.
    function later(c) { c.timer ||= setTimeout(() => { c.timer = 0; outputs(c); }, 80); }
    function question(c, prompt) {
      clearTimeout(c.timer); c.timer = 0; outputs(c);
      const box = el('input', { type: 'text', spellcheck: false, aria: { label: prompt || 'Answer' }, onkeydown: e => { if (e.key !== 'Enter') return; e.preventDefault(); e.stopPropagation(); form.remove(); send('nbAnswer', py?.id, box.value); } }), form = el('div', { className: 'n-ask' }, el('span', { textContent: prompt }), box);
      c.out.append(form); c.out.hidden = false; box.focus();
    }
    function paint() {
      for (const c of cells) if (c.code) { c.mark.textContent = c.state === 'busy' ? '■' : c.state === 'waiting' ? '…' : '▶'; c.mark.title = c.state === 'busy' ? 'Stop' : c.state === 'waiting' ? 'Waiting for the cells before it' : 'Run this cell (Shift+Return)'; c.mark.setAttribute('aria-label', c.mark.title); c.mark.dataset.n = c.raw.execution_count ?? ''; c.node.classList.toggle('busy', !!c.state); }
      stopButton.disabled = !now; again.disabled = !py; status.textContent = now ? 'Running' : py ? `Python ${py.version} is ready` : '';
    }

    /* ---------- what a cell gave ---------- */
    function outputs(c) { c.out.replaceChildren(...c.outputs.map(draw).filter(Boolean)); c.out.hidden = !c.outputs.length; }
    function draw(o) {
      if (o.output_type === 'stream') return el('pre', { className: o.name === 'stderr' ? 'n-warn' : '', textContent: plainText(joined(o.text)) });
      if (o.ename === 'KeyboardInterrupt') return el('p', { className: 'n-empty', textContent: 'You stopped this cell.' });
      if (o.output_type === 'error') return el('div', { className: 'n-error' }, el('b', { textContent: [o.ename, o.evalue].filter(Boolean).join(': ') }), el('pre', { textContent: plainText((o.traceback || []).join('\n')) }));
      const d = o.data || {}, image = ['image/png', 'image/jpeg', 'image/gif'].find(k => d[k]); let n;
      if (image) n = el('img', { src: `data:${image};base64,${joined(d[image]).replace(/\s/g, '')}`, alt: 'Chart or picture' });
      else if (d['image/svg+xml']) n = el('img', { src: 'data:image/svg+xml;utf8,' + encodeURIComponent(joined(d['image/svg+xml'])), alt: 'Chart or picture' });
      else if (/<table/i.test(joined(d['text/html'])) || d['text/html'] && !d['text/plain']) { n = safe(joined(d['text/html'])); n.className = 'n-html'; }
      else if (d['text/markdown']) { n = written(joined(d['text/markdown'])); n.className = 'n-read'; }
      else if (d['text/plain'] !== undefined) n = el('pre', { textContent: joined(d['text/plain']) }); else return null;
      return n;
    }

    /* ---------- saving ---------- */
    const asFile = () => JSON.stringify({ ...nb, cells: cells.map(c => ({ ...c.raw, source: linesOf(c.text), ...(c.code ? { execution_count: c.raw.execution_count ?? null, outputs: c.outputs.map(o => o.output_type === 'stream' ? { ...o, text: linesOf(joined(o.text)) } : o.data ? { ...o, data: Object.fromEntries(Object.entries(o.data).map(([k, v]) => [k, typeof v === 'string' && /^text\/|svg/.test(k) ? linesOf(v) : v])) } : o) } : {}) })) }, null, 1) + '\n';
    async function save() {
      if (!dirty) return true;
      try {
        let r = await call('write', path, asFile(), mtime);
        if (r.conflict) { if (!await call('confirm', `Replace ${ctx.base(path)}?`, 'Another app changed this file after you opened it. Replacing it will lose those changes.', 'Replace', true)) return false; r = await call('write', path, asFile(), 0); }
        mtime = r.mtime; dirty = false; ctx.drawTabs(); ctx.emit('saved', path); return true;
      } catch (e) { say(`Couldn't save ${ctx.base(path)}. ${e.message}`, true); return false; }
    }
    function fill(from) { nb = from; cells = []; list.replaceChildren(); on = null; for (const raw of nb.cells) put(cell(raw), cells.length); if (!cells.length) put(cell(blank('code')), 0); paint(); }
    // Git or another app changed the file.
    async function changed() {
      if (dirty || now) return; const r = await call('read', path).catch(() => null); if (!r || r.mtime === mtime || dirty) return;
      try { const next = JSON.parse(r.text); if (Array.isArray(next.cells)) { mtime = r.mtime; fill(next); } } catch {}
    }
    fill(nb);
    return { node, end, changed, first: () => focus(cells[0]), saver: { dirty: () => dirty, save, run: () => on?.code ? run(on) : on && read(on) } };
  }

  ctx.on('notebook', (id, ev) => runningBooks.get(id)?.heard(ev));
  ctx.on('changed', () => { for (const b of books.values()) b.changed(); });
  return {
    opens: path => isBook(path) && !texts.has(path) ? () => open(path) : null,
    on: { closed(k) { texts.delete(k); }, renamed(to) { for (const p of [...books.keys()]) if (to(p) !== p) { const k = 'file:' + p; ctx.drop(k); ctx.open(to(p)); } }, folder() { for (const b of books.values()) b.end(); books.clear(); texts.clear(); } },
  };
};
