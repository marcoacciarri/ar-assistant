import { useState, type FormEvent } from "react";
import type { WorkSession } from "../../../contracts";
import { useAuth } from "../auth";
import { useCreateWorkSession } from "./queries";

/** "What are you working on?" Creates a work session and hands it to the caller. */
export function NewSessionForm({ onCreated }: { onCreated?: (session: WorkSession) => void }) {
  const { tenantId } = useAuth();
  const create = useCreateWorkSession(tenantId);
  const [title, setTitle] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    create.mutate(
      { title: trimmed },
      {
        onSuccess: (session) => {
          setTitle("");
          onCreated?.(session);
        },
      },
    );
  }

  return (
    <>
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
    </>
  );
}
