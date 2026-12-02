import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";

/** Talks to the Worker's /api/auth routes on the same origin. */
export const authClient = createAuthClient({ plugins: [passkeyClient()] });
