import { useNavigate } from "@tanstack/react-router";
import { useAuth } from "../auth";
import { NewSessionForm } from "../sessions-history";

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Home: say what the job is and start talking. */
export default function LivePage() {
  const { tenant } = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <h1>What's the job?</h1>
      <p className="lead">Name it, then talk it through hands-free. The assistant listens and answers out loud.</p>
      <NewSessionForm onCreated={(session) => void navigate({ to: "/session/$sessionId", params: { sessionId: session.id } })} />
      <dl className="panel facts push-down">
        <div>
          <dt>AI model</dt>
          <dd>{capitalise(tenant.modelProvider)}</dd>
        </div>
        <div>
          <dt>Conversation text kept</dt>
          <dd>{tenant.retentionDays} days</dd>
        </div>
        <div>
          <dt>Audio and images</dt>
          <dd>Never stored</dd>
        </div>
      </dl>
    </>
  );
}
