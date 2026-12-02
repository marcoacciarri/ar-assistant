import { useSuspenseQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useAuth } from "../auth";
import { useCreateWorkSession, workSessionsQueryOptions } from "./queries";

const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const dayAndTime = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export default function HistoryPage() {
  const { tenantId, tenant } = useAuth();
  const { data: sessions } = useSuspenseQuery(workSessionsQueryOptions(tenantId));
  const create = useCreateWorkSession(tenantId);
  const [title, setTitle] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    create.mutate({ title: trimmed }, { onSuccess: () => setTitle("") });
  }

  return (
    <>
      <h1>Work sessions</h1>
      <form className="new-session" onSubmit={submit}>
        <label htmlFor="session-title">What are you working on?</label>
        <div className="field">
          <input
            id="session-title"
            type="text"
            maxLength={120}
            placeholder="e.g. Fix the kitchen tap"
            autoComplete="off"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button type="submit" className="button" disabled={create.isPending || !title.trim()}>
            Start
          </button>
        </div>
      </form>
      {create.isError && (
        <p className="message" role="alert">
          Could not start the session. Check your connection and try again.
        </p>
      )}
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
                <strong>{s.title}</strong>
                <span>
                  Started {dayAndTime.format(s.startedAt)} · kept until {day.format(s.expiresAt)}
                </span>
              </li>
            ))}
          </ul>
          <p className="note">Sessions are deleted automatically after {tenant.retentionDays} days.</p>
        </>
      )}
    </>
  );
}
