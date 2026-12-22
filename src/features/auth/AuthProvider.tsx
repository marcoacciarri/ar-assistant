import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, use, useEffect, useMemo, type ReactNode } from "react";
import type { Me } from "../../../contracts";
import { forgetDevice } from "../../shared/lib/device-data";
import { authClient, orThrow } from "./client";
import { meQueryOptions } from "./queries";
import { SignInPage } from "./SignInPage";

type Auth = Me & { signOut: () => void; signingOut: boolean; signOutFailed: boolean };

const AuthContext = createContext<Auth | null>(null);

/**
 * Holds who is signed in and for which tenant. Children render only once that is
 * known; until then this shows a loading line or the sign-in screen.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions);

  // Only once the server has really ended the login is this device wiped: a "signed out"
  // screen over a login that still works would be worse than an error message.
  const signOut = useMutation({
    mutationFn: () => orThrow(authClient.signOut(), "Could not sign out."),
    onSuccess: async () => {
      queryClient.clear();
      await forgetDevice();
      // A full reload is the surest way to drop everything this user had on screen.
      window.location.assign("/");
    },
  });

  // The server saying "nobody is signed in" outranks anything remembered from before:
  // drop every person-specific answer, in memory and in this device's storage.
  const signedOut = me.data === null;
  useEffect(() => {
    if (!signedOut) return;
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" && query.queryKey[0] !== "app-config" });
    void forgetDevice();
  }, [signedOut, queryClient]);

  const { mutate, isPending, isError } = signOut;
  const value = useMemo(
    () => (me.data ? { ...me.data, signOut: () => mutate(), signingOut: isPending, signOutFailed: isError } : null),
    [me.data, mutate, isPending, isError],
  );

  if (value) return <AuthContext value={value}>{children}</AuthContext>;
  if (signedOut) return <SignInPage />;
  // Waiting for an answer; with no signal and nothing remembered, no answer is coming.
  if (me.isPending && me.fetchStatus !== "paused") {
    return (
      <p className="status" role="status">
        Loading…
      </p>
    );
  }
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
