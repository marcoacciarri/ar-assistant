import { useConsent } from "./ConsentProvider";

/** The Account screen's sections for seeing and withdrawing the microphone and camera consents. */
export function ConsentSettings() {
  const { voiceAi, setVoiceAi, cameraAi, setCameraAi, saving, saveError } = useConsent();
  return (
    <>
      <section className="panel section">
        <h2>Microphone and AI</h2>
        <p className="lead">
          {voiceAi
            ? "You agreed that, during a session, your microphone is on, what you say is sent to an AI model, and the text is kept for a limited time."
            : "You have not agreed to the microphone and AI being used. You will be asked when you start a session."}
        </p>
        <p className="note">
          So that your sessions open with no signal, this device keeps a copy of their text and steps for up to a
          week. Signing out removes it.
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
      <section className="panel section">
        <h2>Camera and AI</h2>
        <p className="lead">
          {cameraAi
            ? "You agreed that, while you have the camera switched on, one photo is sent to an AI model with each question. Photos are not saved."
            : "You have not agreed to the camera being used. You will be asked the first time you switch it on."}
        </p>
        {cameraAi && (
          <button type="button" className="button secondary" disabled={saving} onClick={() => void setCameraAi(false)}>
            Withdraw my agreement
          </button>
        )}
      </section>
    </>
  );
}
