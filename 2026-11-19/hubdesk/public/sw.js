/* BRL Hub Desk — offline shell. The page opens from the phone (instant); data always comes live from api.
   Bump VER when index.html changes so phones pick up the new page on the next open. */
var VER = 'brl-hub-node-v2';   // 58j partial unloading
var SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(VER).then(function (c) { return c.addAll(SHELL); })); self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== VER; }).map(function (k) { return caches.delete(k); })); }));
  self.clients.claim();
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  // api, driver links, admin, uploads: always straight to the network
  if (e.request.method !== 'GET' || u.origin !== location.origin || /[?&]d=/.test(u.search) || /\/(api|admin|tick)$|driver\.html$|\/uploads\//.test(u.pathname)) return;
  e.respondWith(caches.open(VER).then(function (c) {            // stale-while-revalidate for the page shell
    return c.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(e.request).then(function (r) { if (r && r.ok) c.put(e.request, r.clone()); return r; }).catch(function () { return hit; });
      return hit || net;
    });
  }));
});
