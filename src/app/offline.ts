/**
 * Makes the installed app open with no signal. The service worker (public/sw.js) can
 * only keep files it sees being fetched, and on a first visit the app's own files load
 * before it is in charge. So once it is ready: load the screens that are normally
 * fetched on demand, then hand it the list of every app file this page has fetched.
 */
export function registerOfflineShell() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js");
    void navigator.serviceWorker.ready.then(async (registration) => {
      await Promise.allSettled([import("../features/live-session"), import("../features/sessions-history")]);
      const files = performance
        .getEntriesByType("resource")
        .map((entry) => new URL(entry.name))
        .filter((url) => url.origin === location.origin && /^\/(?:assets|icons)\//.test(url.pathname))
        .map((url) => url.pathname);
      registration.active?.postMessage({ type: "keep", files: ["/", "/manifest.webmanifest", ...new Set(files)] });
    });
  });
}
