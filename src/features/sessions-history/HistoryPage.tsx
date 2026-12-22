import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useOnline } from "../../shared/hooks/useOnline";
import { useAuth } from "../auth";
import { NewSessionForm } from "./NewSessionForm";
import { workSessionsQueryOptions } from "./queries";

const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const dayAndTime = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function HistoryPage() {
  const { tenantId } = useAuth();
  const online = useOnline();
  const queryClient = useQueryClient();
  // With no signal and no copy on this device there is nothing to wait for: say so, instead of "Loading…" for ever.
  const nothingToShow = !online && queryClient.getQueryData(workSessionsQueryOptions(tenantId).queryKey) === undefined;
  return (
    <>
      <h1>Work sessions</h1>
      {nothingToShow ? (
        <p className="lead">You are offline, and your sessions have not been saved on this device yet. They will appear once you are back online.</p>
      ) : (
        <>
          <NewSessionForm />
          <SessionList />
        </>
      )}
    </>
  );
}

function SessionList() {
  const { tenantId, tenant } = useAuth();
  const { data: sessions } = useSuspenseQuery(workSessionsQueryOptions(tenantId));
  if (sessions.length === 0) {
    return (
      <div className="empty">
        <strong>Nothing here yet</strong>
        <span>
          Name the job you're about to do and start your first session. It's kept for {tenant.retentionDays} days, then
          deleted.
        </span>
      </div>
    );
  }
  return (
    <>
      <ul className="panel sessions">
        {sessions.map((s) => (
          <li key={s.id}>
            <Link to="/session/$sessionId" params={{ sessionId: s.id }}>
              <strong>{s.title}</strong>
              <span>
                Started {dayAndTime.format(s.startedAt)} · kept until {day.format(s.expiresAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="note">Sessions are deleted automatically after {tenant.retentionDays} days.</p>
    </>
  );
}
