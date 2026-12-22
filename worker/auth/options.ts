import { passkey, type PasskeyOptions } from "@better-auth/passkey";
import type { BetterAuthOptions } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";

export const APP_NAME = "AR Assistant";
export const AUTH_BASE_PATH = "/api/auth";

type AuthInput = {
  database: NonNullable<BetterAuthOptions["database"]>;
  secret: string;
  /** The one origin the app is served from, e.g. https://app.example.com. */
  origin: string;
  registration?: PasskeyOptions["registration"];
  /** Emails a one-time sign-in code. Leave out to offer passkeys only. */
  sendCode?: (email: string, code: string) => Promise<void>;
  /** Lets work (sending the email) finish after the response has gone out. */
  waitUntil?: (promise: Promise<unknown>) => void;
};

/**
 * Login settings, shared by the Worker and by scripts/auth-schema.ts (which turns
 * them into SQL). Passkeys are the way in: no passwords, no social login. An emailed
 * code is the fallback for a lost passkey, and only for an address the account's
 * owner added and confirmed while signed in.
 */
export function buildAuthOptions({ database, secret, origin, registration, sendCode, waitUntil }: AuthInput) {
  const { hostname, protocol } = new URL(origin);
  const isHttps = protocol === "https:";
  return {
    appName: APP_NAME,
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    secret,
    database,
    trustedOrigins: [origin],
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    // Counted in D1, because a Worker's memory is not shared between requests.
    rateLimit: { enabled: isHttps, storage: "database" },
    advanced: {
      // Cloudflare puts the visitor's real address in this header and overwrites anything
      // the visitor sends under that name. Without it the library finds no address it can
      // trust and counts everybody's sign-in attempts together, as one visitor.
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      useSecureCookies: isHttps,
      defaultCookieAttributes: { httpOnly: true, sameSite: "strict" },
      // Without this the reply would take longer when an email is really sent,
      // which would reveal whether an address has an account.
      ...(waitUntil ? { backgroundTasks: { handler: waitUntil } } : {}),
    },
    plugins: [
      passkey({
        rpID: hostname,
        rpName: APP_NAME,
        origin,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        registration,
      }),
      ...(sendCode
        ? [
            emailOTP({
              sendVerificationOTP: ({ email, otp }) => sendCode(email, otp),
              // A code can sign in to an existing account, never create one.
              disableSignUp: true,
              storeOTP: "hashed",
              expiresIn: 10 * 60,
              allowedAttempts: 3,
              changeEmail: { enabled: true },
            }),
          ]
        : []),
    ],
  } satisfies BetterAuthOptions;
}
