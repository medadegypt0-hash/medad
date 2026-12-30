/* MIDAD service worker — installability, static assets, and branded offline fallback.
   Never caches API responses or HTML pages so pricing, stock, and order status stay live. */
const CACHE = "midad-static-v4";
const OFFLINE_URL = "/offline.html";
const PRECACHE = [
  "/manifest.webmanifest",
  "/offline.html",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(PRECACHE))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network first. A sleeping free instance can drop the first request
  // even though the shopper is online, so the worker tries again before it shows the offline
  // card — the card used to appear on a slow wake-up and left the shopper stuck.
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            return await fetch(req);
          } catch (err) {
            if (attempt === 2 || self.navigator.onLine === false) break;
            await new Promise((resolve) => setTimeout(resolve, 1500 + attempt * 2000));
          }
        }
        const cache = await caches.open(CACHE);
        return (await cache.match(OFFLINE_URL)) || Response.error();
      })()
    );
    return;
  }

  // Static immutable assets, local images, and icons: cache-first
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/images/")
  ) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      })
    );
  }
});
