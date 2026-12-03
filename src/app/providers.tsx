import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { useState } from "react";
import { AuthProvider } from "../features/auth";
import { ConsentProvider } from "../features/consent";
import { MediaDevicesProvider } from "../features/media-devices";
import { createAppRouter } from "./router";

/**
 * App-wide providers, outermost first: server-data cache, who is signed in, what
 * they have consented to, what the microphone may do, then the router. Each holds
 * things that change rarely; fast-changing values (audio level, live transcript)
 * stay inside the session screen.
 */
export function App() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }),
  );
  const [router] = useState(() => createAppRouter(queryClient));

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <ConsentProvider>
          <MediaDevicesProvider>
            <RouterProvider router={router} />
          </MediaDevicesProvider>
        </ConsentProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
