import { useConsent } from "./ConsentProvider";

/**
 * The wording a person agrees to before the camera is ever used. If this text changes
 * in substance, bump CAMERA_AI_CONSENT_VERSION in contracts/ so everyone is asked again.
 */
export function CameraConsent({ onDecline, onAgreed }: { onDecline: () => void; onAgreed: () => void }) {
  const { setCameraAi, saving, saveError } = useConsent();
  const agree = async () => {
    try {
      await setCameraAi(true);
    } catch {
      return; // saveError shows the message
    }
    onAgreed();
  };
  return (
    <section className="panel section" aria-labelledby="camera-consent-title">
      <h2 id="camera-consent-title">Before the assistant looks</h2>
      <ul className="plain-list">
        <li>
          <strong>The camera is on only while you switch it on.</strong> You see what it sees, and a "Camera on" label
          stays on screen.
        </li>
        <li>
          <strong>One photo goes to the AI model each time you ask something.</strong> It is used for that answer
          only. No photo or video is saved.
        </li>
        <li>
          <strong>Other people may be in view.</strong> Point the camera at your work, not at people, and tell anyone
          nearby.
        </li>
      </ul>
      <p className="note">
        The AI can misread what it sees, especially small print. Check anything that matters yourself. You can
        withdraw this OK at any time on the Account screen.
      </p>
      {saveError && (
        <p className="message" role="alert">
          Could not save your choice. Check your connection and try again.
        </p>
      )}
      <div className="call-controls">
        <button type="button" className="button secondary" onClick={onDecline}>
          Not now
        </button>
        <button type="button" className="button" disabled={saving} onClick={() => void agree()}>
          I agree
        </button>
      </div>
    </section>
  );
}
