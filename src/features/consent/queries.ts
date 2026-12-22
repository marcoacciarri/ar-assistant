import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { consentStateSchema, type ConsentKind } from "../../../contracts";
import { api } from "../../shared/lib/api";
import { useAuth } from "../auth";

const consentQueryOptions = (tenantId: string) =>
  queryOptions({
    queryKey: [tenantId, "consent"],
    queryFn: () => api("/consent", consentStateSchema),
  });

/**
 * What the signed-in person has agreed to; the record itself is kept on the server.
 * Until the server has answered (`known` false) both read as "not agreed": nothing
 * starts on a guess, and a screen can wait instead of asking again by mistake.
 */
export function useConsent() {
  const { tenantId } = useAuth();
  const state = useQuery(consentQueryOptions(tenantId));
  return {
    /** Agreed to the microphone + AI processing wording currently in force? */
    voiceAi: state.data?.voiceAi ?? false,
    /** Agreed to camera pictures being sent to the AI? Asked separately, on first use. */
    cameraAi: state.data?.cameraAi ?? false,
    known: !state.isPending,
  };
}

/** Records agreement to, or withdrawal of, one kind of processing on the server. Each screen has its own, so its error shows where it happened. */
export function useSetConsent() {
  const { tenantId } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ kind, agreed }: { kind: ConsentKind; agreed: boolean }) =>
      api(`/consent/${kind}`, consentStateSchema, { method: agreed ? "PUT" : "DELETE" }),
    onSuccess: (state) => queryClient.setQueryData(consentQueryOptions(tenantId).queryKey, state),
  });
}
