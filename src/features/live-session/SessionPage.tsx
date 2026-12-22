import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useOnline } from "../../shared/hooks/useOnline";
import { ApiError } from "../../shared/lib/api";
import { useAuth } from "../auth";
import { useConsent, VoiceConsent } from "../consent";
import { workSessionQueryOptions } from "../sessions-history";
import { Conversation } from "./Conversation";
import { DeleteSession } from "./DeleteSession";

const BackToHistory = () => (
  <Link to="/history" className="button secondary">
    Back to history
  </Link>
);

/** One work session: its title, then the conversation (or the consent that must come first). */
export default function SessionPage({ sessionId }: { sessionId: string }) {
  const { tenantId } = useAuth();
  const consent = useConsent();
  const session = useQuery(workSessionQueryOptions(tenantId, sessionId));
  const online = useOnline();

  // A saved copy is shown even if refreshing it just failed (no signal): only the server
  // answering "no such session" means it is really gone.
  if (session.data) {
    return (
      <>
        <h1 className="session-title">{session.data.title}</h1>
        {/* Until it is known what was agreed, wait: do not ask someone who has already said yes. */}
        {!consent.known ? (
          <p className="status" role="status">
            Loading…
          </p>
        ) : consent.voiceAi ? (
          <Conversation sessionId={sessionId} />
        ) : (
          <VoiceConsent />
        )}
        {online && <DeleteSession sessionId={sessionId} />}
      </>
    );
  }
  if (session.isPending && !online) {
    return (
      <>
        <h1>Not saved on this device</h1>
        <p className="lead">You are offline, and this session has not been opened on this device before.</p>
        <BackToHistory />
      </>
    );
  }
  if (session.isPending) {
    return (
      <p className="status" role="status">
        Loading…
      </p>
    );
  }
  const gone = session.error instanceof ApiError && session.error.status === 404;
  return (
    <>
      <h1>{gone ? "Session not found" : "Could not open this session"}</h1>
      <p className="lead">{gone ? "It may have been deleted after its keep-until date." : "Check your connection and try again."}</p>
      <BackToHistory />
    </>
  );
}
