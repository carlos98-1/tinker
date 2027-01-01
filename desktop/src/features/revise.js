// Revise: flashcards from the project's Markdown notes. A card is "Q: …" then "A: …", or "term :: meaning" on one line.
// A card you knew comes back after 1, 3, 7, 16, then 35 days. One you didn't comes back in the same sitting.
import { links, written, painter, pictures } from './markdown.js';
const DAYS = [0, 1, 3, 7, 16, 35], KEY = 'revise';
export const cardsIn = (text, path) => {
  const out = [], lines = text.replace(/\r\n?/g, '\n').split('\n'); let card = null, side = '', fence = '';
  const end = () => { if (card && card.q.trim() && card.a.trim()) out.push({ ...card, q: card.q.trim(), a: card.a.trim() }); card = null; side = ''; };
  lines.forEach((l, i) => {
    const f = /^\s*(```+|~~~+)/.exec(l), m = !fence && /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\*\*|__)?(Q|A)(?:uestion|nswer)?\s*\d*\s*(?:\*\*|__)?:(?:\*\*|__)?\s*(.*)$/.exec(l), pair = !fence && !f && !card && /^\s*(?:[-*+]\s+)?(.+?)\s+::\s+(.+)$/.exec(l);
    if (m && m[1] === 'Q') { end(); card = { path, line: i + 1, q: m[2], a: '' }; side = 'q'; } else if (m && card) { side = 'a'; card.a += (card.a ? '\n' : '') + m[2]; }
    else if (pair) out.push({ path, line: i + 1, q: pair[1].trim(), a: pair[2].trim() });
    else if (card) { if (!fence && (/^#{1,6}\s/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l) || side === 'a' && !l.trim() && card.a.trim() && !/^(\s{2,}|\s*[-*+\d$|`]|\s*$)/.test(lines[i + 1] || ''))) end(); else card[side] += '\n' + l; }
    if (f) fence = !fence ? f[1] : f[1].startsWith(fence) ? '' : fence;
  }); end(); return out;
};
const id = c => { let h = 5381; for (const ch of c.q.replace(/\s+/g, ' ')) h = (h * 33 ^ ch.codePointAt(0)) >>> 0; return h.toString(36) + c.q.length.toString(36); }, today = () => { const d = new Date(); return Math.floor((d - d.getTimezoneOffset() * 6e4) / 864e5); };

