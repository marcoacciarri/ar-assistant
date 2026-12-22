import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Alert } from "../../shared/ui/Alert";
import { useAuth } from "../auth";
import { useDeleteWorkSession } from "../sessions-history";

/** Two taps, so a session is never deleted by a slip of the thumb. */
export function DeleteSession({ sessionId }: { sessionId: string }) {
  const { tenantId } = useAuth();
  const navigate = useNavigate();
  const remove = useDeleteWorkSession(tenantId);
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className="link-button delete-session" onClick={() => setConfirming(true)}>
        Delete this session
      </button>
    );
  }
  return (
    <div className="delete-session">
      <Alert>
        {remove.isError ? "Could not delete it. Check your connection and try again." : "Delete this session, its conversation and its steps? This cannot be undone."}
      </Alert>
      <div className="call-controls">
        <button type="button" className="button secondary" onClick={() => setConfirming(false)}>
          Keep it
        </button>
        <button
          type="button"
          className="button danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(sessionId, { onSuccess: () => void navigate({ to: "/history" }) })}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
