// The panel beside the terminal that shows variables and the call stack while a program is stopped. It knows nothing about
// the language. A row is { name, type, value, id? }, where a row with an id can be opened. A frame is { i, name, note }.
//   kids(id, limit)  gives { rows, more } for an open row        frame(i)  gives the rows of a frame, and shows its line
export function varPanel({ el, hide }) {
  let kids = async () => ({ rows: [], more: 0 }), frame = async () => null;
  const head = el('p', { className: 'vp-note' }), tree = el('div', { className: 'vp-tree', aria: { role: 'tree', label: 'Variables' } }), stack = el('div', { className: 'vp-stack' });
  const node = el('aside', { id: 'vars', hidden: true, aria: { label: 'Variables' } },
    el('div', { className: 'vp-main' }, el('div', { className: 'vp-row vp-cols' }, el('span', { textContent: 'Name' }), el('span', { textContent: 'Type' }), el('span', { textContent: 'Value' }), el('button', { className: 'x', textContent: '×', title: 'Hide variables', onclick: hide, aria: { label: 'Hide variables' } })), head, tree),
    el('div', { className: 'vp-side' }, el('div', { className: 'vp-cols', textContent: 'Call stack' }), stack));
  const open = new Set(['this']), limits = new Map();
  let before = new Map(), now = new Map(), turn = 0, stop = null;       // values at the last stop and at this one, by frame

  // Everything is fetched first and put on the page in one go, so the panel doesn't flicker on each step.
  async function draw(rows, more, path, level, old, seen, parent, note = 0) {
    const out = [];
    for (const r of rows) {
      const key = path + r.name, isOpen = !!r.id || r.id === 0 ? open.has(key) : null, text = r.type + ' ' + r.value;
      const changed = old && (old.has(key) ? old.get(key) !== text : !path); seen.set(key, text);
      const row = el('div', { className: 'vp-row' + (changed ? ' changed' : ''), aria: { role: 'treeitem', level, ...(isOpen === null ? {} : { expanded: isOpen }) } },
        el('span', { className: 'vp-name', title: r.name }, isOpen === null ? el('i') : el('button', { className: 'tw', textContent: isOpen ? '▾' : '▸', onclick: () => { open.has(key) ? open.delete(key) : open.add(key); again(key); }, aria: { label: (isOpen ? 'Close ' : 'Open ') + r.name } }), el('b', { textContent: r.name })),
        el('span', { className: 'vp-type', textContent: r.type, title: r.type }), el('span', { className: 'vp-value', textContent: r.value, title: r.value }));
      row.dataset.key = key; row.style.setProperty('--level', level - 1);
      if (isOpen !== null) row.ondblclick = () => row.querySelector('.tw').click();
      out.push(row);
      if (isOpen && level < 12) { const k = await kids(r.id, limits.get(key) || 100); out.push(...await draw(k.rows, k.more, key + '\t', level + 1, old, seen, key, k.note)); }
    }
    if (note > 0) out.push(el('p', { className: 'vp-none', textContent: `and ${note.toLocaleString('en-GB')} more` }));
    if (more > 0) out.push(el('button', { className: 'vp-more', textContent: `${more.toLocaleString('en-GB')} more. Show the next 100`, disabled: (limits.get(parent) || 100) >= 2000, onclick: () => { limits.set(parent, (limits.get(parent) || 100) + 100); again(); } }));
    return out;
  }
  const again = async key => { if (!stop) return; await fill(stop.rows, stop.at); if (key) [...tree.children].find(r => r.dataset.key === key)?.querySelector('.tw')?.focus(); };
  async function fill(rows, at) {
    const mine = ++turn, key = stop.keys.get(at), seen = new Map(), kept = tree.scrollTop;
    const list = await draw(rows, 0, '', 1, before.get(key), seen, ''); if (mine !== turn) return;
    Object.assign(stop, { rows, at }); now.set(key, seen);
    tree.replaceChildren(...(list.length ? list : [el('p', { className: 'vp-none', textContent: 'No variables here yet.' })])); tree.scrollTop = kept;
    for (const b of stack.children) b.setAttribute('aria-current', b.dataset.i === String(at));
  }
  return {
    node,
    use(source) { ({ kids, frame } = source); },          // whichever debugger is running answers
    async show({ frames, rows, depth = frames.length, error = '' }) {
      for (const [k, v] of now) before.set(k, v); now = new Map();
      for (const k of before.keys()) if (parseInt(k) > depth) before.delete(k);                 // calls that have finished
      stop = { rows, at: frames[0]?.i, keys: new Map(frames.map(f => [f.i, `${depth - f.i} ${f.name}`])) };
      stack.replaceChildren(...frames.map(f => { const b = el('button', { title: f.name + ', ' + f.note, onclick: async () => { const s = stop, r = await frame(f.i); if (r && stop === s) await fill(r, f.i); } }, el('b', { textContent: f.name }), el('span', { textContent: f.note })); b.dataset.i = f.i; return b; }));
      head.textContent = error; head.className = 'vp-note' + (error ? ' bad' : ''); node.classList.remove('busy');
      await fill(rows, stop.at);
    },
    running(text = 'Running') { turn++; stop = null; head.textContent = text; head.className = 'vp-note'; node.classList.add('busy'); },
    clear() { turn++; stop = null; before = new Map(); now = new Map(); limits.clear(); open.clear(); open.add('this'); tree.replaceChildren(); stack.replaceChildren(); head.textContent = ''; node.classList.remove('busy'); },
  };
}

// The one panel, to the right of the terminal, that every debugger shares.
let shared = null;
export function sharedPanel(ctx) {
  if (shared) return shared;
  const panel = varPanel({ el: ctx.el, hide: () => toggle(false) }), beside = ctx.el('div', { id: 'beside' }), box = ctx.$('terms');
  box.replaceWith(beside); beside.append(box, panel.node);
  function toggle(on = panel.node.hidden) { ctx.pref('vars', on); panel.node.hidden = !on; }
  return shared = { panel, toggle };
}
