// SQLite databases and .sql files: the tables, a place to write SQL, what it gave, and a diagram of how the tables are linked.
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { schemaCompletionSource } from '@codemirror/lang-sql';
import { diagram } from './diagram.js';
import { designed, explained } from './sqlsteps.js';

const isDb = p => /\.(db|db3|sqlite|sqlite3)$/i.test(p), isSql = p => /\.sql$/i.test(p), PRACTICE = '', STEP = 200;
const many = (n, w) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`, name = s => /^[A-Za-z_]\w*$/.test(s) ? s : '"' + s.replaceAll('"', '""') + '"';
const EXAMPLE = `CREATE TABLE student (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE module (
  code TEXT PRIMARY KEY,
  title TEXT NOT NULL
);
CREATE TABLE mark (
  student_id INTEGER REFERENCES student (id),
  module_code TEXT REFERENCES module (code),
  score INTEGER,
  PRIMARY KEY (student_id, module_code)
);
INSERT INTO student (name) VALUES ('Aisha'), ('Tom');
INSERT INTO module VALUES ('CS201', 'Data Modelling');
INSERT INTO mark VALUES (1, 'CS201', 72), (2, 'CS201', 64);

SELECT name, title, score
FROM mark
JOIN student ON student.id = student_id
JOIN module ON module.code = module_code;
`;

export default ctx => {
  const { el, call, send, say, attempt } = ctx, views = new Set();
  const button = (textContent, title, go, more = {}) => el('button', { className: 'small', textContent, title, onclick: attempt(go), ...more });

  // `path` is a database, or a .sql file (`script`) that runs in one you choose.
  function make(path, script) {
    let id = null, schema = [], busy = false, closed = false, view = null, picked = ctx.pref('sqlin:' + ctx.folder + '/' + path) ?? PRACTICE, drawn = false, queryAt = 0;
    const runButton = button(script ? 'Run again' : 'Run', script ? 'Run the file again' : 'Run what you selected, or everything (Cmd+Return)', () => run(), { className: 'primary' }), stop = button('Stop', 'Stop the query', () => send('dbStop', id), { hidden: true });
    const list = el('div', { className: 'db-list' }), results = el('div', { className: 'db-results', tabIndex: 0, aria: { label: 'Results' } }), box = el('div', { className: 'db-query' }), chart = diagram(ctx, { name: ctx.base(path).replace(/\.\w+$/, '') + ' diagram', label: 'How the tables are linked' }), none = el('p', { className: 'db-none', textContent: 'There are no tables to draw yet.' });
    const pages = el('div', { className: 'db-main' }, ...(script ? [] : [box]), results, el('div', { className: 'db-chart', hidden: true }, chart.node, none)), chartBox = pages.lastChild;
    const tab = button('Diagram', 'Draw the tables and how they are linked', () => flip(chartBox.hidden)); tab.setAttribute('aria-pressed', 'false');
    const where = script && el('select', { aria: { label: 'Database to run in' }, onchange: () => { picked = where.value; ctx.pref('sqlin:' + ctx.folder + '/' + path, picked); say(picked ? `Press Run again to run it in ${picked}. It will change that file.` : 'Press Run again to run it in an empty practice database.'); } });
    const node = el('div', { className: 'db' }, el('div', { className: 'db-bar' }, runButton, stop, ...(script ? [el('label', {}, 'Run in ', where)] : [button('Explain', 'Show what each part of the SELECT at the cursor does', () => explain()), button('Load a CSV…', 'Make a table from a CSV file in this project', loadCsv)]), el('span', { className: 'grow' }), button('Check design', 'Look for missing keys and facts that are stored twice', () => check()), tab), el('div', { className: 'db-body' }, list, pages));
    function flip(on) { chartBox.hidden = !on; results.hidden = on; box.hidden = on; tab.setAttribute('aria-pressed', String(on)); tab.textContent = on ? 'Results' : 'Diagram'; if (on) sketch(); }

    /* ---------- the tables ---------- */
    function sketch() {
      none.hidden = schema.some(t => t.type === 'table'); chart.node.hidden = !none.hidden; const tables = schema.filter(t => t.type === 'table'), exact = n => tables.find(t => t.name.toLowerCase() === n.toLowerCase()); drawn = true;
      const row = (t, c) => t.columns.findIndex(x => x.name.toLowerCase() === c?.toLowerCase());
      chart.update(tables.map(t => { const out = new Set(t.links.flatMap(l => l.from.map(c => c.toLowerCase()))); return { id: t.name, title: t.name, rows: t.columns.map(c => ({ text: `${c.name}${c.type ? '  ' + c.type.toLowerCase() : ''}`, mark: c.key ? out.has(c.name.toLowerCase()) ? 'PF' : 'PK' : out.has(c.name.toLowerCase()) ? 'FK' : '', under: !!c.key })) }; }),
        tables.flatMap(t => t.links.filter(l => exact(l.to)).map(l => { const to = exact(l.to); return { from: t.name, to: to.name, row: row(t, l.from[0]), at: row(to, l.at[0]), ends: [l.single ? 'one' : 'many', 'one'] }; })));
    }
    function tables(next) {
      schema = next; if (!chartBox.hidden) sketch(); const open = new Set([...list.querySelectorAll('details[open]')].map(d => d.dataset.name));
      list.replaceChildren(...schema.map(t => { const out = new Map(t.links.flatMap(l => l.from.map((c, i) => [c.toLowerCase(), `${l.to}.${l.at[i]}`]))); const d = el('details', { open: open.has(t.name) },
        el('summary', {}, el('b', { textContent: t.name }), el('span', { textContent: t.type === 'view' ? 'view' : t.rows === null ? '' : many(t.rows, 'row') })), ...(t.broken ? [el('p', { className: 'db-bad', textContent: t.broken })] : []),
        ...t.columns.map(c => el('div', { className: 'db-col', title: out.has(c.name.toLowerCase()) ? `Points at ${out.get(c.name.toLowerCase())}` : '' }, el('i', { textContent: c.key ? 'PK' : out.has(c.name.toLowerCase()) ? 'FK' : '' }), el('span', { textContent: c.name }), el('small', { textContent: c.type.toLowerCase() }))),
        button('Show rows', `See what is in ${t.name}`, () => { flip(false); return run(`SELECT * FROM ${name(t.name)};`, true); })); d.dataset.name = t.name; return d; }),
        ...(schema.length ? [] : [el('p', { className: 'db-none', textContent: 'No tables yet.' })]));
    }
    async function loadCsv() {
      const { tables: files } = await call('dbFiles'); if (!files.length) return say('There are no CSV files in this project.', true);
      const pick = el('select', { aria: { label: 'CSV file' } }, ...files.map(f => el('option', { textContent: f, value: f }))), first = el('input', { type: 'checkbox', checked: true }), called = el('input', { type: 'text', spellcheck: false, aria: { label: 'Name for the table' } }), guess = () => { called.value = ctx.base(pick.value).replace(/\.\w+$/, '').replace(/\W+/g, '_').replace(/^(\d)/, '_$1').toLowerCase(); }; pick.onchange = guess; guess();
      const form = el('form', { className: 'db-load', onsubmit: attempt(async e => { e.preventDefault(); const n = called.value.trim(); if (!n) return called.focus(); const r = await call('dbLoad', id, pick.value, n, first.checked); form.remove(); tables(r.schema); await run(`SELECT * FROM ${name(n)};`, true); say(`Loaded ${many(r.rows, 'row')} into ${n}.`); }) }, el('label', {}, 'File ', pick), el('label', {}, 'Table name ', called), el('label', {}, first, ' First row has the names'), el('button', { type: 'submit', className: 'primary', textContent: 'Load' }), button('Cancel', '', () => form.remove(), { type: 'button' }));
      pages.querySelector('.db-load')?.remove(); flip(false); pages.prepend(form); called.focus(); called.select();
    }

    /* ---------- explaining ---------- */
    async function slowly(go) { if (busy) return say('A query is still running.'); if (!id) return say('Press Run first.'); flip(false); busy = true; runButton.disabled = true; const slow = setTimeout(() => { stop.hidden = false; }, 400); queryAt++; try { const n = await go(); if (!closed) { results.replaceChildren(n); results.scrollTop = 0; } } catch (e) { if (!closed) results.replaceChildren(el('p', { className: 'db-bad', textContent: e.message })); } finally { clearTimeout(slow); busy = false; runButton.disabled = false; stop.hidden = true; } }
    const explain = sql => {
      let text = sql, line = 1, from = 0; if (sql === undefined) { const s = view.state.selection.main; text = s.empty ? view.state.doc.toString() : view.state.sliceDoc(s.from, s.to); line = s.empty ? view.state.doc.lineAt(s.head).number : 1; from = s.empty ? 1 : view.state.doc.lineAt(s.from).number; } if (!text.trim()) return say('Write a SELECT first, then press Explain.');
      return slowly(async () => explained(ctx, await call('dbExplain', id, text, line), sql === undefined ? button('Back to the results', 'Run it', () => run()) : button('Back to the results', 'Run it again', () => script ? run() : run(sql, true)), from));
    };
    const check = () => slowly(async () => designed(ctx, await call('dbDesign', id)));

    /* ---------- running ---------- */
    async function run(sql, quiet) {
      if (busy) return say('A query is still running.'); let text = sql, from = 1;
      if (sql === undefined && script) { if (!await ctx.saveAll()) return; text = ctx.docs.has(path) ? ctx.textOf(path) : (await call('read', path)).text; }
      if (sql === undefined && !script) { const s = view.state.selection.main; text = s.empty ? view.state.doc.toString() : view.state.sliceDoc(s.from, s.to); from = s.empty ? 1 : view.state.doc.lineAt(s.from).number; }
      if (!text.trim()) return say('Write some SQL first, for example SELECT * FROM student;');
      if (chartBox.hidden === false && !quiet && !script) flip(false);
      busy = true; runButton.disabled = true; const slow = setTimeout(() => { stop.hidden = false; }, 400); queryAt++;
      try {
        if (script) { if (id) send('dbClose', id); id = null; const r = await call('dbOpen', picked || null); if (closed) return send('dbClose', r.id); id = r.id; }
        const r = await call('dbRun', id, text); if (closed) return; show(r, quiet ? 0 : from); tables(r.schema); say(r.open ? 'A transaction is open. Finish it with COMMIT or ROLLBACK.' : '');
      } catch (e) { if (!closed) results.replaceChildren(el('p', { className: 'db-bad', textContent: e.message })); if (id) call('dbSchema', id).then(tables, () => {}); }
      finally { clearTimeout(slow); busy = false; runButton.disabled = false; stop.hidden = true; }
    }
    function show({ results: all }, from) {
      const out = []; let quiet = null;
      for (const r of all) {
        const jump = () => { if (script) return ctx.open(path, r.line); const l = view.state.doc.line(Math.min(view.state.doc.lines, r.line + from - 1)); view.dispatch({ selection: { anchor: l.from, head: l.to }, scrollIntoView: true }); view.focus(); };
        if (r.error) { out.push(el('div', { className: 'db-error' }, ...(from ? [button(`Line ${r.line + from - 1}`, 'Go to it', jump)] : []), el('div', {}, el('b', { textContent: r.error.replace(/ - should this be.*$/, '') }), ...(r.hint ? [el('p', { textContent: r.hint })] : []), ...(all.length > 1 ? [el('p', { textContent: 'Everything before this line has run. Nothing after it has.' })] : [])))); continue; }
        if (r.rows) { quiet = null; out.push(grid(r)); continue; }
        const word = r.word.replace(/\s+/g, ' '), n = r.changed, what = r.skipped ? 'Left out: in SQLite, each database is a file of its own.' : /^(INSERT|REPLACE)/.test(word) ? `${many(n, 'row')} added.` : /^UPDATE/.test(word) ? `${many(n, 'row')} changed.` : /^DELETE/.test(word) ? `${many(n, 'row')} deleted.` : `${word.toLowerCase().replace(/^./, c => c.toUpperCase())}: done.`, kind = word.split(' ')[0];
        if (r.hint) { quiet = null; out.push(el('p', { className: 'db-done', textContent: what }), el('p', { className: 'db-hint', textContent: r.hint })); continue; }
        // A thousand INSERTs in a row are one line, not a thousand.
        if (quiet?.kind === kind && !r.skipped && /^(INSERT|CREATE|UPDATE|DELETE|DROP)$/.test(kind)) { quiet.n += n; quiet.times++; quiet.node.textContent = /^(INSERT|UPDATE|DELETE)$/.test(kind) ? what.replace(/^[\d,]+ rows?/, many(quiet.n, 'row')) : `${kind[0] + kind.slice(1).toLowerCase()}: ${quiet.times} done.`; continue; }
        const line = el('p', { className: 'db-done', textContent: what }); quiet = { kind, n, times: 1, node: line }; out.push(line);
      }
      results.replaceChildren(...out); results.scrollTop = script && all.at(-1)?.error ? results.scrollHeight : 0;
    }
    function grid(r) {
      const body = el('tbody'), text = v => v === null ? 'NULL' : typeof v !== 'object' ? String(v) : v.big ?? many(v.bytes, 'byte'), more = el('button', { className: 'small', onclick: () => add() }); let at = 0;
      function add() { body.append(...r.rows.slice(at, at + STEP).map(row => el('tr', {}, ...row.map(v => el('td', { className: v === null ? 'null' : typeof v === 'number' || typeof v.big === 'string' ? 'num' : '', textContent: text(v), title: typeof v === 'string' && v.length > 60 ? v.slice(0, 2000) : '' }))))); at = Math.min(r.rows.length, at + STEP); more.hidden = at >= r.rows.length; more.textContent = `Show more (${(r.rows.length - at).toLocaleString('en-GB')} left)`; }
      add(); const reads = /^(SELECT|WITH|VALUES|SHOW|DESC|DESCRIBE|PRAGMA)/.test(r.word);
      return el('section', { className: 'db-grid' }, el('header', {}, el('span', { textContent: `${r.more ? 'The first ' : ''}${many(r.rows.length, 'row')}${r.ms > 1000 ? ` in ${(r.ms / 1000).toFixed(1)} seconds` : ''}` }), el('code', { textContent: r.sql.replace(/\s+/g, ' ').slice(0, 90), title: r.sql.slice(0, 2000) }), el('span', { className: 'grow' }),
        button('Copy', 'Copy these rows, ready to paste into a spreadsheet', () => { send('copyText', [r.columns, ...r.rows.map(x => x.map(v => v === null ? '' : text(v).replace(/[\t\n\r]+/g, ' ')))].map(x => x.join('\t')).join('\n')); say(`Copied ${many(r.rows.length, 'row')}.`); }), ...(/^(SELECT|WITH)/.test(r.word) ? [button('Explain', 'Show what each part of this query does', () => explain(r.sql))] : []), ...(reads ? [button('Save as CSV…', 'Save every row to a file', async () => { const s = await call('dbSave', id, r.sql, r.sql.match(/\bfrom\s+"?(\w+)/i)?.[1] || 'results'); if (s) say(`Saved ${many(s.rows, 'row')} to ${s.name}.`); })] : [])),
        el('div', { className: 'db-scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...r.columns.map(c => el('th', { textContent: c })))), body)), more);
    }

    const api = {
      path, script, node, run,
      async start() {
        if (script) { const { databases } = await call('dbFiles'); if (picked && !databases.includes(picked)) picked = PRACTICE; where.replaceChildren(el('option', { value: PRACTICE, textContent: 'a practice database (empty each time)' }), ...databases.map(d => el('option', { value: d, textContent: d }))); where.value = picked; return; }
        const r = await call('dbOpen', path); id = r.id; const kept = ctx.pref('sql:' + ctx.folder + '/' + path);
        // Made once: suggestions are matched up by the function that gave them.
        const names = [{ autocomplete: c => schemaCompletionSource({ schema: Object.fromEntries(schema.map(t => [t.name, t.columns.map(x => x.name)])) })(c) }];
        const state = () => ctx.editor.state('pane:query.sql', kept ?? (r.schema.length ? `SELECT * FROM ${name(r.schema[0].name)};\n` : ''), [EditorState.languageData.of(() => names), EditorView.contentAttributes.of({ 'aria-label': 'SQL' }), EditorView.updateListener.of(u => { if (u.docChanged) { clearTimeout(api.timer); api.timer = setTimeout(api.keep, 400); } })]);
        view = new EditorView({ parent: box, state: state() }); tables(r.schema);
        if (r.schema.length) { if (kept === undefined || kept === null) await run(undefined); } else results.replaceChildren(el('div', { className: 'db-none' }, el('p', { textContent: 'This database is empty. Write CREATE TABLE above, load a CSV, or start with an example.' }), button('Use an example', 'Three linked tables with a few rows', () => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: EXAMPLE } }); return run(); })));
      },
      keep() { clearTimeout(api.timer); if (view) ctx.pref('sql:' + ctx.folder + '/' + path, view.state.doc.toString().slice(0, 200000)); },
      focus() { (view || results).focus(); }, refresh: () => { if (id && !busy && !script) call('dbSchema', id).then(s => { if (!closed && JSON.stringify(s) !== JSON.stringify(schema)) tables(s); }, () => {}); },
      close() { if (closed) return; api.keep(); closed = true; views.delete(api); if (id) send('dbClose', id); view?.destroy(); },
    };
    return api;
  }
  const saver = v => ({ dirty: () => false, save: async () => true, run: () => v.run() });
  async function openDb(path) { const key = 'file:' + path; if (ctx.docs.has(key)) return ctx.show(key); const v = make(path, false); try { await v.start(); } catch (e) { v.close(); throw e; } views.add(v); ctx.openPane(key, path, undefined, v.node, v.close, saver(v)); v.focus(); }
  const runScript = attempt(async path => { const key = 'sql:' + path; let v = [...views].find(v => v.script && v.path === path); if (!v) { v = make(path, true); await v.start(); views.add(v); ctx.openPane(key, path, `${ctx.base(path)} (results)`, v.node, v.close, saver(v)); } else ctx.show(key); await v.run(); });
  let late = 0; ctx.on('changed', () => { clearTimeout(late); late = setTimeout(() => { for (const v of views) v.refresh(); }, 300); });
  return {
    opens: path => isDb(path) ? () => openDb(path) : null, canRun: isSql, runs: path => isSql(path) && (runScript(path), true),
    on: { renamed(to) { for (const v of [...views]) if (to(v.path) !== v.path) { ctx.drop((v.script ? 'sql:' : 'file:') + v.path); if (!v.script) ctx.open(to(v.path)); } }, folder() { for (const v of [...views]) v.close(); } },
  };
};
