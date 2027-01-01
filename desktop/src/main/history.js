// Earlier versions of files, kept each time Tinker saves one. They live with the app's own data, never in the project, so nobody
// else gets them through Git. Passwords and keys are left out.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';

const zip = promisify(gzip), unzip = promisify(gunzip), sha = t => createHash('sha1').update(t).digest('hex');
const MOST = 100, DAYS = 60, BIG = 1e6;
export const PRIVATE = /(^|\/)(\.env[^/]*|\.netrc|\.pgpass|id_(rsa|dsa|ecdsa|ed25519)|[^/]*\.(pem|key|p12|pfx|jks|keystore)|(credentials|secrets?)[^/]*)$/i;

export default m => {
  const all = () => path.join(m.app.getPath('userData'), 'history'), home = (root = m.root) => path.join(all(), sha(root).slice(0, 20)), spot = rel => path.join(home(), sha(rel).slice(0, 24));
  const read = async dir => { try { const d = JSON.parse(await fsp.readFile(path.join(dir, 'list.json'), 'utf8')); return Array.isArray(d.list) ? d : { list: [] }; } catch { return { list: [] }; } };
  async function write(dir, d) { const t = path.join(dir, 'list.tmp'); await fsp.writeFile(t, JSON.stringify(d), { mode: 0o600 }); await fsp.rename(t, path.join(dir, 'list.json')); }
  let line = Promise.resolve();                                   // one at a time, so two saves can't lose each other's entry
  const inTurn = fn => { const r = line.then(fn, fn); line = r.catch(() => {}); return r; };
  const gone = async (dir, old, kept) => { const used = new Set(kept.map(v => v.id)); for (const v of old) if (!used.has(v.id)) await fsp.rm(path.join(dir, v.id + '.gz'), { force: true }); };

  async function keep(rel) {
    if (!m.root || PRIVATE.test(rel)) return;
    const dir = spot(rel), file = m.inside(rel);
    return inTurn(async () => {
      const st = await fsp.stat(file).catch(() => null); if (!st?.isFile() || st.size > BIG || !st.size) return;
      const text = await fsp.readFile(file); if (text.includes(0)) return;
      const d = await read(dir), id = sha(text).slice(0, 24); if (d.list.at(-1)?.id === id) return;
      await fsp.mkdir(dir, { recursive: true, mode: 0o700 }); const to = path.join(dir, id + '.gz'); if (!fs.existsSync(to)) await fsp.writeFile(to, await zip(text), { mode: 0o600 });
      const old = d.list; old.push({ id, at: d.list.length ? Date.now() : Math.min(Date.now(), st.mtimeMs) });
      d.list = old.filter((v, i) => i === old.length - 1 || v.at > Date.now() - DAYS * 864e5).slice(-MOST); d.path = rel; d.root = m.root;
      await write(dir, d); await gone(dir, old, d.list);
    });
  }
  // Versions nobody has added to for a long time are cleared away, a while after starting.
  async function sweep() {
    for (const a of await fsp.readdir(all()).catch(() => [])) for (const b of await fsp.readdir(path.join(all(), a)).catch(() => [])) { const dir = path.join(all(), a, b), st = await fsp.stat(path.join(dir, 'list.json')).catch(() => null); if (!st || st.mtimeMs < Date.now() - DAYS * 864e5) await fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
  }
  setTimeout(() => inTurn(sweep), 60e3).unref();
  return {
    keep,
    renamed(a, b) {
      const root = m.root; if (!root) return;
      return inTurn(async () => {
        for (const n of await fsp.readdir(home(root)).catch(() => [])) {
          const dir = path.join(home(root), n), d = await read(dir); if (d.path !== a && !d.path?.startsWith(a + '/')) continue;
          const to = b + d.path.slice(a.length), next = path.join(home(root), sha(to).slice(0, 24)); d.path = to; await write(dir, d);
          await fsp.rm(next, { recursive: true, force: true }); await fsp.rename(dir, next);
        }
      });
    },
    menu: { File: [['Earlier Versions…', undefined, 'history']] },
    api: {
      async historyList(rel) { m.inside(rel); if (PRIVATE.test(rel)) throw new Error('Tinker doesn’t keep versions of files that may hold passwords.'); await keep(rel); return (await read(spot(rel))).list.map(v => ({ id: v.id, at: v.at })).reverse(); },
      async historyText(rel, id) { m.inside(rel); if (!/^[0-9a-f]{24}$/.test(id)) throw new Error('No such version.'); return (await unzip(await fsp.readFile(path.join(spot(rel), id + '.gz')))).toString().replace(/\r\n?/g, '\n'); },
    },
  };
};
