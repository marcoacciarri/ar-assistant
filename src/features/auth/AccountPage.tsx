import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyIcon } from "../../shared/ui/icons";
import { useAuth } from "./AuthProvider";
import { authClient, orThrow } from "./client";
import { EmailCodeForm } from "./EmailCodeForm";
import { appConfigQueryOptions, meQueryOptions } from "./queries";

/** Passkeys and the recovery email: the two ways back into the account. */
export default function AccountPage() {
  const { recoveryEmail } = useAuth();
  const queryClient = useQueryClient();
  const config = useQuery(appConfigQueryOptions).data;
  const [editingEmail, setEditingEmail] = useState(false);

  const addPasskey = useMutation({
    mutationFn: () => orThrow(authClient.passkey.addPasskey(), "Could not create the passkey."),
  });

  return (
    <>
      <h1>Account</h1>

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
