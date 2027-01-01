// Runs notebooks: one Python for each open notebook (python/charts/tinker_notebook.py), started the first time a cell is run.
import { spawn } from 'node:child_process';
import path from 'node:path';

export default m => {
  const all = new Map(); let count = 0;
  const end = id => { const k = all.get(id); if (!k) return; all.delete(id); k.c.kill('SIGTERM'); setTimeout(() => k.c.kill('SIGKILL'), 1500).unref(); };
  const endAll = () => { for (const id of [...all.keys()]) end(id); };
  const tell = (id, what) => { const k = all.get(id); if (k) k.c.stdio[3].write(JSON.stringify(what) + '\n'); };
  return {
    folder: endAll, quit: endAll,
    api: {
      async nbStart(rel) {
        const file = m.inside(rel), exe = await m.tools.python(); if (!exe) throw new Error('Python isn’t installed on this Mac. Get it free from python.org, then try again.');
        const env = { ...process.env, PATH: await m.tools.userPath(), PYTHONPATH: [process.env.PYTHONPATH, m.pythonHelpers()].filter(Boolean).join(path.delimiter), MPLBACKEND: 'module://tinker_inline', PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', LANG: process.env.LANG || 'en_GB.UTF-8' }; delete env.TINKER_DATA;
        const id = ++count, c = spawn(exe, ['-m', 'tinker_notebook'], { cwd: path.dirname(file), env, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] }); all.set(id, { c });
        let rest = '', late = '';
        return new Promise((ok, no) => {
          const gone = () => { no(new Error(`Python couldn’t start. ${late.trim().split('\n').pop()}`)); if (all.delete(id)) m.send('notebook', id, { e: 'gone' }); };
          c.on('error', gone); c.on('close', gone); c.stdio[3].on('error', () => {});
          // What programs started from a cell print, and what Python says if it fails badly.
          for (const [s, name] of [[c.stdout, 'stdout'], [c.stderr, 'stderr']]) s.setEncoding('utf8').on('data', text => { late = (late + text).slice(-2000); if (all.has(id)) m.send('notebook', id, { e: 'out', name, text }); });
          c.stdio[4].setEncoding('utf8').on('data', d => {
            const l = (rest + d).split('\n'); rest = l.pop();
            for (const t of l) { let e; try { e = JSON.parse(t); } catch { continue; } if (e.e === 'ready') ok({ id, version: e.version }); else if (all.has(id)) m.send('notebook', id, e); }
          });
        });
      },
    },
    messages: {
      nbRun(id, cell, number, code) { if (typeof code === 'string' && Number.isInteger(number)) tell(id, { cell, number, code }); },
      nbAnswer(id, answer) { tell(id, { answer: String(answer) }); },
      nbStop(id) { all.get(id)?.c.kill('SIGINT'); },
      nbEnd: end,
    },
  };
};
