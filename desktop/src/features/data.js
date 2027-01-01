// Tables for .csv and .tsv files, pictures, and the Charts tab that shows what a Python program draws.
import { showPanel } from '@codemirror/view';

const PAGE = 100, BLOCK = 40, TALLEST = 12e6;      // rows and columns fetched together; the tallest a page element may safely be
const KINDS = { csv: 'table', tsv: 'table', png: 'picture', jpg: 'picture', jpeg: 'picture', gif: 'picture', webp: 'picture', svg: 'picture' };
const DELIMITERS = { ',': 'commas', ';': 'semicolons', '\t': 'tabs', '|': 'bars' };
const count = (n, one, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const bytes = n => n < 1e3 ? `${n} bytes` : n < 1e6 ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const show = x => x === null ? '' : Number.isInteger(x) && Math.abs(x) < 1e15 ? x.toLocaleString('en-GB')
  : Math.abs(x) >= 1e12 || Math.abs(x) < 1e-4 ? x.toExponential(3) : x.toLocaleString('en-GB', Math.abs(x) >= 1000 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 5 });
const svg = (path, cls) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS(s.namespaceURI, 'path'); s.setAttribute('viewBox', '0 0 12 12'); s.setAttribute('aria-hidden', 'true'); s.classList.add(cls); p.setAttribute('d', path); s.append(p); return s; };
const oneLine = v => v.replace(/\r\n?|\n/g, ' ↵ ').replace(/\t/g, ' ');

