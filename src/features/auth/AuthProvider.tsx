import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, use, useCallback, useEffect, useMemo, type ReactNode } from "react";
import type { Me } from "../../../contracts";
import { ApiError } from "../../shared/lib/api";
import { offlinePersister } from "../../shared/lib/offline-cache";
import { authClient } from "./client";
import { meQueryOptions } from "./queries";
import { SignInPage } from "./SignInPage";

type Auth = Me & { signOut: () => Promise<void> };

const AuthContext = createContext<Auth | null>(null);

/**
 * Holds who is signed in and for which tenant. Children render only once that is
 * known; until then this shows a loading line or the sign-in screen.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions);

  const signOut = useCallback(async () => {
    await authClient.signOut();
    queryClient.clear();
    // The copy kept on this device for offline use goes too.
    await offlinePersister.removeClient();
    // A full reload is the surest way to drop everything this user had on screen.
    window.location.assign("/");
  }, [queryClient]);

  // The server saying "not signed in" outranks anything remembered from before, including
  // the offline copy: drop every other person-specific answer and show the sign-in screen.
  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => {
    if (!signedOut) return;
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" && query.queryKey[0] !== "app-config" });
    void offlinePersister.removeClient();
  }, [signedOut, queryClient]);

  const value = useMemo(() => (me.data && !signedOut ? { ...me.data, signOut } : null), [me.data, signedOut, signOut]);

  if (value) return <AuthContext value={value}>{children}</AuthContext>;
  if (signedOut) return <SignInPage />;
  if (me.isPending) return <p className="status">Loading…</p>;
  return (
    <p className="status" role="alert">
      Could not reach the server. Check your connection and reload.
    </p>
  );
}

export function useAuth(): Auth {
  const auth = use(AuthContext);
  if (!auth) throw new Error("useAuth must be used inside <AuthProvider>");
  return auth;
}
