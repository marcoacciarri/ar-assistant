import { useSyncExternalStore } from "react";

/** Chrome and Android fire this when the app can be installed; it is not in the standard typings. */
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);

// The browser offers installation once, shortly after the page loads, whichever screen
// is showing. So the offer is caught here, when the app starts, and kept until the
// Account screen (the only place that shows it) is opened.
let offer: BeforeInstallPromptEvent | null = null;
let installed = isStandalone();
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((watch) => watch());
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  offer = event as BeforeInstallPromptEvent;
  changed();
});
window.addEventListener("appinstalled", () => {
  installed = true;
  offer = null;
  changed();
});
const subscribe = (watch: () => void) => {
  watchers.add(watch);
  return () => void watchers.delete(watch);
};
const read = () => (installed ? "installed" : offer ? "prompt" : isIos() ? "ios" : "unavailable");

/**
 * How this device can put the app on its home screen:
 * - "installed": it is already running from the home screen
 * - "prompt": the browser offers an install dialog; call `install()`
 * - "ios": iPhone/iPad have no dialog, only Share → Add to Home Screen
 * - "unavailable": this browser offers nothing (or not yet)
 */
export function useInstallPrompt() {
  const state = useSyncExternalStore(subscribe, read);
  const install = async () => {
    if (!offer) return;
    await offer.prompt();
    // An offer can be used once.
    offer = null;
    changed();
  };
  return { state, install } as const;
}
