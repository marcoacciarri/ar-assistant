import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { consentStateSchema, type ConsentKind } from "../../../contracts";
import { api } from "../../shared/lib/api";

export const consentQueryOptions = (tenantId: string) =>
  queryOptions({
    queryKey: [tenantId, "consent"],
    queryFn: () => api("/consent", consentStateSchema),
  });

/** Records agreement to, or withdrawal of, one kind of processing on the server. */
export function useSetConsent(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, agreed }: { kind: ConsentKind; agreed: boolean }) =>
      api(`/consent/${kind}`, consentStateSchema, { method: agreed ? "PUT" : "DELETE" }),
    onSuccess: (state) => queryClient.setQueryData(consentQueryOptions(tenantId).queryKey, state),
  });
}
