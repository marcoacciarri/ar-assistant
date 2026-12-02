import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authClient } from "./client";
import { meQueryOptions } from "./queries";

type Result = { error?: { message?: string } | null };

/** The library reports failures as a value; turn them into a thrown error for the mutation. */
async function orThrow(call: Promise<Result | undefined>, fallback: string) {
  const result = await call;
  if (result?.error) throw new Error(result.error.message || fallback);
}

/** Shown when nobody is signed in. Passkeys only: the device's fingerprint, face or PIN. */
export function SignInPage() {
  const queryClient = useQueryClient();
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey });

  const signIn = useMutation({
    mutationFn: () => orThrow(authClient.signIn.passkey(), "Could not sign in."),
    onSuccess,
  });
  const signUp = useMutation({
    mutationFn: () => orThrow(authClient.passkey.addPasskey({ createSession: true }), "Could not create the account."),
    onSuccess,
  });

  const busy = signIn.isPending || signUp.isPending;
  const error = signIn.error ?? signUp.error;
  const supported = typeof window.PublicKeyCredential !== "undefined";

  return (
    <main className="sign-in">
      <h1>AR Assistant</h1>
      <p>An AI assistant that listens and sees through your camera while you work.</p>
      {supported ? (
        <>
          <button type="button" disabled={busy} onClick={() => signIn.mutate()}>
            Sign in with a passkey
          </button>
          <button type="button" className="secondary" disabled={busy} onClick={() => signUp.mutate()}>
            Create an account
          </button>
          <small>
            A passkey uses this device's fingerprint, face or PIN. There is no password, and creating an account asks
            for no personal details.
          </small>
        </>
      ) : (
        <p role="alert">This browser does not support passkeys, which are needed to sign in.</p>
      )}
      {error && <p role="alert">{error.message}</p>}
    </main>
  );
}
