// Keeps a copy of the app's own files, so it opens fast from the Home Screen
// and still opens with no signal. Scores and odds are never stored.
const CACHE = "probawatch-1";
const FILES = ["./", "style.css", "js/app.js", "js/data.js", "js/delay.js", "js/feed.js", "js/views.js", "js/chart.js", "js/colors.js",
  "fonts/outfit.woff2", "fonts/figtree.woff2", "manifest.webmanifest", "icons/favicon.svg", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const name = url.origin + url.pathname; // one saved copy per file, whatever its version
  // Always ask for the newest version; the saved copy is used if there is no connection.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const reply = await fetch(e.request, { cache: "no-cache" });
      if (reply.ok) e.waitUntil(cache.put(name, reply.clone()));
      return reply;
    } catch (error) {
      const saved = await cache.match(name);
      if (saved) return saved;
      throw error;
    }
  })());
});
