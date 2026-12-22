import { useMutation } from "@tanstack/react-query";
import { useCallback, useState, type FormEvent } from "react";
import { Alert } from "../../shared/ui/Alert";

type Props = {
  /** Shown above the email field. */
  emailLabel: string;
  /** Shown once the code has been requested. `email` is what the person typed. */
  sentMessage: (email: string) => string;
  submitLabel: string;
  requestCode: (email: string) => Promise<void>;
  confirmCode: (email: string, code: string) => Promise<void>;
  onDone: () => void;
};

/** Two steps used for both adding a recovery email and signing in with one: address, then the emailed code. */
export function EmailCodeForm({ emailLabel, sentMessage, submitLabel, requestCode, confirmCode, onDone }: Props) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const request = useMutation({ mutationFn: () => requestCode(email.trim()) });
  const confirm = useMutation({ mutationFn: () => confirmCode(email.trim(), code.trim()), onSuccess: onDone });
  const error = confirm.error ?? request.error;
  // The code box appears after a tap on a different button: put the cursor in it.
  const focusOnce = useCallback((input: HTMLInputElement | null) => input?.focus(), []);
  // A mistyped address or an expired code: back to the first step.
  const startOver = () => {
    request.reset();
    confirm.reset();
    setCode("");
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    if (request.isSuccess) confirm.mutate();
    else request.mutate();
  }

  return (
    <form className="stack-form" onSubmit={submit}>
      <label htmlFor="recovery-email">{emailLabel}</label>
      <input
        id="recovery-email"
        type="email"
        required
        autoComplete="email"
        inputMode="email"
        placeholder="you@example.com"
        value={email}
        readOnly={request.isSuccess}
        onChange={(e) => setEmail(e.target.value)}
      />
      {request.isSuccess && (
        <>
          <p className="message" role="status">
            {sentMessage(email.trim())}
          </p>
          <label htmlFor="recovery-code">6-digit code</label>
          <input
            id="recovery-code"
            type="text"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            ref={focusOnce}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </>
      )}
      <Alert when={Boolean(error)}>{error?.message}</Alert>
      <button type="submit" className="button" disabled={request.isPending || confirm.isPending}>
        {request.isSuccess ? submitLabel : "Email me a code"}
      </button>
      {request.isSuccess && (
        <button type="button" className="link-button" onClick={startOver}>
          Use a different address, or send a new code
        </button>
      )}
    </form>
  );
}
