import { useEffect, useState } from "react";

/** Chrome and Android fire this when the app can be installed; it is not in the standard typings. */
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);

/**
 * How this device can put the app on its home screen:
 * - "installed": it is already running from the home screen
 * - "prompt": the browser offers an install dialog; call `install()`
 * - "ios": iPhone/iPad have no dialog, only Share → Add to Home Screen
 * - "unavailable": this browser offers nothing (or not yet)
 */
export function useInstallPrompt() {
  const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const state = installed ? "installed" : event ? "prompt" : isIos() ? "ios" : "unavailable";
  const install = async () => {
    if (!event) return;
    await event.prompt();
    setEvent(null);
  };
  return { state, install } as const;
}
