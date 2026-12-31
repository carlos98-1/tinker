import { zipSync, unzipSync, strToU8 } from 'fflate';
import { createEditor, ext } from './editor.js';
import { listProjects, loadProject, saveProject, deleteProject, prefs } from './store.js';
import { splitArgs } from './args.js';
import { DATA_BYTES } from './bridge.js';

const $ = id => document.getElementById(id);
const root = document.documentElement;
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const sort = a => [...a].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));

const STARTS = {
  'main.py': ['', 0],
  'Main.java': ['public class Main {\n    public static void main(String[] args) {\n        \n    }\n}\n', 73],
  'main.js': ['', 0],
};

/* ---------- the project and saving ---------- */
let project = null;                 // { id, args }
let files = {}, tabs = [], active = null;
const states = new Map();           // cursor and undo history per open file
let dirty = {}, metaDirty = false, timer = 0;

function later() { clearTimeout(timer); timer = setTimeout(flush, 250); }
function touch(path, value) { dirty[path] = value; metaDirty = true; later(); }
async function flush() {
  clearTimeout(timer);
  if (!project || !metaDirty) return true;
  const batch = dirty; dirty = {}; metaDirty = false;
  const edited = Object.keys(batch).length > 0;
  if (edited) project.updated = Date.now();
  prefs.set('last', { id: project.id, at: Date.now() });
  try {
    await saveProject({ id: project.id, updated: project.updated, names: Object.keys(files), tabs: [...tabs], active, args: project.args }, batch);
    $('saved').textContent = 'Saved on this device'; $('saved').className = '';
    return true;
  } catch (e) {
    dirty = { ...batch, ...dirty }; metaDirty = true;
    $('saved').textContent = "Couldn't save. Export a zip to keep your work."; $('saved').className = 'bad';
    return false;
  }
}
addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
addEventListener('pagehide', flush);

const editor = createEditor($('editor'), {
  onChange: text => { files[active] = text; touch(active, text); },
  onRun: () => run(),
  onSave: async () => { if (await flush()) { $('saved').textContent = 'Saved'; setTimeout(() => $('saved').textContent = 'Saved on this device', 1200); } },
});

function setFile(path, text) {
  files[path] = text; touch(path, text);
  if (path === active) editor.view.dispatch({ changes: { from: 0, to: editor.view.state.doc.length, insert: text } });
  else states.delete(path);
}
function show(path) {
  if (active && files[active] !== undefined) states.set(active, editor.view.state);
  active = path;
  if (path) {
    if (!tabs.includes(path)) tabs.push(path);
    if (!states.has(path)) states.set(path, editor.state(path, files[path]));
    editor.view.setState(states.get(path));
  }
  if (path && ext(path) === 'java' && self.crossOriginIsolated) workerFor('java');
  $('editor').hidden = !path; $('empty').hidden = !!path;
  render();
}
function closeTab(path) {
  const i = tabs.indexOf(path);
  if (i < 0) return;
  tabs.splice(i, 1);
  if (path === active) { show(tabs[Math.min(i, tabs.length - 1)] || null); } else render();
  states.delete(path);
}
const drawer = open => { document.body.classList.toggle('drawer', open); $('menu').setAttribute('aria-expanded', open); };

