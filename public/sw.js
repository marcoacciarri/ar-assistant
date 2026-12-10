// Service worker: lets the app open from the home screen even with no signal.
// It keeps only the app's own files (the "shell"). It never touches /api or
// /agents, so nothing personal is ever stored by it.
const CACHE = "shell-v2";
// Stored files are matched by address alone. Their names carry a fingerprint of their
// content, so the same address is always the same file, whatever headers the request has;
// without this a copy stored one way (for example by the "keep" message) is not found.
const ANY_HEADERS = { ignoreVary: true };

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/agents/")) return;

  // Opening the app: the network's copy when there is one, else the last one seen.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put("/", copy)));
          }
          return response;
        })
        .catch(() => caches.match("/", ANY_HEADERS).then((cached) => cached ?? Response.error())),
    );
    return;
  }

  // Scripts, styles, fonts and icons have a fingerprint in their name: once fetched, reuse.
  // /ort is the on-device speech engine: it changes only with a new build, whose "keep"
  // message replaces nothing here, so it is refreshed by the cache name below changing.
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/ort/")) {
    event.respondWith(
      caches.match(request, ANY_HEADERS).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
            }
            return response;
          }),
      ),
    );
  }
});

// The page hands over the list of app files it has loaded (see src/app/offline.ts), so
// that the very first visit already leaves a complete copy for opening with no signal.
self.addEventListener("message", (event) => {
  const { type, files } = event.data ?? {};
  if (type !== "keep" || !Array.isArray(files)) return;
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(
        files
          .filter((path) => typeof path === "string" && /^\/(?:$|manifest\.webmanifest$|assets\/|icons\/|ort\/)/.test(path))
          .map(async (path) => {
            if (path !== "/" && (await cache.match(path, ANY_HEADERS))) return;
            const response = await fetch(path).catch(() => null);
            if (response?.ok) await cache.put(path, response);
          }),
      ),
    ),
  );
});
