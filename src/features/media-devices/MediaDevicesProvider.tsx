import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

/** What the browser says about this site's use of the microphone. */
export type MicPermission = "unknown" | "prompt" | "granted" | "denied" | "unsupported";

type MediaDevices = {
  mic: MicPermission;
  /** Call after trying to use the microphone, so the state is right where the browser cannot be asked. */
  refreshMic: () => Promise<MicPermission>;
};

const MediaDevicesContext = createContext<MediaDevices | null>(null);

async function readMicPermission(): Promise<MicPermission> {
  if (!navigator.mediaDevices?.getUserMedia) return "unsupported";
  try {
    // Safari on older iPhones cannot be asked: stay "unknown" and find out on first use.
    const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
    return status.state;
  } catch {
    return "unknown";
  }
}

/**
 * Knows whether the microphone (and, from Phase 3, the camera) may be used. It never
 * switches a device on by itself: that only happens when the person starts a session.
 */
export function MediaDevicesProvider({ children }: { children: ReactNode }) {
  const [mic, setMic] = useState<MicPermission>("unknown");
  const refreshMic = useCallback(async () => {
    const state = await readMicPermission();
    setMic(state);
    return state;
  }, []);

  useEffect(() => {
    let current = true;
    const read = () => void readMicPermission().then((state) => current && setMic(state));
    read();
    // Coming back from the browser's settings is the usual way a blocked mic gets unblocked.
    const onVisible = () => document.visibilityState === "visible" && read();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const value = useMemo(() => ({ mic, refreshMic }), [mic, refreshMic]);
  return <MediaDevicesContext value={value}>{children}</MediaDevicesContext>;
}

export function useMediaDevices(): MediaDevices {
  const media = use(MediaDevicesContext);
  if (!media) throw new Error("useMediaDevices must be used inside <MediaDevicesProvider>");
  return media;
}
