import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Alert } from "../../shared/ui/Alert";
import { useAuth } from "../auth";
import { useCreateWorkSession } from "./queries";

/** "What are you working on?" Creates a work session and opens it. */
export function NewSessionForm() {
  const { tenantId } = useAuth();
  const navigate = useNavigate();
  const create = useCreateWorkSession(tenantId);
  const [title, setTitle] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    create.mutate({ title: trimmed }, { onSuccess: (session) => void navigate({ to: "/session/$sessionId", params: { sessionId: session.id } }) });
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
      <Alert when={create.isError}>Could not start the session. Check your connection and try again.</Alert>
    </>
  );
}
