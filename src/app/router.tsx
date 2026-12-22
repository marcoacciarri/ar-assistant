import { useQueryClient } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, Link, Outlet, useLocation, type ErrorComponentProps } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef } from "react";
import { useOnline } from "../shared/hooks/useOnline";
import { AccountPage, useAuth } from "../features/auth";
import { ConsentSettings } from "../features/consent";
import { DiagnosticsSettings } from "../features/diagnostics";
import { OfflineVoiceSettings } from "../features/offline-voice";
import { DataSettings } from "../features/privacy";
import { Alert } from "../shared/ui/Alert";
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

  // A change of screen is silent to a screen reader unless focus moves and the title
  // changes: tell it where it now is. (Not on first load, where the browser does that.)
  const pathname = useLocation({ select: (location) => location.pathname });
  const main = useRef<HTMLElement>(null);
  const shown = useRef(pathname);
  useEffect(() => {
    document.title = `${SCREEN_NAMES[pathname] ?? "Session"} · AR Assistant`;
    if (shown.current === pathname) return;
    shown.current = pathname;
    main.current?.focus();
  }, [pathname]);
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
      <main className="screen" ref={main} tabIndex={-1}>
        <Suspense
          fallback={
            <p className="status" role="status">
              Loading…
            </p>
          }
        >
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

const SCREEN_NAMES: Record<string, string> = { "/": "Assistant", "/history": "History", "/account": "Account" };

/**
 * Shown in place of a screen that failed, with the header and tabs still there, so one
 * failed request never leaves an installed app as a dead end.
 */
function ScreenError({ error, reset }: ErrorComponentProps) {
  const queryClient = useQueryClient();
  return (
    <>
      <h1>Something went wrong</h1>
      <p className="lead">This screen could not be shown. Check your connection and try again.</p>
      <p className="note">{error instanceof Error ? error.message : String(error)}</p>
      <button
        type="button"
        className="button secondary"
        onClick={() => {
          // Forget the failed answers first, or the screen would fail again without asking.
          void queryClient.resetQueries({ predicate: (query) => query.state.status === "error" });
          reset();
        }}
      >
        Try again
      </button>
    </>
  );
}

const rootRoute = createRootRoute({
  component: Shell,
  // Last resort, for a failure in the frame itself.
  errorComponent: ({ error }) => <Alert>Something went wrong: {error instanceof Error ? error.message : String(error)}</Alert>,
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

export const createAppRouter = () =>
  createRouter({
    routeTree: rootRoute.addChildren([liveRoute, historyRoute, sessionRoute, accountRoute]),
    defaultErrorComponent: ScreenError,
  });

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
