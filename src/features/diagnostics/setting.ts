/**
 * Whether this device records technical details of voice sessions (never what is said)
 * for fault-finding. Off unless the person switches it on, on this device only; it is
 * a setting about the device, not personal data, so signing out leaves it alone.
 */
const KEY = "voice-diagnostics";

export function diagnosticsEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setDiagnosticsEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage refused (private browsing): the switch simply does not stick.
  }
}
