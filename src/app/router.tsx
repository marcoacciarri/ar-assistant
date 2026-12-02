import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, Link, Outlet } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { useAuth } from "../features/auth";

// Each feature screen is its own lazily loaded chunk.
const LivePage = lazy(() => import("../features/live-session/LivePage"));
const HistoryPage = lazy(() => import("../features/sessions-history/HistoryPage"));

function Shell() {
  const { signOut } = useAuth();
  return (
    <>
      <nav>
        <Link to="/">Assistant</Link>
        <Link to="/history">History</Link>
        <button type="button" className="secondary sign-out" onClick={() => void signOut()}>
          Sign out
        </button>
      </nav>
      <main>
        <Suspense fallback={<p className="status">Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
    </>
  );
}

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Shell,
  errorComponent: ({ error }) => <p role="alert">Something went wrong: {error instanceof Error ? error.message : String(error)}</p>,
});

const liveRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: LivePage });
const historyRoute = createRoute({ getParentRoute: () => rootRoute, path: "/history", component: HistoryPage });

export const createAppRouter = (queryClient: QueryClient) =>
  createRouter({
    routeTree: rootRoute.addChildren([liveRoute, historyRoute]),
    context: { queryClient },
    defaultPreload: "intent",
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
