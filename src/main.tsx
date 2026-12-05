import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerOfflineShell } from "./app/offline";
import { App } from "./app/providers";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./styles.css";
import { startOfflineAwareness } from "./shared/lib/offline-cache";

startOfflineAwareness();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Only in the built app: during development a service worker gets in the way of live reload.
registerOfflineShell();
