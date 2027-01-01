/* MIDAD service worker — installability, static assets, catalogue cache, offline fallback.
   HTML and orders stay network-only. Catalogue JSON is served from cache first so a sleeping
   free instance never blocks the first paint, then refreshed in the background. */
const CACHE = "midad-static-v5";
const DATA_CACHE = "midad-data-v1";
const OFFLINE_URL = "/offline.html";
const DATA_FRESH_MS = 10 * 60 * 1000;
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
        Promise.all(
          keys
            .filter((k) => k !== CACHE && k !== DATA_CACHE)
            .map((k) => caches.delete(k))
        )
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

  // Catalogue JSON: cache first, refresh in the background. This is the difference between a
  // storefront that opens in 300ms and one that sits blank while Render wakes the instance.
  if (url.pathname === "/api/editions" || url.pathname === "/api/config/public") {
    const cacheP = caches.open(DATA_CACHE);
    const network = (async () => {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const cache = await cacheP;
          const body = await res.clone().arrayBuffer();
          await cache.put(
            req,
            new Response(body, {
              status: 200,
              headers: {
                "content-type": res.headers.get("content-type") || "application/json",
                "x-cached-at": String(Date.now()),
              },
            })
          );
        }
        return res;
      } catch (err) {
        return null;
      }
    })();
    event.waitUntil(network);
    event.respondWith(
      (async () => {
        const cache = await cacheP;
        const hit = await cache.match(req);
        const cachedAt = Number((hit && hit.headers.get("x-cached-at")) || 0);
        if (hit && Date.now() - cachedAt < DATA_FRESH_MS) return hit;
        const res = await network;
        if (res) return res;
        return (
          hit ||
          new Response('{"error":"offline"}', {
            status: 503,
            headers: { "content-type": "application/json" },
          })
        );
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
