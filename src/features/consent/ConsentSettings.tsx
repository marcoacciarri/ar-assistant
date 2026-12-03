import { useConsent } from "./ConsentProvider";

/** The Account screen's section for seeing and withdrawing the voice + AI consent. */
export function ConsentSettings() {
  const { voiceAi, setVoiceAi, saving, saveError } = useConsent();
  return (
    <section className="panel section">
      <h2>Microphone and AI</h2>
      <p className="lead">
        {voiceAi
          ? "You agreed that, during a session, your microphone is on, what you say is sent to an AI model, and the text is kept for a limited time."
          : "You have not agreed to the microphone and AI being used. You will be asked when you start a session."}
      </p>
      {saveError && (
        <p className="message" role="alert">
          Could not save your choice. Check your connection and try again.
        </p>
      )}
      {voiceAi && (
        <button type="button" className="button secondary" disabled={saving} onClick={() => void setVoiceAi(false)}>
          Withdraw my agreement
        </button>
      )}
    </section>
  );
}
