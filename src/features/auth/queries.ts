import { queryOptions } from "@tanstack/react-query";
import { appConfigSchema, meSchema } from "../../../contracts";
import { api, ApiError } from "../../shared/lib/api";

/**
 * Who is signed in, or null when nobody is. "Not signed in" is an answer, not a failure:
 * as data it replaces whoever was remembered before, where an error would leave the
 * previous person's details in place for the next network hiccup to bring back.
 */
export const meQueryOptions = queryOptions({
  queryKey: ["me"],
  queryFn: () =>
    api("/me", meSchema).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }),
  staleTime: 5 * 60_000,
  retry: false,
  // Re-check on returning to the app only while signed in. Signed out, a re-check
  // would briefly replace the sign-in screen, and the passkey prompt itself takes
  // focus away and back.
  refetchOnWindowFocus: (query) => query.state.data != null,
  refetchOnReconnect: (query) => query.state.data != null,
});

/** What this deployment offers on the sign-in screen (open sign-up, emailed codes). */
export const appConfigQueryOptions = queryOptions({
  queryKey: ["app-config"],
  queryFn: () => api("/config", appConfigSchema),
  staleTime: 5 * 60_000,
});
