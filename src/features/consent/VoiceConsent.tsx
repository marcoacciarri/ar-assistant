import { useAuth } from "../auth";
import { useConsent } from "./ConsentProvider";

/**
 * The wording a person agrees to before the microphone is ever used. If this text
 * changes in substance, bump VOICE_AI_CONSENT_VERSION in contracts/ so everyone is asked again.
 */
export function VoiceConsent() {
  const { tenant } = useAuth();
  const { setVoiceAi, saving, saveError } = useConsent();
  return (
    <section className="panel section" aria-labelledby="consent-title">
      <h2 id="consent-title">Before you start talking</h2>
      <p className="lead">You will be talking to an AI, not a person. To help you, this app needs your OK for the following.</p>
      <ul className="plain-list">
        <li>
          <strong>Your microphone is on during a session.</strong> The sound is turned into text as you speak and is
          not saved.
        </li>
        <li>
          <strong>What you say is sent to an AI model</strong> to work out an answer, and the answer is read out to
          you by a computer voice.
        </li>
        <li>
          <strong>The text of the conversation is kept for {tenant.retentionDays} days</strong>, then deleted
          automatically. Only you can see it.
        </li>
        <li>
          <strong>Other people nearby may be heard.</strong> Let them know, or mute the microphone.
        </li>
      </ul>
      <p className="note">
        The AI can be wrong. Do not rely on it for electrical, gas or structural work without checking. You can
        withdraw this OK at any time on the Account screen.
      </p>
      {saveError && (
        <p className="message" role="alert">
          Could not save your choice. Check your connection and try again.
        </p>
      )}
      <button type="button" className="button" disabled={saving} onClick={() => void setVoiceAi(true)}>
        I agree
      </button>
    </section>
  );
}
