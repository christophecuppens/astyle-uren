const CACHE = "werkuren-v105";
const FILES = ["./", "./index.html", "./gedeeld.js", "./afdruk.html", "./versie.json", "./formulier-afdruk.png", "./manifest.webmanifest", "./icon-180.png", "./icon-192.png", "./icon-512.png",
  "./splash/splash-1320x2868.png", "./splash/splash-1260x2736.png", "./splash/splash-1206x2622.png", "./splash/splash-1290x2796.png",
  "./splash/splash-1179x2556.png", "./splash/splash-1284x2778.png", "./splash/splash-1170x2532.png", "./splash/splash-1242x2688.png",
  "./splash/splash-828x1792.png", "./splash/splash-1125x2436.png", "./splash/splash-1242x2208.png", "./splash/splash-750x1334.png", "./splash/splash-640x1136.png"];
self.addEventListener("install", e => {
  // cache:"reload" haalt de bestanden vers van GitHub, niet uit de http-cache van 10 minuten.
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(u => new Request(u, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  // Alle oude werkuren-caches weg, ook werkuren-test-v1 en proefversies.
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("werkuren-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  // Alleen GET van dezelfde origin cachen: ntfy (en andere origins) nooit.
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" }).then(r => {
      if (r.ok) {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))   // ook ?maand=/?jaar=/?week= offline
  );
});
