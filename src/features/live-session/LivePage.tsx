import { useAuth } from "../auth";

/** Placeholder for the hands-free voice + camera screen (Phase 2 and 3 of the plan). */
export default function LivePage() {
  const { tenant } = useAuth();
  return (
    <section>
      <h1>Assistant</h1>
      <p>
        Workspace: {tenant.name}. AI model: {tenant.modelProvider}. Transcripts kept {tenant.retentionDays} days.
      </p>
      <p>Voice and camera arrive in the next phase.</p>
    </section>
  );
}
