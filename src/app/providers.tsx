import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import { AuthProvider } from "../features/auth";
import { ConsentProvider } from "../features/consent";
import { MediaDevicesProvider } from "../features/media-devices";
import { OFFLINE_MAX_AGE, persistOptions } from "../shared/lib/offline-cache";
import { createAppRouter } from "./router";

/**
 * App-wide providers, outermost first: server-data cache (with a copy kept on the
 * device so history opens offline), who is signed in, what
 * they have consented to, what the microphone may do, then the router. Each holds
 * things that change rarely; fast-changing values (audio level, live transcript)
 * stay inside the session screen.
 */
export function App() {
  const [queryClient] = useState(
    // gcTime: loaded data must stay in memory as long as its saved offline copy may be used.
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, gcTime: OFFLINE_MAX_AGE } } }),
  );
  const [router] = useState(() => createAppRouter(queryClient));

  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <AuthProvider>
        <ConsentProvider>
          <MediaDevicesProvider>
            <RouterProvider router={router} />
          </MediaDevicesProvider>
        </ConsentProvider>
      </AuthProvider>
    </PersistQueryClientProvider>
  );
}
