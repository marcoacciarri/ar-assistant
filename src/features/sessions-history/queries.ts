import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { planResponseSchema, transcriptSchema, workSessionListSchema, workSessionSchema, type CreateWorkSession } from "../../../contracts";
import { api, ApiError, apiResponse } from "../../shared/lib/api";
import { forgetSessionOnDevice } from "../../shared/lib/device-data";

// Keys start with the tenant so one tenant's cached data can never be shown to another.
const keys = {
  list: (tenantId: string) => [tenantId, "work-sessions"] as const,
  one: (tenantId: string, id: string) => [tenantId, "work-sessions", id] as const,
};

export const workSessionsQueryOptions = (tenantId: string) =>
  queryOptions({
    queryKey: keys.list(tenantId),
    queryFn: () => api("/work-sessions", workSessionListSchema),
  });

export const workSessionQueryOptions = (tenantId: string, id: string) =>
  queryOptions({
    queryKey: keys.one(tenantId, id),
    queryFn: () => api(`/work-sessions/${encodeURIComponent(id)}`, workSessionSchema),
    retry: false,
  });

/** The session's step-by-step plan (null when there is none). The live voice connection pushes changes into this. */
export const planQueryOptions = (tenantId: string, id: string) =>
  queryOptions({
    queryKey: [...keys.one(tenantId, id), "plan"] as const,
    queryFn: () => api(`/work-sessions/${encodeURIComponent(id)}/plan`, planResponseSchema),
  });

/** What was said in the session so far, as saved on the server. */
export const transcriptQueryOptions = (tenantId: string, id: string) =>
  queryOptions({
    queryKey: [...keys.one(tenantId, id), "transcript"] as const,
    queryFn: () => api(`/work-sessions/${encodeURIComponent(id)}/transcript`, transcriptSchema),
  });

export function useCreateWorkSession(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateWorkSession) =>
      api("/work-sessions", workSessionSchema, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.list(tenantId) }),
  });
}

/** Deletes one session for good, and forgets every copy of it this device holds. */
export function useDeleteWorkSession(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      // Already gone on the server counts as deleted.
      await apiResponse(`/work-sessions/${encodeURIComponent(id)}`, { method: "DELETE" }).catch((error: unknown) => {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      });
      return id;
    },
    onSuccess: (id) => {
      void forgetSessionOnDevice(id);
      queryClient.removeQueries({ queryKey: keys.one(tenantId, id) });
      // Gone from the list at once, not after the next refresh.
      queryClient.setQueryData(workSessionsQueryOptions(tenantId).queryKey, (list) => list?.filter((s) => s.id !== id));
      return queryClient.invalidateQueries({ queryKey: keys.list(tenantId), exact: true });
    },
  });
}
