import { useCallback, useEffect, useRef, useState } from "react";

/** The browser's own speech recognition, where it has one (Safari and Chrome call it webkitSpeechRecognition). */
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type OfflineListening = "unsupported" | "off" | "listening" | "failed";

/**
 * Listens for short spoken commands with the phone's built-in speech recognition, for
 * when there is no connection to the assistant. Whether that works with no signal is up
 * to the phone: where it needs the network it fails, and the buttons remain. It only
 * ever starts from the person's own tap, and stops when the screen is left.
 */
export function useOfflineListening(onHeard: (said: string) => void) {
  const [state, setState] = useState<OfflineListening>(() => (recognitionClass() ? "off" : "unsupported"));
  const recognition = useRef<Recognition | null>(null);
  const wanted = useRef(false);
  const heard = useRef(onHeard);
  useEffect(() => {
    heard.current = onHeard;
  }, [onHeard]);

  const stop = useCallback(() => {
    wanted.current = false;
    recognition.current?.abort();
    recognition.current = null;
    setState((current) => (current === "listening" ? "off" : current));
  }, []);

  const start = useCallback(() => {
    const Class = recognitionClass();
    if (!Class) return;
    const instance = new Class();
    instance.lang = "en-US";
    instance.continuous = true;
    instance.interimResults = false;
    instance.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result?.isFinal && result[0]) heard.current(result[0].transcript);
      }
    };
    instance.onerror = (event) => {
      // "no-speech" and "aborted" are ordinary pauses; anything else means it cannot work here now.
      if (event.error === "no-speech" || event.error === "aborted") return;
      wanted.current = false;
      setState("failed");
    };
    // Phones end recognition after a short silence: keep going for as long as it is wanted.
    instance.onend = () => {
      if (!wanted.current) return;
      try {
        instance.start();
      } catch {
        wanted.current = false;
        setState("failed");
      }
    };
    recognition.current = instance;
    wanted.current = true;
    try {
      instance.start();
      setState("listening");
    } catch {
      wanted.current = false;
      setState("failed");
    }
  }, []);

  useEffect(() => stop, [stop]);
  return { state, start, stop };
}
