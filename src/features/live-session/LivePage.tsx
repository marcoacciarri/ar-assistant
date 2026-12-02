import { Link } from "@tanstack/react-router";
import { useAuth } from "../auth";

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** Home screen. The hands-free voice + camera view replaces this in Phase 2 and 3 of the plan. */
export default function LivePage() {
  const { tenant, role } = useAuth();
  return (
    <>
      <h1>You're signed in.</h1>
      <p className="lead">
        This is your private workspace. Voice and camera arrive in the next phase; for now you can start and keep track
        of work sessions.
      </p>
      <dl className="panel facts">
        <div>
          <dt>Workspace</dt>
          <dd>{tenant.name}</dd>
        </div>
        <div>
          <dt>Your role</dt>
          <dd>{capitalise(role)}</dd>
        </div>
        <div>
          <dt>AI model</dt>
          <dd>{capitalise(tenant.modelProvider)}</dd>
        </div>
        <div>
          <dt>Transcripts kept</dt>
          <dd>{tenant.retentionDays} days</dd>
        </div>
        <div>
          <dt>Audio and images</dt>
          <dd>Never stored</dd>
        </div>
      </dl>
      <Link to="/history" className="button push-down">
        Start a work session
      </Link>
    </>
  );
}
