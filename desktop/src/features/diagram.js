// Draws boxes joined by lines: tables and their keys, or classes and what they extend. Boxes can be dragged, and the
// picture copied or saved. boxes: [{ id, title, kind, rows: [{ text, mark, line }] }]   links: [{ from, to, row, at, ends: [a, b], dashed, label }]
const NS = 'http://www.w3.org/2000/svg', ROW = 20, HEAD = 30;
const make = (tag, attrs, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };
const pen = document.createElement('canvas').getContext('2d'), SANS = '-apple-system, "Helvetica Neue", Arial, sans-serif';
const wide = (text, font) => { pen.font = font + ' ' + SANS; return pen.measureText(text).width; };
const PAPER = { paper: '#ffffff', box: '#ffffff', head: '#e8eef7', ink: '#1b1f24', dim: '#667080', line: '#5b6675', key: '#9a6700' }, SCREEN = { paper: 'none', box: 'var(--sunk)', head: 'color-mix(in srgb, var(--go) 22%, var(--panel))', ink: 'var(--ink)', dim: 'var(--dim)', line: 'var(--dim)', key: 'var(--go)' };

export function arrange(boxes, links, down) {
  const by = new Map(boxes.map(b => [b.id, b])), ties = links.filter(l => l.from !== l.to && by.has(l.from) && by.has(l.to)), level = new Map(), busy = new Set();
  const deep = id => { if (level.has(id)) return level.get(id); if (busy.has(id)) return 0; busy.add(id); let n = 0; for (const l of ties) if (l.from === id) n = Math.max(n, deep(l.to) + 1); busy.delete(id); level.set(id, n); return n; };
  for (const b of boxes) { b.w = Math.max(110, 24 + wide(b.title, '600 13px'), b.kind ? 24 + wide(b.kind, '11px') : 0, ...b.rows.map(r => 20 + (r.mark ? 26 : 0) + wide(r.text, '12px'))); b.h = HEAD + (b.kind ? 12 : 0) + (b.rows.length ? b.rows.length * ROW + 8 : 0); deep(b.id); }
  const joined = new Set(ties.flatMap(l => [l.from, l.to])), lanes = [];
  for (const b of boxes) if (joined.has(b.id)) (lanes[level.get(b.id)] ||= []).push(b);
  const near = new Map(boxes.map(b => [b.id, []])); for (const l of ties) { near.get(l.from).push(l.to); near.get(l.to).push(l.from); }
  // Boxes settle next to the ones they are joined to, so fewer lines cross.
  const place = new Map(), number = lane => lane.forEach((b, i) => place.set(b.id, (i + .5) / lane.length)); lanes.forEach(number);
  for (let turn = 0; turn < 8; turn++) for (const lane of turn % 2 ? [...lanes].reverse() : lanes) { const want = new Map(lane.map(b => { const n = near.get(b.id); return [b, n.reduce((s, x) => s + place.get(x), 0) / n.length]; })); lane.sort((a, b) => want.get(a) - want.get(b)); number(lane); }
  const long = down ? 'w' : 'h', thick = down ? 'h' : 'w', gap = 34, size = lane => lane.reduce((s, b) => s + b[long] + gap, -gap), most = Math.max(0, ...lanes.map(size)); let across = 0;
  for (const lane of lanes) { let along = (most - size(lane)) / 2; const t = Math.max(...lane.map(b => b[thick])); for (const b of lane) { if (down) { b.x = along; b.y = across; } else { b.y = along; b.x = across; } along += b[long] + gap; } across += t + 80; }
  // Those joined to nothing go in rows underneath.
  let x = 0, y = lanes.length ? (down ? across - 80 : most) + 46 : 0, tall = 0; const right = Math.max(760, down ? most : across - 80);
  for (const b of boxes) if (!joined.has(b.id)) { if (x && x + b.w > right) { x = 0; y += tall + gap; tall = 0; } b.x = x; b.y = y; x += b.w + gap; tall = Math.max(tall, b.h); }
}

