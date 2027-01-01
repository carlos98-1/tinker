import { app, BrowserWindow, Menu, dialog, ipcMain, shell, nativeTheme } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as pty from 'node-pty';
import features from './main/index.js';
import * as tools from './main/tools.js';

const SKIP = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', '.DS_Store', '.idea']);
const MAX = 5e6;
let win = null, root = null, watcher = null, unsaved = false;

/* ---------- remembered settings ---------- */
const stateFile = () => path.join(app.getPath('userData'), 'state.json');
let state = { recent: [], bounds: { width: 1280, height: 820 } };
const loadState = () => { try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile(), 'utf8')) }; } catch {} };
const saveState = () => { try { fs.writeFileSync(stateFile(), JSON.stringify(state)); } catch {} };

/* ---------- folders and files ---------- */
// Paths from the page are relative to the open folder and may not leave it.
function full(rel) {
  if (!root) throw new Error('No folder is open.');
  const p = path.resolve(root, rel);
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error('That is outside the open folder.');
  return p;
}
function inside(rel) { const p = full(rel); if (p === root) throw new Error('That is the open folder itself.'); return p; }

async function openFolder(dir) {
  dir = await fsp.realpath(dir);
  if (!(await fsp.stat(dir)).isDirectory()) throw new Error('That is not a folder.');
  root = dir; for (const f of parts) f.folder?.(dir);
  state.recent = [dir, ...state.recent.filter(r => r !== dir)].slice(0, 10); saveState();
  watcher?.close(); watcher = null;
  let timer = 0;
  try {
    watcher = fs.watch(dir, { recursive: true }, (_e, name) => {
      const bits = String(name || '').split(path.sep);
      if (bits.some(p => SKIP.has(p) && p !== '.git') || bits[0] === '.git' && !/^(HEAD|index)$/.test(bits[1] || '')) return;
      for (const f of parts) f.changed?.(bits.join('/'));
      clearTimeout(timer); timer = setTimeout(() => win?.webContents.send('changed'), 200);
    });
    watcher.on('error', () => {});
  } catch {}
  win.setTitle(path.basename(dir));
  return { root: dir, name: path.basename(dir) };
}
async function walk(limit = 20000) {
  const out = [], queue = [''];
  while (queue.length && out.length < limit) {
    const d = queue.shift();
    let list; try { list = await fsp.readdir(full(d), { withFileTypes: true }); } catch { continue; }
    for (const e of list) {
      if (SKIP.has(e.name)) continue;
      const rel = d ? d + '/' + e.name : e.name;
      if (e.isDirectory()) queue.push(rel); else if (e.isFile()) out.push(rel);
    }
  }
  return out;
}
async function readText(rel) {
  const p = inside(rel), st = await fsp.stat(p);
  if (st.size > MAX) throw new Error('This file is too large to open here.');
  const b = await fsp.readFile(p);
  if (b.includes(0)) throw new Error('This is not a text file.');
  let text; try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); } catch { throw new Error('This file is not UTF-8 text, so it was not opened.'); }
  return { text, mtime: st.mtimeMs };
}

