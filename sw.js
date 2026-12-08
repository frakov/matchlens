// App-shell cache + network-first API with offline fallback.
const V = 'ml-v11';
const SHELL = ['/', '/index.html', '/assets/app.css', '/assets/js/app.js', '/assets/js/core.js', '/assets/js/charts.js',
  '/assets/js/views/common.js', '/assets/js/views/dashboard.js', '/assets/js/views/matches.js', '/assets/js/views/match.js',
  '/assets/js/views/league.js', '/assets/js/views/model.js', '/assets/js/views/watch.js', '/assets/js/views/settings.js', '/assets/js/views/coupons.js', '/engine/legs.js', '/engine/live.js',
  '/engine/index.js', '/engine/util.js', '/engine/data.js', '/engine/leagues.js', '/engine/prob.js', '/engine/ratings.js', '/engine/model.js',
  '/engine/markets.js', '/engine/odds.js', '/engine/explain.js', '/engine/news.js', '/engine/backtest.js', '/engine/quick.js', '/engine/settle.js',
  '/assets/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(V).then((ca) => ca.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))));
});
