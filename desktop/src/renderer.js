import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { openSearchPanel } from '@codemirror/search';
import { unifiedMergeView } from '@codemirror/merge';
import { createEditor, ext } from '../../src/editor.js';
import { undo, redo } from '@codemirror/commands';
import { indents } from './indents.js';
import { TOOLS, icon } from './icons.js';
import { mark, needsEnding } from '../../src/marks.js';
import { breakpoints, linesOf, setStopped, toggleBreakpoint } from './breakpoints.js';
import { canRun, command, debugCommand } from './runners.js';
import features from './features/index.js';

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const { aria, ...p } = props, e = Object.assign(document.createElement(tag), p); for (const k in aria) e.setAttribute(k === 'role' ? k : 'aria-' + k, aria[k]); e.append(...kids); return e; };
const send = (...a) => window.tinker.send(...a);
async function call(name, ...args) { const r = await window.tinker.call(name, ...args); if (r.error) throw new Error(r.error); return r.value; }
let msgTimer = 0;
function say(text, bad) { $('msg').textContent = text; $('msg').className = bad ? 'bad' : ''; clearTimeout(msgTimer); msgTimer = setTimeout(() => { $('msg').textContent = ''; }, bad ? 12000 : 4000); }
const attempt = fn => async (...a) => { try { return await fn(...a); } catch (e) { say(e.message.split('\n')[0], true); } };
const pref = (k, v) => { if (v === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } } localStorage.setItem(k, JSON.stringify(v)); };
const base = p => p.split('/').pop(), dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';

/* ---------- questions ---------- */
function ask({ title, text = '', fields, yes, check = () => '' }) {
  const d = $('ask');
  $('ask-title').textContent = title; $('ask-text').textContent = text; $('ask-text').hidden = !text; $('ask-yes').textContent = yes; $('ask-error').textContent = '';
  const inputs = fields.map(f => el('input', { type: 'text', value: f.value || '', placeholder: f.hint || '', spellcheck: false, aria: { label: f.label } }));
  $('ask-fields').replaceChildren(...inputs.map((x, i) => el('label', {}, fields[i].label, x)));
  d.returnValue = ''; d.showModal(); inputs[0].focus();
  const v = inputs[0].value, dot = v.lastIndexOf('.'), from = v.lastIndexOf('/') + 1; inputs[0].setSelectionRange(from, dot > from ? dot : v.length);
  return new Promise(ok => {
    d.querySelector('form').onsubmit = e => { const problem = inputs.some(i => !i.value.trim()) ? 'Fill this in first.' : check(inputs[0].value.trim()); if (problem) { e.preventDefault(); $('ask-error').textContent = problem; inputs[0].focus(); } };
    $('ask-no').onclick = () => d.close('');
    d.onclose = () => ok(d.returnValue === 'yes' ? inputs.map(i => i.value.trim()) : null);
  });
}

/* ---------- open files ---------- */
// key -> { path, saved, mtime, state, diff }
const docs = new Map();
let tabs = [], active = null, folder = null, status = null;
const cur = () => docs.get(active);
const stateOf = k => k === active ? editor.view.state : docs.get(k).state;
const textOf = k => stateOf(k).doc.toString();
const parts = [], emit = (event, ...a) => { for (const f of parts) try { f.on?.[event]?.(...a); } catch (e) { console.error(e); } };
const isDirty = k => { const d = docs.get(k); return d.saver ? d.saver.dirty() : !d.diff && d.dirty; };

// Two halves, the second only there while two files are side by side. `editor` always means the one being worked in, which shows the
// active tab. The other shows `beside`, whose doc.state then stands for what that half shows, so features needn't know about it.
let at = 0, beside = null;
const halves = ['editor', 'editor2'].map(id => ({ box: $(id).parentElement, ed: createEditor($(id), {
  onChange: text => { const d = cur(); if (!d || d.diff) return; const was = d.dirty; d.dirty = text !== d.saved; if (was !== d.dirty) drawTabs(); },
  onRun: () => commands.run(), onSave: () => commands.save(),
  // Editors inside a pane, such as a notebook's cells, aren't files: no breakpoints, and nothing that looks at the open file.
  extra: path => path.startsWith('pane:') ? [indents] : [breakpoints, indents, ...parts.map(f => f.extensions?.(path) || []), EditorView.updateListener.of(u => { if (u.selectionSet || u.docChanged) place(); })],
}) }));
const editor = { get view() { return halves[at].ed.view; }, state: halves[0].ed.state, goTo: line => halves[at].ed.goTo(line) };
function put(view, state) { const { scrollTop, scrollLeft } = view.scrollDOM; view.setState(state); view.scrollDOM.scrollTop = scrollTop; view.scrollDOM.scrollLeft = scrollLeft; }
const loose = k => { const d = docs.get(k); if (d) Object.defineProperty(d, 'state', { value: d.state, writable: true, configurable: true, enumerable: true }); };
function pin(k, view) { Object.defineProperty(docs.get(k), 'state', { get: () => view.state, set: s => put(view, s), configurable: true, enumerable: true }); }
// Work moves to the other half: the two tabs trade places, and nothing on the page does.
function cross() {
  if (!beside) return;
  const was = active, view = editor.view; if (!cur().pane) docs.get(was).state = view.state;
  at = 1 - at; loose(beside); active = beside; beside = was; pin(was, view);
  drawHalves(); drawTabs(); drawTree(); place(); emit('show', active);
}
halves.forEach((h, i) => { for (const e of ['focusin', 'pointerdown']) h.box.addEventListener(e, e => { if (i !== at && !e.target.closest('.half-name .x')) cross(); }, true); });
halves[1].box.remove();
function drawHalves() {
  halves.forEach((h, i) => {
    const k = i === at ? active : beside, name = h.box.querySelector('.half-name'); if (i) { if (!beside) h.box.remove(); else if (!h.box.isConnected) $('halves').append(h.box); } h.box.hidden = false; h.box.classList.toggle('here', !!beside && i === at);
    name.hidden = !beside; if (beside && k) name.replaceChildren(el('b', { textContent: docs.get(k).label || docs.get(k).path }), el('button', { className: 'x', textContent: '×', title: 'Show only the other file', onclick: () => { if (i === at) cross(); alone(); editor.view.focus(); }, aria: { label: 'Close this half' } }));
  });
}
// Back to one file. It always ends up in the first half.
function alone() {
  if (!beside) return;
  const other = halves[1 - at].ed.view; loose(beside); beside = null; other.setState(editor.state('', ''));
  if (at) { const was = editor.view, scroll = was.scrollSnapshot(); at = 0; editor.view.setState(was.state); editor.view.dispatch({ effects: scroll }); was.setState(editor.state('', '')); }
  drawHalves(); drawTabs(); emit('beside');
}
const seenTabs = [];          // most recent last
function putBeside(key) {
  if (key === active || docs.get(key)?.pane || !active || cur().pane) return;
  if (beside) loose(beside);
  const view = halves[1 - at].ed.view; view.setState(docs.get(key).state); beside = key; pin(key, view); drawHalves(); drawTabs(); emit('beside');
}
const openBeside = attempt(async path => {
  if (!active || cur().pane || path === active) return open(path);
  if (!docs.has(path) && opener(path)) return say('Only text files can go side by side.', true);
  await load(path); if (!tabs.includes(path)) tabs.push(path); putBeside(path);
});
function toggleBeside() {
  if (beside) { alone(); return editor.view.focus(); }
  const other = [...seenTabs].reverse().find(k => k !== active && docs.has(k) && !docs.get(k).pane);
  if (!active || cur().pane || !other) return say('Open two files first. Or hold Option and click a file in the list to open it beside this one.');
  putBeside(other); editor.view.focus();
}
function place() { const s = editor.view.state, h = s.selection.main.head, l = s.doc.lineAt(h); const sel = s.selection.ranges.reduce((n, r) => n + r.to - r.from, 0);
  $('where').textContent = !active || cur().pane ? '' : retro() ? `Ln : ${l.number}   Col : ${h - l.from + 1}   Sel : ${sel}` : `Line ${l.number}, column ${h - l.from + 1}`;
  $('length').textContent = active && !cur().pane ? `length : ${s.doc.length}   lines : ${s.doc.lines}` : ''; }

