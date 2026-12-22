import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";

/** What the browser says about this site's use of the microphone. */
type MicPermission = "unknown" | "prompt" | "granted" | "denied" | "unsupported";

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
 * Whether the microphone may be used. Asked of the browser, not the server, and asked
 * again whenever the app comes back into view: returning from the browser's settings is
 * the usual way a blocked microphone gets unblocked. It never switches the microphone on.
 */
export function useMicPermission() {
  const { data: mic = "unknown", refetch } = useQuery({
    queryKey: ["mic-permission"],
    queryFn: readMicPermission,
    staleTime: 0,
    refetchOnWindowFocus: "always",
    networkMode: "always",
    meta: { persist: false },
  });
  /** Call after trying to use the microphone, so the state is right where the browser cannot be asked beforehand. */
  const refreshMic = useCallback(async () => (await refetch()).data ?? "unknown", [refetch]);
  return { mic, refreshMic };
}
