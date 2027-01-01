// How Fast Is It?: asks Python to try a function on bigger and bigger inputs (python/charts/tinker_speed.py).
import { spawn } from 'node:child_process';
import path from 'node:path';

export default m => {
  let now = null; const stop = () => { const c = now; now = null; c?.kill('SIGKILL'); };
  const run = async (ask, most) => {
    const exe = await m.tools.python(); if (!exe) throw new Error('Python isn’t installed on this Mac. Get it free from python.org, then try again.');
    const env = { ...process.env, PATH: await m.tools.userPath(), PYTHONPATH: [process.env.PYTHONPATH, m.pythonHelpers()].filter(Boolean).join(path.delimiter), MPLBACKEND: 'Agg', PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' }; for (const k of ['TINKER_DATA', 'TINKER_CHARTS', 'TINKER_VARS']) delete env[k];
    stop(); const c = now = spawn(exe, ['-m', 'tinker_speed'], { cwd: path.dirname(ask.path), env, stdio: ['pipe', 'pipe', 'pipe'] });
    return new Promise((ok, no) => {
      let out = '', late = '', timedOut = false; const t = setTimeout(() => { timedOut = true; c.kill('SIGKILL'); }, most);
      c.stdout.setEncoding('utf8').on('data', d => { if (out.length < 4e6) out += d; }); c.stderr.setEncoding('utf8').on('data', d => { late = (late + d).slice(-1000); }); c.stdin.on('error', () => {});
      c.on('error', e => { clearTimeout(t); no(e); });
      c.on('close', () => { clearTimeout(t); const stopped = now !== c; if (!stopped) now = null; try { ok(JSON.parse(out)); } catch { if (timedOut) ok({ slow: true }); else if (stopped) ok({ stopped: true }); else no(new Error('Python stopped before it could measure this. ' + (late.trim().split('\n').pop() || ''))); } });
      c.stdin.end(JSON.stringify(ask));
    });
  };
  return {
    menu: { Run: [['How Fast Is It?', undefined, 'speed']], Go: [['Revise', undefined, 'revise'], ['Search Visualiser', undefined, 'searches']] }, folder: stop, quit: stop,
    api: {
      speedList: rel => run({ do: 'list', path: m.inside(rel) }, 10000),
      speedMeasure: (rel, name, args) => run({ do: 'measure', path: m.inside(rel), name: String(name), args: args.map(a => ({ kind: String(a.kind), fixed: String(a.fixed ?? '') })) }, 25000),
      speedStop: stop,
    },
  };
};