export default ctx => {
  const { el, call, say, attempt, pref } = ctx, paint = painter(ctx); let again = null;
  const go = attempt(async () => {
    if (ctx.docs.has(KEY)) { ctx.show(KEY); return again(); }
    const store = 'cards:' + ctx.folder, from = ctx.cur()?.path, start = from && /\.(md|markdown)$/i.test(from) ? from : ''; let all = [], line = [], flipped = false, known = 0, seen = pref(store) || {};
    const which = el('select', { aria: { label: 'Which notes' }, onchange: () => load() }), left = el('span', { className: 'rv-left', role: 'status' }), card = el('div', { className: 'rv-card' }), foot = el('div', { className: 'rv-foot' }), node = el('div', { className: 'rv', tabIndex: 0 }, el('div', { className: 'dg-bar' }, which, left), el('div', { className: 'rv-in' }, card, foot));
    links(ctx, card, () => line[0]?.path || '');
    const show = (text, path) => el('div', { className: 'n-read' }, ...written(text, { load: pictures(ctx, path), paint }).childNodes), days = n => n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`, due = c => (seen[c.id]?.due ?? 0) <= today();
    function answer(knew) {
      const c = line.shift(); if (!c) return; if (!c.again || !knew) { const was = seen[c.id]?.box || 0, box = knew ? Math.min(5, was + 1) : 0; seen = { ...(pref(store) || {}), [c.id]: { box, due: today() + DAYS[box] } }; }
      if (knew) { known++; if (c.again) seen = { ...seen, [c.id]: { box: 1, due: today() + 1 } }; } else line.splice(Math.min(3, line.length), 0, { ...c, again: true }); pref(store, seen); flipped = false; draw();
    }
    function draw() {
      const c = line[0]; left.textContent = c ? `${line.length} to go` : '';
      if (!all.length) { card.replaceChildren(el('h1', { textContent: 'No cards yet' }), el('p', { textContent: 'Write questions in any Markdown file (.md) in this folder, in either of these ways:' }), el('pre', { textContent: 'Q: What does a heuristic do?\nA: It estimates the cost left to reach the goal.\n\nprimary key :: a column that picks out exactly one row' }), el('p', { textContent: 'Formulas, code, tables and pictures work on both sides.' })); foot.replaceChildren(); return; }
      if (!c) {
        const next = Math.min(...all.map(x => seen[x.id]?.due ?? today() + 1)); card.replaceChildren(el('h1', { textContent: known ? 'All done' : 'Nothing to go over today' }), el('p', { textContent: (known ? `You knew ${known} ${known === 1 ? 'card' : 'cards'}. ` : '') + `The next ones come back ${days(next - today())}.` }));
        foot.replaceChildren(el('button', { className: 'small', textContent: 'Go over all of them anyway', onclick: () => { line = mix(all); known = 0; draw(); node.focus(); } })); return;
      }
      card.replaceChildren(el('div', { className: 'rv-from', textContent: c.path }), show(c.q, c.path), ...(flipped ? [el('hr'), show(c.a, c.path)] : []));
      foot.replaceChildren(...(flipped ? [el('button', { className: 'small', textContent: 'Not yet (1)', onclick: () => answer(false) }), el('button', { className: 'primary', textContent: 'Knew it (2)', onclick: () => answer(true) })] : [el('button', { className: 'primary', textContent: 'Show the answer (Space)', onclick: flip })]), el('button', { className: 'small rv-edit', textContent: 'Edit', title: 'Go to this card in your notes', onclick: () => ctx.open(c.path, c.line) }));
    }
    const flip = () => { flipped = true; draw(); node.focus(); }, mix = l => { l = [...l]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
    node.onkeydown = e => { if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('select')) return; if ((e.key === ' ' || e.key === 'Enter') && !flipped && line.length && !e.target.closest('.rv-edit')) { e.preventDefault(); flip(); } else if (flipped && (e.key === '1' || e.key === '2')) { e.preventDefault(); answer(e.key === '2'); node.focus(); } };
    let turn = 0, sum = ''; const load = attempt(async () => {
      const mine = ++turn, files = (await call('walk')).filter(f => /\.(md|markdown)$/i.test(f)).slice(0, 500), got = (await Promise.all(files.map(async f => cardsIn(ctx.docs.has(f) ? ctx.textOf(f) : (await call('read', f).catch(() => null))?.text || '', f)))).flat(); if (mine !== turn) return;
      const ids = new Set(), fresh = got.map(c => ({ ...c, id: id(c) })).filter(c => !ids.has(c.id) && ids.add(c.id)), have = [...new Set(fresh.map(c => c.path))], want = which.options.length ? which.value : have.includes(start) ? start : ''; which.replaceChildren(el('option', { value: '', textContent: 'All my notes' }), ...have.map(f => el('option', { value: f, textContent: f }))); which.value = have.includes(want) ? want : ''; which.hidden = !have.length;
      all = fresh.filter(c => !which.value || c.path === which.value); const now = which.value + '\n' + JSON.stringify(all.map(c => [c.id, c.a])); if (now === sum) { const at = new Map(all.map(c => [c.id, c])); line = line.map(c => ({ ...c, line: at.get(c.id).line })); return; } sum = now; known = 0; flipped = false; line = mix(all.filter(due)); draw();
    });
    again = async () => { await load(); if (ctx.active === KEY) node.focus(); }; ctx.openPane(KEY, 'Revise', 'Revise', node, () => { again = null; }); await load(); node.focus();
  });
  return { commands: { revise: go }, names: [['Revise (flashcards from my notes)', 'revise']], needsFolder: ['revise'], on: { show: k => { if (k === KEY) again?.(); } } };
};
