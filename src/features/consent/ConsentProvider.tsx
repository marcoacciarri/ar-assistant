import { useQuery } from "@tanstack/react-query";
import { createContext, use, useMemo, type ReactNode } from "react";
import { useAuth } from "../auth";
import { consentQueryOptions, useSetConsent } from "./queries";

type Consent = {
  /** Has this person agreed to the microphone + AI processing wording currently in force? */
  voiceAi: boolean;
  setVoiceAi: (agreed: boolean) => Promise<void>;
  /** Has this person agreed to camera pictures being sent to the AI? Asked separately, on first use. */
  cameraAi: boolean;
  setCameraAi: (agreed: boolean) => Promise<void>;
  saving: boolean;
  saveError: boolean;
};

const ConsentContext = createContext<Consent | null>(null);

/** What the signed-in person has agreed to. The record itself is kept on the server. */
export function ConsentProvider({ children }: { children: ReactNode }) {
  const { tenantId } = useAuth();
  const state = useQuery(consentQueryOptions(tenantId));
  const { mutateAsync, isPending, isError } = useSetConsent(tenantId);

  const value = useMemo<Consent>(
    () => ({
      // Until the server has answered, treat it as "not agreed": nothing starts on a guess.
      voiceAi: state.data?.voiceAi ?? false,
      setVoiceAi: async (agreed) => {
        await mutateAsync({ kind: "voice-ai", agreed });
      },
      cameraAi: state.data?.cameraAi ?? false,
      setCameraAi: async (agreed) => {
        await mutateAsync({ kind: "camera-ai", agreed });
      },
      saving: isPending,
      saveError: isError,
    }),
    [state.data, mutateAsync, isPending, isError],
  );
  return <ConsentContext value={value}>{children}</ConsentContext>;
}

export function useConsent(): Consent {
  const consent = use(ConsentContext);
  if (!consent) throw new Error("useConsent must be used inside <ConsentProvider>");
  return consent;
}
