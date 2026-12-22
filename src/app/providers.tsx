import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import { AuthProvider } from "../features/auth";
import { ApiError } from "../shared/lib/api";
import { OFFLINE_MAX_AGE, persistOptions } from "../shared/lib/offline-cache";
import { createAppRouter } from "./router";

/**
 * App-wide providers, outermost first: server-data cache (with a copy kept on the
 * device so history opens offline), who is signed in, then the router. Each holds
 * things that change rarely; everything else is read where it is used (consent and
 * microphone permission through queries, the live conversation inside its screen).
 */
export function App() {
  const [queryClient] = useState(() => {
    // Any request refused as "not signed in" (login ended elsewhere, or expired): ask
    // again who is signed in, which shows the sign-in screen instead of a wrong error.
    const onError = (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) void client.invalidateQueries({ queryKey: ["me"] });
    };
    const client: QueryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: {
        // gcTime: loaded data must stay in memory as long as its saved offline copy may be used.
        queries: { staleTime: 30_000, gcTime: OFFLINE_MAX_AGE },
        // With no signal a change fails at once and says so. The library's default is to
        // hold it and send it whenever signal returns, even after the person cancelled.
        mutations: { networkMode: "always" },
      },
    });
    return client;
  });
  const [router] = useState(() => createAppRouter(queryClient));

  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </PersistQueryClientProvider>
  );
}
