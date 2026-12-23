import { useQuery } from "@tanstack/react-query";
import { aiStatusSchema } from "../../../contracts";
import { api } from "../../shared/lib/api";
import { nextUtcMidnight } from "../../shared/lib/utc-midnight";
import { Alert } from "../../shared/ui/Alert";

type Props = {
  mic: string;
  camera: string;
  voiceError: string | null;
  connected: boolean;
  online: boolean;
  /** Which of this account's daily limits has been reached, if any. */
  limit: "voice" | "answers" | null;
};

/** Everything that can be wrong with a session, each said once and in plain words. */
export function SessionAlerts({ mic, camera, voiceError, connected, online, limit }: Props) {
  // Only when something has gone wrong: ask the server whether the AI service itself is the reason.
  const aiStatus = useQuery({
    queryKey: ["ai-status", voiceError],
    queryFn: () => api("/ai-status", aiStatusSchema),
    enabled: Boolean(voiceError) && !limit,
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
      <Alert when={limit === "voice"}>
        {`You have used today's talking time for this account. You can still type, and your steps still work. It starts again at ${nextUtcMidnight()}.`}
      </Alert>
      <Alert when={limit === "answers"}>
        {`You have used today's answers for this account. Your steps still work. It starts again at ${nextUtcMidnight()}.`}
      </Alert>
      {/* A refused call also reports an error; the limit above already says why. */}
      <Alert when={Boolean(voiceError) && !limit && mic !== "denied" && online}>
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
