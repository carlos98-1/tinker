// Looks for a newer Tinker, and runs the same installer as the Terminal command to put it in place.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
export default m => {
  const from = process.env.TINKER_FROM || 'https://carlos98-1.github.io/tinker/desktop';
  const bundle = process.execPath.match(/^(.+\/Tinker\.app)\/Contents\/MacOS\/Tinker$/)?.[1];       // only an installed copy can replace itself
  const file = n => path.join(m.app.getPath('userData'), n);
  let latest = null, job = null;
  const get = async (name, bust) => {
    if (from.startsWith('file://')) return fs.promises.readFile(new URL(from + '/' + name), 'utf8');
    const r = await fetch(`${from}/${name}?v=${bust}`, { cache: 'no-store', signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(String(r.status)); return r.text();
  };
  // Ends the job, and any download it started.
  const stop = () => { if (job && !job.ready) { try { process.kill(-job.pid); } catch {} } if (job && !job.ready) job = null; };
  return {
    api: {
      async updateCheck() {
        const now = m.app.getVersion(); let v;
        try { v = JSON.parse(await get('version.json', Date.now())); } catch { throw new Error('Couldn’t check for a new version. Check your internet connection, then try again.'); }
        if (!/^\d+\.\d+\.\d+$/.test(v.version) || !/^[0-9a-f]{64}$/.test(v.installer)) throw new Error('Couldn’t check for a new version. Try again later.');
        latest = newer(v.version, now) ? v : null;
        return { now, latest: latest && latest.version, news: latest ? (latest.news || []).slice(0, 12).map(String) : [], can: !!bundle || !!process.env.TINKER_UPDATE_TEST };
      },
      // Downloads and prepares everything while Tinker stays open. Resolves when only the swap is left.
      async updatePrepare() {
        if (!latest) throw new Error('Tinker is already up to date.');
        if (job?.ready) return;
        if (job) throw new Error('The update is already downloading.');
        const text = await get('install.sh', latest.version);
        if (createHash('sha256').update(text).digest('hex') !== latest.installer) throw new Error('The new version is still being published. Try again in a few minutes.');
        const script = file('update.sh'), log = file('update.log');
        fs.writeFileSync(script, text, { mode: 0o600 }); fs.rmSync(file('reopen'), { force: true });
        // Once the installer has finished, open Tinker again if that was asked for. This also brings the old copy back if the swap failed.
        const wrap = 'TINKER_NO_OPEN=1 /bin/bash "$1"; r=$?; echo "EXIT $r"; if [ -e "$2" ]; then rm -f "$2"; [ -z "$3" ] || /usr/bin/open "$3"; fi';
        const out = fs.openSync(log, 'w', 0o600);
        const p = spawn('/bin/bash', ['-c', wrap, 'tinker-update', script, file('reopen'), bundle || ''], { detached: true, stdio: ['ignore', out, out], env: { ...process.env, TINKER_FROM: from, TINKER_PID: String(process.pid), PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } });
        fs.closeSync(out); const mine = job = { pid: p.pid, ready: false }; let failed = null;
        p.on('error', e => { failed = e.message; }); p.unref();
        for (;;) {
          await new Promise(r => setTimeout(r, 300));
          const said = fs.readFileSync(log, 'utf8');
          if (job !== mine) throw new Error('The update was stopped.');
          if (/^READY$/m.test(said)) { mine.ready = true; return; }
          if (failed || /^EXIT \d+$/m.test(said)) { job = null; throw new Error('The update didn’t work: ' + (failed || said.match(/not installed: (.+)/)?.[1] || 'try again later.')); }
        }
      },
      // What happened to the last update, told once after Tinker opens again.
      updateResult() {
        let said; try { said = fs.readFileSync(file('update.log'), 'utf8'); } catch { return null; }
        if (!/^EXIT \d+$/m.test(said)) return null;
        fs.rmSync(file('update.log'), { force: true });
        return /^EXIT 0$/m.test(said) ? { ok: true, version: m.app.getVersion() } : { ok: false, why: said.match(/not installed: (.+)/)?.[1] || '' };
      },
    },
    messages: { updateRestart: () => { if (job?.ready) { fs.writeFileSync(file('reopen'), ''); m.quitForUpdate(); } } },
    menu: { File: [['Check for Updates…', undefined, 'update']] },
    quit: stop,
  };
};
