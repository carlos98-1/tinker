// Projects and their files live in IndexedDB. Small settings live in localStorage.
// files: [project id, path] -> text.  projects: id -> { id, updated, names, tabs, active, args }
const wait = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finish = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); });
const filesOf = id => IDBKeyRange.bound([id], [id, []]);

let db;
const open = () => db ||= (async () => {
  let isNew = false;
  const r = indexedDB.open('tinker-projects', 1);
  r.onupgradeneeded = () => { isNew = true; r.result.createObjectStore('files'); r.result.createObjectStore('projects', { keyPath: 'id' }); };
  const d = await wait(r);
  if (isNew) await bringOldFiles(d).catch(() => {});
  return d;
})();

// The first version of the app had one set of files. Keep them as a past project.
async function bringOldFiles(d) {
  const r = indexedDB.open('tinker');
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  const old = await wait(r);
  const s = old.transaction('files').objectStore('files');
  const [keys, vals] = await Promise.all([wait(s.getAllKeys()), wait(s.getAll())]);
  old.close();
  if (!keys.length) return;
  const t = d.transaction(['files', 'projects'], 'readwrite');
  keys.forEach((k, i) => t.objectStore('files').put(vals[i], ['first', k]));
  t.objectStore('projects').put({ id: 'first', updated: Date.now(), names: keys, tabs: [], active: null, args: '' });
  await finish(t);
}

export async function listProjects() {
  return (await wait((await open()).transaction('projects').objectStore('projects').getAll())).sort((a, b) => b.updated - a.updated);
}
export async function loadProject(id) {
  const t = (await open()).transaction(['files', 'projects']);
  const s = t.objectStore('files');
  const [meta, keys, vals] = await Promise.all([wait(t.objectStore('projects').get(id)), wait(s.getAllKeys(filesOf(id))), wait(s.getAll(filesOf(id)))]);
  return meta ? { meta, files: Object.fromEntries(keys.map((k, i) => [k[1], vals[i]])) } : null;
}
// changes: { path: text, or null to delete }. A project with no files left is not kept.
export async function saveProject(meta, changes) {
  const t = (await open()).transaction(['files', 'projects'], 'readwrite');
  const s = t.objectStore('files');
  for (const [k, v] of Object.entries(changes)) v === null ? s.delete([meta.id, k]) : s.put(v, [meta.id, k]);
  meta.names.length ? t.objectStore('projects').put(meta) : t.objectStore('projects').delete(meta.id);
  return finish(t);
}
export async function deleteProject(id) {
  const t = (await open()).transaction(['files', 'projects'], 'readwrite');
  t.objectStore('files').delete(filesOf(id)); t.objectStore('projects').delete(id);
  return finish(t);
}
export const prefs = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('tinker.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tinker.' + k, JSON.stringify(v)); } catch {} },
};