function end(kind, x, y, dx, dy, ink, box) {
  const at = (a, b) => `${x + dx * a - dy * b},${y + dy * a + dx * b}`, s = { stroke: ink, fill: 'none', 'stroke-width': 1.3 };      // a: away from the box, b: to the side
  if (kind === 'many') return [make('path', { ...s, d: `M${at(0, -6)} L${at(11, 0)} L${at(0, 6)}` })];
  if (kind === 'one') return [make('path', { ...s, d: `M${at(8, -6)} L${at(8, 6)}` })];
  if (kind === 'parent') return [make('path', { ...s, fill: box, d: `M${at(0, 0)} L${at(12, -7)} L${at(12, 7)} Z` })];
  if (kind === 'arrow') return [make('path', { ...s, d: `M${at(10, -5)} L${at(0, 0)} L${at(10, 5)}` })];
  return [];
}
function picture(boxes, links, down, p) {
  const by = new Map(boxes.map(b => [b.id, b])), m = 24, x0 = Math.min(0, ...boxes.map(b => b.x)) - m, y0 = Math.min(0, ...boxes.map(b => b.y)) - m, x1 = Math.max(...boxes.map(b => b.x + b.w)) + m + 30, y1 = Math.max(...boxes.map(b => b.y + b.h)) + m;
  const svg = make('svg', { xmlns: NS, viewBox: `${x0} ${y0} ${x1 - x0} ${y1 - y0}`, width: x1 - x0, height: y1 - y0, 'font-family': SANS }), fill = c => c.includes('(') ? { style: `fill:${c}` } : { fill: c };
  const ink = p.line.includes('(') ? 'currentColor' : p.line; if (ink === 'currentColor') svg.style.color = p.line;
  if (p.paper !== 'none') svg.append(make('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: p.paper }));
  const rowY = (b, r) => b.y + HEAD + (b.kind ? 12 : 0) + 4 + (r >= 0 ? r * ROW + ROW / 2 : -18), used = new Map(), spread = (b, side, n) => { const k = b.id + side, i = used.get(k) || 0; used.set(k, i + 1); return n * ((i % 2 ? 1 : -1) * Math.ceil(i / 2)); };
  // A line that has to pass other boxes goes through the nearest gap between them. `v`: it mostly runs up and down.
  const gap = (v, a, b, want, lo, hi) => {
    const [s, size, t, tall] = v ? ['x', 'w', 'y', 'h'] : ['y', 'h', 'x', 'w'], way = boxes.filter(o => o !== a && o !== b && o[t] < hi && o[t] + o[tall] > lo), clear = n => way.every(o => n < o[s] - 8 || n > o[s] + o[size] + 8);
    if (clear(want)) return want; return way.flatMap(o => [o[s] - 14, o[s] + o[size] + 14]).filter(clear).sort((p, q) => Math.abs(p - want) - Math.abs(q - want))[0] ?? want;
  };
  links.forEach((l, i) => {
    const a = by.get(l.from), b = by.get(l.to); if (!a || !b) return; let d, A, B;
    if (a === b) { const ya = rowY(a, l.row ?? -1), yb = rowY(a, l.at ?? -1) - (l.row === l.at ? 14 : 0), x = a.x + a.w; A = [x, ya, 1, 0]; B = [x, yb, 1, 0]; d = `M${x},${ya} H${x + 26} V${yb} H${x}`; }
    else if (down && (a.y >= b.y + b.h || b.y >= a.y + a.h)) { const up = a.y > b.y, xa = a.x + a.w / 2 + spread(a, up ? 't' : 'b', 14), xb = b.x + b.w / 2 + (l.ends[1] === 'parent' ? 0 : spread(b, up ? 'b' : 't', 14)), ya = up ? a.y : a.y + a.h, yb = up ? b.y + b.h : b.y, mid = l.ends[1] === 'parent' ? yb + (up ? 34 : -34) : (ya + yb) / 2 + (i % 5 - 2) * 6; A = [xa, ya, 0, up ? -1 : 1]; B = [xb, yb, 0, up ? 1 : -1]; d = `M${xa},${ya} V${mid} H${xb} V${yb}`;
      const s = up ? -1 : 1, lo = Math.min(ya, yb) + 1, hi = Math.max(ya, yb) - 1; if (boxes.some(o => o !== a && o !== b && o.y < hi && o.y + o.h > lo)) { const e1 = ya + s * (22 + i % 5 * 5), e2 = yb - s * (24 + i % 5 * 5), g = gap(true, a, b, xb, lo, hi); d = `M${xa},${ya} V${e1} H${g} V${e2} H${xb} V${yb}`; } }
    else {
      const ya = down ? a.y + a.h / 2 : rowY(a, l.row ?? -1), yb = down ? b.y + b.h / 2 : rowY(b, l.at ?? -1), left = a.x >= b.x + b.w + 20, right = b.x >= a.x + a.w + 20;
      if (left || right) { const xa = left ? a.x : a.x + a.w, xb = left ? b.x + b.w : b.x, mid = (xa + xb) / 2 + (i % 7 - 3) * 6; A = [xa, ya, left ? -1 : 1, 0]; B = [xb, yb, left ? 1 : -1, 0]; d = `M${xa},${ya} H${mid} V${yb} H${xb}`;
        const s = left ? -1 : 1, lo = Math.min(xa, xb) + 1, hi = Math.max(xa, xb) - 1; if (boxes.some(o => o !== a && o !== b && o.x < hi && o.x + o.w > lo)) { const e1 = xa + s * (22 + i % 5 * 5), e2 = xb - s * (22 + i % 5 * 5), g = gap(false, a, b, yb, lo, hi); d = `M${xa},${ya} H${e1} V${g} H${e2} V${yb} H${xb}`; } }
      else { const xa = a.x + a.w, xb = b.x + b.w, out = Math.max(xa, xb) + 22 + i % 4 * 6; A = [xa, ya, 1, 0]; B = [xb, yb, 1, 0]; d = `M${xa},${ya} H${out} V${yb} H${xb}`; }
    }
    svg.append(make('path', { d, fill: 'none', stroke: ink, 'stroke-width': 1.3, ...(l.dashed ? { 'stroke-dasharray': '5 4' } : {}) }), ...end(l.ends[0], ...A, ink, 'none'));
    const tip = end(l.ends[1], ...B, ink, 'none'); if (l.ends[1] === 'parent') Object.entries(fill(p.paper === 'none' ? 'var(--bg)' : p.paper)).forEach(([k, v]) => tip[0].setAttribute(k, v)); svg.append(...tip);
  });
  for (const b of boxes) {
    const g = make('g', { 'data-box': b.id }), top = HEAD + (b.kind ? 12 : 0), text = (x, y, t, more) => { const n = make('text', { x, y, ...more }); n.textContent = t; return n; };
    g.append(make('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 4, stroke: ink, 'stroke-width': 1.2, ...fill(p.box) }), make('path', { d: `M${b.x + .6},${b.y + top} V${b.y + 4} q0,-3.4 3.4,-3.4 H${b.x + b.w - 4} q3.4,0 3.4,3.4 V${b.y + top} Z`, ...fill(p.head) }));
    if (b.kind) g.append(text(b.x + b.w / 2, b.y + 15, b.kind, { 'font-size': 11, 'text-anchor': 'middle', ...fill(p.dim) }));
    g.append(text(b.x + b.w / 2, b.y + top - 10, b.title, { 'font-size': 13, 'font-weight': 600, 'text-anchor': 'middle', ...(b.slant ? { 'font-style': 'italic' } : {}), ...fill(p.ink) }));
    if (b.rows.length) g.append(make('path', { d: `M${b.x},${b.y + top} h${b.w}`, stroke: ink, 'stroke-width': 1 }));
    b.rows.forEach((r, i) => { const y = b.y + top + 4 + i * ROW; if (r.line) g.append(make('path', { d: `M${b.x},${y} h${b.w}`, stroke: ink, 'stroke-width': .7 })); if (r.mark) g.append(text(b.x + 9, y + 14, r.mark, { 'font-size': 10, 'font-weight': 600, ...fill(p.key) })); g.append(text(b.x + 10 + (r.mark ? 26 : 0), y + 14, r.text, { 'font-size': 12, ...(r.under ? { 'text-decoration': 'underline' } : {}), ...(r.slant ? { 'font-style': 'italic' } : {}), ...fill(p.ink) })); });
    svg.append(g);
  }
  return svg;
}

export function diagram(ctx, { name, label, down = false, onopen }) {
  const { el, call, say, attempt } = ctx, moved = new Map(); let boxes = [], links = [], drag = null, zoom = 0, scale = 1;      // zoom 0: as big as fits, but still readable
  const view = el('div', { className: 'dg-view', tabIndex: 0, aria: { label } }), draw = () => { if (!boxes.length) return; const s = picture(boxes, links, down, SCREEN); const w = +s.getAttribute('width'), h = +s.getAttribute('height'); if (!drag) scale = zoom || Math.min(1, Math.max(.45, Math.min((view.clientWidth - 4) / w || 1, (view.clientHeight - 4) / h || 1))); s.style.width = w * scale + 'px'; s.style.height = h * scale + 'px'; s.style.stroke = 'none'; s.setAttribute('role', 'img'); s.setAttribute('aria-label', label); view.replaceChildren(s); };
  const png = async () => {
    const s = picture(boxes, links, down, PAPER), w = +s.getAttribute('width'), h = +s.getAttribute('height'), k = Math.min(2, 12000 / Math.max(w, h)), i = new Image(); i.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(new XMLSerializer().serializeToString(s)); await i.decode();
    const c = el('canvas', { width: Math.round(w * k), height: Math.round(h * k) }); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer());
  };
  view.onpointerdown = e => { const g = e.target.closest('[data-box]'); if (!g || e.button) return; const b = boxes.find(b => b.id === g.dataset.box); drag = { b, x: e.clientX / scale - b.x, y: e.clientY / scale - b.y }; view.setPointerCapture(e.pointerId); };
  view.onpointermove = e => { if (!drag) return; drag.b.x = Math.max(0, e.clientX / scale - drag.x); drag.b.y = Math.max(0, e.clientY / scale - drag.y); moved.set(drag.b.id, [drag.b.x, drag.b.y]); draw(); };
  if (onopen) view.ondblclick = e => { const g = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-box]');      /* dragging sends the event to the whole view */ if (g) onopen(g.dataset.box); };
  view.onpointerup = view.onpointercancel = () => { drag = null; };
  const button = (textContent, title, go) => el('button', { className: 'small', textContent, title, onclick: attempt(go) });
  const resize = by => { const x = (view.scrollLeft + view.clientWidth / 2) / scale, y = (view.scrollTop + view.clientHeight / 2) / scale; zoom = by ? Math.min(2, Math.max(.2, scale * by)) : 0; draw(); view.scrollTo(x * scale - view.clientWidth / 2, y * scale - view.clientHeight / 2); };
  const node = el('div', { className: 'dg' }, el('div', { className: 'dg-bar' }, button('Copy picture', 'Copy it to paste into a report', async () => { await call('diagramCopy', await png()); say('Copied the diagram. Paste it into your report.'); }), button('Save as PNG…', 'Save the diagram as a picture', async () => { const n = await call('diagramSave', await png(), name); if (n) say(`Saved ${n}.`); }), button('Lay out again', 'Put the boxes back where Tinker had them', () => { moved.clear(); arrange(boxes, links, down); draw(); }), button('−', 'Smaller', () => resize(1 / 1.25)), button('+', 'Bigger', () => resize(1.25)), button('Fit', 'Fit the window', () => resize(0)), el('span', { className: 'dg-tip', textContent: 'Drag a box to move it.' })), view);
  return { node, png, update(b, l) { boxes = b; links = l; if (!boxes.length) return view.replaceChildren(); arrange(boxes, links, down); for (const x of boxes) if (moved.has(x.id)) [x.x, x.y] = moved.get(x.id); const first = !view.firstChild; draw(); if (first) view.scrollTo((view.scrollWidth - view.clientWidth) / 2, down ? 0 : (view.scrollHeight - view.clientHeight) / 2); } };
}
