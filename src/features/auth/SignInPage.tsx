import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PrivacyNotice } from "../../shared/ui/PrivacyNotice";
import { useState } from "react";
import { BrandMark, KeyIcon } from "../../shared/ui/icons";
import { authClient, orThrow } from "./client";
import { EmailCodeForm } from "./EmailCodeForm";
import { appConfigQueryOptions, meQueryOptions } from "./queries";

/** Shown when nobody is signed in. Passkeys first; an emailed code if the passkey is lost. */
export function SignInPage() {
  const queryClient = useQueryClient();
  const config = useQuery(appConfigQueryOptions).data;
  const [recovering, setRecovering] = useState(false);
  const signedIn = () => queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey });

  const signIn = useMutation({
    mutationFn: () => orThrow(authClient.signIn.passkey(), "Could not sign in."),
    onSuccess: signedIn,
  });
  const signUp = useMutation({
    mutationFn: () => orThrow(authClient.passkey.addPasskey({ createSession: true }), "Could not create the account."),
    onSuccess: signedIn,
  });

  const busy = signIn.isPending || signUp.isPending;
  const error = signIn.error ?? signUp.error;
  const supported = typeof window.PublicKeyCredential !== "undefined";

  if (recovering) {
    return (
      <main className="sign-in">
        <div className="intro">
          <h1>Sign in by email</h1>
          <p>For when you no longer have your passkey. This works only with the recovery email you added to your account.</p>
        </div>
        <div className="actions">
          <EmailCodeForm
            emailLabel="Your recovery email"
            sentMessage={(email) => `If ${email} is the recovery email of an account, a code is on its way. It works for 10 minutes.`}
            submitLabel="Sign in"
            requestCode={(email) =>
              orThrow(authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" }), "Could not send the code.")
            }
            confirmCode={(email, otp) => orThrow(authClient.signIn.emailOtp({ email, otp }), "That code did not work.")}
            // Straight to the Account screen, where a new passkey can be created.
            onDone={() => window.location.assign("/account")}
          />
          <button type="button" className="button secondary" onClick={() => setRecovering(false)}>
            Back
          </button>
        </div>
      </main>
    );
  }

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
            {config?.signupOpen !== false && (
              <button type="button" className="button secondary" disabled={busy} onClick={() => signUp.mutate()}>
                Create an account
              </button>
            )}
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
        {config?.emailLogin && (
          <button type="button" className="link-button" disabled={busy} onClick={() => setRecovering(true)}>
            Lost your passkey? Sign in by email
          </button>
        )}
        <PrivacyNotice contact={config?.privacyContact ?? null} />
      </div>
    </main>
  );
}
