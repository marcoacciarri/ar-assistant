import { useSuspenseQuery } from "@tanstack/react-query";
import { useAuth } from "../auth";
import { useCreateWorkSession, workSessionsQueryOptions } from "./queries";

export default function HistoryPage() {
  const { tenantId } = useAuth();
  const { data: sessions } = useSuspenseQuery(workSessionsQueryOptions(tenantId));
  const create = useCreateWorkSession(tenantId);

  return (
    <section>
      <h1>History</h1>
      <button
        type="button"
        disabled={create.isPending}
        onClick={() => create.mutate({ title: `Session ${new Date().toLocaleString()}` })}
      >
        New session
      </button>
      {create.isError && <p role="alert">Could not create the session.</p>}
      {sessions.length === 0 ? (
        <p>No sessions yet.</p>
      ) : (
        <ul>
          {sessions.map((s) => (
            <li key={s.id}>
              {s.title} <small>kept until {new Date(s.expiresAt).toLocaleDateString()}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