function show(key) {
  if (key && key === beside) { if (active && !cur().pane) { cross(); return editor.view.focus(); } alone(); }
  if (key) { const i = seenTabs.indexOf(key); if (i >= 0) seenTabs.splice(i, 1); seenTabs.push(key); }
  if (active && docs.has(active) && !cur().pane) docs.get(active).state = editor.view.state;
  active = key; const pane = key && docs.get(key).pane;
  if (key && !pane) editor.view.setState(docs.get(key).state);
  $('halves').hidden = !key || !!pane; drawHalves(); $('none').hidden = !!key; $('pane').hidden = !pane; $('pane').replaceChildren(...(pane ? [pane] : []));
  drawTabs(); drawTree(); place(); emit('show', key);
}
const opener = (path, line) => parts.map(f => f.opens?.(path, line)).find(Boolean);
const open = attempt(async (path, line) => {      // line 0 = as text, at the top
  const own = !docs.has(path) && opener(path, line); if (own) return await own();
  await load(path);
  if (!tabs.includes(path)) tabs.push(path);
  show(path);
  if (line) editor.goTo(line); else editor.view.focus();
});
async function load(path) {
  if (docs.has(path)) return;
  const { text, mtime } = await call('read', path);
  if (!docs.has(path)) docs.set(path, { path, saved: text.replace(/\r\n?/g, '\n'), crlf: text.includes('\r\n'), mtime, dirty: false, state: editor.state(path, text) });
}
const openDiff = attempt(async (path, staged) => {
  const { before, after } = await call('gitOriginal', path, staged);
  showDiff(`diff:${staged ? 'staged' : 'changed'}:${path}`, path, before, after);
});
function showDiff(key, path, before, after, label) {
  if (key === beside) alone();
  docs.set(key, { path, label, diff: true, state: editor.state(path, after, [unifiedMergeView({ original: before, mergeControls: false, collapseUnchanged: { margin: 3, minSize: 6 } }), EditorState.readOnly.of(true)]) });
  if (!tabs.includes(key)) tabs.push(key);
  if (active === key) active = null;
  show(key);
}
// A tab that shows something other than text. `key` must not look like a path: use "data:people.csv", for example.
// A key that starts with "file:" stands for that file, so its tab comes back when the folder is opened again.
// `saver` is for panes that can be edited: { dirty(), save(), run() }.
function openPane(key, path, label, node, onclose, saver) {
  docs.set(key, { path, label, diff: true, pane: node, onclose, saver });
  if (!tabs.includes(key)) tabs.push(key);
  show(key);
}
async function save(key = active) {
  const d = docs.get(key);
  if (d?.saver) return d.saver.save();
  if (!d || d.diff) return true;
  const text = textOf(key);
  if (!d.dirty && d.mtime) return true;
  const out = d.crlf ? text.replace(/\n/g, '\r\n') : text;
  try {
    let r = await call('write', d.path, out, d.mtime);
    if (r.conflict) {
      if (!await call('confirm', `Replace ${base(d.path)}?`, 'Another app changed this file after you opened it. Replacing it will lose those changes.', 'Replace', true)) return false;
      r = await call('write', d.path, out, 0);
    }
    d.saved = text; d.mtime = r.mtime; d.dirty = textOf(key) !== text; drawTabs(); emit('saved', d.path); return true;
  } catch (e) { say(`Couldn't save ${base(d.path)}. ${e.message}`, true); return false; }
}
async function saveAll() { for (const k of tabs) if (isDirty(k) && !await save(k)) return false; return true; }
async function closeTab(key = active) {
  if (!key) return true;
  if (isDirty(key)) { const c = await call('unsavedChoice', base(docs.get(key).path)); if (c === 1 || c === 0 && !await save(key)) return false; }
  drop(key); return true;
}
function drop(key) {
  const i = tabs.indexOf(key); if (i < 0) return;
  if (key === beside) alone(); else if (key === active && beside && !cur().pane) { cross(); alone(); }
  tabs.splice(i, 1); docs.get(key).onclose?.(); docs.delete(key); emit('closed', key);
  if (key === active) { active = null; show(tabs[Math.min(i, tabs.length - 1)] || null); } else drawTabs();
}
async function closeAll() { for (const k of [...tabs]) if (!await closeTab(k)) return false; return true; }

