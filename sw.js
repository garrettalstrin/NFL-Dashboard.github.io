// Keeps a copy of the app's own files, so it opens fast from the Home Screen
// and still opens with no signal. Scores and odds are never stored.
const CACHE = "nfl-odds";
const FILES = ["./", "style.css", "js/app.js", "js/data.js", "js/delay.js", "js/views.js", "js/chart.js", "js/colors.js",
  "fonts/barlow-600.woff2", "fonts/barlow-700.woff2", "manifest.webmanifest", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Newest version first; the saved copy is used if there is no connection.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const reply = await fetch(e.request);
      if (reply.ok) e.waitUntil(cache.put(e.request, reply.clone()));
      return reply;
    } catch (error) {
      const saved = await cache.match(e.request, { ignoreSearch: true });
      if (saved) return saved;
      throw error;
    }
  })());
});
