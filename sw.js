importScripts("/controller/controller.sw.js");

// Lookout checks now and then that this worker is still here and answering (see "staying connected" in app.js).
const BORN = String(Date.now()) + Math.random().toString(36).slice(2, 6);
addEventListener("message", (e) => { if (e.data && e.data.lookoutPing) e.ports?.[0]?.postMessage({ lookoutPong: BORN }); });

// Cache the big static files (fonts, icon, styles) so repeat loads are instant
// and use less of the host's bandwidth. Everything else is left untouched.
const CACHE = "lookout-shell-v3";
const SHELL = ["/style.css", "/icon.svg", "/font-display.woff2", "/font-text.woff2"];

addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== CACHE && name.startsWith("lookout-shell")) await caches.delete(name);
    }
  })());
});

addEventListener("fetch", (event) => {
  if ($scramjetController.shouldRoute(event)) {
    event.respondWith($scramjetController.route(event));
    return;
  }
  const url = new URL(event.request.url);
  if (event.request.method === "GET" && url.origin === location.origin && SHELL.includes(url.pathname)) {
    event.respondWith(shell(event.request));
  }
});

// Serve from cache at once, then refresh the cache in the background.
async function shell(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  const fresh = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  }).catch(() => hit);
  return hit || fresh;
}