function drawTabs() {
  $('tabs').replaceChildren(...tabs.map(k => {
    const d = docs.get(k), twin = tabs.some(o => o !== k && !docs.get(o).diff && !d.diff && base(docs.get(o).path) === base(d.path));
    return el('div', { className: 'tab' + (k === active ? ' on' : k === beside ? ' beside' : '') + (isDirty(k) ? ' dirty' : '') },
      el('button', { className: 'name', title: d.path, textContent: d.label || (twin ? d.path : base(d.path)) + (d.diff && !d.saver ? ' (changes)' : ''), onclick: e => e.altKey && k !== beside ? openTabBeside(k) : show(k), aria: { role: 'tab', selected: k === active } }),
      el('button', { className: 'x', textContent: '×', onclick: () => closeTab(k), aria: { label: 'Close ' + base(d.path) } }));
  }));
  $('tabs').querySelector('.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  const e = active ? ext(cur().path) : '';
  $('run').disabled = !cur()?.saver && (!toRun() || !(canRun(ext(toRun().path)) || parts.some(f => f.canRun?.(toRun().path))) || !!toRun().diff); $('run').style.opacity = $('run').disabled ? .45 : 1;
  $('debug').hidden = !(e === 'py' || debuggers[e]) || !!cur()?.diff; $('debug').title = 'Debug this file (F5)';
  $('lang').textContent = { py: 'Python', java: 'Java', js: 'JavaScript', ts: 'TypeScript', html: 'HTML', css: 'CSS', md: 'Markdown', json: 'JSON', xml: 'XML', sql: 'SQL', c: 'C', cpp: 'C++', sh: 'Shell', ipynb: 'Notebook' }[e] || e.toUpperCase();
  for (const [id, off] of [['save', !active || !isDirty(active)], ['saveAll', !tabs.some(isDirty)], ['closeTab', !active], ['find', !active], ['undo', !active || !!cur().diff], ['redo', !active || !!cur().diff], ['cut', !active || !!cur().diff], ['paste', !active || !!cur().diff], ['copy', !active]]) { const b = $('tools').querySelector(`[data-tool=${id}]`); if (b) b.disabled = off; }
  $('eol').textContent = active && !cur().diff ? (cur().crlf ? 'Dos\\Windows' : 'Unix') : ''; $('enc').textContent = active && !cur().pane ? 'UTF-8' : '';
  $('title-text').textContent = !folder ? 'Tinker' : retro() ? `${folder}${active ? '/' + cur().path : ''} - Tinker` : base(folder);
  send('unsaved', tabs.some(isDirty));
  if (folder) { const file = k => docs.get(k)?.diff && !k.startsWith('file:') ? null : docs.get(k)?.path; pref('tabs:' + folder, { tabs: tabs.map(file).filter(Boolean), active: active && file(active) }); }
}
const openTabBeside = k => putBeside(k);
// Pick up edits made by other apps, Git or your own programs.
const refreshOpen = async () => {
  for (const k of [...tabs]) {
    const d = docs.get(k); if (!d || d.diff || d.dirty) continue;
    const r = await call('read', d.path).catch(() => null);
    if (!r || d.dirty || r.mtime === d.mtime || !docs.has(k)) continue;
    d.mtime = r.mtime; const text = r.text.replace(/\r\n?/g, '\n');
    if (text === d.saved) continue;
    d.saved = text;
    const tr = stateOf(k).update({ changes: { from: 0, to: stateOf(k).doc.length, insert: text }, selection: { anchor: Math.min(stateOf(k).selection.main.head, text.length) } });
    if (k === active) editor.view.dispatch(tr); else d.state = tr.state;
    d.dirty = false;
  }
  drawTabs();
};

/* ---------- file list ---------- */
let expanded = new Set(), listing = new Map(), drawing = 0;
async function loadTree() {
  const mine = ++drawing, next = new Map();
  await Promise.all(['', ...expanded].map(async d => { try { next.set(d, await call('list', d)); } catch { expanded.delete(d); } }));
  if (mine === drawing) { listing = next; drawTree(); }
}
function drawTree() {
  const marks = new Map([...(status?.staged || []), ...(status?.changed || [])].map(c => [c.path, c.kind]));
  const out = [], sel = cur()?.path, focus = document.activeElement?.closest?.('#files')?.contains(document.activeElement) && document.activeElement.dataset.path;
  const add = (d, depth) => {
    for (const { name, dir } of listing.get(d) || []) {
      const p = d ? d + '/' + name : name, openDir = expanded.has(p), kind = marks.get(p);
      const b = el('button', { className: 'open' + (kind ? ' g-' + kind : ''), title: p, onclick: e => { if (!dir) return e.altKey ? openBeside(p) : open(p); openDir ? expanded.delete(p) : expanded.add(p); loadTree(); }, aria: dir ? { role: 'treeitem', expanded: openDir } : { role: 'treeitem' } },
        el('span', { className: 'tw', textContent: dir ? (openDir ? '▾' : '▸') : '' }), ...(dir ? [] : [mark(name)]), name);
      b.style.paddingLeft = 6 + depth * 13 + 'px'; b.dataset.path = p;
      const act = (t, f) => el('button', { className: 'act', textContent: t, onclick: attempt(f), aria: { label: `${t} ${p}` } });
      out.push(el('li', { className: 'node' + (p === sel ? ' on' : '') }, b, ...(dir ? [act('Add', () => newFile(p + '/'))] : []), act('Rename', () => rename(p)), act('Delete', () => remove(p, dir))));
      if (dir && openDir) add(p, depth + 1);
    }
  };
  add('', 0);
  const top = $('files').scrollTop; $('files').replaceChildren(...out); $('files').scrollTop = top;
  if (focus) [...$('files').querySelectorAll('.open')].find(b => b.dataset.path === focus)?.focus();
}
const newFile = attempt(async (at = active && !cur().diff && dirOf(cur().path) ? dirOf(cur().path) + '/' : '') => {
  const r = await ask({ title: 'New file', text: 'End the name with its language, such as .py or .java. Use a / to put it in a folder.', fields: [{ label: 'Name', value: at }], yes: 'Create', check: needsEnding });
  if (!r) return;
  await call('create', r[0], false);
  const cls = r[0].match(/(?:^|\/)([A-Za-z_$][\w$]*)\.java$/)?.[1];
  if (cls) await call('write', r[0], `public class ${cls} {\n    ${cls === 'Main' ? 'public static void main(String[] args) {\n        \n    }' : ''}\n}\n`, 0);
  for (let d = dirOf(r[0]); d; d = dirOf(d)) expanded.add(d);
  await loadTree(); await open(r[0], cls ? (cls === 'Main' ? 3 : 2) : undefined);
});
async function rename(p) {
  const r = await ask({ title: 'Rename', fields: [{ label: 'New name', value: p }], yes: 'Rename' });
  if (!r || r[0] === p) return;
  await move(p, r[0]);
}
async function move(p, to) {
  await call('rename', p, to);
  const moved = k => k === p ? to : k.startsWith(p + '/') ? to + k.slice(p.length) : k;
  if (active) docs.get(active).state = editor.view.state;
  for (const k of [...tabs]) { const n = moved(k); if (n !== k) { const d = docs.get(k), text = d.state.doc.toString(); docs.delete(k); d.path = n; d.state = editor.state(n, text); docs.set(n, d); } }
  tabs = tabs.map(moved); if (beside) { beside = moved(beside); pin(beside, halves[1 - at].ed.view); } expanded = new Set([...expanded].map(moved));
  const a = active && moved(active); active = null; show(a); loadTree(); emit('renamed', moved);
}
async function remove(p, dir) {
  if (!await call('confirm', `Move ${base(p)} to the Bin?`, dir ? 'Everything in this folder goes with it.' : '', 'Move to Bin', true)) return;
  await call('trash', p);
  for (const k of [...tabs]) if (docs.get(k)?.path === p || docs.get(k)?.path.startsWith(p + '/')) drop(k);
  loadTree();
}

/* ---------- search ---------- */
let searchTimer = 0, searchRun = 0;
const search = attempt(async () => {
  const mine = ++searchRun, q = $('q').value;
  const { hits, more } = await call('search', q, { cased: $('q-case').checked, regex: $('q-regex').checked });
  if (mine !== searchRun) return;
  const files = new Set(hits.map(h => h.file));
  $('q-count').textContent = !q ? '' : hits.length ? `${more ? 'First ' : ''}${hits.length} ${hits.length === 1 ? 'line' : 'lines'} in ${files.size} ${files.size === 1 ? 'file' : 'files'}` : 'Nothing found.';
  let last = ''; const out = [];
  for (const h of hits) {
    if (h.file !== last) out.push(el('li', { className: 'f', textContent: last = h.file }));
    out.push(el('li', {}, el('button', { title: `Line ${h.line}`, onclick: () => open(h.file, h.line) }, h.before, el('mark', { textContent: h.match }), h.after)));
  }
  $('hits').replaceChildren(...out);
});
for (const id of ['q', 'q-case', 'q-regex']) $(id).addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(search, 200); });

