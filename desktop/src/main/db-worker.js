// One database, in a program of its own, so a query that never ends can be stopped. SQLite itself comes with the app.
import { DatabaseSync, constants } from 'node:sqlite';
import fs from 'node:fs';
import { Table } from './table.js';

const MOST = 5000; let db = null, file = null, made = '', tidying = false;
const same = () => { try { const s = fs.statSync(file); return s.dev + ':' + s.ino; } catch { return ''; } };
function open(path) {
  db?.close(); db = null; file = path;
  if (path) { const f = fs.openSync(path), b = Buffer.alloc(16), n = fs.readSync(f, b, 0, 16, 0); fs.closeSync(f); if (n && b.toString('latin1') !== 'SQLite format 3\0') throw new Error('This file isn’t an SQLite database.'); made = same(); }
  db = new DatabaseSync(path || ':memory:', { enableForeignKeyConstraints: true, timeout: 3000, readBigInts: true, returnArrays: true });
  // A script only gets the database it was given.
  db.setAuthorizer(what => what === constants.SQLITE_ATTACH && !tidying ? constants.SQLITE_DENY : constants.SQLITE_OK);
}
// Git, or another app, may have put a different file in its place.
const fresh = () => { if (file && same() !== made) { if (!same()) throw new Error('This database file is gone.'); open(file); } };
const q = s => '"' + String(s).replaceAll('"', '""') + '"', all = (sql, ...a) => db.prepare(sql).all(...a), one = sql => Number(db.prepare(sql).get()[0]);

function schema() {
  fresh(); const big = file && fs.statSync(file).size > 300e6;
  return all(`SELECT name, type FROM sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY type, rowid`).map(([name, type]) => {
    let columns = [], links = [], rows = null, broken = null;
    try {
      columns = all(`PRAGMA table_xinfo(${q(name)})`).filter(c => Number(c[6]) !== 1).map(c => ({ name: c[1], type: c[2], need: !!Number(c[3]), key: Number(c[5]) }));
      const only = new Set(all(`PRAGMA index_list(${q(name)})`).filter(i => Number(i[2])).map(i => all(`PRAGMA index_info(${q(i[1])})`).map(c => c[2]).join('\n')));
      const sets = new Map(); for (const l of all(`PRAGMA foreign_key_list(${q(name)})`)) sets.set(l[0], [...(sets.get(l[0]) || []), l]);
      const mine = columns.filter(c => c.key).map(c => c.name).join('\n');
      links = [...sets.values()].map(l => { const from = l.map(x => x[3]); return { to: l[0][2], from, at: l.map(x => x[4]), single: only.has(from.join('\n')) || mine === from.join('\n') }; });
      for (const l of links) if (l.at.includes(null)) { const p = all(`PRAGMA table_info(${q(l.to)})`).filter(c => Number(c[5])).sort((a, b) => Number(a[5] - b[5])); l.at = l.at.map((x, i) => x ?? p[i]?.[1] ?? ''); }
      if (!big) rows = one(`SELECT count(*) FROM ${q(name)}`);
    } catch (e) { broken = e.message; }
    return { name, type, columns, links, rows, broken };
  });
}

