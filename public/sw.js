// The panel's service worker: it makes the panel installable as an app. It keeps nothing: pages and files always come
// from the network (they are personal and change), and only when the network is gone does a page show "You are offline".
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline | techcadd</title>' +
    '<body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f5f6fc;color:#10186a;text-align:center;padding:24px">' +
    '<div><h1 style="font-size:22px;margin:0 0 8px">You are offline</h1><p style="margin:0 0 18px;color:#4a5170">Check your internet connection, then try again.</p>' +
    '<a href="" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#10186a;color:#fff;font-weight:700;text-decoration:none">Try again</a></div></body>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )))
})