function render() {
  metaDirty = true; later();
  const short = p => { const n = p.split('/').pop(); return tabs.filter(t => t.split('/').pop() === n).length > 1 ? p : n; };
  $('tabs').replaceChildren(...tabs.map(p => {
    const name = el('button', { className: 'name', textContent: short(p), title: p, onclick: () => show(p) });
    name.setAttribute('role', 'tab'); name.setAttribute('aria-selected', p === active);
    const x = el('button', { className: 'x', textContent: '×', onclick: () => closeTab(p) });
    x.setAttribute('aria-label', 'Close ' + p);
    return el('div', { className: 'tab' + (p === active ? ' on' : '') }, name, x);
  }));
  $('tabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

  const dirs = new Map([['', []]]);
  for (const p of sort(Object.keys(files))) {
    const d = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
    if (!dirs.has(d)) dirs.set(d, []);
    dirs.get(d).push(p);
  }
  const items = [];
  for (const d of sort(dirs.keys())) {
    if (d) items.push(el('li', { className: 'dir', textContent: d }));
    for (const p of dirs.get(d)) {
      const act = (label, fn) => { const b = el('button', { className: 'act', textContent: label, onclick: fn }); b.setAttribute('aria-label', `${label} ${p}`); return b; };
      items.push(el('li', { className: 'file' + (p === active ? ' on' : '') + (d ? ' sub' : '') },
        el('button', { className: 'open', textContent: p.split('/').pop(), title: p, onclick: () => { show(p); drawer(false); } }),
        act('Rename', () => rename(p)), act('Delete', () => remove(p))));
    }
  }
  $('files').replaceChildren(...items);
}

/* ---------- dialogs ---------- */
function ask({ title, text = '', value, yes, danger, check }) {
  const d = $('ask'), input = $('ask-input');
  $('ask-title').textContent = title; $('ask-text').textContent = text; $('ask-text').hidden = !text;
  $('ask-yes').textContent = yes; $('ask-yes').className = danger ? 'danger' : '';
  $('ask-error').textContent = ''; $('ask-error').hidden = input.hidden = value === undefined;
  input.value = value ?? '';
  d.returnValue = '';
  d.showModal();
  if (value !== undefined) { input.focus(); const n = value.split('/').pop(); const dot = n.lastIndexOf('.'); input.setSelectionRange(value.length - n.length, dot > 0 ? value.length - n.length + dot : value.length); }
  return new Promise(ok => {
    d.querySelector('form').onsubmit = e => {
      const problem = value !== undefined && check(input.value.trim());
      if (problem) { e.preventDefault(); $('ask-error').textContent = problem; }
    };
    $('ask-no').onclick = () => d.close('');
    d.onclose = () => ok(d.returnValue === 'yes' ? (value === undefined ? true : input.value.trim()) : null);
  });
}
const has = p => Object.hasOwn(files, p);
function badName(p, self) {
  if (!p) return 'Type a file name.';
  if (p.startsWith('/') || p.endsWith('/') || p.split('/').some(s => !s || s === '.' || s === '..') || /[\\\0]/.test(p)) return "That name won't work. Try something like notes.py or folder/notes.py.";
  if (p === self) return '';
  if (has(p)) return 'There is already a file with that name.';
  if (Object.keys(files).some(f => f !== self && (f.startsWith(p + '/') || p.startsWith(f + '/')))) return 'A file and a folder can’t share the same name.';
  return '';
}
function addFile(p, text = '', cursor = 0) {
  files[p] = text; touch(p, text); show(p); drawer(false);
  editor.view.dispatch({ selection: { anchor: cursor } }); editor.view.focus();
}
const start = name => has(name) ? show(name) : addFile(name, ...STARTS[name]);
async function create() {
  const like = active && RUNNERS[ext(active)] ? ext(active) : 'py';
  const p = await ask({ title: 'New file', text: 'End the name with .py, .java or .js to run it. Use a / for a folder.', value: (like === 'java' ? 'Untitled.' : 'untitled.') + like, yes: 'Create', check: badName });
  if (!p) return;
  const cls = p.match(/(?:^|\/)([A-Za-z_$][\w$]*)\.java$/)?.[1];
  if (!cls) return addFile(p);
  const head = `public class ${cls} {\n    `;
  addFile(p, head + '\n}\n', head.length);
}

/* ---------- projects ---------- */
async function openProject(id) {
  if (running) stop();
  if (!await flush() && !await ask({ title: 'Leave without saving?', text: "Your latest changes couldn't be saved.", yes: 'Leave', danger: true })) return;
  const found = id && await loadProject(id).catch(() => null);
  dirty = {}; metaDirty = false; states.clear(); active = null;
  files = found?.files ?? {};
  project = { id: found ? id : crypto.randomUUID(), updated: found?.meta.updated ?? Date.now(), args: found?.meta.args ?? '' };
  sessionStorage.setItem('project', project.id);
  $('args').value = project.args;
  tabs = (found?.meta.tabs ?? []).filter(has);
  const want = found?.meta.active;
  clear(); $('status').textContent = '';
  show(want && has(want) ? want : tabs[0] || sort(Object.keys(files))[0] || null);
  drawer(false);
}
function when(t) {
  const d = new Date(t), day = x => new Date(x).setHours(0, 0, 0, 0), ago = Math.round((day(Date.now()) - day(t)) / 864e5);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })) + ', ' + time;
}
async function past() {
  await flush();
  const list = (await listProjects().catch(() => [])).filter(p => p.id !== project.id);
  $('past-none').hidden = list.length > 0;
  $('past-list').replaceChildren(...list.map(p => {
    const names = sort(p.names);
    const text = names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '');
    const go = el('button', { className: 'open', type: 'button', onclick: () => { $('past').close(); openProject(p.id); } }, el('b', { textContent: text }), el('span', { textContent: when(p.updated) }));
    const del = el('button', { className: 'small', type: 'button', textContent: 'Delete', onclick: async () => {
      if (await ask({ title: 'Delete this project?', text: `${text}. You can't undo this.`, yes: 'Delete', danger: true })) { await deleteProject(p.id); past(); }
    } });
    del.setAttribute('aria-label', 'Delete project: ' + text);
    return el('li', {}, go, del);
  }));
  if (!$('past').open) $('past').showModal();
}
async function rename(p) {
  const n = await ask({ title: 'Rename file', value: p, yes: 'Rename', check: v => badName(v, p) });
  if (!n || n === p) return;
  files[n] = files[p]; delete files[p]; states.delete(p);
  touch(p, null); touch(n, files[n]);
  tabs = tabs.map(t => t === p ? n : t);
  if (active === p) { active = null; show(n); } else render();
}
async function remove(p) {
  if (!await ask({ title: `Delete ${p}?`, text: "You can't undo this.", yes: 'Delete', danger: true })) return;
  delete files[p]; touch(p, null);
  if (tabs.includes(p)) closeTab(p); else render();
}