export default ctx => {
  const { el, call, say, attempt, base } = ctx;
  const kind = path => KINDS[ctx.ext(path)], views = new Map();      // tab key -> { refresh, shown }
  const button = (text, onclick, props = {}) => el('button', { className: 'small', textContent: text, onclick, ...props });

  /* ---------- text or not ---------- */
  // The last choice for a file is remembered, so it opens the same way next time.
  const asText = () => ctx.pref('astext:' + ctx.folder) || [];
  const remember = (path, text) => { const l = asText().filter(p => p !== path); if (text) l.push(path); ctx.pref('astext:' + ctx.folder, l.slice(-200)); };
  // Puts the tab opened last where another one was, and closes that one.
  function takePlace(old) { const t = ctx.tabs, i = t.indexOf(old); if (i < 0) return; t.splice(i, 0, t.pop()); ctx.drop(old); }
  const toText = attempt(async (path, key) => {
    await ctx.open(path, 0); if (!ctx.docs.has(path)) return;
    remember(path, true); takePlace(key);
  });
  const toView = attempt(async path => {
    if (ctx.isDirty(path)) {
      const c = await call('unsavedChoice', base(path)); if (c === 1) return;
      if (c === 0) { ctx.show(path); if (!await ctx.go('save')) return; }
    }
    if (await openView(path)) { remember(path, false); takePlace(path); } else say('This file is empty, so there is nothing to show yet.');
  });
  async function openView(path) {
    const key = 'file:' + path;
    if (!ctx.docs.has(key)) {
      let told = false; const slow = setTimeout(() => { told = true; say(`Opening ${base(path)}…`); }, 300);
      let v; try { v = await (kind(path) === 'table' ? table : picture)(path, key); } finally { clearTimeout(slow); } if (told) say('');
      if (!v) return false;
      if (ctx.docs.has(key)) v.close(); else { views.set(key, v); ctx.openPane(key, path, base(path), v.node, () => { views.delete(key); v.close(); }); }
    } else ctx.show(key);
    views.get(key)?.focus(); return true;
  }
  const bar = (path, ...kids) => el('div', { className: 'dt-bar' }, ...kids);
  const textButton = (path, key) => button('Edit as text', () => toText(path, key), { title: 'Open this file in the editor' });

  /* ---------- tables ---------- */
  let grids = 0;
  async function table(path, key) {
    let info = await call('dataOpen', path); if (info.blank) return null;
    const { id } = info, me = 'dt' + ++grids;
    let widths = [], edges = [], gen = 0, cache = new Map(), drawn = new Map(), offset = 0, left = 0, frame = 0, lost = false, closed = false, high = 0;
    let at = { r: 0, c: 0 }, from = { r: 0, c: 0 }, sumOf = -1, note = '';
    const find = el('input', { type: 'search', placeholder: 'Filter rows', spellcheck: false, aria: { label: 'Show only rows that contain' } }); find.dataset.find = '';
    const names = el('input', { type: 'checkbox' }), tally = el('span', { className: 'dt-tally', aria: { role: 'status' } }), sumButton = button('Column summary', () => toggleSummary(), { title: 'What the selected column holds' });
    const head = el('div', { className: 'dt-head', aria: { role: 'row', rowindex: 1 } }), body = el('div', { aria: { role: 'presentation' } }), sizer = el('div', { className: 'dt-size', aria: { role: 'presentation' } }, head, body);
    const box = el('div', { className: 'dt-grid', tabIndex: 0, aria: { role: 'grid', label: `Table of ${base(path)}. Use the arrow keys to move, Enter on a column name to sort, and Space for a summary of the column.`, multiselectable: true, readonly: true } }, sizer);
    const side = el('aside', { className: 'dt-sum', hidden: true, aria: { label: 'Column summary' } });
    const where = el('b'), value = el('span', { className: 'dt-value' }), remark = el('span', { className: 'dt-note' });
    const node = el('div', { className: 'dt' }, bar(path, find, tally, el('span', { className: 'grow' }), el('label', { className: 'dt-check' }, names, ' First row has the names'), sumButton, textButton(path, key)),
      el('div', { className: 'dt-mid' }, box, side), el('div', { className: 'dt-cell' }, where, value, remark));

    const rowHeight = () => Math.round((parseFloat(ctx.css('--size')) || 13) * 1.35 + 5);
    const headHeight = () => rowHeight() + 4, gutter = () => 18 + 8 * Math.max(2, String(info.rows).length);
    const tall = () => info.shown * rowHeight(), room = () => box.clientHeight - headHeight();
    const last = () => Math.max(0, tall() - room()), scaled = () => tall() > TALLEST;
    const most = () => Math.max(1, sizer.offsetHeight - box.clientHeight);
    const cols = () => info.columns.length;
    function layout(keep) {
      const px = (parseFloat(ctx.css('--size')) || 13) * .66;
      if (!keep) widths = info.columns.map(c => Math.round(Math.min(340, Math.max(64, c.len * px + 20, Math.min(26, c.name.length) * px + 52))));
      edges = [gutter()]; for (const w of widths) edges.push(edges.at(-1) + w);
      sizer.style.width = edges.at(-1) + 'px'; sizer.style.height = Math.min(TALLEST, tall()) + headHeight() + 'px';
    }
    // A very long table is taller than the page allows, so there the scroll bar stands for a share of the way down.
    function goTo(y) { offset = Math.min(last(), Math.max(0, y)); box.scrollTop = scaled() ? offset / (last() || 1) * most() : offset; draw(); }
    box.onscroll = () => {
      if (!box.isConnected || !box.clientHeight) return;
      if (!scaled()) offset = Math.min(last(), box.scrollTop); else if (Math.abs(box.scrollTop - offset / (last() || 1) * most()) > 1.5) offset = box.scrollTop / most() * last();
      left = box.scrollLeft; draw();
    };
    box.addEventListener('wheel', e => { if (!scaled() || !e.deltaY || e.shiftKey) return; e.preventDefault(); box.scrollLeft += e.deltaX; goTo(offset + (e.deltaMode === 1 ? e.deltaY * rowHeight() * 3 : e.deltaY)); }, { passive: false });
    const draw = () => { frame ||= requestAnimationFrame(() => { frame = 0; paint(); }); };

    function rowsFor(p, b) {
      const k = p + ':' + b, had = cache.get(k); if (had) return had.rows;
      const mine = gen, entry = { rows: null }; cache.set(k, entry);
      if (cache.size > 80) cache.delete(cache.keys().next().value);
      call('dataPage', id, p * PAGE, PAGE, b * BLOCK, (b + 1) * BLOCK).then(rows => { if (mine === gen && !closed) { entry.rows = rows; draw(); } }, e => { if (mine === gen && !closed) { note = e.message; words(); } });
      return null;
    }
    const span = () => ({ r0: Math.min(at.r, from.r), r1: Math.max(at.r, from.r), c0: Math.min(at.c, from.c), c1: Math.max(at.c, from.c) });
    function paint() {
      if (closed || !box.clientHeight) return;
      const h = rowHeight(), hh = headHeight(), s = span(), focus = [at.r, at.c]; if (h !== high) { high = h; layout(true); }
      const r0 = Math.max(0, Math.floor(offset / h) - 8), r1 = Math.min(info.shown, Math.ceil((offset + room()) / h) + 8);
      let c0 = 0, c1 = 0; while (c0 < cols() - 1 && edges[c0 + 1] < left + edges[0]) c0++; for (c1 = c0; c1 < cols() && edges[c1] < left + box.clientWidth + 100;) c1++;
      drawHead(c0, c1, s, hh);
      const keep = new Map();
      for (let r = r0; r < r1; r++) {
        const p = Math.floor(r / PAGE), i = r - p * PAGE, blocks = []; let full = true;
        for (let b = Math.floor(c0 / BLOCK); b * BLOCK < Math.max(1, c1); b++) { const x = rowsFor(p, b); if (!x) full = false; blocks[b] = x?.[i]; }
        const sig = `${gen} ${c0} ${c1} ${full} ${h}`; let row = drawn.get(r);
        if (!row || row.sig !== sig) {
          const n = blocks.find(Boolean)?.[0];
          const node = el('div', { className: 'dt-row' + (r % 2 ? ' odd' : ''), aria: { role: 'row', rowindex: r + 2 } }, el('div', { className: 'dt-no', textContent: n ?? '', aria: { role: 'rowheader', colindex: 1 } }));
          node.firstChild.dataset.r = r; node.firstChild.style.width = edges[0] + 'px';
          for (let c = c0; c < c1; c++) {
            const v = blocks[Math.floor(c / BLOCK)]?.[c % BLOCK + 1], type = info.columns[c].type;
            const d = el('div', { id: `${me}-${r}-${c}`, className: 'dt-c' + (type === 'number' ? ' num' : ''), textContent: v === undefined ? '' : oneLine(v), aria: { role: 'gridcell', colindex: c + 2 } });
            d.dataset.r = r; d.dataset.c = c; d.style.left = edges[c] + 'px'; d.style.width = widths[c] + 'px'; node.append(d);
          }
          node.style.width = edges.at(-1) + 'px'; node.style.height = h + 'px';
          row = { node, sig };
        }
        row.node.style.transform = `translateY(${Math.round(hh + r * h - offset + box.scrollTop)}px)`;
        const lit = r >= s.r0 && r <= s.r1; row.node.firstChild.classList.toggle('in', lit);
        for (const d of row.node.children) { const c = d.dataset.c; if (c === undefined) continue; const on = lit && c >= s.c0 && c <= s.c1; d.classList.toggle('in', on); d.classList.toggle('at', r === focus[0] && +c === focus[1]); if (on) d.setAttribute('aria-selected', 'true'); else d.removeAttribute('aria-selected'); }
        keep.set(r, row);
      }
      for (const [r, x] of drawn) if (keep.get(r) !== x) x.node.remove();
      for (const [r, x] of keep) if (drawn.get(r) !== x) body.append(x.node);
      drawn = keep;
      const id2 = at.r < 0 ? `${me}-h-${at.c}` : `${me}-${at.r}-${at.c}`;
      if (document.getElementById(id2)) box.setAttribute('aria-activedescendant', id2); else box.removeAttribute('aria-activedescendant');
    }
    let headSig = '';
    function drawHead(c0, c1, s, hh) {
      const sig = [gen, c0, c1, hh, edges.join(), s.c0, s.c1, s.r0, s.r1 < 0, at.r < 0, at.c, sumOf].join(' '); if (sig === headSig) return; headSig = sig;
      head.style.height = hh + 'px'; head.style.width = edges.at(-1) + 'px';
      const corner = el('div', { className: 'dt-no', title: 'Select the whole table', aria: { role: 'columnheader', label: 'Row' } }); corner.dataset.all = ''; corner.style.width = edges[0] + 'px';
      head.replaceChildren(corner, ...Array.from({ length: c1 - c0 }, (_, i) => {
        const c = c0 + i, col = info.columns[c], dir = info.sort?.[0] === c ? info.sort[1] : 0;
        const d = el('div', { id: `${me}-h-${c}`, className: 'dt-h' + (c >= s.c0 && c <= s.c1 ? ' in' : '') + (at.r < 0 && at.c === c ? ' at' : '') + (col.type === 'number' ? ' num' : ''), aria: { role: 'columnheader', colindex: c + 2, sort: dir ? (dir > 0 ? 'ascending' : 'descending') : 'none' } },
          el('span', { className: 'dt-name', textContent: oneLine(col.name), title: `${col.name}\nClick to sort` }), ...(dir ? [svg(dir > 0 ? 'M2 8l4-5 4 5z' : 'M2 4l4 5 4-5z', 'dt-dir')] : []),
          el('button', { className: 'dt-more' + (sumOf === c ? ' on' : ''), tabIndex: -1, title: `Summary of ${col.name}`, aria: { label: `Summary of ${col.name}` } }, svg('M2 10V6M6 10V2M10 10V5', 'dt-bars')), el('i', { className: 'dt-grip', title: 'Drag to change the width' }));
        d.dataset.h = c; d.style.left = edges[c] + 'px'; d.style.width = widths[c] + 'px'; return d;
      }));
    }
    function words() {
      const n = info.shown, filtered = !!info.filter;
      tally.textContent = filtered ? `${count(n, 'row')} of ${info.rows.toLocaleString('en-GB')}` : `${count(info.rows, 'row')}, ${count(cols(), 'column')}`;
      tally.title = `${bytes(info.size)}, ${info.encoding}, separated by ${DELIMITERS[info.delimiter] || info.delimiter}`;
      remark.textContent = lost ? 'This file was moved or deleted. This is how it was.' : note || (info.uneven && !filtered ? `${count(info.uneven, 'row')} ${info.uneven === 1 ? 'doesn’t' : 'don’t'} have ${count(info.usual, 'value')}.` : '');
      box.setAttribute('aria-rowcount', info.shown + 1); box.setAttribute('aria-colcount', cols() + 1); names.checked = info.header;
      node.classList.toggle('none', !info.shown);
    }
    let reading = 0;
    async function showCell() {
      const mine = ++reading, { r, c } = at, s = span(), col = info.columns[c];
      if (s.r0 !== s.r1 || s.c0 !== s.c1) { where.textContent = 'Selected'; value.textContent = `${count(s.r1 - Math.max(0, s.r0) + 1, 'row')}, ${count(s.c1 - s.c0 + 1, 'column')}`; return; }
      if (!col || r >= info.shown) { where.textContent = value.textContent = ''; return; }
      const row = r < 0 ? null : cache.get(`${Math.floor(r / PAGE)}:0`)?.rows?.[r % PAGE]?.[0], v = await call('dataCell', id, r, c).catch(() => '');
      if (mine !== reading) return;
      where.textContent = r < 0 ? 'Column name' : `${row ? `Row ${row.toLocaleString('en-GB')}, ` : ''}${oneLine(col.name)}`;
      value.textContent = v.length > 5000 ? v.slice(0, 5000) + '…' : v || (r < 0 ? '' : 'Empty'); value.classList.toggle('blank', !v);
    }
    // Only one change is worked on at a time; the latest one wins.
    let changing = false, next = null;
    async function change(v) {
      next = { sort: info.sort, filter: info.filter, header: info.header, ...next, ...v }; if (changing) return;
      changing = true; const slow = setTimeout(() => { note = 'Working…'; words(); }, 250);
      try {
        while (next) { const v = next; next = null; const head = info.header; info = { ...info, ...await call('dataView', id, v) }; fresh(info.header === head); }
        note = '';
      } catch (e) { note = e.message; } finally { changing = false; clearTimeout(slow); if (!closed) words(); }
    }
    function fresh(keep) {
      if (closed) return;
      gen++; cache = new Map(); at = { r: Math.min(at.r, info.shown - 1), c: Math.min(at.c, Math.max(0, cols() - 1)) }; if (at.r < 0 && info.shown && from.r >= 0) at.r = 0; from = { ...at };
      layout(keep); offset = Math.min(offset, last()); words(); if (node.isConnected) goTo(offset); showCell(); if (sumOf >= 0) summary(Math.min(sumOf, cols() - 1));
    }
    const sortBy = c => change({ sort: info.sort?.[0] !== c ? [c, 1] : info.sort[1] > 0 ? [c, -1] : null });
    let typing = 0;
    find.oninput = () => { clearTimeout(typing); typing = setTimeout(() => { offset = 0; change({ filter: find.value }); }, 180); };
    find.onkeydown = e => { if (e.key === 'Escape' && find.value) { find.value = ''; find.oninput(); } else if (e.key === 'Escape' || e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); box.focus(); } };
    names.onchange = () => { at = { r: 0, c: at.c }; change({ header: names.checked, sort: null }); };

    /* moving about */
    function move(r, c, extend) {
      if (!cols()) return;
      at = { r: Math.min(info.shown - 1, Math.max(-1, r)), c: Math.min(cols() - 1, Math.max(0, c)) }; if (!extend) from = { ...at };
      const h = rowHeight(), y = at.r * h;
      if (at.r >= 0) { if (y < offset) goTo(y); else if (y + h > offset + room()) goTo(y + h - room()); }
      const x0 = edges[at.c] - edges[0], x1 = edges[at.c + 1]; if (x0 < box.scrollLeft) box.scrollLeft = x0; else if (x1 > box.scrollLeft + box.clientWidth) box.scrollLeft = Math.min(x0, x1 - box.clientWidth);
      draw(); showCell(); if (sumOf >= 0 && at.c !== sumOf) later();
    }
    let soon = 0; const later = () => { clearTimeout(soon); soon = setTimeout(() => { if (sumOf >= 0) summary(at.c); }, 120); };
    box.onkeydown = e => {
      const cmd = e.metaKey || e.ctrlKey, page = Math.max(1, Math.floor(room() / rowHeight()) - 1), { r, c } = at, end = info.shown - 1;
      const to = { ArrowUp: [cmd ? 0 : r - 1, c], ArrowDown: [cmd ? end : r + 1, c], ArrowLeft: [r, cmd ? 0 : c - 1], ArrowRight: [r, cmd ? cols() - 1 : c + 1], PageUp: [Math.max(0, r - page), c], PageDown: [r + page, c], Home: [cmd ? 0 : r, 0], End: [cmd ? end : r, cols() - 1] }[e.key];
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); return resize(c, widths[c] + (e.key === 'ArrowLeft' ? -12 : 12)); }
      if (to) { e.preventDefault(); move(...to, e.shiftKey); }
      else if (cmd && e.key.toLowerCase() === 'a') { e.preventDefault(); all(); }
      else if (e.key === 'Enter' && r < 0) { e.preventDefault(); sortBy(c); }
      else if (e.key === ' ' && !cmd) { e.preventDefault(); sumOf === c ? toggleSummary(false) : summary(c); }
    };
    function all() { from = { r: -1, c: 0 }; at = { r: info.shown - 1, c: cols() - 1 }; draw(); showCell(); }
    const cellAt = e => { const d = e.target.closest?.('[data-r]'); return d && box.contains(d) ? { r: +d.dataset.r, c: d.dataset.c === undefined ? null : +d.dataset.c } : null; };
    box.onpointerdown = e => {
      if (e.button) return;
      const h = e.target.closest('[data-h]'), c = h && +h.dataset.h;
      if (e.target.dataset.all !== undefined) { box.focus(); return all(); }
      if (h) {
        if (e.target.classList.contains('dt-grip')) { e.preventDefault(); const x = e.clientX, w = widths[c]; drag(e, m => resize(c, w + m.clientX - x)); return; }
        if (e.target.closest('.dt-more')) return;
        return;
      }
      const p = cellAt(e); if (!p) return;
      if (p.c === null) { from = { r: e.shiftKey ? from.r : p.r, c: 0 }; at = { r: p.r, c: cols() - 1 }; draw(); showCell(); } else move(p.r, p.c, e.shiftKey);
      const row = p.c === null;
      drag(e, m => { const q = cellAt({ target: document.elementFromPoint(m.clientX, m.clientY) || box }); if (!q || q.r === at.r && (row || q.c === at.c)) return; if (row || q.c !== null) row ? (at = { r: q.r, c: cols() - 1 }, draw(), showCell()) : move(q.r, q.c, true); });
    };
    function drag(e, fn) { box.setPointerCapture(e.pointerId); box.onpointermove = fn; box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; }; }
    head.onclick = e => {
      const h = e.target.closest('[data-h]'); if (!h || e.target.classList.contains('dt-grip')) return;
      const c = +h.dataset.h; at = { r: -1, c }; from = { ...at }; draw(); showCell();
      if (e.target.closest('.dt-more')) sumOf === c ? toggleSummary(false) : summary(c); else sortBy(c);
      box.focus({ preventScroll: true });
    };
    head.ondblclick = e => { if (e.target.classList.contains('dt-grip')) fit(+e.target.closest('[data-h]').dataset.h); };
    function resize(c, w) { widths[c] = Math.round(Math.min(1200, Math.max(36, w))); drawn.forEach(x => { x.sig = ''; }); layout(true); draw(); }
    function fit(c) {      // as wide as what is on screen needs
      const pen = document.createElement('canvas').getContext('2d'), one = body.querySelector('.dt-c'); if (one) pen.font = getComputedStyle(one).font;
      let w = pen.measureText(info.columns[c].name).width + 48; for (const d of body.querySelectorAll(`[data-c="${c}"]`)) w = Math.max(w, pen.measureText(d.textContent).width + 16);
      resize(c, Math.min(700, w));
    }
    node.addEventListener('copy', e => {
      if (e.target.closest?.('input') || String(getSelection())) return;
      e.preventDefault(); copy();
    });
    const copy = attempt(async () => {
      if (!cols()) return;
      const s = span(), names = s.r0 < 0, only = s.r1 < 0;
      await call('dataCopy', id, only ? 1 : Math.max(0, s.r0), only ? 0 : s.r1, s.c0, s.c1, names);
      say(only ? 'Copied the column name.' : s.r0 === s.r1 && s.c0 === s.c1 ? 'Copied the cell.' : `Copied ${count(s.r1 - Math.max(0, s.r0) + 1, 'row')} and ${count(s.c1 - s.c0 + 1, 'column')}.`);
    });

    /* what a column holds */
    function toggleSummary(on = sumOf < 0) { if (on) return summary(at.c); sumOf = -1; side.hidden = true; sumButton.setAttribute('aria-pressed', false); draw(); if (side.contains(document.activeElement) || document.activeElement === document.body) box.focus(); }
    let summing = 0;
    async function summary(c) {
      if (c < 0 || !cols()) return;
      const mine = ++summing, first = sumOf < 0; sumOf = c; side.hidden = false; sumButton.setAttribute('aria-pressed', true); if (first) { side.replaceChildren(); requestAnimationFrame(() => move(at.r, at.c, true)); } draw(); side.classList.add('wait');
      let s; try { s = await call('dataSummary', id, c); } catch (e) { note = e.message; return words(); }
      if (mine !== summing || sumOf < 0 || !s) return;
      side.classList.remove('wait'); drawSummary(s);
    }
    const TYPES = { number: 'Numbers', text: 'Text', date: 'Dates', boolean: 'True or false', empty: 'Nothing in it' };
    const share = (n, of) => { const p = n / of * 100; return p > 0 && p < 1 ? 'under 1%' : p > 99 && p < 100 ? 'over 99%' : Math.round(p) + '%'; };
    function drawSummary(s) {
      const years = s.whole && s.min >= 1800 && s.max <= 2100, end = x => years ? String(x) : show(x);
      const rows = [['Type', s.whole ? 'Whole numbers' : TYPES[s.type]], ['Values', s.count.toLocaleString('en-GB')], ['Missing', s.missing ? `${s.missing.toLocaleString('en-GB')} (${share(s.missing, s.rows)})` : '0'], ['Different values', s.distinct.toLocaleString('en-GB')]];
      if (s.type === 'number') rows.push(['Smallest', end(s.min)], ['Largest', end(s.max)], ['Mean', show(s.mean)], ['Median', show(s.median)], ...(s.sd !== null ? [['Standard deviation', show(s.sd)]] : []));
      if (s.type === 'date') rows.push(['First', s.first], ['Last', s.last]);
      const out = [el('div', { className: 'dt-sum-top' }, el('h2', { textContent: s.name, title: s.name }), el('button', { className: 'x', textContent: '×', onclick: () => toggleSummary(false), aria: { label: 'Close the summary' } }))];
      if (s.rows !== s.all) out.push(el('p', { textContent: `Only the ${count(s.rows, 'row')} showing.` }));
      out.push(el('dl', {}, ...rows.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v })))));
      if (s.numbers) out.push(el('p', { textContent: `${count(s.numbers, 'value')} ${s.numbers === 1 ? 'is a number' : 'are numbers'}, but others are not, such as “${s.odd}”.` }));
      if (s.bins) out.push(el('h3', { textContent: 'How the values are spread' }), histogram(s.bins, end));
      if (s.top?.length) {
        if (s.distinct === s.count && s.count > 1) out.push(el('p', { textContent: 'Every value is different.' }));
        else {
          const top = s.top[0][1], others = s.distinct - s.top.length;
          out.push(el('h3', { textContent: 'Most common' }), el('ul', { className: 'dt-top' }, ...s.top.map(([v, n]) => {
            const b = el('span', { className: 'dt-fill' }); b.style.width = n / top * 100 + '%';
            return el('li', { title: `${v}\n${count(n, 'row')}, ${share(n, s.count)} of the values` }, el('span', { className: 'dt-word', textContent: oneLine(v) }), el('span', { className: 'dt-n', textContent: n.toLocaleString('en-GB') }), el('span', { className: 'dt-track' }, b));
          })), ...(others > 0 ? [el('p', { textContent: `And ${count(others, 'other value')}.` })] : []));
        }
      }
      side.replaceChildren(...out);
    }
    function histogram({ from, step, counts, single }, end) {
      const top = Math.max(...counts), edge = i => end(+(from + i * step).toPrecision(12)), about = i => `${single ? edge(i) : `${edge(i)} to ${edge(i + 1)}`}: ${count(counts[i], 'row')}`;
      const rest = single ? 'Point at a bar to see its value.' : 'Point at a bar to see its range.', tip = el('p', { className: 'dt-tip', textContent: rest }); let on = -1;
      const bars = counts.map((n, i) => { const f = el('span', { className: 'dt-fill' }); f.style.height = n ? Math.max(1.5, n / top * 100) + '%' : '0'; return el('span', { className: 'dt-col', onpointerenter: () => pick(i) }, f); });
      const pick = i => { on = i; bars.forEach((b, j) => b.classList.toggle('on', i === j)); tip.textContent = i < 0 ? rest : about(i); };
      const plot = el('div', { className: 'dt-plot', tabIndex: 0, onpointerleave: () => pick(-1), onblur: () => pick(-1), onkeydown: e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); pick(Math.min(bars.length - 1, Math.max(0, on + d))); } }, aria: { role: 'img', label: 'Bar chart. ' + counts.map((_, i) => about(i)).join('; ') } }, ...bars);
      return el('div', { className: 'dt-hist' }, el('span', { className: 'dt-max', textContent: top.toLocaleString('en-GB') }), plot, el('div', { className: 'dt-ends' }, el('span', { textContent: edge(0) }), el('span', { textContent: edge(single ? counts.length - 1 : counts.length) })), tip);
    }

    new ResizeObserver(() => { if (box.clientHeight) { offset = Math.min(offset, last()); draw(); } }).observe(box);
    let checking = false;
    const view = {
      node, focus: () => box.focus({ preventScroll: true }),
      shown() { layout(true); drawn.forEach(x => { x.sig = ''; }); headSig = ''; goTo(offset); box.scrollLeft = left; draw(); },
      close() { closed = true; call('dataClose', id).catch(() => {}); },
      async refresh() {
        if (checking || closed) return; checking = true;
        try {
          const now = await call('dataAgain', id); if (closed || !now) { if (lost) { lost = false; words(); } return; }
          lost = !!now.gone; note = now.blank ? 'This file is empty now. This is how it was.' : '';
          if (!now.gone && !now.blank) { const same = now.columns.map(c => c.name).join('\n') === info.columns.map(c => c.name).join('\n'); info = { ...now }; fresh(same && widths.length === cols()); } else words();
        } catch (e) { note = e.message; if (!closed) words(); } finally { checking = false; }
      },
    };
    layout(); words(); showCell(); return view;
  }

  /* ---------- pictures ---------- */
  async function picture(path, key) {
    let now = await call('picture', path); if (now.blank) return null;
    let real = false, closed = false; const isSvg = ctx.ext(path) === 'svg';
    const img = el('img', { alt: base(path), draggable: false }), size = el('span', { className: 'dt-tally', aria: { role: 'status' } }), zoom = button('Actual size', () => { real = !real; look(); });
    const stage = el('div', { className: 'pic-stage', tabIndex: 0, aria: { role: 'group', label: 'Picture' } }, img), wrong = el('p', { className: 'pic-wrong', hidden: true, textContent: 'This picture can’t be shown. The file may be damaged.' });
    const look = () => { stage.classList.toggle('real', real); zoom.textContent = real ? 'Fit in window' : 'Actual size'; };
    img.onload = () => { img.hidden = false; wrong.hidden = true; size.textContent = `${img.naturalWidth} × ${img.naturalHeight}, ${bytes(now.size)}`; };
    img.onerror = () => { img.hidden = true; wrong.hidden = false; size.textContent = bytes(now.size); };
    const put = () => { img.src = now.url; }; put(); stage.append(wrong);
    const node = el('div', { className: 'dt' }, bar(path, size, el('span', { className: 'grow' }), zoom,
      ...(isSvg ? [textButton(path, key)] : [button('Copy', attempt(async () => { const c = el('canvas', { width: img.naturalWidth, height: img.naturalHeight }); c.getContext('2d').drawImage(img, 0, 0); await call('pictureCopy', c.toDataURL('image/png')); say('Copied the picture.'); }))])), stage);
    return { node, focus: () => stage.focus(), shown() {}, close() { closed = true; },
      async refresh() {
        const t = await call('pictureTime', path).catch(() => 0); if (closed || !t || t === now.mtime) return;
        const n = await call('picture', path).catch(() => null); if (closed || !n || n.blank) return; now = n; put();
      } };
  }

  /* ---------- charts ---------- */
  const CHARTS = 'charts:', charts = []; let run = '', chosen = null, chartNode = null;
  const chart = () => charts.find(c => c.key === chosen) || charts.at(-1);
  function chartsPane() {
    if (chartNode) return chartNode;
    const img = el('img', { draggable: false }), name = el('b'), tell = el('span', { className: 'dt-tally' }), strip = el('div', { className: 'ch-strip', aria: { role: 'group', label: 'Charts from this run' } }), none = el('p', { className: 'ch-none', textContent: 'Charts appear here when a Python program you run in the terminal calls plt.show().' });
    const copy = button('Copy', attempt(async () => { await call('chartCopy', chart().key); say('Copied the chart.'); })), save = button('Save as PNG…', attempt(async () => { const n = await call('chartSave', chart().key); if (n) say(`Saved ${n}.`); }));
    const clear = button('Clear', () => { charts.length = 0; chosen = null; call('chartsClear').catch(() => {}); drawCharts(); });
    const stage = el('div', { className: 'pic-stage', tabIndex: 0, aria: { role: 'group', label: 'Chart' } }, img, none);
    chartNode = el('div', { className: 'dt ch' }, el('div', { className: 'dt-bar' }, name, tell, el('span', { className: 'grow' }), copy, save, clear), stage, strip);
    Object.assign(chartNode, { draw() {
      const c = chart(); img.hidden = !c; none.hidden = !!c; copy.disabled = save.disabled = clear.disabled = !c; strip.hidden = charts.length < 2;
      name.textContent = c?.title || ''; tell.textContent = c ? [c.program, c.moving && 'one moment from an animation, which can’t play here'].filter(Boolean).join(', ') : '';
      if (c) { if (img.src !== c.url) img.src = c.url; img.alt = `Chart: ${c.title}`; img.style.maxWidth = `min(100%, ${c.width / 2}px)`; img.style.maxHeight = `min(100%, ${c.height / 2}px)`; } else img.removeAttribute('src');
      const focus = strip.contains(document.activeElement);
      strip.replaceChildren(...charts.map((x, i) => el('button', { className: x === c ? 'on' : '', title: x.title, onclick: () => { chosen = x.key; drawCharts(); }, aria: { label: `Chart ${i + 1} of ${charts.length}: ${x.title}`, pressed: x === c } }, el('img', { src: x.url, alt: '', draggable: false }))));
      const on = strip.querySelector('.on'); on?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); if (focus) on?.focus();
    } });
    return chartNode;
  }
  const drawCharts = () => { chartsPane().draw(); };
  // Shows the tab without moving the cursor. Someone who is typing in the editor is told instead.
  function showCharts(gently) {
    drawCharts(); if (ctx.active === CHARTS) return;
    if (gently && document.activeElement?.closest('#editor, dialog, #side')) {
      if (!ctx.docs.has(CHARTS)) { ctx.docs.set(CHARTS, { path: 'Charts', label: 'Charts', diff: true, pane: chartNode }); ctx.tabs.push(CHARTS); ctx.drawTabs(); }
      return say('Your chart is in the Charts tab.');
    }
    ctx.openPane(CHARTS, 'Charts', 'Charts', chartNode);
  }
  ctx.on('chart', c => {
    if (!ctx.folder) return;
    if (c.run !== run) { run = c.run; charts.length = 0; }
    const i = charts.findIndex(x => x.key === c.key);
    if (i >= 0) { charts[i] = c; return drawCharts(); }
    charts.push(c); if (charts.length > 40) charts.shift(); chosen = c.key; showCharts(true);
  });
  // A program that needs a library which isn't installed says so in the terminal. Add how to get it.
  const tails = new Map();
  ctx.on('term', (id, d) => {
    const text = (tails.get(id) || '') + d, m = text.match(/ModuleNotFoundError[^\n]{0,40}No module named '(matplotlib|pandas|seaborn|numpy)'/);
    tails.set(id, m ? '' : text.slice(-120)); if (m) say(`${m[1]} isn’t installed yet. Click the robot to install it, or press Shift+Cmd+P and choose Install a Python Library.`, true);
  });
  ctx.on('termExit', id => tails.delete(id));
  ctx.on('changed', () => { for (const v of views.values()) v.refresh(); });

  new MutationObserver(() => views.get(ctx.active)?.shown()).observe(document.documentElement, { attributeFilter: ['style'] });      // the text size changed

  return {
    commands: { charts: () => { showCharts(); } }, names: [['Show Charts', 'charts']], needsFolder: ['charts'],
    opens(path, line) {
      const k = kind(path); if (!k || line !== undefined && (k === 'table' || ctx.ext(path) === 'svg') || asText().includes(path)) return null;
      return async () => { if (!await openView(path)) await ctx.open(path, 0); };
    },
    extensions(path) {
      const k = kind(path); if (k !== 'table' && ctx.ext(path) !== 'svg') return [];
      return showPanel.of(view => {
        const dom = el('div', { className: 'dt-bar dt-switch' });
        if (view.state.readOnly) dom.hidden = true;
        else dom.append(button(k === 'table' ? 'View as table' : 'View as picture', () => toView(path)));
        return { dom, top: true };
      });
    },
    on: {
      show(key) { views.get(key)?.shown(); },
      theme() { views.get(ctx.active)?.shown(); },
      folder() { views.clear(); charts.length = 0; run = ''; chosen = null; tails.clear(); if (chartNode) drawCharts(); },
      async renamed(to) {
        const l = asText(); if (l.some(p => to(p) !== p)) ctx.pref('astext:' + ctx.folder, l.map(to));
        for (const key of [...views.keys()]) { const old = key.slice(5), path = to(old); if (path === old) continue; const was = ctx.active; await ctx.open(path); takePlace(key); if (was !== key) ctx.show(was); }
      },
    },
  };
};
