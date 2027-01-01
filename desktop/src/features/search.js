// Search Visualiser: BFS, DFS, uniform cost, greedy and A* on a graph you type or a maze you draw, one step at a time.
import { GRAPH, KINDS, MUD, OPEN, checkEstimate, costsLeft, grid, newMaze, readGraph, search } from '../searches.js';
const KEY = 'search', NS = 'http://www.w3.org/2000/svg', svg = (t, a = {}, ...kids) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); e.append(...kids); return e; };
const ABOUT = {
  bfs: ['Finds the path with the fewest steps. That is only the cheapest path when every step costs the same.', 'Always finds a path if there is one. Time and memory: O(b^d).'],
  dfs: ['Follows one way as far as it goes, then backs up. The path it finds can be a long way from the best.', 'Finds a path if there is one, as it remembers where it has been. Time: O(b^m). On a tree it needs little memory: O(b·m).'],
  ucs: ['Always finds the cheapest path, as long as no cost is below zero. It looks in every direction, because it has no idea where the goal is.', 'Always finds a path if there is one. Time and memory: O(b^(1 + C*/ε)).'],
  greedy: ['Heads straight for what looks closest to the goal and ignores the cost so far. Often quick, but the path may not be the cheapest.', 'Finds a path if there is one, as it remembers where it has been. Time and memory: O(b^m) at worst.'],
  astar: ['Adds the cost so far to the estimate. It finds the cheapest path as long as the estimate is never too high (admissible).', 'Always finds a path if there is one. The better the estimate, the less it has to explore.'],
};
const HOW = [['manhattan', 'Manhattan (across + down)'], ['straight', 'Straight line'], ['none', 'Always 0']], PAINT = [['#', 'Walls'], ['~', `Mud (costs ${MUD})`], ['.', 'Rub out'], ['start', 'Move the start'], ['goal', 'Move the goal']];
const list = (a, and = 'and') => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ` ${and} ` + a.at(-1), few = n => String(Math.round(n * 100) / 100), count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// Places a graph: by distance from the start, then nudged apart. The same graph always looks the same.
function place(g, wide) {
  const level = new Map([[g.start, 0]]), line = [g.start], both = new Map(g.all.map(n => [n, []])); for (const e of g.edges) { both.get(e.a).push(e.b); both.get(e.b).push(e.a); }
  while (line.length) { const n = line.shift(); for (const t of both.get(n)) if (!level.has(t)) { level.set(t, level.get(n) + 1); line.push(t); } } const far = Math.max(1, ...level.values()); for (const n of g.all) if (!level.has(n)) level.set(n, far);
  const lanes = []; for (const n of g.all) (lanes[level.get(n)] ||= []).push(n); const at = new Map(); lanes.forEach((l, x) => l.forEach((n, i) => at.set(n, { x: x * 150, y: (i - (l.length - 1) / 2) * 120 + (x % 2 ? 14 : -14) })));
  if (g.goal !== g.start && at.has(g.goal)) at.get(g.goal).x = Math.max(at.get(g.goal).x, Math.max(...[...at.values()].map(p => p.x)) + (lanes.at(-1)?.length > 1 ? 60 : 0));
  const all = [...at.entries()]; for (let turn = 0; turn < 260; turn++) {
    const step = 1 - turn / 260, push = new Map(all.map(([n]) => [n, [0, 0]])), move = (n, x, y) => { const p = push.get(n); p[0] += x; p[1] += y; };
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const [a, p] = all[i], [b, q] = all[j], dx = q.x - p.x || .1, dy = q.y - p.y || .1, d = Math.hypot(dx, dy), f = d < 260 ? 5200 / (d * d) * 8 : 0; move(a, -dx / d * f, -dy / d * f); move(b, dx / d * f, dy / d * f); }
    for (const e of g.edges) { const p = at.get(e.a), q = at.get(e.b), dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1, f = (d - 135) * .035; move(e.a, dx / d * f, dy / d * f); move(e.b, -dx / d * f, -dy / d * f);
      for (const [n, r] of all) if (n !== e.a && n !== e.b) { const t = ((r.x - p.x) * dx + (r.y - p.y) * dy) / (d * d); if (t <= 0.05 || t >= .95) continue; const ox = r.x - p.x - t * dx || .1, oy = r.y - p.y - t * dy || .1, o = Math.hypot(ox, oy); if (o < 46) { const k = (46 - o) * .22; move(n, ox / o * k, oy / o * k); move(e.a, -ox / o * k / 2, -oy / o * k / 2); move(e.b, -ox / o * k / 2, -oy / o * k / 2); } } }
    for (const [n, p] of all) { const [x, y] = push.get(n), m = Math.hypot(x, y) || 1, k = Math.min(m, 22 * step + 1) / m; p.x += x * k; p.y += y * k; }
  }
  return at;
}

