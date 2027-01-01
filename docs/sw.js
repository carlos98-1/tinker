// Two jobs: make the app work offline, and add the two headers that let a
// running program pause and wait for input(). GitHub Pages can't set headers itself.
const CACHE = 'tinker-5ac72cfb74';
const ASSETS = ["./","app.js","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","java-worker.js","java/LICENSE","java/THIRD-PARTY-NOTICES.md","java/compile-classlib-teavm.bin","java/compiler.wasm","java/compiler.wasm-deobfuscator.wasm","java/runtime-classlib-teavm.bin","js-worker.js","manifest.webmanifest","py-worker.js","pyodide/pyodide-lock.json","pyodide/pyodide.asm.mjs","pyodide/pyodide.asm.wasm","pyodide/python_stdlib.zip","style.css"];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('tinker-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

function isolate(r) {
  if (!r || r.status === 0) return r;
  const h = new Headers(r.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response([204, 304].includes(r.status) ? null : r.body, { status: r.status, statusText: r.statusText, headers: h });
}
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === 'navigate' ? './' : e.request;
    // The Python and Java runtimes are large and versioned with the cache, so never re-fetch them.
    if (/\/(pyodide|java)\//.test(url.pathname)) {
      const hit = await cache.match(key);
      if (hit) return isolate(hit);
    }
    try {
      const r = await fetch(e.request);
      if (r.ok) return isolate(r);
      return isolate(await cache.match(key) || r);
    } catch (err) {
      const hit = await cache.match(key);
      if (hit) return isolate(hit);
      throw err;
    }
  })());
});