/* ---------- git ---------- */
const git = (...args) => new Promise((ok, no) => execFile('git', args, { cwd: root, maxBuffer: 2e7, env: { ...process.env, PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin`, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } },
  (e, out, err) => e ? no(new Error((err || out || e.message).trim())) : ok(out)));

// Features that remember a file's earlier versions get a look before and after it changes.
const keep = async rel => { for (const f of parts) await Promise.resolve(f.keep?.(rel)).catch(() => {}); };
const tempDir = () => path.join(app.getPath('temp'), 'tinker-build');
const api = {
  /* folders */
  recent: () => state.recent.filter(r => fs.existsSync(r)).map(r => ({ path: r, name: path.basename(r), where: path.dirname(r).replace(os.homedir(), '~') })),
  async pickFolder() {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Open' });
    return r.canceled ? null : r.filePaths[0];
  },
  async newFolder() {
    const r = await dialog.showSaveDialog(win, { title: 'New project', nameFieldLabel: 'Project name:', buttonLabel: 'Create', defaultPath: path.join(app.getPath('documents'), 'my-project') });
    if (r.canceled) return null;
    await fsp.mkdir(r.filePath, { recursive: true });
    return r.filePath;
  },
  openFolder,
  closeFolder() { watcher?.close(); watcher = null; root = null; for (const f of parts) f.folder?.(null); win.setTitle('Tinker'); },

  /* files */
  async list(rel) {
    const l = await fsp.readdir(full(rel), { withFileTypes: true });
    const items = await Promise.all(l.filter(e => e.name !== '.git' && e.name !== '.DS_Store').map(async e => {
      let dir = e.isDirectory();
      if (e.isSymbolicLink()) dir = await fsp.stat(path.join(full(rel), e.name)).then(s => s.isDirectory(), () => false);
      return { name: e.name, dir };
    }));
    return items.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, undefined, { numeric: true }));
  },
  walk: () => walk(),
  read: readText,
  exists: rel => fsp.stat(inside(rel)).then(s => s.isFile(), () => false),
  // Refuses to overwrite a file that changed on disk since it was opened.
  async write(rel, text, mtime) {
    const p = inside(rel);
    if (mtime) { const st = await fsp.stat(p).catch(() => null); if (st && Math.abs(st.mtimeMs - mtime) > 1) return { conflict: true }; }
    await fsp.mkdir(path.dirname(p), { recursive: true });
    await keep(rel); await fsp.writeFile(p, text); await keep(rel);
    return { mtime: (await fsp.stat(p)).mtimeMs };
  },
  async create(rel, dir) {
    const p = inside(rel);
    await fsp.mkdir(dir ? p : path.dirname(p), { recursive: true });
    if (!dir) await fsp.writeFile(p, '', { flag: 'wx' }).catch(e => { throw e.code === 'EEXIST' ? new Error('There is already a file with that name.') : e; });
  },
  async rename(a, b) {
    const from = inside(a), to = inside(b);
    if (fs.existsSync(to) && from.toLowerCase() !== to.toLowerCase()) throw new Error('There is already something with that name.');
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.rename(from, to); for (const f of parts) f.renamed?.(a, b);
  },
  trash: rel => shell.trashItem(inside(rel)),
  reveal: rel => shell.showItemInFolder(full(rel)),

  async search(text, { cased, regex }) {
    if (!text) return { hits: [], more: false };
    let re; try { re = new RegExp(regex ? text : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cased ? '' : 'i'); } catch (e) { throw new Error('That pattern is not valid: ' + e.message); }
    const hits = [];
    for (const f of await walk()) {
      let t; try { if ((await fsp.stat(full(f))).size > 1e6) continue; t = await fsp.readFile(full(f), 'utf8'); } catch { continue; }
      if (t.includes('\0')) continue;
      const lines = t.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const m = re.exec(lines[i]);
        if (!m) continue;
        const from = Math.max(0, m.index - 30);
        hits.push({ file: f, line: i + 1, before: lines[i].slice(from, m.index).trimStart(), match: m[0].slice(0, 200), after: lines[i].slice(m.index + m[0].length, m.index + m[0].length + 120) });
        if (hits.length >= 1000) return { hits, more: true };
      }
    }
    return { hits, more: false };
  },

  /* git */
  async gitStatus() {
    try { await git('rev-parse', '--git-dir'); }
    catch (e) { return { repo: false, missing: /ENOENT|xcode-select|no developer tools/i.test(e.message) }; }
    const out = (await git('status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all')).split('\0');
    const r = { repo: true, branch: '', upstream: false, ahead: 0, behind: 0, staged: [], changed: [] };
    const top = (await git('rev-parse', '--show-prefix')).trim();
    const local = p => top && p.startsWith(top) ? p.slice(top.length) : top ? null : p;
    for (let i = 0; i < out.length; i++) {
      const l = out[i]; let m;
      if ((m = l.match(/^# branch\.head (.+)/))) r.branch = m[1];
      else if (l.startsWith('# branch.upstream')) r.upstream = true;
      else if ((m = l.match(/^# branch\.ab \+(\d+) -(\d+)/))) { r.ahead = +m[1]; r.behind = +m[2]; }
      else if ((m = l.match(/^([12u]) (..) (.+)$/s))) {
        const skip = { 1: 6, 2: 7, u: 8 }[m[1]], p = local(m[3].split(' ').slice(skip).join(' '));
        if (m[1] === '2') i++;
        if (p === null) continue;
        if (m[1] === 'u') { r.changed.push({ path: p, kind: 'conflict' }); continue; }
        const kind = { M: 'changed', A: 'new', D: 'deleted', R: 'renamed', T: 'changed', C: 'new' };
        if (m[2][0] !== '.') r.staged.push({ path: p, kind: kind[m[2][0]] });
        if (m[2][1] !== '.') r.changed.push({ path: p, kind: kind[m[2][1]] });
      } else if (l.startsWith('? ')) { const p = local(l.slice(2)); if (p !== null) r.changed.push({ path: p, kind: 'new' }); }
    }
    r.remote = !!(await git('remote')).trim();
    return r;
  },
  async gitOriginal(rel, staged) {
    // Changes are compared with what is staged; staged files with the last commit.
    const at = staged ? 'HEAD:./' : ':./';
    const before = await git('show', at + rel).catch(() => '');
    const after = staged ? await git('show', ':./' + rel).catch(() => '') : await readText(rel).then(r => r.text, () => '');
    return { before, after };
  },
  gitInit: () => git('init', '-b', 'main'),
  gitStage: files => git('add', '-A', '--', ...files.map(f => ':(literal)' + f)),
  gitUnstage: async files => {
    const lit = files.map(f => ':(literal)' + f);
    const born = await git('rev-parse', '--verify', '-q', 'HEAD').then(() => true, () => false);
    return born ? git('restore', '--staged', '--', ...lit) : git('rm', '--cached', '-q', '--', ...lit);
  },
  async gitDiscard(rel, isNew) { await keep(rel); return isNew ? shell.trashItem(inside(rel)) : git('restore', '--', ':(literal)' + rel); },
  async gitCommit(message) {
    try { await git('config', 'user.email'); } catch { throw new Error('NEEDS_NAME'); }
    return git('commit', '-m', message);
  },
  async gitIdentity(name, email) { await git('config', '--global', 'user.name', name); await git('config', '--global', 'user.email', email); },
  gitBranches: async () => (await git('branch', '--format=%(refname:short)')).split('\n').filter(Boolean),
  gitSwitch: (name, make) => git('switch', ...(make ? ['-c'] : []), '--', name).catch(() => git('switch', ...(make ? ['-c', name] : [name]))),

  /* terminals */
  termOpen(cols, rows) {
    const id = String(++lastTerm);
    const sh = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
    const p = pty.spawn(sh, ['-l'], { name: 'xterm-256color', cols, rows, cwd: root || os.homedir(), env: { ...process.env, TERM_PROGRAM: 'Tinker', COLORTERM: 'truecolor', LANG: process.env.LANG || 'en_GB.UTF-8', ...Object.assign({}, ...parts.map(f => f.env?.() || {})) } });
    terms.set(id, { p, shell: path.basename(sh) });
    p.onData(d => win?.webContents.send('term', id, d));
    p.onExit(() => { terms.delete(id); win?.webContents.send('termExit', id); });
    return id;
  },
  termBusy: id => { const t = terms.get(id); return t ? path.basename(t.p.process || '').replace(/^-/, '') !== t.shell : true; },
  tempDir,
  info: () => ({ version: app.getVersion(), mac: process.platform === 'darwin' }),
  async confirm(message, detail, yes, danger) {
    const r = await dialog.showMessageBox(win, { type: danger ? 'warning' : 'question', message, detail, buttons: [yes, 'Cancel'], defaultId: 0, cancelId: 1 });
    return r.response === 0;
  },
  async unsavedChoice(name) {
    return (await dialog.showMessageBox(win, { type: 'warning', message: `Save changes to ${name}?`, detail: 'Your changes will be lost if you don’t save them.', buttons: ['Save', 'Cancel', 'Don’t Save'], defaultId: 0, cancelId: 1 })).response;
  },
};
let lastTerm = 0;
const terms = new Map();
const messages = {
  termWrite: (id, d) => terms.get(id)?.p.write(d),
  termSize: (id, c, r) => { try { terms.get(id)?.p.resize(Math.max(2, c), Math.max(1, r)); } catch {} },
  termClose: id => terms.get(id)?.p.kill(),
  unsaved: v => { unsaved = v; win?.setDocumentEdited(v); },
  quitNow: () => { unsaved = false; quitting ? app.quit() : win?.close(); },
  stay: () => { quitting = false; },
  theme: t => { state.theme = t; saveState(); nativeTheme.themeSource = t === 'retro' ? 'light' : t; lights(); },
  edit: what => { if (['cut', 'copy', 'paste'].includes(what)) win?.webContents[what](); },
  window: what => { if (what === 'min') win?.minimize(); else if (what === 'max') win?.isMaximized() ? win.unmaximize() : win?.maximize(); else win?.close(); },
  popMenu: (label, x, y) => Menu.getApplicationMenu().items.find(i => i.label === label)?.submenu.popup({ window: win, x: Math.round(x), y: Math.round(y) }),
};
// What the main half of a feature is given.
const m = {
  get win() { return win; }, get root() { return root; }, get state() { return state; }, saveState, full, inside, readText, walk, keep, tempDir, tools, app, shell, dialog,
  dir: __dirname,                                  // the built app, which holds java/ and python/
  send: (event, ...args) => win?.webContents.send(event, ...args),
  quitForUpdate: () => { unsaved = false; quitting = true; win?.close(); },
};
const parts = features.map(f => f(m));
for (const f of parts) { Object.assign(api, f.api); Object.assign(messages, f.messages); }
const own = e => win && e.senderFrame === win.webContents.mainFrame;
ipcMain.handle('call', async (e, name, ...args) => {
  if (!own(e) || !Object.hasOwn(api, name)) return { error: 'Not allowed.' };
  try { return { value: await api[name](...args) }; } catch (x) { return { error: x.message || String(x) }; }
});
ipcMain.on('send', (e, name, ...args) => { if (own(e) && Object.hasOwn(messages, name)) messages[name](...args); });

/* ---------- window and menu ---------- */
let quitting = false;
// The retro title bar has its own buttons, so the Mac's coloured ones are hidden there.
const lights = () => { if (process.platform === 'darwin') win?.setWindowButtonVisibility((state.theme || 'retro') !== 'retro'); };
function createWindow() {
  win = new BrowserWindow({
    ...state.bounds, minWidth: 700, minHeight: 440, title: 'Tinker', show: false, titleBarStyle: 'hidden', trafficLightPosition: { x: 13, y: 11 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b1717' : '#e6edea',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false, nodeIntegration: false },
  });
  lights();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('close', e => {
    if (unsaved) { e.preventDefault(); win.webContents.send('command', 'saveBeforeClose'); return; }
    state.bounds = win.getNormalBounds(); saveState();
  });
  win.on('closed', () => { win = null; root = null; watcher?.close(); watcher = null; for (const t of terms.values()) t.p.kill(); terms.clear(); for (const f of parts) f.quit?.(); });
}
function menu() {
  const c = (label, accelerator, command) => ({ label, accelerator, click: () => { if (win) win.webContents.send('command', command); else { createWindow(); } } });
  const line = { type: 'separator' };
  const more = name => { const l = parts.flatMap(f => f.menu?.[name] || []); return l.length ? [line, ...l.map(i => c(...i))] : []; };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [c('New File…', 'CmdOrCtrl+N', 'newFile'), c('New Project…', 'CmdOrCtrl+Shift+N', 'newProject'), c('Open Folder…', 'CmdOrCtrl+O', 'openFolder'), line,
      c('Save', 'CmdOrCtrl+S', 'save'), c('Save All', 'CmdOrCtrl+Alt+S', 'saveAll'), line, c('Close Tab', 'CmdOrCtrl+W', 'closeTab'), c('Close Folder', undefined, 'closeFolder'), ...more('File')] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, line, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }, line,
      c('Find', 'CmdOrCtrl+F', 'find'), c('Find in Files', 'CmdOrCtrl+Shift+F', 'search'), ...more('Edit')] },
    { label: 'Go', submenu: [c('Go to File…', 'CmdOrCtrl+P', 'quickOpen'), c('Go to Line…', 'Ctrl+G', 'goLine'), c('Command Palette…', 'CmdOrCtrl+Shift+P', 'palette'), ...more('Go')] },
    { label: 'Run', submenu: [c('Run File', 'CmdOrCtrl+R', 'run'), c('Debug File', 'F5', 'debug'), c('Toggle Breakpoint', 'F9', 'breakpoint'), ...more('Run')] },
    { label: 'Terminal', submenu: [c('Show or Hide Terminal', 'Ctrl+`', 'terminal'), c('New Terminal', 'Ctrl+Shift+`', 'newTerminal')] },
    { label: 'View', submenu: [c('Files', 'CmdOrCtrl+Shift+E', 'files'), c('Git', 'Ctrl+Shift+G', 'git'), c('Two Files Side by Side', 'CmdOrCtrl+\\', 'beside'), line, c('Bigger Text', 'CmdOrCtrl+=', 'bigger'), c('Smaller Text', 'CmdOrCtrl+-', 'smaller'), { label: 'Theme', submenu: [c('Retro', undefined, 'themeRetro'), c('Match My Mac', undefined, 'themeSystem'), c('Light', undefined, 'themeLight'), c('Dark', undefined, 'themeDark')] }, ...more('View'), line, { role: 'togglefullscreen' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }] },
  ]));
}
if (process.env.TINKER_DATA) app.setPath('userData', process.env.TINKER_DATA);   // used by the tests
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => { loadState(); menu(); createWindow(); });
app.on('activate', () => { if (!win && app.isReady()) createWindow(); });
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || quitting) app.quit(); });

