// Tables, pictures and Python charts: reads the files, and picks up the charts that python/charts leaves for us.
import { Worker } from 'node:worker_threads';
import { clipboard, ClipboardItem, nativeImage } from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const LARGEST = 200e6, LARGEST_PICTURE = 40e6;
const PICTURES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const asUrl = (bytes, type) => `data:${type};base64,${bytes.toString('base64')}`;
export default m => {
  /* ---------- tables ---------- */
  const tables = new Map(); let lastTable = 0;
  function start(t) {
    const w = t.worker = new Worker(path.join(m.dir, 'main', 'table-worker.js')); t.waiting = new Map();
    w.on('message', ([id, value, error]) => { const p = t.waiting.get(id); t.waiting.delete(id); if (error) p?.no(new Error(error)); else p?.ok(value); });
    const over = e => { if (t.worker === w) t.worker = null; const l = [...t.waiting.values()]; t.waiting.clear(); for (const p of l) p.no(new Error(e?.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'This table needs more memory than there is.' : 'This table was closed.')); };
    w.on('error', over); w.on('exit', () => over());
  }
  let lastCall = 0;
  const ask = (t, op, ...args) => new Promise((ok, no) => {
    if (!t.worker) return no(new Error('This table stopped working. Close its tab and open it again.'));
    t.waiting.set(++lastCall, { ok, no }); t.worker.postMessage([lastCall, op, args]);
  });
  const table = id => { const t = tables.get(id); if (!t) throw new Error('This table is no longer open.'); return t; };
  const whole = (n, most = 2 ** 31) => Math.min(most, Math.max(0, Math.floor(Number(n)) || 0));
  const viewOf = v => ({ sort: Array.isArray(v?.sort) ? [whole(v.sort[0]), v.sort[1] < 0 ? -1 : 1] : null, filter: String(v?.filter || '').slice(0, 1000), ...(typeof v?.header === 'boolean' ? { header: v.header } : {}) });
  async function load(t, st) {
    if (st.size > LARGEST) throw new Error('This file is too big to show as a table. The limit is 200 MB.');
    if (!t.worker) start(t);
    t.mtime = st.mtimeMs; t.size = st.size;
    return { ...await ask(t, 'load', t.path, /\.tsv$/i.test(t.path), t.view), size: st.size };
  }
  const closeTable = id => { const t = tables.get(id); tables.delete(id); t?.worker?.terminate(); };

  /* ---------- charts ---------- */
  let folder = null, watcher = null, busy = false, again = false;
  const charts = new Map();
  function prepare() {
    if (folder && fs.existsSync(folder)) return;
    const near = path.dirname(m.tempDir());
    // Folders left behind by a Tinker that is no longer running.
    for (const n of fs.readdirSync(near)) { const pid = +n.match(/^tinker-charts-(\d+)-/)?.[1]; if (pid && pid !== process.pid) try { process.kill(pid, 0); } catch (e) { if (e.code === 'ESRCH') fs.rmSync(path.join(near, n), { recursive: true, force: true }); } }
    folder = fs.realpathSync(fs.mkdtempSync(path.join(near, `tinker-charts-${process.pid}-`)));
    watcher?.close(); watcher = fs.watch(folder, () => collect()); watcher.on('error', () => {});
  }
  // Python saves little caches beside the files it reads, so it gets a copy outside the app.
  function helpers() {
    const from = path.join(m.dir, 'python', 'charts'), to = path.join(m.app.getPath('userData'), 'python', 'charts');
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(from).filter(f => f.endsWith('.py'))) {
      const code = fs.readFileSync(path.join(from, f)); let old = null; try { old = fs.readFileSync(path.join(to, f)); } catch {}
      if (!old?.equals(code)) fs.writeFileSync(path.join(to, f), code);
    }
    return to;
  }
  m.pythonHelpers = helpers;
  async function collect() {
    if (busy) { again = true; return; }
    busy = true;
    do {
      again = false; const dir = folder; if (!dir) break;
      const names = (await fsp.readdir(dir).catch(() => [])).filter(n => n.endsWith('.json')).sort((a, b) => a.split('-').at(-1).localeCompare(b.split('-').at(-1)));
      for (const n of names) {
        const info = path.join(dir, n), picture = info.replace(/json$/, 'png');
        try {
          const about = JSON.parse(await fsp.readFile(info, 'utf8')), bytes = await fsp.readFile(picture);
          const { width, height } = nativeImage.createFromBuffer(bytes).getSize(), key = String(about.key);
          if (width && !charts.get(key)?.bytes.equals(bytes)) {
            charts.delete(key); charts.set(key, { bytes, title: String(about.title || 'Chart') });
            while (charts.size > 60) charts.delete(charts.keys().next().value);
            m.send('chart', { key, run: String(about.run), title: String(about.title || 'Chart').slice(0, 200), program: String(about.program || '').slice(0, 100), moving: !!about.moving, width, height, url: asUrl(bytes, 'image/png') });
          }
        } catch {}
        await fsp.rm(info, { force: true }); await fsp.rm(picture, { force: true });
      }
    } while (again);
    busy = false;
  }
  const chart = key => { const c = charts.get(key); if (!c) throw new Error('That chart is no longer here. Run the program again.'); return c; };
  const copyPicture = png => clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);

  return {
    menu: { View: [['Charts', undefined, 'charts']] },
    env() {
      try { prepare(); return { TINKER_CHARTS: folder, PYTHONPATH: [process.env.PYTHONPATH, helpers()].filter(Boolean).join(path.delimiter) }; } catch { return {}; }
    },
    folder() { for (const id of [...tables.keys()]) closeTable(id); charts.clear(); },
    quit() { for (const id of [...tables.keys()]) closeTable(id); charts.clear(); watcher?.close(); watcher = null; if (folder) fs.rmSync(folder, { recursive: true, force: true }); folder = null; },
    api: {
      async dataOpen(rel) {
        const file = m.inside(rel), st = await fsp.stat(file).catch(() => null);
        if (!st?.isFile()) throw new Error('That file is no longer there.');
        if (!st.size) return { blank: true };
        const id = String(++lastTable), t = { path: file, view: undefined }; tables.set(id, t);
        try { return { id, ...await load(t, st) }; } catch (e) { closeTable(id); throw e; }
      },
      // Reads the file again if it changed: null = no change.
      async dataAgain(id) {
        const t = table(id), st = await fsp.stat(t.path).catch(() => null);
        if (!st) return { gone: true };
        if (st.mtimeMs === t.mtime && st.size === t.size) return null;
        if (!st.size) { t.mtime = st.mtimeMs; t.size = 0; return { blank: true }; }
        return load(t, st);
      },
      dataView(id, view) { const t = table(id); t.view = viewOf(view); return ask(t, 'view', t.view); },
      dataPage: (id, from, n, c0, c1) => ask(table(id), 'page', whole(from), whole(n, 1000), whole(c0), whole(c1)),
      dataCell: (id, row, col) => ask(table(id), 'cell', row === -1 ? -1 : whole(row), whole(col)),
      dataSummary: (id, col) => ask(table(id), 'summary', whole(col)),
      async dataCopy(id, r0, r1, c0, c1, names) { await clipboard.writeText(await ask(table(id), 'copy', whole(r0), whole(r1), whole(c0), whole(c1), !!names)); },
      dataClose: id => closeTable(id),

      async picture(rel) {
        const file = m.inside(rel), type = PICTURES[path.extname(file).slice(1).toLowerCase()], st = await fsp.stat(file).catch(() => null);
        if (!st?.isFile()) throw new Error('That file is no longer there.');
        if (!type) throw new Error('This is not a picture Tinker can show.');
        if (st.size > LARGEST_PICTURE) throw new Error('This picture is too big to show here.');
        return st.size ? { url: asUrl(await fsp.readFile(file), type), size: st.size, mtime: st.mtimeMs } : { blank: true };
      },
      pictureTime: rel => fsp.stat(m.inside(rel)).then(s => s.mtimeMs, () => 0),
      // The page sends the picture as PNG, because other apps may not take the kind the file has.
      async pictureCopy(url) {
        const png = Buffer.from(String(url).replace(/^data:image\/png;base64,/, ''), 'base64');
        if (nativeImage.createFromBuffer(png).isEmpty()) throw new Error('This picture couldn’t be copied.');
        await copyPicture(png);
      },

      diagramCopy: bytes => copyPicture(Buffer.from(bytes)),
      async diagramSave(bytes, name) {
        const r = await m.dialog.showSaveDialog(m.win, { title: 'Save picture', buttonLabel: 'Save', defaultPath: path.join(m.root || m.app.getPath('documents'), String(name).replace(/[/\\:]/g, '-') + '.png'), filters: [{ name: 'PNG picture', extensions: ['png'] }] });
        if (r.canceled || !r.filePath) return null; await fsp.writeFile(r.filePath, Buffer.from(bytes)); return path.basename(r.filePath);
      },
      chartCopy: key => copyPicture(chart(key).bytes),
      async chartSave(key) {
        const c = chart(key), name = c.title.replace(/[\/\\:*?"<>|\x00-\x1f]+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80) || 'Chart';
        const r = await m.dialog.showSaveDialog(m.win, { title: 'Save chart', buttonLabel: 'Save', defaultPath: path.join(m.root || m.app.getPath('documents'), name + '.png'), filters: [{ name: 'PNG picture', extensions: ['png'] }] });
        if (r.canceled || !r.filePath) return null;
        await fsp.writeFile(r.filePath, c.bytes); return path.basename(r.filePath);
      },
      chartsClear() { charts.clear(); },
    },
  };
};