/* ---------- import and export ---------- */
async function importFiles(list) {
  const incoming = {}, skipped = [];
  const add = (path, bytes) => {
    path = path.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!path || path.endsWith('/') || /(^|\/)(__MACOSX|__pycache__|node_modules|\.git|\.DS_Store)(\/|$)/.test(path) || /(^|\/)\.\.?(\/|$)/.test(path)) return;
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (text.includes('\0')) throw 0;
      incoming[path] = text.replace(/\r\n?/g, '\n');
    } catch { skipped.push(path); }
  };
  for (const f of list) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (ext(f.name) === 'zip') {
      try { for (const [p, b] of Object.entries(unzipSync(bytes))) add(p, b); }
      catch { skipped.push(f.name); }
    } else add(f.webkitRelativePath || f.name, bytes);
  }
  // If everything sits in one folder, as in most zips, drop that folder so programs find their files.
  const names = Object.keys(incoming), top = names[0]?.split('/')[0] + '/';
  const strip = names.length && names.every(n => n.startsWith(top)) ? top.length : 0;
  const final = Object.fromEntries(names.map(n => [n.slice(strip), incoming[n]]));
  const clash = Object.keys(final).filter(p => has(p) && files[p] !== final[p]);
  const blocked = Object.keys(final).filter(p => !has(p) && badName(p));
  for (const p of blocked) { delete final[p]; skipped.push(p); }
  if (clash.length && !await ask({ title: `Replace ${clash.length === 1 ? clash[0] : clash.length + ' files'}?`, text: 'You already have ' + (clash.length === 1 ? 'a file with this name.' : 'files with these names: ' + clash.slice(0, 5).join(', ') + (clash.length > 5 ? '…' : '')), yes: 'Replace', danger: true })) return;
  for (const [p, t] of Object.entries(final)) setFile(p, t);
  const first = Object.keys(final).find(p => /(^|\/)main\.(py|java|js)$/i.test(p)) || Object.keys(final).find(p => /\.(py|java|js)$/.test(p)) || Object.keys(final)[0];
  if (first) show(first); else render();
  drawer(false);
  const n = Object.keys(final).length;
  note(`Imported ${n} file${n === 1 ? '' : 's'}.` + (skipped.length ? ` Skipped ${skipped.join(', ')}: only text files can be opened here.` : ''));
}
function exportZip() {
  const z = zipSync(Object.fromEntries(Object.entries(files).map(([p, t]) => [p, strToU8(t)])));
  const a = el('a', { href: URL.createObjectURL(new Blob([z], { type: 'application/zip' })), download: 'tinker-files.zip' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/* ---------- output ---------- */
let queue = [], size = 0, unacked = 0, painting = false;
const MAX = 200000;
function write(cls, text) { queue.push([cls, text]); if (!painting) { painting = true; setTimeout(paint, 16); } }
const note = text => write('note', text + '\n');
function paint() {
  painting = false;
  const log = $('log'), stick = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const merged = [];
  for (const [c, t] of queue) { const l = merged.at(-1); if (l && l[0] === c) l[1] += t; else merged.push([c, t]); }
  queue = [];
  for (let [c, t] of merged) {
    if (t.length > MAX) t = t.slice(-MAX);
    const span = el('span', { className: c }); fill(span, c, t); log.append(span); size += t.length;
  }
  while (size > MAX && log.childNodes.length > 1) { size -= log.firstChild.textContent.length; log.firstChild.remove(); }
  if (stick) log.scrollTop = log.scrollHeight;
  if (unacked && job) { Atomics.sub(job.shared.ctl, 2, unacked); Atomics.notify(job.shared.ctl, 2); }
  unacked = 0;
}
// Turn 'File "/project/main.py", line 3' and 'at main.js:3' into links to that line.
function fill(span, cls, text) {
  if (cls !== 'err') { span.textContent = text; return; }
  let last = 0;
  for (const m of text.matchAll(/File "\/project\/([^"\n]+)", line (\d+)|(?<=^ {4}at )([^(\n]+?):(\d+)|^([^\s:][^:\n]*\.java):(\d+)|(?<=\()([\w$]+\.java):(\d+)(?=\))/gm)) {
    const line = +(m[2] || m[4] || m[6] || m[8]);
    // Java's stack traces give only the file name, not its folder.
    const p = m[7] ? Object.keys(files).find(f => f === m[7] || f.endsWith('/' + m[7])) : m[1] || m[3] || m[5];
    if (!p || !has(p)) continue;
    span.append(text.slice(last, m.index), el('button', { textContent: m[1] ? `File "${p}", line ${line}` : `${m[7] || p}:${line}`, onclick: () => { show(p); editor.goTo(line); } }));
    last = m.index + m[0].length;
  }
  span.append(text.slice(last));
}
function clear() { queue = []; size = 0; $('log').replaceChildren(); }

/* ---------- running ---------- */
let job = null, running = false, clock = 0;
// Python and Java take a moment to load, so their workers are kept for the next run.
const RUNNERS = {
  py: { name: 'Python', file: 'py-worker.js', keep: true }, java: { name: 'Java', file: 'java-worker.js', keep: true }, js: { name: 'JavaScript', file: 'js-worker.js' },
};
const kept = {};
function workerFor(lang) {
  if (kept[lang]) return kept[lang];
  const r = RUNNERS[lang], w = { worker: new Worker(r.file, { type: r.keep ? 'module' : 'classic' }), ready: !r.keep, handler: null, broken: null };
  if (r.keep) kept[lang] = w;
  w.worker.onmessage = ({ data }) => {
    if (data.type === 'ready') w.ready = true;
    if (data.type === 'broken') w.broken = data.text;
    w.handler?.(data);
  };
  w.worker.onerror = e => { e.preventDefault(); w.broken = e.message || 'It could not be loaded.'; w.handler?.({ type: 'broken', text: w.broken }); };
  return w;
}
function sharedMemory() {
  if (!self.crossOriginIsolated) return null;
  return { ctl: new Int32Array(new SharedArrayBuffer(12)), data: new Uint8Array(new SharedArrayBuffer(DATA_BYTES)) };
}
function run() {
  if (running) return;
  const lang = active && ext(active);
  if (!active || !RUNNERS[lang]) { note(active ? `Only .py, .java and .js files can run. ${active} is not one of them.` : 'Open a .py, .java or .js file first.'); return; }
  document.activeElement?.blur?.();
  flush(); clear();
  const shared = sharedMemory();
  const w = workerFor(lang), name = RUNNERS[lang].name;
  const mine = job = { w, lang, shared, sent: { ...files }, start: performance.now() };
  running = true; button();
  $('status').textContent = !w.ready ? `Starting ${name}…` : 'Running…';
  w.handler = m => {
    if (job !== mine) return;
    if (m.type === 'out') { if (shared) unacked++; write(m.stream, m.text); }
    else if (m.type === 'status') $('status').textContent = m.text;
    else if (m.type === 'running') {
      mine.start = performance.now(); $('status').textContent = 'Running…';
      clock = setInterval(() => { if (!mine.asking) $('status').textContent = `Running… ${Math.floor((performance.now() - mine.start) / 1000)}s`; }, 1000);
    }
    else if (m.type === 'ask') waitForInput(mine);
    else if (m.type === 'broken') { write('err', `${name} could not start. ${m.text}\n`); w.worker.terminate(); delete kept[lang]; end('Failed'); }
    else if (m.type === 'done') { bringBack(m, mine.sent); const s = ((performance.now() - mine.start) / 1000).toFixed(2); end(m.code ? `Ended with an error after ${s}s` : `Finished in ${s}s`); }
  };
  if (w.broken) return w.handler({ type: 'broken', text: w.broken });
  w.worker.postMessage({ files: mine.sent, path: active, args: splitArgs($('args').value), shared });
}
// Files the program wrote come back into the editor.
function bringBack({ changed, missing }, sent) {
  const done = [];
  for (const [p, t] of Object.entries(changed)) {
    if (has(p) && files[p] !== sent[p]) { note(`${p} was not updated, because you edited it while the program was running.`); continue; }
    if (!has(p) && Object.hasOwn(sent, p)) continue;   // deleted or renamed during the run
    setFile(p, t); done.push(p);
  }
  if (done.length) { render(); note(`Your program saved ${done.join(', ')}.`); }
  const gone = missing.filter(has);
  if (gone.length) note(`Your program deleted ${gone.join(', ')}. The editor kept ${gone.length === 1 ? 'its copy' : 'its copies'}.`);
}
function end(text) {
  clearInterval(clock);
  if (job && !RUNNERS[job.lang].keep) { const w = job.w.worker; setTimeout(() => w.terminate(), 0); }
  paint(); job = null; running = false;
  $('stdin').hidden = true; document.body.classList.remove('asking');
  $('status').textContent = text; button();
}
function stop() {
  if (!job) return;
  const { lang } = job;
  job.w.worker.terminate();
  if (kept[lang]) { delete kept[lang]; setTimeout(() => workerFor(lang), 0); }
  end('Stopped');
}
function button() {
  const b = $('run');
  b.classList.toggle('stop', running);
  b.title = running ? 'Stop the program' : 'Run (Cmd+Enter)';
  b.querySelector('span').textContent = running ? 'Stop' : 'Run';
  b.querySelector('path').setAttribute('d', running ? 'M5 5h10v10H5z' : 'M6 4l10 6-10 6z');
}
function waitForInput(j) {
  j.asking = true; $('status').textContent = 'Waiting for input';
  document.body.classList.add('asking');
  $('stdin').hidden = false; $('stdin-text').value = ''; $('stdin-text').focus();
  $('log').scrollTop = $('log').scrollHeight;
}
function answer(text) {        // null means end of input
  if (!job?.asking) return;
  const bytes = strToU8(text ?? '').slice(0, DATA_BYTES), { ctl, data } = job.shared;
  write('in', (text ?? '(end of input)') + '\n');
  job.asking = false; $('stdin').hidden = true; $('status').textContent = 'Running…';
  document.body.classList.remove('asking');
  data.set(bytes); ctl[1] = text === null ? -1 : bytes.length;
  Atomics.store(ctl, 0, 1); Atomics.notify(ctl, 0);
}
$('stdin').onsubmit = e => { e.preventDefault(); answer($('stdin-text').value); };
$('stdin-text').onkeydown = e => { if (e.ctrlKey && e.key === 'd') { e.preventDefault(); answer(null); } };

/* ---------- controls ---------- */
$('run').onclick = () => running ? stop() : run();
$('clear').onclick = clear;
$('new').onclick = create;
for (const b of document.querySelectorAll('[data-start]')) b.onclick = () => start(b.dataset.start);
$('fresh').onclick = () => openProject(null);
$('past-open').onclick = past;
$('past-close').onclick = () => $('past').close();
$('import').onclick = () => $('picker').click();
$('picker').onchange = e => { const l = [...e.target.files]; e.target.value = ''; importFiles(l); };
$('export').onclick = exportZip;
$('menu').onclick = () => drawer(true);
$('scrim').onclick = () => drawer(false);
addEventListener('keydown', e => {
  if (e.key === 'Escape') drawer(false);
  if ((e.metaKey || e.ctrlKey) && !e.defaultPrevented && !document.querySelector('dialog[open]')) {
    if (e.key === 's') { e.preventDefault(); flush(); }
    if (e.key === 'Enter') { e.preventDefault(); run(); }
  }
});
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }, true);
addEventListener('drop', e => { if (e.dataTransfer.files.length) { e.preventDefault(); e.stopPropagation(); importFiles([...e.dataTransfer.files]); } }, true);
$('args').oninput = e => { project.args = e.target.value; metaDirty = true; later(); };
$('args').onkeydown = e => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) run(); };

