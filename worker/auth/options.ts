import { passkey, type PasskeyOptions } from "@better-auth/passkey";
import type { BetterAuthOptions } from "better-auth";

export const APP_NAME = "AR Assistant";
export const AUTH_BASE_PATH = "/api/auth";

type AuthInput = {
  database: NonNullable<BetterAuthOptions["database"]>;
  secret: string;
  /** The one origin the app is served from, e.g. https://app.example.com. */
  origin: string;
  registration?: PasskeyOptions["registration"];
};

/**
 * Login settings, shared by the Worker and by scripts/auth-schema.ts (which turns
 * them into SQL). Passkeys are the only way in: no passwords, no social login.
 */
export function buildAuthOptions({ database, secret, origin, registration }: AuthInput) {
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
      useSecureCookies: isHttps,
      defaultCookieAttributes: { httpOnly: true, sameSite: "strict" },
    },
    plugins: [
      passkey({
        rpID: hostname,
        rpName: APP_NAME,
        origin,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        registration,
      }),
    ],
  } satisfies BetterAuthOptions;
}