/* ---------- git ---------- */
let busyGit = false, draft = '', gitAsked = 0, gitShown = 0;
const refreshGit = async () => {
  if (!folder) return;
  const mine = ++gitAsked, here = folder;
  const next = await call('gitStatus').catch(e => ({ repo: false, error: e.message }));
  if (next.repo) Object.assign(next, await call('gitExtra').catch(() => ({})));
  if (folder !== here || mine < gitShown) return;      // about another folder by now, or older than what is shown
  gitShown = mine; status = next;
  const n = status.repo ? new Set([...status.staged, ...status.changed].map(c => c.path)).size : 0;
  $('git-count').hidden = !n; $('git-count').textContent = n;
  $('branch').hidden = !status.repo; $('branch').textContent = status.repo ? `${status.branch}${status.ahead ? ` ↑${status.ahead}` : ''}${status.behind ? ` ↓${status.behind}` : ''}` : '';
  drawGit(); drawTree();
};
async function doGit(what, fn) {
  if (busyGit) return;
  busyGit = true; say(what + '…'); drawGit();
  try { const r = await fn(); say(r?.say || what + ': done'); } catch (e) { gitProblem(e.message); } finally { busyGit = false; }
  await refreshGit(); refreshOpen(); loadTree();
}
function gitProblem(m) {
  say(parts.map(f => f.gitSays?.(m)).find(Boolean) || m.split('\n').find(l => /error|fatal/i.test(l)) || m.split('\n')[0], true);
}
function drawGit() {
  const g = $('git'); if (g.contains(document.activeElement) && document.activeElement.id === 'commit-msg' && status?.repo && g.dataset.busy === String(busyGit)) draft = $('commit-msg').value;
  const typing = document.activeElement?.id === 'commit-msg' && document.activeElement.selectionStart;
  g.dataset.busy = busyGit;
  if (!status?.repo) {
    g.replaceChildren(el('p', { textContent: status?.missing ? 'Git isn’t installed yet. Type "git" in the terminal and your Mac will offer to install it.' : 'Git keeps a history of your project, so you can see and undo changes.' }),
      ...(status?.missing ? [] : [el('button', { className: 'primary', textContent: 'Start using Git here', onclick: () => doGit('Set up Git', () => call('gitInit')) })]));
    return emit('git', g, status);
  }
  const { staged, changed } = status;
  const btn = (t, f, p) => el('button', { className: p ? 'primary' : 'small', textContent: t, disabled: busyGit, onclick: f });
  const own = parts.map(f => f.gitView?.(status, btn)).find(Boolean); if (own) { g.replaceChildren(...own); return emit('git', g, status); }
  const list = (items, isStaged) => el('ul', {}, ...items.map(c => el('li', { className: 'node' },
    el('button', { className: 'open g-' + c.kind, title: `${c.path} (${c.kind})`, textContent: base(c.path), onclick: () => openDiff(c.path, isStaged) }),
    ...(isStaged ? [] : [el('button', { className: 'act', textContent: 'Undo', onclick: attempt(async () => { if (await call('confirm', `Undo your changes to ${base(c.path)}?`, c.kind === 'new' ? 'This is a new file, so it moves to the Bin.' : 'This can’t be reversed.', 'Undo changes', true)) await doGit('Undo changes', () => call('gitDiscard', c.path, c.kind === 'new')); }) })]),
    el('button', { className: 'act', textContent: isStaged ? 'Unstage' : 'Stage', onclick: () => doGit(isStaged ? 'Unstage' : 'Stage', () => call(isStaged ? 'gitUnstage' : 'gitStage', [c.path])) }))));
  const msg = el('textarea', { id: 'commit-msg', value: draft, placeholder: 'What did you change?', oninput: e => { draft = e.target.value; }, aria: { label: 'Commit message' } });
  g.replaceChildren(msg, el('div', { className: 'row' },
    btn(staged.length ? `Commit ${staged.length} staged` : 'Commit all', commit, true),
    ...(status.remote ? [btn(status.behind ? `Pull ${status.behind}` : 'Pull', () => go('pull')), btn(status.ahead ? `Push ${status.ahead}` : 'Push', () => go('push'))] : [])),
    ...(staged.length ? [el('h3', { textContent: 'Staged' }), list(staged, true)] : []),
    ...(changed.length ? [el('h3', {}, 'Changes', btn('Stage all', () => doGit('Stage all', () => call('gitStage', changed.map(c => c.path))))), list(changed, false)] : []),
    ...(!staged.length && !changed.length ? [el('p', { textContent: 'No changes since your last commit.' })] : []));
  emit('git', g, status);
  if (typing !== false && typing !== undefined) { msg.focus(); msg.setSelectionRange(typing, typing); }
}
// Does something that makes a commit, asking first who is making it if Git doesn't know.
async function named(fn) {
  try { return await fn(); } catch (e) {
    if (e.message !== 'NEEDS_NAME') throw e;
    const who = await call('githubIdentity').catch(() => null);
    const r = await ask({ title: 'Who is committing?', text: 'Git puts this on every commit, so it is public if you push to a public repo.' + (who ? ' This is your GitHub name, and an address from GitHub that keeps your own email private.' : ''), fields: [{ label: 'Name', value: who?.name }, { label: 'Email', value: who?.email }], yes: 'Save' });
    if (!r) throw new Error('Commit cancelled.');
    await call('gitIdentity', ...r); return fn();
  }
}
async function commit() {
  const text = draft.trim();
  if (!text) { $('commit-msg').focus(); return say('Write a short message first.', true); }
  if (!status.staged.length && !status.changed.length) return say('There is nothing to commit.', true);
  if (!await saveAll()) return;
  await doGit('Commit', async () => {
    if (!status.staged.length) await call('gitStage', status.changed.map(c => c.path));
    await named(() => call('gitCommit', text));
    draft = '';
    if ($('commit-msg')) $('commit-msg').value = '';
  });
}
const branches = attempt(async () => {
  const list = await call('gitBranches');
  pick('Switch to a branch, or type a new name', list.map(b => ({ label: b, note: b === status.branch ? 'current' : '', run: () => doGit(`Switch to ${b}`, () => call('gitSwitch', b, false)) })),
    t => !list.includes(t) && { label: `Create branch "${t}"`, run: () => doGit(`Create ${t}`, () => call('gitSwitch', t, true)) });
});