const systemDark = matchMedia('(prefers-color-scheme: dark)');
function theme() {
  const t = prefs.get('theme', 'auto');
  root.dataset.theme = t === 'auto' ? (systemDark.matches ? 'dark' : 'light') : t;
  $('theme').textContent = 'Theme: ' + t;
  document.querySelector('meta[name=theme-color]').content = root.dataset.theme === 'dark' ? '#0b1717' : '#e6edea';
}
systemDark.onchange = theme;
$('theme').onclick = () => { const o = ['auto', 'light', 'dark']; prefs.set('theme', o[(o.indexOf(prefs.get('theme', 'auto')) + 1) % 3]); theme(); };
const phone = matchMedia('(max-width: 760px)');
// iPhone Safari zooms the page when text under 16px gets focus.
function textSize(by = 0) {
  const s = Math.min(26, Math.max(phone.matches ? 16 : 11, prefs.get('size', phone.matches ? 16 : 14) + by));
  if (by) prefs.set('size', s);
  root.style.setProperty('--size', s + 'px'); root.style.setProperty('--field', phone.matches ? '16px' : '13px');
  editor.view.requestMeasure();
}
$('smaller').onclick = () => textSize(-1); $('bigger').onclick = () => textSize(1);
const argsHint = () => { $('args').placeholder = phone.matches ? 'Args' : 'Arguments'; };
phone.onchange = () => { textSize(); argsHint(); };
argsHint();

