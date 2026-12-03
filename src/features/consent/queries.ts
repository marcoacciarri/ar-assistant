import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { consentStateSchema } from "../../../contracts";
import { api } from "../../shared/lib/api";

export const consentQueryOptions = (tenantId: string) =>
  queryOptions({
    queryKey: [tenantId, "consent"],
    queryFn: () => api("/consent", consentStateSchema),
  });

/** Records agreement to, or withdrawal of, voice + AI processing on the server. */
export function useSetVoiceAiConsent(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (agreed: boolean) => api("/consent/voice-ai", consentStateSchema, { method: agreed ? "PUT" : "DELETE" }),
    onSuccess: (state) => queryClient.setQueryData(consentQueryOptions(tenantId).queryKey, state),
  });
}
