// Hand In: packs the project into a ZIP, without the files a marker doesn't want or nobody should be sent.
// To-do list: finds TODO and FIXME comments.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { crc32, deflateRaw } from 'node:zlib';
import { PRIVATE } from './history.js';

const squash = promisify(deflateRaw), MOST = 5000, BYTES = 500e6;
const FOLDERS = { '.git': 'Git’s own records', node_modules: 'downloaded libraries', venv: 'installed libraries', '.venv': 'installed libraries', env: 'installed libraries', __pycache__: 'made by Python', '.pytest_cache': 'made by Python', '.mypy_cache': 'made by Python', '.ipynb_checkpoints': 'made by Jupyter', '.idea': 'editor settings', '.vscode': 'editor settings', '.gradle': 'made by Gradle', __MACOSX: 'made by macOS' };
const BUILT = new Set(['out', 'target', 'build', 'bin', 'dist']);      // only left out where there's Java or a build file beside them
const junk = name => /^(\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i.test(name) ? 'made by the computer' : /\.(class|pyc|pyo)$/i.test(name) ? 'made from your code' : /(~|\.swp|\.tmp)$/i.test(name) ? 'a leftover copy'  : /\.zip$/i.test(name) ? 'already a ZIP, maybe an old hand-in' : '';

// The ZIP format, as far as a hand-in needs it.
async function pack(files, top, read) {
  const out = [], list = []; let at = 0; const put = b => { out.push(b); at += b.length; };
  for (const f of files) {
    const { data, mode, when } = await read(f), name = Buffer.from(`${top}/${f}`), small = await squash(data), use = small.length < data.length, body = use ? small : data;
    const time = when.getHours() << 11 | when.getMinutes() << 5 | when.getSeconds() >> 1, day = Math.max(0, when.getFullYear() - 1980) << 9 | when.getMonth() + 1 << 5 | when.getDate();
    const h = Buffer.alloc(26); h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(use ? 8 : 0, 4); h.writeUInt16LE(time, 6); h.writeUInt16LE(day, 8); h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(name.length, 22);
    const c = Buffer.alloc(46); c.write('PK\x01\x02', 'latin1'); c.writeUInt16LE(3 << 8 | 20, 4); h.copy(c, 6); c.writeUInt32LE((0o100000 | mode & 0o777) * 65536, 38); c.writeUInt32LE(at, 42);
    list.push(c, name); put(Buffer.from('PK\x03\x04', 'latin1')); put(h); put(name); put(body);
  }
  const from = at; for (const b of list) put(b);
  const end = Buffer.alloc(22); end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(at - from, 12); end.writeUInt32LE(from, 16); put(end);
  return Buffer.concat(out);
}

const CODE = /\.(py|java|m?js|ts|sql|c|h|cpp|hpp|cs|go|rs|rb|kt|swift|sh|r|php|html?|css|md|ipynb)$/i;
const TODO = /(?:#|\/\/|\/\*|^\s*\*|--|<!--|%)\s*(?:(TODO|FIXME)\b|(todo|fixme)(?=:))[:\s-]*(.*)/;

export default m => ({
  menu: { File: [['Hand In as ZIP…', undefined, 'handin']], Go: [['To-Do List', undefined, 'todos']] },
  api: {
    async handinList() {
      const files = [], left = [], queue = ['']; let more = false;
      while (queue.length) {
        const d = queue.shift(); let list; try { list = await fsp.readdir(m.full(d), { withFileTypes: true }); } catch { left.push({ path: d, why: 'can’t be read' }); continue; }
        const built = list.some(e => /^(pom\.xml|build\.gradle(\.kts)?|package\.json|setup\.py|pyproject\.toml|src)$/.test(e.name) || /\.(java|iml)$/.test(e.name));
        for (const e of list.sort((a, b) => a.name.localeCompare(b.name))) {
          const rel = d ? `${d}/${e.name}` : e.name;
          if (e.isSymbolicLink()) { left.push({ path: rel, why: 'a link to somewhere else' }); continue; }
          if (e.isDirectory()) { const why = Object.hasOwn(FOLDERS, e.name) ? FOLDERS[e.name] : built && BUILT.has(e.name) ? 'made from your code' : ''; if (why && !(e.name === 'env' && !await fsp.stat(path.join(m.full(rel), 'pyvenv.cfg')).catch(() => 0))) left.push({ path: rel + '/', why, folder: true }); else queue.push(rel); continue; }
          if (!e.isFile()) continue; const why = PRIVATE.test(rel) ? 'may hold passwords' : junk(e.name); if (!why && files.length >= MOST) { more = true; continue; }
          const size = (await fsp.stat(m.full(rel)).catch(() => null))?.size; if (size === undefined) continue; (why ? left : files).push({ path: rel, size, ...(why ? { why } : {}) });
        }
      }
      return { files, left, more, name: path.basename(m.root) };
    },
    async handinSave(files, name) {
      name = String(name).replace(/[/\\:\0]/g, '-').replace(/^\.+/, '').trim().slice(0, 120); if (!name) throw new Error('Give the ZIP a name.'); if (!Array.isArray(files) || !files.length) throw new Error('Choose at least one file.');
      const r = await m.dialog.showSaveDialog(m.win, { title: 'Hand In as ZIP', buttonLabel: 'Save', defaultPath: path.join(path.dirname(m.root), name + '.zip'), filters: [{ name: 'ZIP', extensions: ['zip'] }] }); if (r.canceled || !r.filePath) return null;
      let all = 0; const data = await pack(files, name, async rel => { const p = m.inside(rel), st = await fsp.stat(p); all += st.size; if (all > BYTES) throw new Error('That is more than 500 MB, which is too much for a ZIP to hand in. Untick the biggest files.'); return { data: await fsp.readFile(p), mode: st.mode, when: st.mtime }; });
      const t = r.filePath + '.part'; try { await fsp.writeFile(t, data); await fsp.rename(t, r.filePath); } catch (e) { await fsp.rm(t, { force: true }).catch(() => {}); throw e; }
      saved = r.filePath; return { name: path.basename(saved), size: data.length };
    },
    handinShow: () => { if (saved) m.shell.showItemInFolder(saved); },
    async todos() {
      const out = []; for (const f of await m.walk()) {
        if (!CODE.test(f) || /(^|\/)(venv|env|node_modules|target|dist)\//.test(f)) continue; let t; try { t = (await m.readText(f)).text; } catch { continue; }
        const rows = /\.ipynb$/i.test(f) ? cells(t) : t.split(/\r\n|\r|\n/).map((s, i) => [s, i + 1]), md = /\.md$/i.test(f);
        for (const [s, line] of rows) { const x = s.length < 2000 && TODO.exec(s), box = md && /^\s*[-*+]\s+\[ \]\s+(.+)/.exec(s); if (x || box) out.push({ path: f, line, kind: x ? (x[1] || x[2]).toUpperCase() : 'TODO', text: (x ? x[3].replace(/\s*(\*\/|-->)\s*$/, '') : box[1]).trim().slice(0, 300) }); if (out.length >= 1000) return out; }
      }
      return out;
    },
  },
});
let saved = null;
const cells = t => { try { return JSON.parse(t).cells.flatMap(c => c.cell_type === 'code' ? [].concat(c.source).join('').split('\n').map(s => [s, 0]) : []); } catch { return []; } };
