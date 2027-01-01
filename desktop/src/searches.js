// The searches from an AI course, run one step at a time so each step can be shown. No page or files needed.
// A problem is { start, goal, next(id) -> [[id, cost]…], h(id), name(id) }. `next` gives neighbours in the order ties are broken.
export const KINDS = {
  bfs: { name: 'Breadth-first (BFS)', short: 'BFS', by: null, rule: 'takes the one that has waited longest (a queue)' },
  dfs: { name: 'Depth-first (DFS)', short: 'DFS', by: null, rule: 'takes the newest one (a stack)' },
  ucs: { name: 'Uniform cost (Dijkstra)', short: 'Uniform cost', by: 'g', rule: 'takes the smallest g, the cost so far' },
  greedy: { name: 'Greedy best-first', short: 'Greedy', by: 'h', rule: 'takes the smallest h, the estimate to the goal' },
  astar: { name: 'A*', short: 'A*', by: 'f', rule: 'takes the smallest f = g + h' },
};
const tidy = n => Math.round(n * 1e9) / 1e9;
// Every step: what was taken from the frontier, and what the frontier and explored set looked like afterwards.
export function search(problem, kind) {
  const { start, goal, next, h } = problem, by = KINDS[kind].by; let frontier = [], order = 0; const done = new Map(), steps = [];
  const entry = (id, g, from) => { const e = { id, g: tidy(g), h: h(id), from, at: order++ }; e.f = tidy(e.g + e.h); return e; };
  // The front of the list is always what comes out next.
  const sort = () => { if (by) frontier.sort((a, b) => a[by] - b[by] || (problem.tie ? problem.tie(a.id, b.id) : a.at - b.at)); };
  frontier.push(entry(start, 0, null)); steps.push({ took: null, frontier: [...frontier], explored: [], news: [] });
  while (frontier.length) {
    const took = frontier.shift(), news = [], ties = by ? frontier.filter(e => e[by] === took[by]).map(e => e.id) : []; done.set(took.id, took);
    if (took.id === goal) { steps.push({ took, frontier: [...frontier], explored: [...done.keys()], news, ties, found: true }); break; }
    const near = next(took.id); for (const [id, cost] of kind === 'dfs' ? [...near].reverse() : near) {
      const g = tidy(took.g + cost), old = frontier.find(e => e.id === id), was = done.get(id);
      if (was) { if (kind === 'astar' && g < was.g) { done.delete(id); frontier.push(entry(id, g, took.id)); news.push({ id, what: 'again', was: was.g, g }); } else news.push({ id, what: 'done' }); continue; }
      if (!old) { frontier[kind === 'dfs' ? 'unshift' : 'push'](entry(id, g, took.id)); news.push({ id, what: 'new' }); continue; }
      if (kind === 'dfs') { frontier = [entry(id, g, took.id), ...frontier.filter(e => e !== old)]; news.push({ id, what: 'sooner' }); }
      else if ((kind === 'ucs' || kind === 'astar') && g < old.g) { const e = entry(id, g, took.id); frontier = frontier.map(x => x === old ? e : x); news.push({ id, what: 'better', was: old.g, g }); } else news.push({ id, what: 'waiting' });
    }
    if (kind === 'dfs') news.reverse(); sort(); steps.push({ took, frontier: [...frontier], explored: [...done.keys()], news, ties });
  }
  const end = steps.at(-1), path = []; if (end.found) for (let e = end.took; e; e = e.from === null ? null : done.get(e.from)) path.unshift(e.id);
  return { kind, steps, path, found: !!end.found, cost: end.found ? end.took.g : null, taken: steps.length - 1, most: Math.max(...steps.map(s => s.frontier.length)) };
}
// The real cheapest cost from each place to the goal, found by working backwards. `all` is every place.
export function costsLeft(problem, all) {
  const back = new Map(all.map(id => [id, []])); for (const id of all) for (const [to, c] of problem.next(id)) back.get(to)?.push([id, c]);
  const cost = new Map(), line = [[0, problem.goal]]; while (line.length) { line.sort((a, b) => a[0] - b[0]); const [g, id] = line.shift(); if (cost.has(id)) continue; cost.set(id, g); for (const [to, c] of back.get(id) || []) if (!cost.has(to)) line.push([tidy(g + c), to]); } return cost;
}
// Where the estimate is too high (not admissible), and where it drops by more than a step costs (not consistent).
export function checkEstimate(problem, all) {
  const left = costsLeft(problem, all); return { high: all.filter(id => left.has(id) && problem.h(id) > left.get(id) + 1e-9).map(id => ({ id, h: problem.h(id), real: left.get(id) })), uneven: all.flatMap(id => problem.next(id).filter(([to, c]) => problem.h(id) > c + problem.h(to) + 1e-9).map(([to, c]) => ({ id, to, cost: c }))) };
}

