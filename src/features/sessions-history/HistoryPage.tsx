import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useAuth } from "../auth";
import { NewSessionForm } from "./NewSessionForm";
import { workSessionsQueryOptions } from "./queries";

const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const dayAndTime = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function HistoryPage() {
  const { tenantId, tenant } = useAuth();
  const { data: sessions } = useSuspenseQuery(workSessionsQueryOptions(tenantId));
  const navigate = useNavigate();

  return (
    <>
      <h1>Work sessions</h1>
      <NewSessionForm onCreated={(s) => void navigate({ to: "/session/$sessionId", params: { sessionId: s.id } })} />
      {sessions.length === 0 ? (
        <div className="empty">
          <strong>Nothing here yet</strong>
          <span>
            Name the job you're about to do and start your first session. It's kept for {tenant.retentionDays} days,
            then deleted.
          </span>
        </div>
      ) : (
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
      )}
    </>
  );
}