/* ---------- terminals ---------- */
const terms = new Map(); let term = null, debugging = null;
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const retro = () => document.documentElement.dataset.theme === 'retro';
const dark = () => document.documentElement.dataset.theme === 'dark';
const CMD = { background: '#000000', foreground: '#c8c8c8', cursor: '#c8c8c8', selectionBackground: '#3a5fae', black: '#0c0c0c', red: '#ff6b5e', green: '#3fd04f', yellow: '#e6d44a', blue: '#6f9bff', magenta: '#e57bea', cyan: '#4fd6e0', white: '#c8c8c8',
  brightBlack: '#8a8a8a', brightRed: '#ff8a80', brightGreen: '#6cf07a', brightYellow: '#fff27a', brightBlue: '#9dbbff', brightMagenta: '#ffa3ff', brightCyan: '#8af4ff', brightWhite: '#ffffff' };
const colours = () => retro() ? CMD : ({ background: css('--sunk'), foreground: css('--ink'), cursor: css('--go'), selectionBackground: css('--sel'),
  red: css('--err'), green: css('--str'), yellow: css('--ty'), blue: css('--link'), magenta: css('--kw'), cyan: css('--fn'), black: dark() ? '#0b1717' : '#16302e', white: dark() ? '#dfeae6' : '#53706c',
  brightRed: css('--err'), brightGreen: css('--str'), brightYellow: css('--ty'), brightBlue: css('--link'), brightMagenta: css('--kw'), brightCyan: css('--fn'), brightBlack: css('--dim'), brightWhite: css('--ink') });
