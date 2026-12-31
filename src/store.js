// Files live in IndexedDB, one record each. Small settings live in localStorage.
let db;
const open = () => db ||= new Promise((ok, no) => {
  const r = indexedDB.open('tinker', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
export async function loadFiles() {
  const s = (await open()).transaction('files').objectStore('files');
  const get = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const [keys, vals] = await Promise.all([get(s.getAllKeys()), get(s.getAll())]);
  return Object.fromEntries(keys.map((k, i) => [k, vals[i]]));
}
// changes: { path: text, or null to delete }
export async function saveFiles(changes) {
  const t = (await open()).transaction('files', 'readwrite');
  const s = t.objectStore('files');
  for (const [k, v] of Object.entries(changes)) v === null ? s.delete(k) : s.put(v, k);
  return new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
}
export const prefs = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('tinker.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tinker.' + k, JSON.stringify(v)); } catch {} },
};
