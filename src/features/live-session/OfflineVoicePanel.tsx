import { MicIcon, MicOffIcon } from "../../shared/ui/icons";
import type { useOfflineEars } from "../offline-voice";

/** Shown while the assistant cannot be reached: listening on the phone itself, if the speech model is there. */
export function OfflineVoicePanel({ ears, lastHeard }: { ears: ReturnType<typeof useOfflineEars>; lastHeard: string }) {
  if (!ears.available) {
    return (
      <p className="note">
        To use your voice with no signal, download "Voice without signal" on the Account screen while you are online.
        Until then the step buttons work, and typed questions are saved for later.
      </p>
    );
  }
  const busy = ears.state === "listening" || ears.state === "starting";
  return (
    <div className="offline-voice">
      {busy ? (
        <button type="button" className="button secondary" onClick={ears.stop}>
          <MicOffIcon />
          {ears.state === "starting" ? "Getting ready…" : "Stop listening"}
        </button>
      ) : (
        <button type="button" className="button secondary" onClick={ears.start}>
          <MicIcon />
          Listen without signal
        </button>
      )}
      <p className="note" role="status">
        {ears.state === "listening" &&
          (lastHeard ? `Heard: "${lastHeard}"` : 'Listening on this phone only. Say "next", "back" or "repeat", or ask something to save it for later.')}
        {ears.state === "failed" && "Could not start listening. Check that the microphone is allowed, or use the buttons."}
        {ears.state === "off" && "Understands you on this phone itself. Nothing is sent anywhere."}
      </p>
    </div>
  );
}
