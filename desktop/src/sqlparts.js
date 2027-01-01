// Takes a SELECT apart, so each clause can be shown on its own in the order the database does them. It reads words, brackets and quotes, not all of SQL.
export function tokens(text) {
  const out = []; let i = 0, depth = 0;
  while (i < text.length) {
    const c = text[i], two = text.slice(i, i + 2); let end = i + 1, kind = 'mark';
    if (/\s/.test(c)) { i++; continue; } if (two === '--') { const n = text.indexOf('\n', i); i = n < 0 ? text.length : n; continue; } if (two === '/*') { const n = text.indexOf('*/', i + 2); i = n < 0 ? text.length : n + 2; continue; }
    const close = { "'": "'", '"': '"', '`': '`', '[': ']' }[c];
    if (close) { kind = c === "'" ? 'text' : 'name'; while (end < text.length) { if (text[end] === close) { if (close !== ']' && text[end + 1] === close) end++; else break; } end++; } end++; }
    else if (/[\p{L}_]/u.test(c)) { kind = 'word'; while (end < text.length && /[\p{L}\p{N}_$]/u.test(text[end])) end++; } else if (/\d/.test(c)) { kind = 'number'; while (end < text.length && /[\w.]/.test(text[end])) end++; }
    if (c === ')') depth--; out.push({ kind, at: i, end, depth, text: text.slice(i, end), up: kind === 'word' ? text.slice(i, end).toUpperCase() : c }); if (c === '(') depth++; i = end;
  }
  return out;
}
const range = (text, t) => t.length ? text.slice(t[0].at, t.at(-1).end) : '';
const commas = (t, d) => { const out = [[]]; for (const x of t) if (x.up === ',' && x.depth === d) out.push([]); else out.at(-1).push(x); return out.filter(l => l.length); };
const STOP = new Set('FROM WHERE GROUP HAVING WINDOW ORDER LIMIT UNION INTERSECT EXCEPT'.split(' ')), JOIN = new Set('JOIN NATURAL LEFT RIGHT FULL INNER CROSS OUTER'.split(' ')), NOTNAME = new Set('END NULL TRUE FALSE ON USING AS ASC DESC NOTNULL ISNULL'.split(' ')), ADDS = /^(COUNT|SUM|AVG|MIN|MAX|TOTAL|GROUP_CONCAT|STRING_AGG)$/;
// Calls such as COUNT(*) anywhere in these words, but not inside a query of their own or a window.
export function adders(text, t) {
  const out = []; for (let i = 0; i < t.length - 1; i++) { if (t[i].up === 'SELECT') { const d = t[i].depth; while (i < t.length && t[i].depth >= d) i++; continue; } if (!ADDS.test(t[i].up) || t[i + 1].up !== '(') continue; let j = i + 1; while (j < t.length && !(t[j].up === ')' && t[j].depth === t[i].depth)) j++;
    const args = commas(t.slice(i + 2, j), t[i].depth + 1).length, over = t[j + 1]?.up === 'OVER' || t[j + 1]?.up === 'FILTER' && t.slice(j).some(x => x.up === 'OVER' && x.depth === t[i].depth); if (!(over || /^(MIN|MAX)$/.test(t[i].up) && args > 1)) out.push(range(text, t.slice(i, j + 1))); i = j; }
  return [...new Set(out)];
}
// Gives { with, parts: [{ select, distinct, items, from, joins, where, group, having }], joiners, order, limit, offset }, or null if it isn't a SELECT.
export function takeApart(sql) {
  const text = sql.trim().replace(/;\s*$/, ''), all = tokens(text); let i = 0, before = ''; if (!all.length) return null;
  if (all[0].up === 'WITH') { while (i < all.length && !(all[i].depth === 0 && all[i].up === 'SELECT')) { if (all[i].depth === 0 && /^(INSERT|UPDATE|DELETE|REPLACE|VALUES)$/.test(all[i].up)) return null; i++; } before = text.slice(0, all[i]?.at ?? 0); }
  if (all[i]?.up !== 'SELECT') return null; const parts = [], joiners = []; let order = null, limit = null, offset = null;
  const upto = () => { const from = i; while (i < all.length && !(all[i].depth === 0 && STOP.has(all[i].up))) i++; return all.slice(from, i); };
  while (i < all.length) {
    if (all[i]?.up !== 'SELECT') return null; const from = i++, p = { distinct: false, items: [], from: null, joins: [], where: null, group: [], having: null }; if (all[i]?.up === 'DISTINCT') { p.distinct = true; i++; } else if (all[i]?.up === 'ALL') i++;
    const chosen = upto(); if (!chosen.length) return null; p.chosen = range(text, chosen); p.adds = adders(text, chosen); p.windows = chosen.some(x => x.up === 'OVER' && x.depth === 0);
    p.items = commas(chosen, 0).map(t => { let alias = '', e = t; const n = t.length; if (n > 2 && t[n - 2].up === 'AS' && t[n - 2].depth === 0) { alias = t[n - 1].text; e = t.slice(0, -2); } else if (n > 1 && t[n - 1].depth === 0 && (t[n - 1].kind === 'name' || t[n - 1].kind === 'word' && !NOTNAME.has(t[n - 1].up)) && (/^(word|name|number|text)$/.test(t[n - 2].kind) || t[n - 2].up === ')')) { alias = t[n - 1].text; e = t.slice(0, -1); } return { text: range(text, e), alias: bare(alias) }; });
    while (i < all.length) {
      const w = all[i].up; if (w === 'FROM') {
        i++; const t = upto(); let j = 0; const source = () => { const s = j; while (j < t.length && !(t[j].depth === 0 && (t[j].up === ',' || JOIN.has(t[j].up) && !(t[j].up !== 'JOIN' && t[j + 1]?.up === '.')))) j++; return t.slice(s, j); };
        const split = l => { const k = l.findIndex(x => x.depth === 0 && (x.up === 'ON' || x.up === 'USING')); return k < 0 ? [l, []] : [l.slice(0, k), l.slice(k)]; }, called = l => { const other = l.length > 1 && l.at(-1).up !== ')' ? bare(l.at(-1).text) : ''; if (l[0].up === '(') return other || 'the inner query'; const own = bare((l[1]?.up === '.' && l[2] || l[0]).text); return other && other !== own ? `${own} (called ${other})` : own; };
        const first = source(); if (!first.length) return null; p.from = { text: range(text, first), name: called(first) }; while (j < t.length) { const s = j; let how = ''; if (t[j].up === ',') { how = ','; j++; } else { while (j < t.length && JOIN.has(t[j].up)) how += (how ? ' ' : '') + t[j++].up; } const [l, on] = split(source()); if (!l.length) return null; p.joins.push({ text: range(text, t.slice(s, j)), how, name: called(l), table: range(text, l), on: range(text, on) }); }
      } else if (w === 'WHERE') { i++; p.where = range(text, upto()); } else if (w === 'GROUP') { i += 2; p.group = commas(upto(), 0).map(t => range(text, t)); } else if (w === 'HAVING') { i++; const t = upto(); p.having = range(text, t); p.havingAdds = adders(text, t); } else if (w === 'WINDOW') { const s = i++; upto(); p.window = range(text, all.slice(s, i)); } else break;
    }
    p.select = range(text, all.slice(from, i)); parts.push(p); if (!/^(UNION|INTERSECT|EXCEPT)$/.test(all[i]?.up)) break; let how = all[i++].up; if (all[i]?.up === 'ALL') { how += ' ALL'; i++; } joiners.push(how);
  }
  if (all[i]?.up === 'ORDER') { i += 2; order = range(text, upto()); } if (all[i]?.up === 'LIMIT') { i++; const t = all.slice(i), k = t.findIndex(x => x.depth === 0 && (x.up === 'OFFSET' || x.up === ',')); limit = range(text, k < 0 ? t : t[k].up === ',' ? t.slice(k + 1) : t.slice(0, k)); offset = k < 0 ? null : range(text, t[k].up === ',' ? t.slice(0, k) : t.slice(k + 1)); i = all.length; }
  return i < all.length ? null : { with: before, parts, joiners, order, limit, offset };
}
const tail = s => bare(s.trim().split('.').pop()).toLowerCase();
export const bare = s => /^(["`]).*\1$|^\[.*\]$/s.test(s) ? s.slice(1, -1).replace(/""/g, '"') : s;

// The steps of a query, each with SQL that shows what it does to the rows. `run` gives { columns, rows } for some SQL (at most `most` rows), `count` how many rows it has.
export function explain(sql, { run, count, most = 40 }) {
  const q = takeApart(sql); if (!q) return null; const steps = [], go = (s, n = most) => run(q.with + s, n), many = s => count(q.with, s), add = s => { steps.push(s); return s; }; let result = null;
  q.parts.forEach((p, n) => {
    const part = q.parts.length > 1 ? n + 1 : 0, alias = new Map(p.items.filter(x => x.alias).map(x => [x.alias.toLowerCase(), x.text])), real = g => /^\d+$/.test(g) ? p.items[g - 1]?.text ?? g : g; let source = '', rows = 1;
    // SQLite lets WHERE and GROUP BY use a name made in SELECT. The steps before SELECT need what it stands for.
    const plain = s => { const t = tokens(s); let out = s; for (const x of [...t].reverse()) if ((x.kind === 'word' || x.kind === 'name') && alias.has(bare(x.text).toLowerCase())) { const k = t.indexOf(x); if (t[k - 1]?.up === '.' || t[k + 1]?.up === '.' || t[k + 1]?.up === '(') continue; out = out.slice(0, x.at) + '(' + alias.get(bare(x.text).toLowerCase()) + ')' + out.slice(x.end); } return out; };
    const attempt = (s, use) => { try { return use(s); } catch (e) { const o = plain(s); if (o === s) throw e; return use(o); } };
    if (p.from) {
      source = 'FROM ' + p.from.text; rows = many(`SELECT * ${source}`); add({ part, kind: 'from', code: source, name: p.from.name, before: null, after: rows, ...go(`SELECT * ${source}`) });
      for (const j of p.joins) { const was = rows, other = many(`SELECT * FROM ${j.table}`); source += (j.how === ',' ? '' : ' ') + j.text; rows = many(`SELECT * ${source}`); add({ part, kind: 'join', code: j.text.replace(/^,\s*/, ', '), how: j.how, name: j.name, on: j.on, before: was, other, after: rows, ...go(`SELECT * ${source}`) }); }
    }
    let where = ''; if (p.where) { const was = rows, w = attempt(p.where, x => { many(`SELECT 1 ${source} WHERE (${x})`); return x; }); where = ` WHERE (${w})`; rows = many(`SELECT 1 ${source}${where}`); const r = p.from ? go(`SELECT (${w}) IS TRUE, * ${source}`) : { columns: [], rows: [] }; add({ part, kind: 'where', code: 'WHERE ' + p.where, before: was, after: rows, keep: r.rows.map(x => !!x[0]), columns: r.columns.slice(1), rows: r.rows.map(x => x.slice(1)) }); }
    const adds = p.adds.length || p.havingAdds?.length || p.having; let grouped = '';
    if (p.group.length) {
      const was = rows, keys = p.group.map(real).map(g => attempt(g, x => { go(`SELECT (${x}) ${source}${where}`, 1); return x; })), k = keys.map(g => `(${g})`).join(', '); grouped = ` GROUP BY ${k}`; rows = many(`SELECT 1 ${source}${where}${grouped}`);
      const r = go(`SELECT dense_rank() OVER (ORDER BY ${k}), * ${source}${where} ORDER BY 1`); add({ part, kind: 'group', code: 'GROUP BY ' + p.group.join(', '), keys: keys.map(bare), before: was, after: rows, band: r.rows.map(x => x[0]), columns: r.columns.slice(1), rows: r.rows.map(x => x.slice(1)) });
    } else if (adds) { add({ part, kind: 'all', before: rows, after: 1, code: '', columns: [], rows: [] }); rows = 1; }
    if (p.having) { const was = rows, adds = p.havingAdds || [], h = attempt(p.having, x => { many(`SELECT count(*) ${source}${where}${grouped} HAVING (${x})`); return x; }), shown = [...p.group.map(real), ...adds]; rows = many(`SELECT count(*) ${source}${where}${grouped} HAVING (${h})`); const r = go(`SELECT count(*), (${h}) IS TRUE${shown.map(x => `, ${attempt(x, y => { go(`SELECT ${y} ${source}${where}${grouped}`, 1); return y; })}`).join('')} ${source}${where}${grouped}`); add({ part, kind: 'having', code: 'HAVING ' + p.having, before: was, after: rows, keep: r.rows.map(x => !!x[1]), columns: shown, rows: r.rows.map(x => x.slice(2)) }); }
    const once = p.select.replace(/^SELECT\s+(DISTINCT|ALL)\b/i, 'SELECT'); rows = many(once); add({ part, kind: 'select', code: 'SELECT ' + p.chosen, star: p.chosen.trim() === '*', windows: p.windows, loose: p.group.length || adds ? p.items.filter(x => !adders(x.text, tokens(x.text)).length && /^[\w"`.[\] ]+$/.test(x.text) && !/^\d|^(null|true|false)$/i.test(x.text) && !p.group.some(g => [real(g), g].some(y => tail(y) === tail(x.text) || tail(y) === x.alias.toLowerCase()))).map(x => x.text) : [], adds: p.adds, before: rows, after: rows, ...go(once) });
    if (p.distinct) { const was = rows; rows = many(p.select); add({ part, kind: 'distinct', code: 'DISTINCT', before: was, after: rows, ...go(p.select) }); }
    if (n) { result += ` ${q.joiners[n - 1]} ${p.select}`; const before = steps.findLast(s => s.total !== undefined)?.total ?? steps.findLast(s => s.part === n)?.after; const total = many(result); add({ part: 0, kind: 'union', how: q.joiners[n - 1], code: q.joiners[n - 1], before, other: rows, after: total, total, ...go(result) }); rows = total; } else result = p.select;
  });
  let rows = steps.at(-1).after; if (q.order) { result += ` ORDER BY ${q.order}`; add({ part: 0, kind: 'order', code: 'ORDER BY ' + q.order, before: rows, after: rows, ...go(result) }); }
  if (q.limit) { result += ` LIMIT ${q.limit}${q.offset ? ` OFFSET ${q.offset}` : ''}`; const was = rows; rows = many(result); add({ part: 0, kind: 'limit', code: `LIMIT ${q.limit}${q.offset ? ` OFFSET ${q.offset}` : ''}`, offset: q.offset, before: was, after: rows, ordered: !!q.order, ...go(result) }); }
  return { steps, final: q.with + result };
}
