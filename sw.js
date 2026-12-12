const CACHE_NAME = "baggage-offline-v20261212-ui5";

const CORE_ASSETS = [
  "./",
  "index.html",
  "app.js?v=20261212-ui5",
  "styles.css?v=20261212-ui5",
  "manifest.webmanifest",
  "assets/icon-192.png",
  "assets/apple-touch-icon.png",
  "assets/floors/manifest.json",
  "data/points-manifest.json",
  "data/search-index.json",
  "data/device-info.json",
  "data/reference-points.json",
  "data/responsibility-zones.json",
  "data/drawings/f4.json",
  "data/drawings/f3.json",
  "data/drawings/f2.json",
  "data/drawings/f1.json",
  "data/drawings/b1.json",
  "data/drawings/f3-transfer.json",
  "data/drawings/overview-2d.json"
];

const FLOOR_IMAGES = [
  "assets/floors/f4.jpg?v=4800",
  "assets/floors/f3.jpg?v=4800",
  "assets/floors/f2.jpg?v=4800",
  "assets/floors/f1.jpg?v=4800",
  "assets/floors/b1.jpg?v=4800",
  "assets/floors/f3-transfer.jpg?v=4800",
  "assets/floors/overview-2d.jpg?v=4800",
  "assets/floors/overview-3d.jpg?v=4800"
];

let warmingFloors = false;

async function precacheFloorImages() {
  if (warmingFloors) return;
  warmingFloors = true;
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const url of FLOOR_IMAGES) {
      const existing = await cache.match(url);
      if (existing) continue;
      try {
        const response = await fetch(url);
        if (response && response.ok) {
          await cache.put(url, response.clone());
        }
      } catch (err) {
        // Ignore transient failure; will retry on next session or visit.
      }
    }
  } catch (err) {
  } finally {
    warmingFloors = false;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith("baggage-offline-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "WARMUP_FLOORS") {
    precacheFloorImages();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("index.html", copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = (await caches.match("index.html")) || (await caches.match("./"));
          return cached || Response.error();
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const fallback = await caches.match(request, { ignoreSearch: true });
          return fallback || Response.error();
        });
    })
  );
});
