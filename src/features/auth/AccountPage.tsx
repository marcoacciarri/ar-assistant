import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useInstallPrompt } from "../../shared/hooks/useInstallPrompt";
import { DownloadIcon, KeyIcon } from "../../shared/ui/icons";
import { useAuth } from "./AuthProvider";
import { authClient, orThrow } from "./client";
import { EmailCodeForm } from "./EmailCodeForm";
import { appConfigQueryOptions, meQueryOptions } from "./queries";

/** Passkeys and the recovery email: the two ways back into the account. */
type Props = {
  /** Extra sections owned by other features (consent), slotted in by the router. */
  children?: ReactNode;
};

export default function AccountPage({ children }: Props) {
  const { recoveryEmail } = useAuth();
  const queryClient = useQueryClient();
  const config = useQuery(appConfigQueryOptions).data;
  const [editingEmail, setEditingEmail] = useState(false);

  const { state: installState, install } = useInstallPrompt();

  const addPasskey = useMutation({
    mutationFn: () => orThrow(authClient.passkey.addPasskey(), "Could not create the passkey."),
  });

  return (
    <>
      <h1>Account</h1>

      {installState !== "installed" && installState !== "unavailable" && (
        <section className="panel section">
          <h2>Put it on your home screen</h2>
          <p className="lead">It then opens like any other app, full screen, with one tap.</p>
          {installState === "prompt" ? (
            <button type="button" className="button secondary" onClick={() => void install()}>
              <DownloadIcon />
              Install the app
            </button>
          ) : (
            <p className="note">On iPhone or iPad: tap the Share button in Safari, then "Add to Home Screen".</p>
          )}
        </section>
      )}

      {children}

      <section className="panel section">
        <h2>Passkeys</h2>
        <p className="lead">Create a passkey on each device you use, so that losing one device does not lock you out.</p>
        {addPasskey.isSuccess && (
          <p className="message" role="status">
            Passkey created on this device.
          </p>
        )}
        {addPasskey.isError && (
          <p className="message" role="alert">
            {addPasskey.error.message}
          </p>
        )}
        <button type="button" className="button secondary" disabled={addPasskey.isPending} onClick={() => addPasskey.mutate()}>
          <KeyIcon />
          Add a passkey on this device
        </button>
      </section>

      {config?.emailLogin && (
        <section className="panel section">
          <h2>Recovery email</h2>
          {recoveryEmail && !editingEmail ? (
            <>
              <p className="lead">
                If you lose every passkey, a sign-in code can be sent to <strong>{recoveryEmail}</strong>.
              </p>
              <button type="button" className="button secondary" onClick={() => setEditingEmail(true)}>
                Change it
              </button>
            </>
          ) : (
            <>
              <p className="lead">
                {recoveryEmail
                  ? "Enter the new address. It replaces the current one once you confirm the code."
                  : "Without one, losing your passkey means losing this account. The address is used only to send you sign-in codes."}
              </p>
              <EmailCodeForm
                emailLabel="Email address"
                sentMessage={(email) => `A code is on its way to ${email}. It works for 10 minutes.`}
                submitLabel="Confirm"
                requestCode={(newEmail) =>
                  orThrow(authClient.emailOtp.requestEmailChange({ newEmail }), "Could not send the code.")
                }
                confirmCode={(newEmail, otp) =>
                  orThrow(authClient.emailOtp.changeEmail({ newEmail, otp }), "That code did not work.")
                }
                onDone={() => {
                  setEditingEmail(false);
                  void queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey });
                }}
              />
            </>
          )}
        </section>
      )}
    </>
  );
}
