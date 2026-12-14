// Offline-Speicher für die App-Dateien. Bei Änderungen VERSION erhöhen.
const VERSION = 'v18';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'tts.js', 'mp3.js', 'import.js', 'extras.js', 'vokabeln.txt', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
// Immer am Browser-Zwischenspeicher vorbei beim Server nachfragen (GitHub Pages erlaubt sonst 10 Minuten alte Kopien).
const fresh = url => new Request(url, { cache: 'no-cache', credentials: 'same-origin' });
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Erst Netz (damit Updates ankommen), sonst aus dem Speicher.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/klasse/')) return; // Klassen-Daten: Liste immer frisch, Aufnahmen liegen in IndexedDB
  e.respondWith(fetch(fresh(e.request.url)).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
