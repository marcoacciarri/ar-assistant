import { passkeyClient } from "@better-auth/passkey/client";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

/** Talks to the Worker's /api/auth routes on the same origin. */
export const authClient = createAuthClient({ plugins: [passkeyClient(), emailOTPClient()] });

type Result = { error?: { message?: string } | null };

/** The library reports failures as a value; turn them into a thrown error for a mutation. */
export async function orThrow(call: Promise<Result | undefined>, fallback: string) {
  const result = await call;
  if (result?.error) throw new Error(result.error.message || fallback);
}