const termFont = () => retro() ? '"Courier New", Courier, "Liberation Mono", monospace' : 'ui-monospace, Menlo, monospace';
async function newTerm(name = 'Terminal') {
  $('panel').hidden = $('split').hidden = false;
  const box = el('div'); $('terms').append(box);
  const x = new Terminal({ fontFamily: termFont(), fontSize: size(), theme: colours(), scrollback: 5000, macOptionIsMeta: false }), fit = new FitAddon();
  x.loadAddon(fit); x.open(box); fit.fit();
  let id; try { id = await call('termOpen', x.cols, x.rows); } catch (e) { box.remove(); say('The terminal could not start. ' + e.message, true); return null; }
  const t = { id, x, fit, box, name };
  terms.set(id, t);
  x.onData(d => send('termWrite', id, d)); x.onResize(({ cols, rows }) => send('termSize', id, cols, rows));
  for (const d of early.get(id) || []) feed(t, d); early.delete(id);
  showTerm(id); return t;
}
const early = new Map();
function feed(t, d) { t.last = Date.now(); t.x.write(d, () => { if (debugging?.t === t && !debugging.send) readDebugger(debugging); }); }
// Reads the lines the terminal shows since the last stop, with wrapped lines joined up again.
function readDebugger(s) {
  const b = s.t.x.buffer.active, end = b.baseY + b.cursorY, lines = [];
  for (let y = Math.max(0, s.mark.line); y <= end; y++) {
    const l = b.getLine(y); if (!l) continue;
    if (l.isWrapped && lines.length) lines.at(-1).text += l.translateToString(false); else lines.push({ y, text: l.translateToString(false) });
  }
  for (const l of lines) l.text = l.text.trimEnd();
  if (lines.at(-1)?.text !== '(Pdb)') return;        // still busy
  // Python's debugger starts the program again when it ends. Leave instead.
  if (lines.some(l => /^(The program (finished|exited)|Post mortem debugger finished)/.test(l.text))) { if (!s.leaving) { s.leaving = true; send('termWrite', s.t.id, 'q\r'); } return; }
  // It prints "> /path/file.py(12)name()" each time it stops.
  const at = lines.findLast(l => /^> .+\(\d+\)/.test(l.text)); if (!at) return;
  const m = at.text.match(/^> (.+?)\((\d+)\)/);
  s.started = true; s.stops = (s.stops || 0) + 1; s.mark.dispose(); s.mark = s.t.x.registerMarker(at.y + 1 - end);
  stopAt(s, m[1], +m[2]); emit('debugStop', s);
}
window.tinker.on('term', (id, d) => { const t = terms.get(id); if (t) feed(t, d); else early.set(id, [...(early.get(id) || []), d]); });
window.tinker.on('termExit', id => dropTerm(id));
function dropTerm(id) {
  const t = terms.get(id); if (!t) return;
  if (debugging?.t === t) endDebug();
  t.x.dispose(); t.box.remove(); terms.delete(id);
  if (term === id) { term = null; const n = [...terms.keys()].at(-1); if (n) showTerm(n); else { $('panel').hidden = $('split').hidden = true; editor.view.focus(); } }
  drawTerms();
}
function showTerm(id) { term = id; for (const t of terms.values()) t.box.hidden = t.id !== id; drawTerms(); const t = terms.get(id); t.fit.fit(); t.x.focus(); }
function drawTerms() {
  $('term-tabs').replaceChildren(...[...terms.values()].map((t, i) => el('div', { className: t.id === term ? 'on' : '' },
    el('button', { textContent: t.name + (t.name === 'Terminal' ? ' ' + (i + 1) : ''), onclick: () => showTerm(t.id), aria: { role: 'tab', selected: t.id === term } }), el('button', { className: 'x', textContent: '×', onclick: () => send('termClose', t.id), aria: { label: 'Close terminal' } }))));
}
new ResizeObserver(() => { const t = terms.get(term); if (t && !$('panel').hidden) t.fit.fit(); }).observe($('terms'));
// Waits for a new shell to print its prompt and go quiet, so the command isn't shown twice.
async function ready(t) { const end = Date.now() + 4000; while (Date.now() < end && !(t.last && Date.now() - t.last > 150)) await new Promise(r => setTimeout(r, 40)); }
// A program may have ended just now, and a shell can lose what is typed before it has drawn its prompt.
async function prompted(t) { const end = Date.now() + 1500; while (Date.now() < end && !(t.x.buffer.active.cursorX > 0 && Date.now() - (t.last || 0) > 150)) await new Promise(r => setTimeout(r, 30)); }
// One command at a time: pressing Run twice must not type the second command into the first program.
let typing = Promise.resolve();
function inTerminal(name, line) { const r = typing.then(() => typeIn(name, line)); typing = r.catch(() => {}); return r; }
async function typeIn(name, line) {
  let t = [...terms.values()].find(t => t.name === name);
  if (t?.sent) { const left = 400 - (Date.now() - t.sent); if (left > 0) await new Promise(r => setTimeout(r, left)); }      // time for the last one to start
  if (t && await call('termBusy', t.id)) { t.name = 'Terminal'; t = null; }
  if (!t) { t = await newTerm(name); if (!t) return null; await ready(t); } else await prompted(t);
  $('panel').hidden = $('split').hidden = false; showTerm(t.id);
  t.sent = Date.now(); send('termWrite', t.id, line + '\r'); return t;
}
// With a chart or a table showing, Run means the program that ran last.
let lastRun = null; const toRun = () => cur()?.pane ? docs.get(lastRun) : cur();
async function run() {
  if (cur()?.saver) return cur().saver.run();
  const d = toRun(); if (!d || d.diff) return say('Open a file to run first.', true);
  if (parts.some(f => f.runs?.(d.path))) return;
  if (!canRun(ext(d.path))) return say(`Tinker doesn't know how to run .${ext(d.path)} files. You can still use the terminal.`, true);
  if (!await saveAll()) return;
  const t = await inTerminal('Run', command(ext(d.path), d.path, textOf(d.path), await call('tempDir')));
  lastRun = d.path; if (t) emit('run', t, d.path);
}

/* ---------- debugging ---------- */
const debuggers = {};      // other languages, added by features
let simple = false;          // use Python's debugger as it comes, if this terminal can't find Tinker's additions to it
async function debug() {
  const d = cur(), e = d && ext(d.path); if (!d || d.diff || e !== 'py' && !debuggers[e]) return say('Open a Python or Java file to debug it.', true);
  if (debugging) return dbg('c');
  if (!await saveAll()) return;
  const points = tabs.filter(k => ext(k) === e && !docs.get(k).diff).flatMap(k => linesOf(stateOf(k)).map(line => ({ path: k, line })));
  if (debuggers[e]) return debuggers[e].start(d.path, points);
  if (!points.length) say('No breakpoints, so it stops at the first line. Click beside a line number to add one.');
  const t = await inTerminal('Debug', debugCommand(d.path, points, simple)); if (!t) return;
  // Each run gets its own record, so nothing left over from an earlier run can end this one.
  const s = debugging = { t, started: false, leaving: false, mark: t.x.registerMarker(0), began: Date.now() };
  $('dbg').hidden = false; emit('debugStart', s);
  // The debug bar goes away once the shell is back in charge. Give Python a moment to start before checking.
  const watch = setInterval(async () => {
    if (debugging !== s) return clearInterval(watch);
    const busy = await call('termBusy', t.id).catch(() => false);
    if (busy) s.started = true; else if (debugging === s && (s.started || Date.now() - s.began > 5000)) { const lost = !simple && !s.stops && /No module named '?tinker_debug/.test(screen(t)); endDebug(); if (lost) { simple = true; clearInterval(watch); debug(); } }
  }, 400);
}
const screen = t => { const b = t.x.buffer.active; let out = ''; for (let y = Math.max(0, b.baseY + b.cursorY - 12); y <= b.baseY + b.cursorY; y++) out += b.getLine(y)?.translateToString(true) + ' '; return out; };
async function stopAt(s, file, line) {
  const rel = file.startsWith(folder + '/') ? file.slice(folder.length + 1) : null;
  if (!rel) return;                      // inside Python's own code
  await open(rel, line); if (debugging !== s) return;
  clearStop(); editor.view.dispatch({ effects: setStopped.of(line) }); if (!s.send) s.t.x.focus();
}
function clearStop() { for (const k of tabs) { if (k === active) { if (!docs.get(k).pane) editor.view.dispatch({ effects: setStopped.of(0) }); } else if (!docs.get(k).pane) docs.get(k).state = docs.get(k).state.update({ effects: setStopped.of(0) }).state; } }
// A feature's debugger registers { t, send(key), end() } here. `key` is a debug button: c n s r v q. It then calls stopAt and endDebug.
function beginDebug(s) { debugging = s; $('dbg').hidden = false; }
function endDebug() { const s = debugging; debugging = null; s?.mark?.dispose(); s?.end?.(); $('dbg').hidden = true; clearStop(); }
function dbg(k) { if (debugging?.send) { clearStopSoon(k); return debugging.send(k); } if (debugging) { clearStopSoon(k); if (k === 'v' && debugging.vars && debugging.stops) return debugging.vars(); if (k !== 'v') emit('debugGo', debugging); send('termWrite', debugging.t.id, (k === 'v' ? 'pp {k: v for k, v in locals().items() if not k.startswith("__")}' : k) + '\r'); } }
const clearStopSoon = k => { if ('cq'.includes(k)) clearStop(); };
for (const b of $('dbg').children) b.onclick = () => dbg(b.dataset.d);

/* ---------- palette ---------- */
let choices = [], chosen = 0, extraChoice = null, source = [];
function pick(hint, items, extra) {
  source = items; extraChoice = extra; $('p-input').value = ''; $('p-input').placeholder = hint; filter();
  if (!$('palette').open) $('palette').showModal(); $('p-input').focus();
}
function score(label, q) {      // letters in order; runs and word starts count more
  let s = 0, at = -1; const l = label.toLowerCase(), name = l.lastIndexOf('/') + 1;
  if (l.slice(name).startsWith(q)) s += 60; else if (l.includes(q)) s += 30;
  for (const c of q) { const i = l.indexOf(c, at + 1); if (i < 0) return -1; s += i === at + 1 ? 4 : /[\/_\-. ]/.test(l[i - 1] || '/') ? 3 : 0; at = i; }
  return s - l.length / 50;
}
function filter() {
  const q = $('p-input').value.trim(), low = q.toLowerCase().replace(/\s+/g, '');
  choices = (low ? source.map(c => [score(c.label, low), c]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]).map(([, c]) => c) : source).slice(0, 60);
  const e = q && extraChoice?.(q); if (e) choices.push(e);
  chosen = 0; drawChoices();
}
function drawChoices() {
  $('p-list').replaceChildren(...choices.map((c, i) => el('li', { onclick: () => choose(i), aria: { role: 'option', selected: i === chosen } }, c.short || c.label, el('span', { textContent: c.note || '' }))));
  $('p-list').children[chosen]?.scrollIntoView({ block: 'nearest' });
}
function choose(i) { const c = choices[i]; $('palette').close(); c?.run(); }
$('p-input').oninput = filter;
$('p-input').onkeydown = e => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); chosen = (chosen + d + choices.length) % (choices.length || 1); drawChoices(); } else if (e.key === 'Enter') { e.preventDefault(); choose(chosen); } };
$('palette').onclick = e => { if (e.target === $('palette')) $('palette').close(); };

