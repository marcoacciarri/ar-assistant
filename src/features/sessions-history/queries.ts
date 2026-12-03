import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { workSessionListSchema, workSessionSchema, type CreateWorkSession } from "../../../contracts";
import { api } from "../../shared/lib/api";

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

export function useCreateWorkSession(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateWorkSession) =>
      api("/work-sessions", workSessionSchema, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.list(tenantId) }),
  });
}
