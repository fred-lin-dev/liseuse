// Garde toute l'application sur l'appareil. Changer VERSION à chaque modification d'un fichier.
const VERSION = 'liseuse-de2c6e935d';
const FILES = [
 "fonts/instrument-sans-latin-ext-wght-normal.woff2",
 "fonts/instrument-sans-latin-wght-normal.woff2",
 "fonts/literata-latin-ext-wght-italic.woff2",
 "fonts/literata-latin-ext-wght-normal.woff2",
 "fonts/literata-latin-wght-italic.woff2",
 "fonts/literata-latin-wght-normal.woff2",
 "icons/180.png",
 "icons/192.png",
 "icons/512.png",
 "index.html",
 "js/app.js",
 "js/editor.js",
 "js/formats.js",
 "js/offline.js",
 "js/reader.js",
 "js/store.js",
 "js/ui.js",
 "manifest.webmanifest",
 "style.css",
 "vendor/jszip.js",
 "vendor/mammoth.js",
 "vendor/marked.js",
 "vendor/pdf-ressources.json",
 "vendor/pdf.js",
 "vendor/pdf.worker.js",
 "vendor/purify.js"
];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(['./', ...FILES].map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('liseuse-') && k !== VERSION) await caches.delete(k);
  await clients.claim();
})()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    return await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('./')) || fetch(e.request);
  })());
});