export default ctx => {
  const { el, pref } = ctx;
  const button = (textContent, title, onclick, more = {}) => el('button', { className: 'small', textContent, title, onclick, ...more });
  const choice = (label, options, onchange) => { const s = el('select', { aria: { label }, onchange: () => onchange(s.value) }, ...options.map(([value, textContent]) => el('option', { value, textContent }))); return s; };
  function open() {
    if (ctx.docs.has(KEY)) return ctx.show(KEY);
    const kept = pref('search') || {}, fine = z => z && Number.isInteger(z.w) && typeof z.cells === 'string' && z.cells.length % z.w === 0 && z.cells[z.start] && z.cells[z.goal];
    let mode = kept.mode === 'maze' ? 'maze' : 'graph', kind = KINDS[kept.kind] ? kept.kind : 'bfs', how = HOW.some(h => h[0] === kept.how) ? kept.how : 'manhattan', text = typeof kept.text === 'string' ? kept.text : GRAPH, maze = fine(kept.maze) ? kept.maze : { ...OPEN };
    let problem, run, runs, at = 0, timer = 0, spots = new Map(), marks = new Map(), quiz = null, paint = '#', good = null, shape = '', fix = null;
    const keep = () => pref('search', { mode, kind, how, text, maze });
    const modes = choice('What to search', [['graph', 'A graph'], ['maze', 'A maze']], v => { mode = v; at = 0; stop(); quiz = null; build(); }), kinds = choice('Search', Object.entries(KINDS).map(([k, v]) => [k, v.name]), v => pick(v)), hows = choice('Estimate (h)', HOW, v => { how = v; solve(); });
    const edit = button('Edit the graph', 'Change the places, costs and estimates', () => { write.hidden = !write.hidden; edit.setAttribute('aria-pressed', String(!write.hidden)); if (!write.hidden) area.focus(); }), test = button('Test me', 'Work out what comes off the frontier next, and click it', () => quizzing(!quiz));
    const tools = el('span', { className: 'se-tools' }, el('span', { textContent: 'Draw ' }), choice('Draw', PAINT, v => { paint = v; }), button('New maze', 'Make a random maze', () => { maze = newMaze(21, 13); at = 0; build(); }), button('Open map', 'Go back to the map Tinker starts with', () => { maze = { ...OPEN }; at = 0; build(); }), button('Clear', 'Take away every wall and the mud', () => { maze = { ...maze, cells: '.'.repeat(maze.cells.length) }; at = 0; build(); }));
    const area = el('textarea', { spellcheck: false, value: text, aria: { label: 'The graph, as text' }, oninput: () => { text = area.value; clearTimeout(fix); fix = setTimeout(() => { at = 0; build(); }, 250); } }), wrong = el('div', { className: 'se-wrong', role: 'status' });
    const write = el('div', { className: 'se-write', hidden: true }, el('p', { textContent: 'A B 4 joins A and B with cost 4. A > B 4 is one way only. A = 7 is the estimate from A to the goal.' }), area, wrong, button('Use the example', 'Put back the graph Tinker starts with', () => { area.value = text = GRAPH; at = 0; build(); }));
    const picture = el('div', { className: 'se-picture' }), said = el('div', { className: 'se-said', role: 'status' }), lists = el('div', { className: 'se-lists' }), table = el('div'), about = el('div', { className: 'se-about' });
    const back = button('◀ Back', 'One step back (Left arrow)', () => { stop(); go(at - 1); }), play = button('Play', 'Play or pause (Space)', () => timer ? stop() : start()), next = button('Next ▶', 'One step on (Right arrow)', () => { stop(); go(at + 1); }, { className: 'primary' }), slide = el('input', { type: 'range', min: 0, value: 0, aria: { label: 'Step' }, oninput: () => { stop(); go(+slide.value); } }), where = el('span', { className: 'se-where' }), speed = choice('Speed', [['1', 'Slow'], ['2.5', 'Normal'], ['7', 'Fast']], () => { if (timer) { stop(); start(); } }); speed.value = '2.5';
    const steps = el('div', { className: 'se-steps' }, back, play, next, slide, where, speed), key = el('div', { className: 'se-key' }, ...[['front', 'Frontier'], ['done', 'Explored'], ['now', 'Just taken'], ['way', 'Path']].map(([c, t]) => el('span', {}, el('i', { className: c }), t)));
    const node = el('div', { className: 'se', tabIndex: 0 }, el('div', { className: 'dg-bar se-bar' }, modes, kinds, hows, edit, tools, el('span', { className: 'grow' }), test), el('div', { className: 'se-body' }, el('div', { className: 'se-left' }, write, picture, key, steps), el('div', { className: 'se-right' }, said, lists, el('h2', { textContent: 'The five searches on this map' }), table, about)));
    const uses = () => kind === 'greedy' || kind === 'astar', n = id => problem.name(id), value = e => kind === 'ucs' ? `g = ${few(e.g)}` : kind === 'greedy' ? `h = ${few(e.h)}` : kind === 'astar' ? `f = ${few(e.g)} + ${few(e.h)} = ${few(e.f)}` : '';

    function pick(k) { kind = k; kinds.value = k; at = 0; stop(); if (quiz) quiz = { right: 0, asked: 0, missed: false }; solve(); }
    // Something about the map changed: read it, draw it, and search it again.
    function build() {
      modes.value = mode; kinds.value = kind; hows.value = how; hows.hidden = tools.hidden = mode !== 'maze'; edit.hidden = test.hidden = mode !== 'graph'; if (mode === 'maze') write.hidden = true; edit.setAttribute('aria-pressed', String(!write.hidden));
      if (mode === 'graph') {
        const g = readGraph(text); wrong.replaceChildren(...g.wrong.slice(0, 4).map(([l, t]) => el('p', { textContent: l ? `Line ${l}: ${t}` : t })), ...(g.wrong.length || !g.guessed || !g.missing.length ? [] : [el('p', { className: 'se-dim', textContent: `${list(g.missing)} ${g.missing.length === 1 ? 'has' : 'have'} no estimate, so 0 is used.` })]));
        if (g.wrong.length) { if (good) { g.wrong.length = 0; problem = good; } else problem = readGraph(GRAPH); } else problem = good = g; const now = JSON.stringify([problem.all, problem.edges.map(e => [e.a, e.b]), problem.start, problem.goal]); if (now !== shape) { shape = now; spots = place(problem); }
      } solve();
    }
    function solve() {
      if (mode === 'maze') problem = grid(maze, how); const end = run && at === run.steps.length - 1 && at > 0; runs = Object.fromEntries(Object.keys(KINDS).map(k => [k, search(problem, k)])); run = runs[kind]; slide.max = run.steps.length - 1; at = end && mode === 'maze' ? run.steps.length - 1 : Math.min(at, run.steps.length - 1); hows.disabled = !uses();
      (mode === 'maze' ? drawMaze : drawGraph)(); compare(); go(at); keep();
    }
    const from = (id, e) => { const s = run.steps; for (let i = at; i >= 0; i--) { const f = s[i].frontier.find(x => x.id === id); if (f) return f; if (s[i].took?.id === id) return s[i].took; } return null; };
    function go(i) {
      at = Math.max(0, Math.min(run.steps.length - 1, i)); const s = run.steps[at], last = at === run.steps.length - 1, front = new Set(s.frontier.map(e => e.id)), done = new Set(s.explored), way = new Set(last && run.found ? run.path : []);
      slide.value = at; where.textContent = `Step ${at} of ${quiz ? '?' : run.steps.length - 1}`; back.disabled = at === 0; next.disabled = last; play.disabled = false; if (last) stop();
      for (const [id, m] of marks) { const c = s.took?.id === id && !way.has(id) ? 'now' : way.has(id) ? 'way' : front.has(id) ? 'front' : done.has(id) ? 'done' : ''; if (m.was !== c) { m.was = c; m.node.setAttribute('class', m.base + ' ' + c); } if (m.cost) { const e = (front.has(id) || done.has(id)) && from(id); m.cost.textContent = e ? kind === 'astar' ? `${few(e.g)}+${few(e.h)}=${few(e.f)}` : kind === 'greedy' ? `h ${few(e.h)}` : `g ${few(e.g)}` : uses() ? `h ${few(problem.h(id))}` : ''; } }
      for (const l of picture.querySelectorAll('.se-edge')) { const p = way.size ? run.path : [], a = p.indexOf(l.dataset.a), b = p.indexOf(l.dataset.b), on = a >= 0 && b >= 0 && Math.abs(a - b) === 1 && (l.dataset.one !== '1' || b > a), tree = !on && !quiz && [...front, ...done].some(id => { const e = from(id); return e?.from !== null && e && (e.from === l.dataset.a && id === l.dataset.b || e.from === l.dataset.b && id === l.dataset.a && l.dataset.one !== '1'); }); l.setAttribute('class', 'se-edge' + (on ? ' way' : tree ? ' tree' : '')); }
      if (mode === 'maze') route.setAttribute('points', way.size ? run.path.map(id => `${id % maze.w * 24 + 12},${Math.floor(id / maze.w) * 24 + 12}`).join(' ') : ''); tell(s, last);
    }
    function tell(s, last) {
      const k = KINDS[kind], out = [], spot = id => mode === 'maze' ? 'the square at ' + n(id) : n(id), p = (t, className = '') => out.push(el('p', { textContent: t, className }));
      if (!s.took) p(quiz ? `Which place does ${k.short} take first? Click it.` : `The frontier starts with only ${mode === 'maze' ? 'the start square' : n(problem.start)}. Press Next to take the first step.`);
      else {
        p(`Takes ${spot(s.took.id)}${value(s.took) ? ` (${value(s.took)})` : ''}.`, 'se-big'); p(`${k.short} ${k.rule}.${s.ties?.length ? mode === 'maze' ? ` ${count(s.ties.length, 'other square')} tied with it, so the one found first goes first.` : ` It tied with ${list(s.ties.map(n))}, and ties go in alphabetical order.` : ''}`);
        const of = w => s.news.filter(x => x.what === w).map(x => x.id), by = new Map(s.frontier.map(e => [e.id, e])), show = id => n(id) + (k.by ? ` (${value(by.get(id))})` : '');
        if (s.found) {
          p(`That is the goal. ${mode === 'maze' ? 'The path' : run.path.map(n).join(' → ')} costs ${few(run.cost)} over ${count(run.path.length - 1, 'step')}.`, 'se-good'); const best = costsLeft(problem, problem.all).get(problem.start); if (run.cost > best + 1e-9) p(`It isn’t the cheapest. There is a path that costs ${few(best)}.`);
        } else if (mode === 'maze') { const a = of('new').length, b = of('better').length, d = of('done').length; p([a && `Adds ${count(a, 'new square')}.`, b && `Finds a cheaper way to ${count(b, 'square')}.`, d && `Skips ${d} already explored.`].filter(Boolean).join(' ') || 'Nothing new from here.'); }
        else {
          if (of('new').length) p(`Adds ${list(of('new').map(show))}.`); for (const x of s.news) if (x.what === 'better') p(`Finds a cheaper way to ${n(x.id)}: ${few(x.g)} rather than ${few(x.was)}.`); else if (x.what === 'again') p(`Finds a cheaper way to ${n(x.id)}, which was already explored: ${few(x.g)} rather than ${few(x.was)}. It goes back on the frontier.`);
          if (of('sooner').length) p(`Moves ${list(of('sooner'))} to the top of the stack.`); if (of('waiting').length) p(`Leaves ${list(of('waiting'))} as ${of('waiting').length === 1 ? 'it was' : 'they were'}: already on the frontier${k.by === 'g' || k.by === 'f' ? ', and no cheaper this way' : ''}.`); if (of('done').length) p(`Skips ${list(of('done'))}: already explored.`); if (!s.news.length) p('Nothing leads on from here.');
        }
        if (last && !run.found) p('The frontier is empty, so there is no way to the goal.', 'se-good');
      }
      if (quiz) { if (last) p(`You got ${quiz.right} of ${quiz.asked} right first time.`, 'se-good'); else if (s.took) p('What comes off the frontier next? Click it.', 'se-good'); } said.replaceChildren(...out);
      const line = quiz ? [...s.frontier].sort((a, b) => problem.tie(a.id, b.id)) : s.frontier, most = mode === 'maze' ? 8 : 40, chip = (t, c) => el('span', { className: 'se-chip ' + c, textContent: t });
      lists.replaceChildren(el('div', {}, el('b', { textContent: `Frontier (${s.frontier.length})` }), el('small', { textContent: quiz ? ' in no special order' : kind === 'dfs' ? ' top of the stack first' : ' next one first' })), el('div', { className: 'se-chips' }, ...(line.length ? line.slice(0, most).map(e => chip(mode === 'maze' ? k.by ? few(e[k.by]) : `${e.id % maze.w + 1},${Math.floor(e.id / maze.w) + 1}` : n(e.id) + (k.by && !quiz ? ` ${few(e[k.by])}` : ''), 'front')) : [el('small', { textContent: 'empty' })]), ...(line.length > most ? [el('small', { textContent: `and ${line.length - most} more` })] : [])),
        el('div', {}, el('b', { textContent: `Explored (${s.explored.length})` }), ...(mode === 'maze' ? [] : [el('small', { textContent: ' in order' })])), ...(mode === 'maze' ? [] : [el('div', { className: 'se-chips' }, ...(s.explored.length ? s.explored.map(id => chip(n(id), 'done')) : [el('small', { textContent: 'none yet' })]))]));
    }
    function compare() {
      const best = Math.min(...Object.values(runs).map(r => r.cost ?? Infinity)), row = (tag, cells) => cells.map(c => el(tag, { textContent: c }));
      table.replaceChildren(el('table', { className: 'se-table' }, el('tr', {}, ...row('th', ['Search', 'Path cost', 'Steps', 'Explored', 'Most on frontier'])), ...Object.entries(runs).map(([k, r]) => { const t = el('tr', { className: k === kind ? 'on' : '' }, el('td', {}, el('button', { textContent: KINDS[k].short, title: `Show ${KINDS[k].name}`, onclick: () => pick(k) })), ...row('td', r.found && !quiz ? [few(r.cost) + (r.cost <= best + 1e-9 ? ' ✓' : ''), r.path.length - 1, r.taken, r.most] : quiz ? ['?', '?', '?', '?'] : ['no path', '', r.taken, r.most])); return t; })));
      const c = uses() ? checkEstimate(problem, problem.all) : { high: [], uneven: [] }, notes = []; if (c.high.length) { const h = c.high[0]; notes.push(`The estimate is too high at ${list(c.high.slice(0, 4).map(x => n(x.id)))}, so it isn’t admissible. From ${n(h.id)} the real cost is ${few(h.real)}, but h says ${few(h.h)}. A* can miss the cheapest path.`); } else if (c.uneven.length && mode === 'graph') { const u = c.uneven[0]; notes.push(`The estimate is admissible but not consistent: from ${n(u.id)} to ${n(u.to)} it drops by more than the step costs. A* may have to explore a place twice.`); } else if (uses() && mode === 'graph' && !problem.guessed) notes.push('This graph has no estimates, so every h is 0. Add some with lines like A = 7.'); else if (uses() && mode === 'graph') notes.push('The estimate is never too high, so it is admissible. It is also consistent.');
      about.replaceChildren(el('h2', { textContent: KINDS[kind].name }), ...ABOUT[kind].map(t => el('p', { textContent: t })), ...notes.map(t => el('p', { className: 'se-note', textContent: t })), el('p', { className: 'se-dim', textContent: 'The goal is checked when it comes off the frontier. Some courses check BFS sooner, when a place is first found, so their BFS can stop a little earlier.' }));
    }

    /* ---------- drawing ---------- */
    let route = null;
    function drawMaze() {
      const { w, cells } = maze, h = cells.length / w, s = svg('svg', { viewBox: `-1 -1 ${w * 24 + 2} ${h * 24 + 2}`, class: 'se-maze', role: 'img', 'aria-label': 'The maze' }); marks = new Map(); route = svg('polyline', { class: 'se-route' });
      [...cells].forEach((c, i) => { const x = i % w * 24, y = Math.floor(i / w) * 24, base = 'se-cell' + (c === '#' ? ' wall' : c === '~' ? ' mud' : ''), r = svg('g', { class: base, 'data-i': i }, svg('rect', { x, y, width: 24, height: 24 })); if (c === '~') r.append(svg('path', { d: `M${x + 5},${y + 9} q3.5,-4 7,0 t7,0 M${x + 5},${y + 16} q3.5,-4 7,0 t7,0`, class: 'se-wave' })); if (c !== '#') { r.append(svg('circle', { cx: x + 12, cy: y + 12, r: 5, class: 'se-pip' })); marks.set(i, { node: r, base, was: '' }); } s.append(r); });
      s.append(route); for (const [id, t] of [[maze.start, 'S'], [maze.goal, 'G']]) { const x = id % w * 24 + 12, y = Math.floor(id / w) * 24 + 12, l = svg('text', { x, y: y + 5, class: 'se-letter' }); l.textContent = t; s.append(svg('circle', { cx: x, cy: y, r: 10, class: 'se-end' }), l); }
      let to = null, seen = new Set(); const put = e => { const r = picture.firstChild.getBoundingClientRect(), x = Math.floor(((e.clientX - r.left) / r.width * (w * 24 + 2) - 1) / 24), y = Math.floor(((e.clientY - r.top) / r.height * (h * 24 + 2) - 1) / 24), i = y * w + x; if (x < 0 || y < 0 || x >= w || y >= h || seen.has(i)) return; seen.add(i);
        if (paint === 'start' || paint === 'goal') { if (i === maze.start || i === maze.goal) return; const c = [...maze.cells]; if (c[i] === '#') c[i] = '.'; maze = { ...maze, cells: c.join(''), [paint]: i }; } else { if (i === maze.start || i === maze.goal || maze.cells[i] === to) return; maze = { ...maze, cells: maze.cells.slice(0, i) + to + maze.cells.slice(i + 1) }; } stop(); solve(); };
      // The picture is made again after each change, so the window follows the mouse, not the square it started on.
      s.onpointerdown = e => { if (e.button) return; e.preventDefault(); node.focus(); const c = e.target.closest('[data-i]'), i = c ? +c.dataset.i : -1; to = paint === '#' && maze.cells[i] === '#' ? '.' : paint; const mine = e.pointerId, move = e => { if (e.pointerId === mine) put(e); }, up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }; seen = new Set(); put(e); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); };
      picture.replaceChildren(s); picture.dataset.mode = 'maze';
    }
    function drawGraph() {
      const g = problem, size = new Map(g.all.map(n => [n, Math.max(40, n.length * 8.5 + 20)])), s = svg('svg', { class: 'se-graph', role: 'group', 'aria-label': 'The graph' }), edges = svg('g'), tops = svg('g'); marks = new Map();
      const line = () => {
        const used = []; edges.replaceChildren(...g.edges.flatMap(e => {
          const a = spots.get(e.a), b = spots.get(e.b), dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, pair = e.one && g.edges.some(o => o !== e && o.one && o.a === e.b && o.b === e.a), ox = pair ? -uy * 9 : 0, oy = pair ? ux * 9 : 0, out = n => { const w = size.get(n) / 2, r = 20; return Math.abs(ux) * r > Math.abs(uy) * w ? Math.min(w / Math.abs(ux), Math.hypot(w, r)) : Math.min(r / (Math.abs(uy) || 1e-9), Math.hypot(w, r)); }, x1 = a.x + ox + ux * Math.min(out(e.a), d / 2), y1 = a.y + oy + uy * Math.min(out(e.a), d / 2), x2 = b.x + ox - ux * Math.min(out(e.b), d / 2), y2 = b.y + oy - uy * Math.min(out(e.b), d / 2), G = svg('g', { class: 'se-edge', 'data-a': e.a, 'data-b': e.b, 'data-one': e.one ? 1 : 0 }, svg('line', { x1, y1, x2, y2 }));
          if (e.one) G.append(svg('path', { d: `M${x2},${y2} L${x2 - ux * 11 - uy * 5},${y2 - uy * 11 + ux * 5} L${x2 - ux * 11 + uy * 5},${y2 - uy * 11 - ux * 5} Z` })); const put = k => [x1 + (x2 - x1) * k - uy * (pair ? 9 : 0), y1 + (y2 - y1) * k + ux * (pair ? 9 : 0)], spot = [.5, .36, .64, .28, .72].map(put).find(([x, y]) => used.every(([a, b]) => Math.abs(a - x) > 24 || Math.abs(b - y) > 17)) || put(.5), t = svg('text', { x: spot[0], y: spot[1] + 4.5 }); used.push(spot); t.textContent = few(e.cost); G.append(t); return [G];
        }));
      };
      const fit = () => { const p = g.all.map(n => spots.get(n)), x0 = Math.min(...g.all.map(n => spots.get(n).x - size.get(n) / 2)) - 26, x1 = Math.max(...g.all.map(n => spots.get(n).x + size.get(n) / 2)) + 26, y0 = Math.min(...p.map(q => q.y)) - 36, y1 = Math.max(...p.map(q => q.y)) + 48, w = Math.max(360, x1 - x0), h = Math.max(220, y1 - y0); s.setAttribute('viewBox', `${x0 - (w - x1 + x0) / 2} ${y0 - (h - y1 + y0) / 2} ${w} ${h}`); s.style.maxWidth = w * 1.7 + 'px'; };
      for (const id of g.all) {
        const w = size.get(id), base = 'se-node' + (id === g.start ? ' start' : id === g.goal ? ' goal' : ''), t = svg('text', { y: 5 }), cost = svg('text', { y: 35, class: 'se-cost' }), N = svg('g', { class: base, 'data-node': id, tabindex: quiz ? 0 : -1, role: 'button', 'aria-label': id }, svg('rect', { x: -w / 2, y: -20, width: w, height: 40, rx: 20 }), ...(id === g.goal ? [svg('rect', { x: -w / 2 + 4, y: -16, width: w - 8, height: 32, rx: 16, class: 'se-inner' })] : []), t, cost); t.textContent = id; marks.set(id, { node: N, base, was: '', cost });
        if (id === g.start || id === g.goal) { const l = svg('text', { y: -26, class: 'se-cost' }); l.textContent = id === g.start ? 'start' : 'goal'; N.append(l); } const set = () => N.setAttribute('transform', `translate(${spots.get(id).x},${spots.get(id).y})`); set(); tops.append(N);
        N.onkeydown = e => { if (quiz && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); guess(id); } };
        N.onpointerdown = e => { if (e.button) return; const m = s.getScreenCTM().inverse(), P = e => new DOMPoint(e.clientX, e.clientY).matrixTransform(m), a = P(e), o = { ...spots.get(id) }; let moved = false; N.setPointerCapture(e.pointerId); N.onpointermove = e => { const b = P(e); if (!moved && Math.hypot(b.x - a.x, b.y - a.y) < 4) return; moved = true; spots.set(id, { x: o.x + b.x - a.x, y: o.y + b.y - a.y }); set(); line(); }; N.onpointerup = N.onpointercancel = () => { N.onpointermove = N.onpointerup = N.onpointercancel = null; if (moved) { fit(); go(at); } else if (quiz) guess(id); }; };
      }
      line(); fit(); s.append(edges, tops); picture.replaceChildren(s); picture.dataset.mode = 'graph';
    }

    /* ---------- playing, and the quiz ---------- */
    function start() { if (at === run.steps.length - 1) go(0); play.textContent = 'Pause'; const wait = (mode === 'maze' ? 220 : 2600) / +speed.value; timer = setInterval(() => { if (!node.isConnected) return stop(); go(at + 1); }, wait); }
    function stop() { clearInterval(timer); timer = 0; play.textContent = 'Play'; }
    function quizzing(on) { stop(); quiz = on ? { right: 0, asked: 0, missed: false } : null; test.textContent = on ? 'Stop the test' : 'Test me'; test.setAttribute('aria-pressed', String(!!on)); for (const b of [back, play, next, slide, speed]) b.hidden = !!on; at = 0; solve(); node.focus(); }
    function guess(id) {
      const s = run.steps[at], want = run.steps[at + 1]?.took; if (!want) return; const e = s.frontier.find(x => x.id === id), by = KINDS[kind].by, hint = t => { quiz.missed = true; const old = said.querySelector('.se-bad'); old?.remove(); said.prepend(el('p', { className: 'se-bad', textContent: t })); };
      if (id === want.id) { quiz.asked++; if (!quiz.missed) quiz.right++; quiz.missed = false; return go(at + 1); }
      if (!e) return hint(s.explored.includes(id) ? `${id} has already been explored.` : `${id} isn’t on the frontier yet.`); if (by && e[by] === want[by]) { const was = quiz.missed; hint(`Nearly: ${id} is tied for the smallest ${by}, but ties go in alphabetical order.`); quiz.missed = was; return; }
      hint(by ? `${id} has ${value(e)}. Something else on the frontier has a smaller ${by}.` : kind === 'bfs' ? `${id} is on the frontier, but something has waited longer.` : `${id} is on the frontier, but something was added after it.`);
    }
    node.onkeydown = e => { if (e.metaKey || e.ctrlKey || e.altKey || quiz || /^(TEXTAREA|SELECT|INPUT|BUTTON)$/.test(e.target.tagName)) return; if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); stop(); go(at + (e.key === 'ArrowRight' ? 1 : -1)); } else if (e.key === ' ') { e.preventDefault(); play.click(); } };
    ctx.openPane(KEY, 'Search Visualiser', 'Search Visualiser', node, () => { clearTimeout(fix); stop(); keep(); }); build(); node.focus();
  }
  return { commands: { searches: open }, names: [['Search Visualiser (BFS, DFS, A*)', 'searches']], needsFolder: ['searches'] };
};
