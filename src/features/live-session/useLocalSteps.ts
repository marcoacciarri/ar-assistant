import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { planResponseSchema, type Plan, type PlanProgress } from "../../../contracts";
import { stepPlan, type StepCommand } from "../../../contracts/voice-commands";
import { api } from "../../shared/lib/api";
import { speak } from "../../shared/lib/speak";
import { planQueryOptions } from "../sessions-history";

const pendingKey = (sessionId: string) => `plan-progress:${sessionId}`;

/**
 * Moving through the steps when the assistant cannot be reached (no signal, or not
 * connected yet): the step card changes at once, the step is read out by the phone's
 * own voice, and where you got to is remembered on the device and sent to the server
 * as soon as there is a connection again.
 */
export function useLocalSteps(tenantId: string, sessionId: string, plan: Plan | null, online: boolean) {
  const queryClient = useQueryClient();

  const sync = useCallback(async () => {
    const raw = localStorage.getItem(pendingKey(sessionId));
    if (!raw) return;
    try {
      const progress = JSON.parse(raw) as PlanProgress;
      const saved = await api(`/work-sessions/${encodeURIComponent(sessionId)}/plan/progress`, planResponseSchema, {
        method: "PUT",
        body: JSON.stringify(progress),
      });
      // Only forget it if nothing newer was recorded while this was on its way.
      if (localStorage.getItem(pendingKey(sessionId)) === raw) {
        localStorage.removeItem(pendingKey(sessionId));
        queryClient.setQueryData(planQueryOptions(tenantId, sessionId).queryKey, saved);
      }
    } catch {
      // Still no connection, or the plan is gone: try again next time we come online.
    }
  }, [queryClient, tenantId, sessionId]);

  useEffect(() => {
    if (online) void sync();
  }, [online, sync]);

  return useCallback(
    (command: StepCommand) => {
      if (!plan) return;
      const moved = stepPlan(plan, command);
      queryClient.setQueryData(planQueryOptions(tenantId, sessionId).queryKey, moved.plan);
      const progress: PlanProgress = { current: moved.plan.current, done: moved.plan.done };
      localStorage.setItem(pendingKey(sessionId), JSON.stringify(progress));
      speak(moved.say);
      if (navigator.onLine) void sync();
    },
    [plan, queryClient, tenantId, sessionId, sync],
  );
}
