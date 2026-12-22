import { useQuery } from "@tanstack/react-query";
import { aiStatusSchema } from "../../../contracts";
import { api } from "../../shared/lib/api";
import { Alert } from "../../shared/ui/Alert";

/** The next midnight UTC (when Cloudflare's daily allowance resets), as a local clock time. */
function nextUtcMidnight() {
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(reset);
}

type Props = {
  mic: string;
  camera: string;
  voiceError: string | null;
  connected: boolean;
  online: boolean;
};

/** Everything that can be wrong with a session, each said once and in plain words. */
export function SessionAlerts({ mic, camera, voiceError, connected, online }: Props) {
  // Only when something has gone wrong: ask the server whether the AI service itself is the reason.
  const aiStatus = useQuery({
    queryKey: ["ai-status", voiceError],
    queryFn: () => api("/ai-status", aiStatusSchema),
    enabled: Boolean(voiceError),
    staleTime: 60_000,
    retry: false,
    meta: { persist: false },
  }).data?.state;

  return (
    <>
      <Alert when={mic === "denied"}>The microphone is blocked for this site. Allow it in your browser's site settings, then start again.</Alert>
      <Alert when={mic === "unsupported"}>This browser cannot use the microphone here.</Alert>
      <Alert when={camera === "denied"}>The camera is blocked for this site. Allow it in your browser's site settings, then try again.</Alert>
      <Alert when={camera === "unavailable"}>The camera could not be started on this device.</Alert>
      <Alert when={Boolean(voiceError) && mic !== "denied" && online}>
        {aiStatus === "daily-limit"
          ? `The AI service has reached its free daily limit, so the assistant cannot listen or answer until it resets at ${nextUtcMidnight()}. Whoever runs this app can lift the limit by upgrading its Cloudflare plan.`
          : aiStatus === "unavailable"
            ? "The AI service is not responding right now. Try again in a minute."
            : voiceError}
      </Alert>
      {!connected && online && (
        <p className="message" role="status">
          <span className="spinner" />
          Connecting…
        </p>
      )}
    </>
  );
}
