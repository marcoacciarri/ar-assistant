import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { planResponseSchema, type Plan, type PlanProgress } from "../../../contracts";
import { stepPlan, type StepCommand } from "../../../contracts/voice-commands";
import { api, ApiError } from "../../shared/lib/api";
import { forgetPendingProgress, readPendingProgress, writePendingProgress } from "../../shared/lib/device-data";
import { speak } from "../../shared/lib/speak";
import { planQueryOptions } from "../sessions-history";

/**
 * Moving through the steps when the assistant cannot be reached (no signal, or not
 * connected yet): the step card changes at once, the step is read out by the phone's
 * own voice, and where you got to is remembered on the device and sent to the server
 * as soon as it can be reached again.
 */
export function useLocalSteps(tenantId: string, sessionId: string, plan: Plan | null, reachable: boolean) {
  const queryClient = useQueryClient();

  const sync = useCallback(async () => {
    const raw = readPendingProgress(sessionId);
    if (!raw) return;
    try {
      const progress = JSON.parse(raw) as PlanProgress;
      const saved = await api(`/work-sessions/${encodeURIComponent(sessionId)}/plan/progress`, planResponseSchema, {
        method: "PUT",
        body: JSON.stringify(progress),
      });
      // Only forget it if nothing newer was recorded while this was on its way.
      if (readPendingProgress(sessionId) === raw) {
        forgetPendingProgress(sessionId);
        queryClient.setQueryData(planQueryOptions(tenantId, sessionId).queryKey, saved);
      }
    } catch (error) {
      // The plan is gone or has changed shape: this position means nothing any more.
      if (error instanceof ApiError && (error.status === 400 || error.status === 404)) forgetPendingProgress(sessionId);
      // Otherwise still no connection: try again next time there is one.
    }
  }, [queryClient, tenantId, sessionId]);

  // "Reachable" is the live connection being up, not the phone claiming to be online:
  // phones in flight mode do not always admit to being offline.
  useEffect(() => {
    if (reachable) void sync();
  }, [reachable, sync]);

  return useCallback(
    (command: StepCommand) => {
      if (!plan) return;
      const moved = stepPlan(plan, command);
      queryClient.setQueryData(planQueryOptions(tenantId, sessionId).queryKey, moved.plan);
      const progress: PlanProgress = { current: moved.plan.current, done: moved.plan.done };
      writePendingProgress(sessionId, JSON.stringify(progress));
      speak(moved.say);
      if (navigator.onLine) void sync();
    },
    [plan, queryClient, tenantId, sessionId, sync],
  );
}
