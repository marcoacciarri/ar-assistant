import { useCallback, useEffect, useRef, useState } from "react";
import { speechModelDownloaded } from "./model";
import { listenForPhrases } from "./phrases";
import { loadSpeechModel, transcribe } from "./speechEngine";
import { useBrowserSpeech } from "./useBrowserSpeech";

export type OfflineEars = {
  /** "device": the downloaded model. "browser": the phone's own recognition, which may need the network. */
  engine: "device" | "browser";
  state: "unsupported" | "off" | "starting" | "listening" | "failed";
  start: () => void;
  stop: () => void;
};

/** How long after the phone stops reading aloud its echo may still be in the room. */
const ECHO_MS = 800;

/**
 * Hears short spoken phrases while the assistant cannot be reached. With the speech
 * model downloaded it runs entirely on the phone; otherwise it falls back to the
 * phone's built-in recognition. Starts only from the person's own tap, never hears the
 * phone's own voice as theirs, and stops when the screen is left.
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

  const browser = useBrowserSpeech(
    useCallback(
      (said: string) => {
        if (!phoneIsTalking()) heard.current(said);
      },
      [phoneIsTalking],
    ),
  );

  const [onDevice] = useState(speechModelDownloaded);
  const [state, setState] = useState<OfflineEars["state"]>("off");
  const stopListening = useRef<(() => void) | null>(null);
  const wanted = useRef(false);

  const stop = useCallback(() => {
    wanted.current = false;
    stopListening.current?.();
    stopListening.current = null;
    setState((current) => (current === "failed" ? current : "off"));
  }, []);

  const start = useCallback(() => {
    wanted.current = true;
    setState("starting");
    void (async () => {
      try {
        await loadSpeechModel();
        const release = await listenForPhrases((audio) => {
          void transcribe(audio).then((said) => {
            if (said && wanted.current && !phoneIsTalking()) heard.current(said);
          });
        }, phoneIsTalking);
        if (!wanted.current) return release();
        stopListening.current = release;
        setState("listening");
      } catch {
        wanted.current = false;
        setState("failed");
      }
    })();
  }, [phoneIsTalking]);

  useEffect(() => stop, [stop]);

  if (onDevice) return { engine: "device", state, start, stop };
  return { engine: "browser", state: browser.state, start: browser.start, stop: browser.stop };
}
