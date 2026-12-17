// HomeView Lab service worker. It exists only so the page can check that
// service workers run here. It answers one made-up URL and leaves every other
// request alone, so it can never serve a stale copy of the page.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (/\/sw-ping$/.test(u.pathname)) {
    e.respondWith(new Response('pong', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } }));
  }
});
