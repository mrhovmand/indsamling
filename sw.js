/* Indsamling – service worker
 *
 * NY VERSION: ret VERSION herunder ved hver udgivelse. Telefonen viser så
 * beskeden "Der er en ny version". Filer i kø og gemte projekter ligger i
 * IndexedDB og røres ALDRIG af service workeren.
 */
const VERSION = "0.1.0";
const SHELL_CACHE = "indsamling-app-" + VERSION;
const SHELL = [
  "./", "index.html", "style.css", "app.js", "data.js", "zip.js", "backend.js", "config.js", "manifest.webmanifest",
  "ikoner/icon-192.png", "ikoner/icon-512.png", "ikoner/apple-touch-icon.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(async (u) => {
      const r = await fetch(new Request(u, { cache: "reload" }));
      if (!r.ok) throw new Error("Kunne ikke hente " + u);
      await c.put(u, r);
    }));
  })());
  // Ingen skipWaiting her: brugeren vælger selv "Opdater nu".
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("indsamling-app-") && k !== SHELL_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (e) => { if (e.data === "skipWaiting") self.skipWaiting(); });

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Supabase-kald går altid direkte på nettet
  e.respondWith((async () => {
    const c = await caches.open(SHELL_CACHE);
    if (req.mode === "navigate") return (await c.match("index.html")) || fetch(req);
    const hit = await c.match(req, { ignoreSearch: true });
    return hit || fetch(req);
  })());
});
