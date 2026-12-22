import { useCallback, useEffect, useRef, useState } from "react";
import { speechModelDownloaded } from "./model";
import { listenForPhrases } from "./phrases";
import { loadSpeechModel, transcribe } from "./speechEngine";

type OfflineEars = {
  /** False until the speech model has been downloaded on this device (Account screen). */
  available: boolean;
  state: "off" | "starting" | "listening" | "failed";
  start: () => void;
  stop: () => void;
};

/** How long after the phone stops reading aloud its echo may still be in the room. */
const ECHO_MS = 800;

/**
 * Hears short spoken phrases while the assistant cannot be reached, entirely on the
 * phone, using the downloaded speech model; without the model there is no offline
 * listening (the phone's built-in recognition would send the sound to its maker).
 * Starts only from the person's own tap, never hears the phone's own voice as theirs,
 * and stops when the screen is left.
 */
export function useOfflineEars(onHeard: (said: string) => void): OfflineEars {
  const heard = useRef(onHeard);
  useEffect(() => {
    heard.current = onHeard;
  }, [onHeard]);

  // Is the phone itself talking (reading a step aloud), or did it only just stop?
  const lastSpoke = useRef(0);
  const phoneIsTalking = useCallback(() => {
    if (typeof speechSynthesis !== "undefined" && speechSynthesis.speaking) lastSpoke.current = Date.now();
    return Date.now() - lastSpoke.current < ECHO_MS;
  }, []);

  const [available] = useState(speechModelDownloaded);
  const [state, setState] = useState<OfflineEars["state"]>("off");
  const stopListening = useRef<(() => void) | null>(null);
  // Each start gets a number; stopping, or starting again, makes every earlier number stale.
  // Getting ready takes seconds, and a start that finishes after it was stopped must let go
  // of the microphone instead of becoming a second, unstoppable listener.
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current++;
    stopListening.current?.();
    stopListening.current = null;
    setState((current) => (current === "failed" ? current : "off"));
  }, []);

  const start = useCallback(() => {
    stop();
    const mine = run.current;
    const current = () => run.current === mine;
    setState("starting");
    void (async () => {
      try {
        await loadSpeechModel();
        if (!current()) return;
        const release = await listenForPhrases((audio) => {
          void transcribe(audio).then((said) => {
            if (said && current() && !phoneIsTalking()) heard.current(said);
          });
        }, phoneIsTalking);
        if (!current()) return release();
        stopListening.current = release;
        setState("listening");
      } catch {
        if (current()) setState("failed");
      }
    })();
  }, [phoneIsTalking, stop]);

  useEffect(() => stop, [stop]);

  return { available, state, start, stop };
}
