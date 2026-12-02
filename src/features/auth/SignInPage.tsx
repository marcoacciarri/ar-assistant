import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BrandMark, KeyIcon } from "../../shared/ui/icons";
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
      <div className="intro">
        <BrandMark size={56} />
        <h1>AR Assistant</h1>
        <p>An AI assistant that listens and sees through your camera while you work, so your hands stay on the job.</p>
      </div>
      <div className="actions">
        {busy && (
          <div className="message" role="status">
            <span className="spinner" />
            Waiting for your device. Confirm with your fingerprint, face or PIN.
          </div>
        )}
        {!busy && error && (
          <p className="message" role="alert">
            {error.message}
          </p>
        )}
        {supported ? (
          <>
            <button type="button" className="button" disabled={busy} onClick={() => signIn.mutate()}>
              <KeyIcon />
              Sign in with a passkey
            </button>
            <button type="button" className="button secondary" disabled={busy} onClick={() => signUp.mutate()}>
              Create an account
            </button>
            <p className="note">
              A passkey uses this device's fingerprint, face or PIN. There is no password, and creating an account asks
              for no personal details.
            </p>
          </>
        ) : (
          <p className="message" role="alert">
            This browser does not support passkeys, which are needed to sign in.
          </p>
        )}
      </div>
    </main>
  );
}
