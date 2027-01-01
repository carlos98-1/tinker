// SQLite databases: each open one has its own small program (db-worker.js), which can be stopped at any time.
import { clipboard, utilityProcess } from 'electron';
import path from 'node:path';

const DB = /\.(db|db3|sqlite|sqlite3)$/i;
export default m => {
  const all = new Map(); let count = 0, calls = 0;
  const get = id => { const d = all.get(id); if (!d) throw new Error('This database is no longer open.'); return d; };
  function ask(d, op, ...args) {
    if (!d.child) {
      const c = d.child = utilityProcess.fork(path.join(m.dir, 'main', 'db-worker.js'), [], { serviceName: 'Tinker database', stdio: 'ignore' }), waiting = d.waiting = new Map();
      c.on('message', ([id, value, error]) => { const p = waiting.get(id); waiting.delete(id); if (error) p?.no(new Error(error)); else p?.ok(value); });
      c.on('exit', () => { if (d.child === c) d.child = null; for (const p of waiting.values()) p.no(new Error(d.stopped ? 'Stopped.' : 'The database stopped working. Try again.')); waiting.clear(); d.stopped = false; });
      if (op !== 'open') ask(d, 'open', d.file).catch(() => {});      // started again after a stop
    }
    return new Promise((ok, no) => { d.waiting.set(++calls, { ok, no }); d.child.postMessage([calls, op, args]); });
  }
  const close = id => { const d = all.get(id); all.delete(id); d?.child?.kill(); }, closeAll = () => { for (const id of [...all.keys()]) close(id); };
  return {
    menu: { Go: [['Class Diagram', '', 'classes']] },
    folder: closeAll, quit: closeAll,
    api: {
      async dbOpen(rel) { const id = ++count, d = { file: rel == null ? null : m.inside(rel) }; all.set(id, d); try { return { id, schema: await ask(d, 'open', d.file) }; } catch (e) { close(id); throw e; } },
      dbSchema: id => ask(get(id), 'schema'),
      dbExplain: (id, sql, line) => ask(get(id), 'explain', String(sql), Number(line) || 1), dbDesign: id => ask(get(id), 'design'),
      dbRun: (id, sql) => ask(get(id), 'run', String(sql)),
      dbLoad: (id, rel, name, header) => ask(get(id), 'load', m.inside(rel), String(name), !!header),
      async dbSave(id, sql, name) {
        const d = get(id), r = await m.dialog.showSaveDialog(m.win, { title: 'Save as CSV', buttonLabel: 'Save', defaultPath: path.join(m.root || '', String(name).replace(/[/\\:]/g, '-') + '.csv'), filters: [{ name: 'CSV table', extensions: ['csv'] }] });
        return r.canceled || !r.filePath ? null : { rows: await ask(d, 'save', String(sql), r.filePath), name: path.basename(r.filePath) };
      },
      async dbFiles() { const f = await m.walk(); return { databases: f.filter(p => DB.test(p)), tables: f.filter(p => /\.(csv|tsv)$/i.test(p)) }; },
    },
    messages: {
      dbStop(id) { const d = all.get(id); if (d?.child) { d.stopped = true; d.child.kill(); } },
      dbClose: close, copyText: t => { clipboard.writeText(String(t)); },
    },
  };
};