const split = pct => { pct = Math.min(80, Math.max(12, pct)); root.style.setProperty('--out', pct + '%'); prefs.set('out', pct); };
if (prefs.get('out')) split(prefs.get('out'));
$('split').onpointerdown = e => {
  $('split').setPointerCapture(e.pointerId);
  $('split').onpointermove = m => { const r = $('main').getBoundingClientRect(); split((r.bottom - m.clientY) / r.height * 100); };
  $('split').onpointerup = $('split').onpointercancel = () => { $('split').onpointermove = null; };
};
$('split').onkeydown = e => { const d = { ArrowUp: 4, ArrowDown: -4 }[e.key]; if (d) { e.preventDefault(); split(prefs.get('out', 34) + d); } };

$('keys').append(...editor.symbols.map(([label, text, fn]) => {
  const b = el('button', { textContent: text, onclick: fn, onpointerdown: e => e.preventDefault() }); b.setAttribute('aria-label', label); return b;
}));
// Keep the app above the iPhone keyboard, and swap the output for the symbol row while typing.
const vv = window.visualViewport;
function fit() {
  if (vv && phone.matches) { root.style.setProperty('--vh', vv.height + 'px'); scrollTo(0, 0); } else root.style.removeProperty('--vh');
}
vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit);
const typing = () => document.body.classList.toggle('kb', $('editor').contains(document.activeElement) || document.body.classList.contains('asking') && document.activeElement === $('stdin-text'));
addEventListener('focusin', typing); addEventListener('focusout', () => setTimeout(typing, 0));

/* ---------- start ---------- */
(async () => {
  theme(); textSize(); fit();
  // Every launch starts clean; the last project moves to Past projects. A reload is not a launch.
  // iPhones quietly close apps in the background, so coming back within 15 minutes carries on.
  const reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload';
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  const last = prefs.get('last');
  const resume = reloaded ? sessionStorage.getItem('project') : iphone && last && Date.now() - last.at < 15 * 60e3 ? last.id : null;
  try { await listProjects(); navigator.storage?.persist?.(); }
  catch { $('saved').textContent = "This browser won't save files. Export a zip to keep your work."; $('saved').className = 'bad'; }
  await openProject(resume);

  if ('serviceWorker' in navigator) {
    // The first visit needs one reload before programs can pause for input().
    const again = () => { if (!self.crossOriginIsolated && !sessionStorage.getItem('reloaded')) { sessionStorage.setItem('reloaded', 1); flush().then(() => location.reload()); return true; } };
    navigator.serviceWorker.addEventListener('controllerchange', again);
    await navigator.serviceWorker.register('sw.js').catch(() => {});
    if (navigator.serviceWorker.controller && again()) return;
  }
  if (self.crossOriginIsolated) workerFor('py');
})();
