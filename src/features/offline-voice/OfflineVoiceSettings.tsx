import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { SPEECH_MODEL_SIZE, speechModelDownloaded } from "./model";
import { loadSpeechModel, removeSpeechModel } from "./speechEngine";

/** The Account screen's switch for voice commands that work with no signal. */
export function OfflineVoiceSettings() {
  const [downloaded, setDownloaded] = useState(speechModelDownloaded);
  const [progress, setProgress] = useState(0);
  const download = useMutation({
    mutationFn: async () => {
      // Ask the phone not to clear this app's storage when space runs low.
      await navigator.storage?.persist?.().catch(() => false);
      try {
        await loadSpeechModel(setProgress);
      } catch (error) {
        // Record why, so the fault can be found without the person having to describe it.
        const message = `${error instanceof Error ? error.message : String(error)} | ${navigator.userAgent}`.slice(0, 400);
        void fetch("/api/client-errors", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ where: "offline-voice", message }),
        }).catch(() => {});
        throw error;
      }
    },
    onSuccess: () => setDownloaded(true),
  });
  const remove = useMutation({ mutationFn: removeSpeechModel, onSuccess: () => setDownloaded(false) });

  return (
    <section className="panel section">
      <h2>Voice without signal</h2>
      <p className="lead">
        {downloaded
          ? 'This phone can understand "next", "back" and "repeat" with no connection. What you say then never leaves the phone.'
          : `Download a small speech model (${SPEECH_MODEL_SIZE}) so this phone understands "next", "back" and "repeat" with no connection.`}
      </p>
      {!downloaded && (
        <p className="note">
          The download comes from Hugging Face, the public library where the model is published, which will see your
          phone's internet address. It is a one-time download; use Wi-Fi if you can. Your voice is not sent anywhere.
        </p>
      )}
      {download.isPending && (
        <p className="message" role="status">
          <span className="spinner" />
          Downloading… {Math.round(progress * 100)}%
        </p>
      )}
      {download.isError && (
        <p className="message" role="alert">
          The download did not finish. Check your connection and try again.
          <span className="error-detail">{download.error instanceof Error ? download.error.message : String(download.error)}</span>
        </p>
      )}
      {downloaded ? (
        <button type="button" className="button secondary" disabled={remove.isPending} onClick={() => remove.mutate()}>
          Remove from this phone
        </button>
      ) : (
        <button type="button" className="button secondary" disabled={download.isPending} onClick={() => download.mutate()}>
          Download for offline voice
        </button>
      )}
    </section>
  );
}
