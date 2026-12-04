/* ═══════════════════════════════════════════════
   Watchy. — Service Worker v6
   Cache-first: app shell + images
   Network-first: TMDB API
   Never cache: stream embeds
   ═══════════════════════════════════════════════ */
const CACHE     = 'watchy-shell-v21o';
const API_CACHE = 'watchy-api-v21o';
const IMG_CACHE = 'watchy-img-v21o';

const SHELL = [
  './',
  './index.html',
  './css/style.min.css',
  './css/enhance.css',
  './css/heroG.css',
  './css/titleV.css',
  './css/pwa.css',
  './css/mobile-polish.css',
  './css/cursor.css',
  './cursor.png',
  './js/app.min.js',
  './js/enhance.js',
  './js/heroG.js',
  './js/pwa.js',
  './manifest.json',
  './og-image.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
];

const EMBED_HOSTS = new Set([
  'vidsrc.to','vidsrc.xyz','vidsrc.sbs','vidsrc.me','2embed.cc',
  'vidking.net','ezvidapi.com','streamdb.dev','multiembed.mov',
  'videasy.net','vidnest.online','p-stream.co','autoembed.cc',
  'embed.su','vidlink.pro','moviesapi.club','smashy.stream',
  'vidjoy.pro','111movies.com','vidrock.net','hexa.su','vidora.su',
  'vidvault.to','vidapi.ru','vidrift.net','ani.pm',
  'framextv.xyz','framextv.cc',
  'youtube.com','youtube-nocookie.com','youtu.be',
]);

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => ![CACHE, API_CACHE, IMG_CACHE].includes(k))
            .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);

  // Never intercept embeds, YouTube, or extension requests
  if ([...EMBED_HOSTS].some(h => url.hostname.includes(h))) return;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;

  // TMDB API — network-first, stale fallback, 8s timeout
  if (url.hostname === 'api.themoviedb.org') {
    e.respondWith(networkFirst(e.request, API_CACHE, 8000));
    return;
  }

  // Our own TMDB proxy (/api/tmdb/...) — same network-first treatment.
  // Without this branch the app-shell handler below would cache API
  // responses into the shell cache.
  if (url.hostname === self.location.hostname && url.pathname.startsWith('/api/')) {
    e.respondWith(networkFirst(e.request, API_CACHE, 8000));
    return;
  }

  // TMDB images — cache-first
  if (url.hostname === 'image.tmdb.org') {
    e.respondWith(cacheFirst(e.request, IMG_CACHE));
    return;
  }

  // Google Fonts — cache-first
  if (url.hostname.includes('fonts.g')) {
    e.respondWith(cacheFirst(e.request, CACHE));
    return;
  }

  // App shell — network-first, cache as the offline fallback. This was
  // cache-first with a fixed cache name, which never rechecked the network:
  // anyone who had already loaded the site kept getting their old JS and CSS
  // no matter how many updates shipped.
  if (url.hostname === self.location.hostname && e.request.method === 'GET') {
    e.respondWith(shellNetworkFirst(e.request));
  }
});

async function cacheFirst(req, cacheName) {
  const cache  = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok && res.status < 400) cache.put(req, res.clone());
    return res;
  } catch(_) {
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function networkFirst(req, cacheName, timeoutMs = 8000) {
  const cache = await caches.open(cacheName);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(req, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch(_) {
    clearTimeout(timer);
    return cache.match(req) ||
      new Response('{"results":[]}', {
        headers: { 'Content-Type': 'application/json' }
      });
  }
}

async function shellNetworkFirst(req) {
  const cache = await caches.open(CACHE);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(req, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch(_) {
    clearTimeout(timer);
    return (await cache.match(req)) || (req.mode === 'navigate' && (await cache.match('./index.html'))) ||
      new Response('', { status: 503, statusText: 'Offline' });
  }
}
