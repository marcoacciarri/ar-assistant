import { useQuery } from "@tanstack/react-query";
import type { Usage } from "../../../contracts";
import { nextUtcMidnight } from "../../shared/lib/utc-midnight";
import { useAuth } from "../auth";
import { NewSessionForm } from "../sessions-history";
import { usageQueryOptions } from "./usage";

const capitalise = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** "3 of 10 minutes · 12 of 50 answers", leaving out whatever has no limit; null when nothing has. */
function usageText({ voiceSeconds, voiceSecondsLimit, answers, answersLimit }: Usage) {
  const parts = [
    voiceSecondsLimit !== null && `${Math.min(Math.ceil(voiceSeconds / 60), voiceSecondsLimit / 60)} of ${voiceSecondsLimit / 60} minutes talking`,
    answersLimit !== null && `${answers} of ${answersLimit} answers`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** Home: say what the job is and start talking. */
export default function LivePage() {
  const { tenant, tenantId } = useAuth();
  const usage = useQuery(usageQueryOptions(tenantId)).data;
  const usedToday = usage && usageText(usage);
  return (
    <>
      <h1>What's the job?</h1>
      <p className="lead">Name it, then talk it through hands-free. The assistant listens and answers out loud.</p>
      <NewSessionForm />
      <dl className="panel facts push-down">
        {usedToday && (
          <div>
            <dt>Used today</dt>
            <dd>
              {usedToday} (starts again at {nextUtcMidnight()})
            </dd>
          </div>
        )}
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
