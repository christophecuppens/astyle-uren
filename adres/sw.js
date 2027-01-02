const CACHE = "astyle-adressen-v79";
const TEGEL_CACHE = "astyle-tegels-v1";
const TEGEL_MAX = 500;
const FILES = ["./", "./index.html", "./versie.json", "../gedeeld.js", "./manifest.webmanifest?v=3", "./icon-180.png?v=2", "./icon-192.png?v=2", "./icon-512.png?v=2", "./vendor/leaflet.js", "./vendor/leaflet.css"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(u => new Request(u, { cache: "reload" })))));
});
self.addEventListener("message", e => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("astyle-adressen-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
async function tegelOpruimen(c) {
  const keys = await c.keys();
  if (keys.length <= TEGEL_MAX) return;
  for (let i = 0; i < keys.length - TEGEL_MAX; i++) await c.delete(keys[i]);
}
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname === "tile.openstreetmap.org") {
    // Kaarttegels: eerst uit de opslag van het toestel, anders van het internet. Zo werkt de kaart ook zonder internet.
    e.respondWith(caches.open(TEGEL_CACHE).then(c => c.match(e.request).then(hit => {
      if (hit) return hit;
      return fetch(e.request).then(r => {
        // Een kaarttegel van een ander domein is een "opaque" antwoord: ok is dan vals, maar het is wel bruikbaar.
        if (r.ok || r.type === "opaque") {
          const copy = r.clone();
          c.put(e.request, copy).then(() => tegelOpruimen(c)).catch(() => {});
        }
        return r;
      });
    })));
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" }).then(r => {
      if (r.ok) {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