/* ---------- folders ---------- */
const openFolder = attempt(async path => {
  if (!path || !await closeAllKeeping()) return;
  const r = await call('openFolder', path);
  for (const t of [...terms.values()]) send('termClose', t.id);
  alone(); docs.clear(); tabs = []; active = null; folder = r.root; status = null; draft = ''; expanded = new Set(); $('hits').replaceChildren(); $('q').value = ''; $('q-count').textContent = '';
  emit('folder', r.root); $('folder').textContent = r.name; $('folder').title = r.root; $('welcome').hidden = true;
  const was = pref('tabs:' + folder);
  view('files'); show(null); await loadTree(); refreshGit();
  for (const p of was?.tabs || []) { if (await call(opener(p) ? 'exists' : 'read', p).catch(() => false)) await open(p); }
  if (tabs.some(k => docs.get(k).path === was?.active)) await open(was.active);
});
async function closeAllKeeping() {      // asks about unsaved files, without forgetting which tabs were open
  for (const k of tabs) if (isDirty(k)) { const c = await call('unsavedChoice', base(docs.get(k).path)); if (c === 1 || c === 0 && !await save(k)) return false; }
  return true;
}
async function welcome() {
  const list = await call('recent'); $('w-title').hidden = !list.length;
  $('w-recent').replaceChildren(...list.map(r => el('li', {}, el('button', { onclick: () => openFolder(r.path), title: r.path }, el('b', { textContent: r.name }), el('span', { textContent: r.where })))));
  $('welcome').hidden = false; $('w-open').focus();
}
function view(v) { for (const b of $('views').children) { const on = b.dataset.view === v; b.setAttribute('aria-selected', on); $('v-' + b.dataset.view).hidden = !on; } }
for (const b of $('views').children) b.onclick = () => commands[b.dataset.view]();

/* ---------- commands ---------- */
const needsFolder = new Set(['newFile', 'quickOpen', 'search', 'git', 'files', 'run', 'debug', 'terminal', 'newTerminal', 'closeFolder']);
// Panes such as notebooks have editors of their own.
const focused = () => { const e = document.activeElement?.closest('.cm-editor'); return e && EditorView.findFromDOM(e) || editor.view; };
const commands = {
  newFile: () => newFile(), newProject: attempt(async () => openFolder(await call('newFolder'))), openFolder: attempt(async () => openFolder(await call('pickFolder'))),
  async closeFolder() { if (!await closeAllKeeping()) return; for (const t of terms.values()) send('termClose', t.id); alone(); docs.clear(); tabs = []; active = null; folder = null; await call('closeFolder'); show(null); welcome(); },
  save: () => save(), saveAll, closeTab: () => active ? closeTab() : undefined,
  find: () => { if (active && (!cur().pane || focused() !== editor.view)) openSearchPanel(focused()); else cur()?.pane.querySelector('[data-find]')?.focus(); }, search: () => { view('search'); $('q').focus(); $('q').select(); }, files: () => view('files'), git: () => { view('git'); refreshGit(); },
  quickOpen: attempt(async () => { const f = await call('walk'); pick('Go to a file', f.map(p => ({ label: p, short: base(p), note: dirOf(p), run: () => open(p) }))); }),
  goLine: () => { if (active && !cur().pane) pick('Type a line number', [], t => /^\d+$/.test(t) && { label: `Go to line ${t}`, run: () => editor.goTo(+t) }); },
  palette: () => pick('Type a command', NAMES.map(([label, id, note]) => ({ label, note, run: () => go(id) }))),
  run: attempt(run), debug: attempt(debug), breakpoint: () => { if (active && !cur().diff) toggleBreakpoint(editor.view); },
  terminal: () => { if (!terms.size) return newTerm(); const h = !$('panel').hidden; $('panel').hidden = $('split').hidden = h; if (h) editor.view.focus(); else showTerm(term); }, newTerminal: () => newTerm(),
  bigger: () => size(1), smaller: () => size(-1), themeRetro: () => setTheme('retro'), themeSystem: () => setTheme('system'), themeLight: () => setTheme('light'), themeDark: () => setTheme('dark'),
  beside: toggleBeside,
  undo: () => { undo(focused()); }, redo: () => { redo(focused()); }, cut: () => send('edit', 'cut'), copy: () => send('edit', 'copy'), paste: () => send('edit', 'paste'),
  branches, async saveBeforeClose() { if (await closeAllKeeping()) send('quitNow'); else send('stay'); },
};
const NAMES = [['New File', 'newFile', '⌘N'], ['New Project', 'newProject', '⇧⌘N'], ['Open Folder', 'openFolder', '⌘O'], ['Close Folder', 'closeFolder'], ['Save', 'save', '⌘S'], ['Save All', 'saveAll', '⌥⌘S'], ['Run File', 'run', '⌘R'], ['Debug File', 'debug', 'F5'], ['Toggle Breakpoint', 'breakpoint', 'F9'],
  ['Go to File', 'quickOpen', '⌘P'], ['Go to Line', 'goLine', '⌃G'], ['Find in File', 'find', '⌘F'], ['Find in All Files', 'search', '⇧⌘F'], ['Show Git', 'git', '⌃⇧G'], ['Switch Git Branch', 'branches'], ['Show or Hide Terminal', 'terminal', '⌃`'], ['New Terminal', 'newTerminal', '⌃⇧`'], ['Two Files Side by Side', 'beside', '⌘\\'], ['Theme: Retro', 'themeRetro'], ['Theme: Match My Mac', 'themeSystem'], ['Theme: Light', 'themeLight'], ['Theme: Dark', 'themeDark'], ['Bigger Text', 'bigger', '⌘='], ['Smaller Text', 'smaller', '⌘-']];
