/* Keeps the app working offline.
   App files: use the newest version when online, and the saved copy when offline or
   when the network takes too long. Publishing a change needs no edit to this file. */
const CACHE = 'groceries-v1';
const SHELL = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@400;600;800&display=swap';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const NETWORK_WAIT_MS = 3000;

/* Fonts are only a nicety: if they can't be saved, the app falls back to a system font. */
async function saveFonts(cache) {
  const res = await fetch(FONT_CSS);
  if (!res.ok) return;
  const css = await res.clone().text();
  /* the same file is listed once per weight, and addAll rejects duplicates */
  const urls = new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]));
  await cache.addAll(urls);
  await cache.put(FONT_CSS, res);
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    await saveFonts(cache).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function appFile(e) {
  const req = e.request, cache = await caches.open(CACHE);
  /* the saved copy of the app is stored under './', whichever address opened it */
  const saved = await cache.match(req.url, {ignoreSearch: req.mode === 'navigate'}) ||
    (req.mode === 'navigate' ? await cache.match('./') : undefined);
  /* 'no-cache' checks with the server, so a published change shows on the next open */
  const net = fetch(req.url, {cache: 'no-cache'}).then(res => {
    if (res.ok) return cache.put(req.mode === 'navigate' ? './' : req.url, res.clone()).then(() => res);
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  if (!saved) return net;
  const late = new Promise(res => setTimeout(() => res(saved), NETWORK_WAIT_MS));
  return Promise.race([net.then(res => res.ok ? res : saved).catch(() => saved), late]);
}

async function fontFile(req) {
  const cache = await caches.open(CACHE), saved = await cache.match(req.url);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') await cache.put(req.url, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === self.location.origin) e.respondWith(appFile(e));
  else if (FONT_HOSTS.includes(url.hostname)) e.respondWith(fontFile(e.request));
  /* anything else, such as image links from other sites, goes straight to the network */
});
