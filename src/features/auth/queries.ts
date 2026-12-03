import { queryOptions } from "@tanstack/react-query";
import { appConfigSchema, meSchema } from "../../../contracts";
import { api } from "../../shared/lib/api";

export const meQueryOptions = queryOptions({
  queryKey: ["me"],
  queryFn: () => api("/me", meSchema),
  staleTime: 5 * 60_000,
  retry: false,
  // Re-check on returning to the app only while signed in. Signed out, a re-check
  // would briefly replace the sign-in screen, and the passkey prompt itself takes
  // focus away and back.
  refetchOnWindowFocus: (query) => query.state.data !== undefined,
  refetchOnReconnect: (query) => query.state.data !== undefined,
});

/** What this deployment offers on the sign-in screen (open sign-up, emailed codes). */
export const appConfigQueryOptions = queryOptions({
  queryKey: ["app-config"],
  queryFn: () => api("/config", appConfigSchema),
  staleTime: 5 * 60_000,
});
