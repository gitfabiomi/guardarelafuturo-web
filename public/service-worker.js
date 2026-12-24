// public/service-worker.js
const CACHE_VERSION = "gf-parghelia-v21";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const DATA_CACHE = `${CACHE_VERSION}-data`;

const APP_SHELL = [
  "/",
  "/index.html",
  "/style.css",
  "/i18n.js",
  "/app.js",
  "/manifest.webmanifest",
  "/logo.jpg",
  "/sfondo.png",
  "/scopri.webp",
  "/segnalazioni.webp",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png"
];

const NEVER_CACHE_PREFIXES = [
  "/areariservata",
  "/admin.html",
  "/admin.js",
  "/api/admin",
  "/api/login",
  "/api/logout",
  "/api/auth",
  "/api/invia",
  "/api/chat",
  "/api/foto/"
];

const CACHEABLE_API_PATHS = new Set([
  "/api/luoghi",
  "/api/contenuti"
]);

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      return Promise.allSettled(
        APP_SHELL.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => null)
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !key.startsWith(CACHE_VERSION))
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const pathname = url.pathname;

  // Divieto assoluto di caching per area admin, auth, invio e foto riservate
  if (
    NEVER_CACHE_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(prefix)
    )
  ) {
    return;
  }

  // API pubbliche cacheabili: Network-First con fallback offline
  if (CACHEABLE_API_PATHS.has(pathname)) {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(DATA_CACHE).then((cache) => cache.put(request, copy));
          }
          return networkResponse;
        })
        .catch(() =>
          caches.match(request).then((cached) => {
            if (cached) return cached;
            return new Response(
              JSON.stringify({
                ok: false,
                offline: true,
                errore: "Connessione assente."
              }),
              {
                status: 503,
                headers: { "Content-Type": "application/json" }
              }
            );
          })
        )
    );
    return;
  }

  // Altre eventuali chiamate /api/* non esplicitamente ammesse: network-only
  if (pathname.startsWith("/api/")) {
    return;
  }

  // Navigazione pagine pubbliche: Network-First con fallback a /index.html
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok) {
            const copy = networkResponse.clone();
            caches.open(STATIC_CACHE).then((cache) =>
              cache.put("/index.html", copy)
            );
          }
          return networkResponse;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) => cached || caches.match("/index.html")
          )
        )
    );
    return;
  }

  // Asset statici pubblici: Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.ok &&
            networkResponse.type === "basic"
          ) {
            const copy = networkResponse.clone();
            caches.open(STATIC_CACHE).then((cache) =>
              cache.put(request, copy)
            );
          }
          return networkResponse;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
