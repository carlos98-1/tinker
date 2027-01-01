// Practice problems: a list to choose from, and a panel beside the file with the question, hints and a button that runs hidden tests.
import { PROBLEMS, nicely, problemAt, shown } from '../problems.js';
import { written } from './markdown.js';
const KEY = 'practice', NAME = { py: 'Python', java: 'Java' };

export default ctx => {
  const { el, call, say, attempt, pref, $ } = ctx; let list = null, now = '', busy = false, turn = 0; const last = new Map();
  const side = el('section', { id: 'practice', tabIndex: 0, aria: { label: 'Practice problem' } }), solved = () => pref('practice') || {}, button = (textContent, title, onclick, more = {}) => el('button', { className: 'small', textContent, title, onclick, ...more });
  const begin = attempt(async (id, lang) => { const r = await call('practiceStart', id, lang); pref('practiceLang', lang); await ctx.open(r.path); if (!r.fresh) say('This is the file you started before.'); });

  /* ---------- the list ---------- */
  function draw() {
    if (!list) return; const done = solved(), n = PROBLEMS.filter(p => done[p.id]).length, topics = [...new Set(PROBLEMS.map(p => p.topic))];
    list.replaceChildren(el('div', { className: 'pr-in' }, el('h1', { textContent: 'Practice problems' }), el('p', { className: 'pr-dim', textContent: `Write the code, then check it against hidden tests. Hints come one at a time, and Tinker never shows the answer. ${n ? `Solved: ${n} of ${PROBLEMS.length}.` : ''}` }),
      ...topics.flatMap(t => [el('h2', { textContent: t }), ...PROBLEMS.filter(p => p.topic === t).map(p => el('div', { className: 'pr-row' }, el('b', { textContent: p.title }), el('span', { className: 'pr-level', textContent: p.level }), ...['py', 'java'].map(l => button((done[p.id]?.[l] ? '✓ ' : '') + NAME[l], done[p.id]?.[l] ? `Solved in ${NAME[l]}. Open it again.` : `Solve it in ${NAME[l]}`, () => begin(p.id, l), { className: 'small' + (done[p.id]?.[l] ? ' pr-done' : ''), aria: { label: `${p.title} in ${NAME[l]}${done[p.id]?.[l] ? ', solved' : ''}` } }))))])));
  }
  function open() { if (ctx.docs.has(KEY)) { ctx.show(KEY); return draw(); } list = el('div', { className: 'pr', tabIndex: 0 }); ctx.openPane(KEY, 'Practice', 'Practice', list, () => { list = null; }); draw(); list.focus(); }

  /* ---------- the panel ---------- */
  const here = () => { const d = ctx.cur(); return d && !d.diff ? d.path : ''; }, at = () => problemAt(here());
  function place() {
    const a = at(), want = a && !$('halves').querySelector('.half-name:not([hidden])'); if (!want) { side.remove(); now = ''; return; } if (!side.isConnected || side !== $('halves').lastChild) $('halves').append(side); if (now !== here()) { now = here(); panel(a); }
  }
  function panel({ problem: p, lang }) {
    const path = here(), hints = pref('practiceHints') || {}, seen = () => Math.min(hints[p.id] || 0, p.hints.length), tips = el('div', { className: 'pr-hints' }), out = el('div', { className: 'pr-out', role: 'status' }), check = el('button', { className: 'primary', textContent: 'Check my code', title: 'Save, then run the tests', onclick: () => test() }), other = lang === 'py' ? 'java' : 'py';
    const tip = () => tips.replaceChildren(...p.hints.slice(0, seen()).map((t, i) => el('p', { className: 'pr-hint' }, el('b', { textContent: `Hint ${i + 1}: ` }), t)), ...(seen() < p.hints.length ? [button(seen() ? 'Show another hint' : 'Show a hint', `${p.hints.length - seen()} left`, () => { hints[p.id] = seen() + 1; pref('practiceHints', { ...(pref('practiceHints') || {}), [p.id]: hints[p.id] }); tip(); })] : [el('p', { className: 'pr-dim', textContent: 'That is every hint. Try stepping through your code with Watch It Run (F6) to see where it goes wrong.' })])); tip();
    side.replaceChildren(el('div', { className: 'pr-from', textContent: `${p.topic} · ${p.level}${solved()[p.id]?.[lang] ? ' · Solved' : ''}` }), el('h1', { textContent: p.title }), el('div', { className: 'n-read' }, ...written(p.text).childNodes), el('h2', { textContent: 'Examples' }), ...p.cases.slice(0, p.show).map(c => el('pre', { textContent: `${nicely(p, c, lang)}\n→ ${shown(c.want, lang)}` })),
      el('div', { className: 'pr-go' }, check, button('All problems', 'Go back to the list', open), button(`Try it in ${NAME[other]}`, `Open this problem in ${NAME[other]}`, () => begin(p.id, other))), out, el('h2', { textContent: 'Hints' }), tips); side.scrollTop = 0; side.test = () => test();

    const line = n => button(`Go to line ${n}`, '', () => ctx.open(path, n)), code = t => el('pre', { textContent: t });
    function why(r, c) {
      const o = []; if (r.stuck) o.push(el('p', { textContent: 'It took too long, so Tinker stopped it. Look for a loop that never ends, or recursion that does the same work again and again.' })); else if (r.quit) o.push(el('p', { textContent: 'The program ended in the middle of this test.' })); else if (r.none) o.push(el('p', { textContent: 'Not run, because an earlier test stopped the program.' }));
      else if (r.error) { o.push(el('p', { textContent: `It stopped with ${r.error}${r.text ? `: ${r.text}` : ''}.`.replace(/\.\.$/, '.') })); if (/^(EOFError|NoSuchElementException)$/.test(r.error) && /input|read|line|^$/i.test(r.text + 'x')) o.push(el('p', { textContent: 'If you ask the user to type something, take that out. The values arrive as parameters.' })); if (/^(RecursionError|StackOverflowError)$/.test(r.error)) o.push(el('p', { textContent: 'It called itself too many times. Check that it has a case that stops, and that every call gets closer to it.' })); if (r.line) o.push(line(r.line)); }
      else {
        o.push(el('p', {}, 'Your answer: ', el('code', { textContent: 'other' in r ? `${r.other} (${r.type})` : shown(r.value, lang) })), el('p', {}, 'Right answer: ', el('code', { textContent: shown(c.want, lang) })));
        if (r.value === null && lang === 'py') o.push(el('p', { textContent: r.said?.trim() ? 'It printed something but returned nothing. Use return to give the answer back.' : 'None means nothing was returned. Check that every way through your code reaches a return.' })); else if (typeof r.value === 'string' && typeof c.want === 'number') o.push(el('p', { textContent: 'That is text, not a number.' }));
      } if (r.said?.trim() && !r.none) o.push(el('p', { className: 'pr-dim', textContent: 'It also printed:' }), code(r.said.trim().slice(0, 300))); return o;
    }
    function tell(r) {
      if (r.broken) { const b = r.broken; out.replaceChildren(el('p', { className: 'pr-bad', textContent: b.stuck ? 'Your file never finished loading.' : b.shape ? 'The tests couldn’t use your code.' : lang === 'java' ? 'It didn’t compile.' : `Your file stopped with ${b.error} before the tests could start.` }), el('p', { textContent: b.stuck ? 'Code outside your function runs as soon as the file is opened. Look there for a loop that never ends.' : b.shape ? 'Keep the names, the inputs and the type it gives back as they were in the starter.' : b.text || '' }), ...(b.line ? [line(b.line)] : [])); return; }
      const good = r.results.filter(x => x.ok).length, all = r.results.length, first = r.results.findIndex(x => !x.ok);
      out.replaceChildren(el('p', { className: good === all && !r.banned ? 'pr-good' : 'pr-bad', textContent: r.banned ? 'Nearly there' : good === all ? `Solved! All ${all} tests pass.` : `${good} of ${all} tests pass.` }), ...(r.banned ? [el('p', { textContent: p.banned })] : []),
        ...r.results.map((x, i) => { const c = p.cases[i], hidden = i >= p.show, name = el('span', { textContent: hidden ? `Hidden test: ${c.about}` : `Example ${i + 1}` }); if (x.ok) return el('div', { className: 'pr-test ok' }, el('i', { textContent: '✓' }), name);
          const box = el('details', { open: i === first }, el('summary', {}, el('i', { textContent: '✕' }), name), el('div', { className: 'pr-why' })), inside = box.lastChild, full = () => inside.replaceChildren(code(nicely(p, c, lang)), ...why(x, c)); if (!hidden || x.none) full(); else inside.append(el('p', { textContent: x.error ? `It stopped with ${x.error}.` : x.stuck ? 'It took too long.' : 'Can you work out what goes wrong here?' }), button('Show this test', 'See what went in and what should come out', full)); return box; }),
        ...(good === all && !r.banned ? [el('div', { className: 'pr-go' }, ...(lang === 'py' && p.params ? [button('See its Big-O', 'How Fast Is It?', () => ctx.go('speed'))] : []), ...(next() ? [button('Next problem', next().title, () => begin(next().id, lang))] : []))] : []));
    }
    const next = () => { const i = PROBLEMS.indexOf(p), done = solved(); return [...PROBLEMS.slice(i + 1), ...PROBLEMS.slice(0, i)].find(x => !done[x.id]?.[lang]); };
    const test = attempt(async () => {
      if (busy) { await call('practiceStop'); return; } if (ctx.docs.has(path) && ctx.isDirty(path) && !await ctx.save(path)) return; const mine = ++turn; busy = true; check.textContent = 'Stop'; out.replaceChildren(el('p', { textContent: lang === 'java' ? 'Compiling and running the tests…' : 'Running the tests…' }));
      try {
        const r = await call('practiceCheck', path); if (mine !== turn) return; if (r.stopped) { out.replaceChildren(el('p', { textContent: 'Stopped.' })); return; } last.set(path, r);
        if (r.results?.every(x => x.ok) && !r.banned) { const d = solved(); pref('practice', { ...d, [p.id]: { ...d[p.id], [lang]: 1 } }); side.querySelector('.pr-from').textContent = `${p.topic} · ${p.level} · Solved`; draw(); } tell(r);
      } catch (e) { out.replaceChildren(el('p', { className: 'pr-bad', textContent: e.message })); } finally { busy = false; check.textContent = 'Check my code'; }
    });
    if (last.has(path)) tell(last.get(path));
  }
  const checkHere = () => { if (!side.isConnected) return say('Open a practice problem first: Go > Practice Problems.'); return side.test(); };
  return { commands: { practice: open, practiceCheck: checkHere }, names: [['Practice Problems', 'practice'], ['Check My Practice Code', 'practiceCheck']], needsFolder: ['practice', 'practiceCheck'], on: { show: k => { place(); if (k === KEY) draw(); }, folder: () => { last.clear(); place(); }, beside: place, renamed: () => { now = ''; place(); } } };
};
