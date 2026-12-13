/* Caldwell Notes service worker — generated at build time from sw-template.js */
const VERSION = 'b04f51cbd915';
const PRECACHE = ["./","./.nojekyll","./_headers","./assets/BenzAMRRecorder-CrjV13GV.js","./assets/index-B4ufTzYB.css","./assets/index-rg9sD1Ix.js","./assets/worker-DjnsP74M.js","./icons/apple-touch-icon.png","./icons/favicon-32.png","./icons/icon-192.png","./icons/icon-512.png","./icons/icon-maskable-512.png","./icons/icon.svg","./index.html","./manifest.webmanifest","./ort/ort-wasm-simd-threaded.jsep.mjs","./ort/ort-wasm-simd-threaded.jsep.wasm.bin"];
const SHELL = 'caldwell-shell-' + VERSION;
const RUNTIME = 'caldwell-runtime-v1';
const MODEL_HOSTS = /(^|\.)huggingface\.co$|(^|\.)hf\.co$|^cdn\.jsdelivr\.net$/;

function withIsolation(res) {
  // Cross-origin isolation lets ONNX Runtime use multiple CPU threads (much faster Whisper on the phone).
  if (!res || res.type === 'opaque' || res.status === 0) return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'credentialless');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(PRECACHE.map((p) => new Request(new URL(p, self.registration.scope), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('caldwell-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Whisper model files: Transformers.js stores them itself in Cache Storage ("transformers-cache"),
  // so the service worker lets those requests through instead of keeping a second copy.
  if (MODEL_HOSTS.test(url.hostname)) return;
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    if (req.mode === 'navigate') {
      const cached = await caches.match(new URL('./index.html', self.registration.scope).href, { ignoreVary: true });
      if (cached) return withIsolation(cached);
      try { return withIsolation(await fetch(req)); } catch { return new Response('Offline', { status: 503 }); }
    }
    const cached = await caches.match(req, { ignoreSearch: true, ignoreVary: true });
    if (cached) return withIsolation(cached);
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(RUNTIME).then((c) => c.put(req, copy)).catch(() => {});
      }
      return withIsolation(res);
    } catch (e) {
      return new Response('Offline and not cached', { status: 503 });
    }
  })());
});
