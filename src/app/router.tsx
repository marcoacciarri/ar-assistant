import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, Link, Outlet } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { useOnline } from "../shared/hooks/useOnline";
import { AccountPage, useAuth } from "../features/auth";
import { ConsentSettings } from "../features/consent";
import { DiagnosticsSettings } from "../features/diagnostics";
import { OfflineVoiceSettings } from "../features/offline-voice";
import { DataSettings } from "../features/privacy";
import { BrandMark, ListIcon, MicIcon, PersonIcon } from "../shared/ui/icons";

// Each feature screen is its own lazily loaded chunk.
const LivePage = lazy(() => import("../features/live-session").then((m) => ({ default: m.LivePage })));
const HistoryPage = lazy(() => import("../features/sessions-history").then((m) => ({ default: m.HistoryPage })));

function Shell() {
  const { signOut, signingOut, signOutFailed, tenantId } = useAuth();
  const online = useOnline();
  // Load the list of sessions in the background on every start with a connection, so
  // the History screen opens later with no signal even if it was not visited this time.
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!online) return;
    void import("../features/sessions-history").then((m) => queryClient.prefetchQuery(m.workSessionsQueryOptions(tenantId)));
  }, [online, queryClient, tenantId]);
  return (
    <>
      <header className="top-bar">
        <span className="brand">
          <BrandMark />
          AR Assistant
        </span>
        <button type="button" className="button secondary small" disabled={signingOut} onClick={signOut}>
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </header>
      {signOutFailed && (
        <p className="offline-bar" role="alert">
          Could not sign out, so you are still signed in. Check your connection and try again.
        </p>
      )}
      {!online && (
        <p className="offline-bar" role="status">
          You are offline. Saved sessions and their steps still work; the assistant needs a connection to answer questions.
        </p>
      )}
      <main className="screen">
        <Suspense fallback={<p className="status">Loading…</p>}>
          <Outlet />
        </Suspense>
      </main>
      <nav className="tab-bar" aria-label="Main">
        <Link to="/">
          <MicIcon />
          Assistant
        </Link>
        <Link to="/history">
          <ListIcon />
          History
        </Link>
        <Link to="/account">
          <PersonIcon />
          Account
        </Link>
      </nav>
    </>
  );
}

const rootRoute = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Shell,
  errorComponent: ({ error }) => <p className="message" role="alert">Something went wrong: {error instanceof Error ? error.message : String(error)}</p>,
});

const liveRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: LivePage });
const historyRoute = createRoute({ getParentRoute: () => rootRoute, path: "/history", component: HistoryPage });

const SessionPage = lazy(() => import("../features/live-session").then((m) => ({ default: m.SessionPage })));
const sessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/session/$sessionId",
  component: function SessionRoute() {
    const { sessionId } = sessionRoute.useParams();
    // A new key per session: nothing from one conversation can leak into the next.
    return <SessionPage key={sessionId} sessionId={sessionId} />;
  },
});
const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/account",
  component: () => (
    <AccountPage>
      <ConsentSettings />
      <OfflineVoiceSettings />
      <DiagnosticsSettings />
      <DataSettings />
    </AccountPage>
  ),
});

export const createAppRouter = (queryClient: QueryClient) =>
  createRouter({
    routeTree: rootRoute.addChildren([liveRoute, historyRoute, sessionRoute, accountRoute]),
    context: { queryClient },
    defaultPreload: "intent",
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