/* ---------- a graph, written as text ---------- */
// "A B 4" joins both ways, "A > B 4" one way, "A = 7" is an estimate. start: and goal: say where it begins and ends.
export const GRAPH = `start: S
goal: G

S A 1
S B 4
A B 2
A C 5
A D 12
B C 2
C D 3
C G 7
D G 2

S = 7
A = 6
B = 4
C = 4
D = 2
G = 0
`;
const word = "[\\p{L}\\p{N}_']+", num = '\\d+(?:\\.\\d+)?|\\.\\d+', EDGE = new RegExp(`^(${word})\\s*(?:(->|>|→|--|—|-|,)\\s*|\\s)(${word})(?:\\s*[:,=]?\\s+(${num}))?$`, 'u'), EST = new RegExp(`^(?:h\\s*\\(\\s*)?(${word})\\s*\\)?\\s*[=:]\\s*(${num})$`, 'u'), END = new RegExp(`^(start|goal|end)\\s*[:=]?\\s*(${word})$`, 'iu');
export function readGraph(text) {
  const near = new Map(), h = new Map(), wrong = [], ends = {}, edges = []; const node = n => { if (!near.has(n)) near.set(n, []); };
  text.split(/\r?\n/).forEach((l, i) => {
    const t = l.replace(/#.*/, '').trim(); if (!t) return; let x;
    if ((x = END.exec(t))) { ends[x[1].toLowerCase() === 'start' ? 'start' : 'goal'] = [x[2], i + 1]; return; }
    if ((x = EST.exec(t))) { h.set(x[1], +x[2]); return; }
    if ((x = EDGE.exec(t))) { const [, a, how = '', b, c] = x, cost = c === undefined ? 1 : +c, one = /[>→]/.test(how); if (a === b) return wrong.push([i + 1, `${a} can’t be joined to itself.`]); node(a); node(b); for (const [p, q] of one ? [[a, b]] : [[a, b], [b, a]]) { const old = near.get(p).find(e => e[0] === q); if (old) old[1] = cost; else near.get(p).push([q, cost]); } const e = edges.find(e => e.a === a && e.b === b || e.a === b && e.b === a && !one && !e.one); if (e) { e.cost = cost; e.one = one; } else edges.push({ a, b, cost, one }); return; }
    wrong.push([i + 1, /-\s*\d/.test(t) ? 'Costs can’t be below zero. These searches don’t allow it.' : 'Write a line like “A B 4”, “A > B 4” or “A = 7”.']);
  });
  const all = [...near.keys()], has = (k, d) => { if (!ends[k]) return d; if (!near.has(ends[k][0])) wrong.push([ends[k][1], `${ends[k][0]} isn’t joined to anything.`]); return ends[k][0]; };
  for (const n of h.keys()) if (!near.has(n)) wrong.push([0, `${n} has an estimate but isn’t joined to anything.`]);
  const start = has('start', all[0]), goal = has('goal', all.at(-1)); if (!all.length && !wrong.length) wrong.push([0, 'Join two places first, for example “A B 4”.']);
  const tie = (a, b) => a.localeCompare(b, undefined, { numeric: true }); for (const l of near.values()) l.sort((a, b) => tie(a[0], b[0]));
  return { start, goal, all, edges, tie, wrong, missing: all.filter(n => !h.has(n)), guessed: h.size > 0, next: id => near.get(id) || [], h: id => h.get(id) ?? 0, name: id => id };
}

/* ---------- a maze ---------- */
// Cells are numbered along each row. '#' is a wall, '~' is mud, which costs 5 to step into, and '.' costs 1.
export const MUD = 5;
export function grid({ w, cells, start, goal }, how = 'manhattan') {
  const h = Math.floor(cells.length / w), to = (id, dx, dy) => { const x = id % w + dx, y = Math.floor(id / w) + dy; return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x; };
  return { start, goal, all: [...cells].flatMap((c, i) => c === '#' ? [] : [i]), next: id => [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([x, y]) => to(id, x, y)).filter(n => n >= 0 && cells[n] !== '#').map(n => [n, cells[n] === '~' ? MUD : 1]),
    h: id => { const x = Math.abs(id % w - goal % w), y = Math.abs(Math.floor(id / w) - Math.floor(goal / w)); return how === 'none' ? 0 : how === 'straight' ? Math.round(Math.hypot(x, y) * 100) / 100 : x + y; }, name: id => `row ${Math.floor(id / w) + 1}, column ${id % w + 1}` };
}
// A maze with a few extra gaps, so there is more than one way round, and some mud.
export function newMaze(w, h, random = Math.random) {
  const c = Array(w * h).fill('#'), at = (x, y) => y * w + x, line = [[1, 1]], pick = l => l[Math.floor(random() * l.length)]; c[at(1, 1)] = '.';
  while (line.length) { const [x, y] = line.at(-1), ways = [[0, -2], [2, 0], [0, 2], [-2, 0]].filter(([a, b]) => x + a > 0 && y + b > 0 && x + a < w - 1 && y + b < h - 1 && c[at(x + a, y + b)] === '#'); if (!ways.length) { line.pop(); continue; } const [a, b] = pick(ways); c[at(x + a / 2, y + b / 2)] = '.'; c[at(x + a, y + b)] = '.'; line.push([x + a, y + b]); }
  for (let i = 0; i < w * h / 9; i++) { const x = 1 + Math.floor(random() * (w - 2)), y = 1 + Math.floor(random() * (h - 2)), v = c[at(x, y - 1)] !== '#' && c[at(x, y + 1)] !== '#', s = c[at(x - 1, y)] !== '#' && c[at(x + 1, y)] !== '#'; if (c[at(x, y)] === '#' && v !== s) c[at(x, y)] = '.'; }
  const start = at(1, 1), goal = at(w - 2 - (w % 2 ? 0 : 1), h - 2 - (h % 2 ? 0 : 1)); for (let i = 0; i < w * h / 14; i++) { const n = Math.floor(random() * c.length); if (c[n] === '.' && n !== start && n !== goal) c[n] = '~'; } return { w, cells: c.join(''), start, goal };
}
// Mostly open, with a wall and a muddy patch, where the searches behave most differently.
export const OPEN = (() => { const w = 21, h = 13, c = Array(w * h).fill('.'); for (let y = 2; y < 11; y++) c[y * w + 12] = '#'; for (let x = 7; x < 12; x++) { c[2 * w + x] = '#'; c[10 * w + x] = '#'; } for (let x = 9; x < 16; x++) { c[w + x] = '~'; c[11 * w + x] = '~'; } return { w, cells: c.join(''), start: 6 * w + 3, goal: 6 * w + 17 }; })();
