import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, use, useCallback, useMemo, type ReactNode } from "react";
import type { Me } from "../../../contracts";
import { ApiError } from "../../shared/lib/api";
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
    // A full reload is the surest way to drop everything this user had on screen.
    window.location.assign("/");
  }, [queryClient]);

  const value = useMemo(() => (me.data ? { ...me.data, signOut } : null), [me.data, signOut]);

  if (value) return <AuthContext value={value}>{children}</AuthContext>;
  if (me.isPending) return <p className="status">Loading…</p>;
  if (me.error instanceof ApiError && me.error.status === 401) return <SignInPage />;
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
