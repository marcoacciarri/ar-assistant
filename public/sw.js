// Service worker: lets the app open from the home screen even with no signal.
// It keeps only the app's own files (the "shell"). It never touches /api or
// /agents, so nothing personal is ever stored by it.
const SHELL = "shell-";
const CACHE = SHELL + "v2";
/** How long opening the app waits for the network before showing the copy it already has. */
const OPEN_WAIT_MS = 4000;
// Stored files are matched by address alone. Their names carry a fingerprint of their
// content, so the same address is always the same file, whatever headers the request has;
// without this a copy stored one way (for example by the "keep" message) is not found.
const ANY_HEADERS = { ignoreVary: true };

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only this worker's own older stores. Other stores on this origin are not its to
      // delete: the downloaded speech model lives in one.
      .then((names) => Promise.all(names.filter((n) => n.startsWith(SHELL) && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/agents/")) return;

  // Opening the app: the network's copy when there is one (and it comes soon), else the last one seen.
  if (request.mode === "navigate") {
    const saved = () => caches.match("/", ANY_HEADERS);
    const network = fetch(request).then((response) => {
      // Only the app's page itself is kept as "the app": a link straight to an icon or
      // the manifest is also a navigation, and must not take its place.
      if (response.ok && (response.headers.get("Content-Type") ?? "").startsWith("text/html")) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put("/", copy)));
      }
      return response;
    });
    // A connection that is up but dead would otherwise hold the app on a blank screen for a minute.
    const patience = new Promise((resolve) => setTimeout(resolve, OPEN_WAIT_MS, null));
    event.respondWith(
      Promise.race([network, patience])
        .then((response) => response ?? saved().then((cached) => cached ?? network))
        .catch(() => saved().then((cached) => cached ?? Response.error())),
    );
    return;
  }

  // Scripts, styles, fonts and icons have a fingerprint in their name: once fetched, reuse.
  // /ort is the on-device speech engine, whose address carries its version.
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
// The same list says what is no longer needed: files of earlier versions of the app are
// removed, so the store does not grow with every update.
const KEEPABLE = /^\/(?:$|manifest\.webmanifest$|assets\/|icons\/|ort\/)/;
const VERSIONED = /^\/(?:assets|ort)\//;
self.addEventListener("message", (event) => {
  const { type, files } = event.data ?? {};
  if (type !== "keep" || !Array.isArray(files)) return;
  // Judged on the address as the browser will really fetch it ("/assets/../api/me" is not an app file).
  const wanted = new Set();
  for (const file of files) {
    if (typeof file !== "string") continue;
    const url = new URL(file, self.location.origin);
    if (url.origin === self.location.origin && KEEPABLE.test(url.pathname)) wanted.add(url.pathname + url.search);
  }
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await Promise.all(
        [...wanted].map(async (path) => {
          if (path !== "/" && (await cache.match(path, ANY_HEADERS))) return;
          const response = await fetch(path).catch(() => null);
          if (response?.ok) await cache.put(path, response);
        }),
      );
      // Only with a connection (so nothing needed offline is thrown away on a partial
      // list) and only when the list really is this version's files.
      if (!self.navigator.onLine || ![...wanted].some((path) => VERSIONED.test(path))) return;
      for (const kept of await cache.keys()) {
        const url = new URL(kept.url);
        if (VERSIONED.test(url.pathname) && !wanted.has(url.pathname + url.search)) await cache.delete(kept);
      }
    }),
  );
});
