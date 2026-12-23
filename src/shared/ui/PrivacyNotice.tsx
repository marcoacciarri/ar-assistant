/**
 * The privacy notice, in plain words. It describes what this code actually does; if
 * the behaviour changes, change this text with it. `contact` is whoever runs this copy
 * of the app (set with `npm run cf:setup -- --privacy-contact="…"`).
 */
export function PrivacyNotice({ contact, retentionDays }: { contact: string | null; retentionDays?: number }) {
  return (
    <details className="privacy-notice">
      <summary>Privacy notice</summary>
      <dl>
        <dt>Who is responsible</dt>
        <dd>
          {contact
            ? `${contact} runs this copy of the app and decides how it is used.`
            : "Whoever gave you this address runs this copy of the app and decides how it is used. Ask them for contact details."}
        </dd>
        <dt>What is processed, and why</dt>
        <dd>
          Your voice during a session, turned into text as you speak, so the assistant can answer. One photo per
          question while you have the camera switched on. The text of each conversation and its steps, so you can
          come back to them. A passkey (and a recovery email address if you add one) so you can sign in. Technical
          events from your device (such as "microphone started"), to fix faults. How long you talked and how many
          questions you asked today, to share the AI fairly; that count is deleted the next night. All of this rests on your consent
          or on providing the service you asked for.
        </dd>
        <dt>What is never kept</dt>
        <dd>Audio and photos. They are used for the answer and then gone.</dd>
        <dt>Who else handles it</dt>
        <dd>
          Cloudflare hosts the app and its database, and runs the speech and AI models that answer you, on behalf
          of whoever runs this copy. The app tells that service not to keep what was said. If you choose to download
          "Voice without signal", this app fetches an open speech model from Hugging Face (a public model library)
          and passes it to your phone; Hugging Face does not see your phone. What you say with no signal is
          understood on the phone and goes nowhere.
        </dd>
        <dt>How long it is kept</dt>
        <dd>
          Conversations and steps are deleted automatically
          {retentionDays ? ` ${retentionDays} days` : " a set number of days"} after a session starts (you can see
          and change this on the Account screen). A list of account actions, without any conversation content, is
          kept for a year. A copy on your own device, for use without signal, lasts up to a week; it and any
          questions you saved with no signal go when you sign out.
        </dd>
        <dt>Cookies</dt>
        <dd>One cookie keeps you signed in. There is no tracking and no advertising.</dd>
        <dt>Your choices</dt>
        <dd>
          On the Account screen you can download everything held about you, delete your whole account, and
          withdraw your consent to the microphone or the camera. A single session can be deleted from its own screen. You can also complain to your data
          protection authority.
        </dd>
        <dt>It is an AI</dt>
        <dd>You are talking to an AI system, not a person. It can be wrong; check anything that matters.</dd>
      </dl>
    </details>
  );
}