// Statements with the line each one starts on. Semicolons inside text, comments and triggers don't end one.
export function split(text) {
  const out = []; let from = 0, i = 0, first = -1;
  const end = to => { if (first >= 0) out.push({ sql: text.slice(first, to), line: text.slice(0, first).split('\n').length }); from = i; first = -1; };
  while (i < text.length) {
    const c = text[i], two = text.slice(i, i + 2);
    if (two === '--') { const n = text.indexOf('\n', i); i = n < 0 ? text.length : n; continue; }
    if (two === '/*') { const n = text.indexOf('*/', i + 2); i = n < 0 ? text.length : n + 2; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === ';') { const s = first < 0 ? '' : text.slice(first, i); if (/^create\s+(temp\w*\s+)?trigger\b/i.test(s) && !/\bend\s*$/i.test(s)) { i++; continue; } i++; end(i - 1); continue; }
    if (first < 0) first = i;
    const close = { "'": "'", '"': '"', '`': '`', '[': ']' }[c];
    if (close) { i++; while (i < text.length) { if (text[i] === close) { if (close !== ']' && text[i + 1] === close) i++; else break; } i++; } }
    i++;
  }
  end(text.length); return out;
}
// What other databases call things that SQLite does differently.
function other(s) {
  if (/^show\s+tables$/i.test(s)) return `SELECT name AS "table" FROM sqlite_schema WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name`;
  const t = s.match(/^(?:describe|desc)\s+[`"[]?([^`"\]]+)[`"\]]?$/i);
  if (t) return `SELECT name AS "column", type, CASE WHEN "notnull" OR pk THEN 'NO' ELSE 'YES' END AS "can be NULL", CASE WHEN pk THEN 'PRIMARY' ELSE '' END AS "key", dflt_value AS "default" FROM pragma_table_info('${t[1].trim().replaceAll("'", "''")}')`;
  if (/^(use|create\s+database|create\s+schema|drop\s+database|drop\s+schema)\b/i.test(s)) return null;
  return s;
}
function hint(message, s) {
  const near = message.match(/near "([^"]*)"/)?.[1]?.toUpperCase();
  if (/\bAUTO_INCREMENT\b|\bIDENTITY\b/i.test(s) && near) return 'For a number that counts up by itself, SQLite uses INTEGER PRIMARY KEY.';
  if (/\bENGINE\s*=|\bCHARSET\b/i.test(s) && near) return 'ENGINE and CHARSET are only for MySQL. Leave them out here.';
  if (/^(delimiter|create\s+(or\s+replace\s+)?(procedure|function))\b/i.test(s)) return 'SQLite has no stored procedures.';
  if (/^(grant|revoke|create\s+user)\b/i.test(s)) return 'SQLite has no users. Anyone who can open the file can read it.';
  const word = message.match(/no such column: (?:"([^"]+)"|(\S+))/); if (word && s.includes(`"${word[1] || word[2]}"`)) return 'Text goes in single quotes, like \'Tom\'. Double quotes are for names of columns.';
  if (/FOREIGN KEY constraint failed/.test(message)) return /^(delete|drop|update)/i.test(s) ? 'Other rows still point at this one.' : 'It points at a row that doesn’t exist in the other table.';
  if (/UNIQUE constraint failed: (\S+)/.test(message)) return 'There is already a row with that value.';
  if (/NOT NULL constraint failed: (\S+)/.test(message)) return 'That column can’t be left empty.';
  if (/database is locked/.test(message)) return 'Another program is using it. Close it there, then try again.';
  if (/not authorized|authorization denied/.test(message)) return 'Tinker only lets SQL use the database you opened.';
  return '';
}
const plain = v => typeof v === 'bigint' ? (v <= Number.MAX_SAFE_INTEGER && v >= -Number.MAX_SAFE_INTEGER ? Number(v) : { big: String(v) }) : v instanceof Uint8Array ? { bytes: v.length } : v;
function run(text) {
  fresh(); const results = [];
  for (const { sql, line } of split(text)) {
    const r = { sql, line, word: sql.match(/^\w+(\s+(temp\w*\s+|unique\s+|or\s+\w+\s+|virtual\s+)?(table|view|index|trigger))?/i)?.[0].toUpperCase() || '' }, began = performance.now(); results.push(r);
    try {
      const real = other(sql); if (real === null) { r.skipped = true; continue; }
      tidying = /^vacuum$/i.test(sql);      // works by attaching a copy of its own
      const s = db.prepare(real), before = one('SELECT total_changes()');
      const cols = s.columns(); if (cols.length) { r.columns = cols.map(c => c.name); r.rows = []; for (const row of s.iterate()) { if (r.rows.length === MOST) { r.more = true; break; } r.rows.push(Array.from(row, plain)); } } else s.run();
      r.changed = one('SELECT total_changes()') - before;
      if (/^create\s+table/i.test(sql) && /\bAUTO_INCREMENT\b/i.test(sql)) r.hint = 'AUTO_INCREMENT does nothing in SQLite. For a number that counts up by itself, use INTEGER PRIMARY KEY.';
    } catch (e) { r.error = e.message; r.hint = hint(e.message, sql); break; } finally { tidying = false; r.ms = performance.now() - began; }
  }
  return { results, schema: schema(), open: db.isTransaction };
}
function load(path, name, header) {
  fresh(); const t = new Table(fs.readFileSync(path), { tsv: /\.tsv$/i.test(path), header }), { columns } = t.info(), n = t.count, top = t.header ? 1 : 0, at = (r, c) => t.cell(r + top, c) ?? '', used = new Set();
  if (!columns.length) throw new Error('That file is empty.');
  const names = columns.map((c, i) => { let x = c.name.trim() || 'column' + (i + 1), k = x; for (let j = 2; used.has(k.toLowerCase()); j++) k = x + j; used.add(k.toLowerCase()); return k; });
  const types = columns.map((_, c) => { let type = 'INTEGER', any = false; for (let r = 0; r < n; r++) { const v = at(r, c).trim(); if (!v) continue; any = true; if (!/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v) || /^-?0\d/.test(v) || v.length > 15) return 'TEXT'; if (!/^-?\d+$/.test(v)) type = 'REAL'; } return any ? type : 'TEXT'; });
  db.exec('SAVEPOINT tinker_load');
  try {
    db.exec(`CREATE TABLE ${q(name)} (${names.map((x, i) => `${q(x)} ${types[i]}`).join(', ')})`);
    const s = db.prepare(`INSERT INTO ${q(name)} VALUES (${names.map(() => '?').join(', ')})`);
    for (let r = 0; r < n; r++) s.run(...types.map((type, c) => { const v = at(r, c); return v.trim() === '' ? null : type === 'TEXT' ? v : Number(v); }));
    db.exec('RELEASE tinker_load');
  } catch (e) { db.exec('ROLLBACK TO tinker_load; RELEASE tinker_load'); throw /already exists/.test(e.message) ? new Error(`There is already a table called ${name}.`) : e; }
  return { rows: n, schema: schema() };
}
function save(sql, to) {
  fresh(); const s = db.prepare(other(split(sql)[0].sql)), f = fs.openSync(to, 'w'), cell = v => { const t = v === null ? '' : v instanceof Uint8Array ? Buffer.from(v).toString('hex') : String(v); return /[",\r\n]|^\s|\s$/.test(t) ? '"' + t.replaceAll('"', '""') + '"' : t; };
  let n = 0, text = s.columns().map(c => cell(c.name)).join(',') + '\n';
  try { for (const row of s.iterate()) { text += Array.from(row, cell).join(',') + '\n'; n++; if (text.length > 1e6) { fs.writeSync(f, text); text = ''; } } fs.writeSync(f, text); } finally { fs.closeSync(f); }
  return n;
}
const ops = { open: p => { open(p); return schema(); }, schema, run, load, save };
process.parentPort?.on('message', ({ data: [id, op, args] }) => { try { process.parentPort.postMessage([id, ops[op](...args)]); } catch (e) { process.parentPort.postMessage([id, null, e.message || String(e)]); } });