function go(id) { if (!Object.hasOwn(commands, id)) return; if (needsFolder.has(id) && !folder) return say('Open a folder first.', true); if ($('ask').open && id !== 'saveBeforeClose') return; if ($('palette').open) $('palette').close(); return commands[id](); }
// Everything a feature may use. `on` in a feature can listen for: show(key), saved(path), closed(key), renamed(newPathFor), folder(root), run(terminal, path), theme(),
// git(element, status) after the Git view is drawn, clash(key) when a file starts or stops having Git's marks, tests('start') and tests('end', { passed, failed }),
// and from Python's debugger: debugStart(session), debugStop(session), debugGo(session).
const ctx = {
  $, el, call, send, say, attempt, pref, base, dirOf, ext, ask, css, retro, dark, editor, docs, terms, emit, on: window.tinker.on,
  get active() { return active; }, get folder() { return folder; }, get tabs() { return tabs; }, get debugging() { return debugging; },
  cur, stateOf, textOf, isDirty, open, openPane, show, drop, saveAll, inTerminal, newTerm, showTerm, drawTabs, beginDebug, endDebug, stopAt, clearStop, closeAllKeeping,
  save, load, move, showDiff, openFolder, view, doGit, named, refreshGit, refreshOpen, get status() { return status; }, go: id => go(id),
};
for (const f of features) { const p = f(ctx); parts.push(p); Object.assign(commands, p.commands); Object.assign(debuggers, p.debuggers); NAMES.push(...(p.names || [])); for (const n of p.needsFolder || []) needsFolder.add(n); }
window.tinker.on('command', id => { go(id); });
let changeTimer = 0;
window.tinker.on('changed', () => { clearTimeout(changeTimer); changeTimer = setTimeout(() => { loadTree(); refreshGit(); refreshOpen(); }, 100); });
$('run').onclick = () => go('run'); $('debug').onclick = () => go('debug'); $('new-file').onclick = () => newFile(''); $('branch').onclick = () => go('branches');
$('new-dir').onclick = attempt(async () => { const r = await ask({ title: 'New folder', fields: [{ label: 'Name', value: '' }], yes: 'Create' }); if (r) { await call('create', r[0], true); loadTree(); } });
$('term-new').onclick = () => newTerm(); $('term-hide').onclick = () => go('terminal'); $('w-open').onclick = () => go('openFolder'); $('w-new').onclick = () => go('newProject');
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFolder(window.tinker.pathOf(f)); });

/* ---------- looks ---------- */
const system = matchMedia('(prefers-color-scheme: dark)');
const skin = () => pref('skin') || 'retro';
function theme() {
  const s = skin(); document.documentElement.dataset.theme = s === 'system' ? (system.matches ? 'dark' : 'light') : s;
  (s === 'retro' ? $('tools') : $('bar')).append(...['watch', 'preview-button', 'debug', 'run'].map(id => document.getElementById(id)).filter(Boolean));
  for (const t of terms.values()) { t.x.options.theme = colours(); t.x.options.fontFamily = termFont(); t.fit.fit(); }
  editor.view.requestMeasure(); place(); drawTabs(); emit('theme');
}
function setTheme(s) { pref('skin', s); send('theme', s); theme(); }
for (const m of ['File', 'Edit', 'Go', 'Run', 'Terminal', 'View', 'Window']) $('menus').append(el('button', { textContent: m, onclick: e => { const r = e.currentTarget.getBoundingClientRect(); send('popMenu', m, r.left, r.bottom); }, aria: { haspopup: 'menu' } }));
for (const t of TOOLS) {
  if (!t) { $('tools').append(el('i')); continue; }
  const b = el('button', { title: t[1], innerHTML: icon(t[0]), onclick: () => go(t[0]), aria: { label: t[1] } });
  b.onmousedown = e => e.preventDefault();       // keeps the cursor in the editor
  b.dataset.tool = t[0]; $('tools').append(b);
}
for (const [id, what] of [['w-min', 'min'], ['w-max', 'max'], ['w-close', 'close']]) $(id).onclick = () => send('window', what);
system.onchange = theme;
function size(by = 0) { const s = Math.min(26, Math.max(10, (pref('size') || 13) + by)); if (by) { pref('size', s); document.documentElement.style.setProperty('--size', s + 'px'); for (const t of terms.values()) { t.x.options.fontSize = s; t.fit.fit(); } editor.view.requestMeasure(); } return s; }
function drag(id, move) { $(id).onpointerdown = e => { $(id).setPointerCapture(e.pointerId); $(id).onpointermove = move; $(id).onpointerup = $(id).onpointercancel = () => { $(id).onpointermove = null; }; }; }
const setVar = (k, v) => { document.documentElement.style.setProperty(k, v); pref(k, v); };
drag('split', e => { const r = $('main').getBoundingClientRect(); setVar('--out', Math.min(85, Math.max(12, (r.bottom - e.clientY) / r.height * 100)) + '%'); });
drag('side-split', e => setVar('--side', Math.min(600, Math.max(180, e.clientX)) + 'px'));
for (const k of ['--out', '--side']) if (pref(k)) document.documentElement.style.setProperty(k, pref(k));
send('theme', skin()); document.documentElement.style.setProperty('--size', size() + 'px'); theme(); setTimeout(theme, 100);
$('panel').hidden = $('split').hidden = true; view('files'); show(null); welcome();
