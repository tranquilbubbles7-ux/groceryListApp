/* Lets the app open instantly and work offline.
   App files always come from the saved copy, so opening never waits on the network. Once the
   page has loaded it asks for a check: if a newer version exists it's saved, and the page
   reloads to show it. Publishing a change needs no edit to this file. */
const CACHE = 'groceries-v1';
const SHELL = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700;800&family=Fraunces:ital,opsz,wght@0,9..144,600;1,9..144,700&display=swap';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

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
    /* only files not saved yet. A saved page is replaced only by an update check, so the app always hears about it. */
    await Promise.all(SHELL.map(async f => { if (!(await cache.match(f))) await cache.add(f); }));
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

async function appFile(req) {
  const cache = await caches.open(CACHE);
  /* the page is stored under './', whichever address opened it */
  const key = req.mode === 'navigate' ? './' : req.url;
  const saved = await cache.match(key);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok) await cache.put(key, res.clone());
  return res;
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
  if (url.origin === self.location.origin) e.respondWith(appFile(e.request));
  else if (FONT_HOSTS.includes(url.hostname)) e.respondWith(fontFile(e.request));
  /* anything else, such as image links from other sites, goes straight to the network */
});

/* GitHub Pages' servers keep handing out the old page for up to 10 minutes after a publish, whatever is added
   to the address. GitHub's API reads the page straight from the repository, so a check finds a new version at once.
   The API allows only 60 requests an hour from one network, so checks the app makes by itself (on opening, or on
   coming back to it) use it at most once every few minutes and otherwise skip, leaving the rest for the Update
   button. They never fall back to GitHub Pages, whose old copy could replace a newer page the button saved.
   The button falls back to GitHub Pages if the API can't answer, and that's also how checks work away from GitHub Pages. */
const REPO = (() => {
  const user = self.location.hostname.match(/^([\w-]+)\.github\.io$/), repo = self.location.pathname.split('/')[1];
  return user && repo ? `${user[1]}/${repo}` : null;
})();
const AUTO_API_GAP_MS = 5 * 60 * 1000;
let lastAutoApi = 0;
/* the newest page, or null when a check the app made by itself is skipped */
async function latestPage(asked) {
  if (REPO) {
    if (!asked) {
      if (Date.now() - lastAutoApi < AUTO_API_GAP_MS) return null;
      lastAutoApi = Date.now();
    }
    try {
      /* the time in the address keeps GitHub's servers from answering with a copy they saved a minute ago */
      const r = await fetch(`https://api.github.com/repos/${REPO}/contents/index.html?ref=main&t=${Date.now()}`,
        {cache: 'no-store', headers: {Accept: 'application/vnd.github.raw'}});
      if (r.ok) return await r.text();
    } catch (e) {}
    if (!asked) return null;
  }
  const r = await fetch('./', {cache: 'no-store'});
  if (!r.ok) throw new Error('page not available');
  return r.text();
}
async function checkForUpdate(client, asked) {
  const cache = await caches.open(CACHE);
  const old = await cache.match('./');
  const before = old ? await old.text() : null;
  const page = await latestPage(asked);
  if (page === null) { client.postMessage('current'); return; }
  const changed = before !== null && page !== before;
  if (page !== before) await cache.put('./', new Response(page, {headers: {'Content-Type': 'text/html; charset=utf-8'}}));
  /* answered before the other files are refreshed, so a slow connection can't hold up the reload */
  client.postMessage(changed ? 'updated' : 'current');
  if (!asked && !changed) return;
  await Promise.all(SHELL.slice(1).map(async f => {
    const r = await fetch(f, {cache: 'no-store'}).catch(() => null);
    if (r && r.ok) await cache.put(f, r);
  }));
}

self.addEventListener('message', e => {
  /* 'check' is the Update button; 'auto' is the app checking by itself */
  if (e.data === 'check' || e.data === 'auto')
    e.waitUntil(checkForUpdate(e.source, e.data === 'check').catch(() => e.source.postMessage('failed')));
});
