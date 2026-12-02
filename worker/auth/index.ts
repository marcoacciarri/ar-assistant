import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { buildAuthOptions } from "./options";

export type AuthVars = {
  /** Secret that signs login cookies. Set with `wrangler secret put BETTER_AUTH_SECRET`. */
  BETTER_AUTH_SECRET?: string;
  /** The deployed app's origin, e.g. https://app.example.com. Not needed on localhost. */
  APP_ORIGIN?: string;
  /** "1" lets new people create an account. Anything else: existing accounts only. */
  ALLOW_SIGNUP?: string;
  DEV_AUTH?: string;
};

export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The origin logins are bound to: the configured one, or the request's own on localhost only. */
function appOrigin(env: AuthVars, requestUrl: string): string | null {
  if (env.APP_ORIGIN) return env.APP_ORIGIN;
  const url = new URL(requestUrl);
  return LOCAL_HOSTS.has(url.hostname) ? url.origin : null;
}

/** Every new account gets its own private workspace (tenant) and owns it. */
async function createPersonalTenant(db: D1Database, userId: string, now = Date.now()) {
  const tenantId = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, 'Personal', ?)").bind(tenantId, now),
    db
      .prepare("INSERT INTO memberships (user_id, tenant_id, role, created_at) VALUES (?, ?, 'owner', ?)")
      .bind(userId, tenantId, now),
    db
      .prepare(
        "INSERT INTO audit_log (id, tenant_id, user_id, action, target, created_at) VALUES (?, ?, ?, 'account.create', ?, ?)",
      )
      .bind(crypto.randomUUID(), tenantId, userId, userId, now),
  ]);
}

/**
 * The login system for this request, or null when it is not configured (no secret,
 * or a deployed Worker without APP_ORIGIN). Null means nobody can sign in: fail closed.
 */
export function createAuth(env: Env & AuthVars, requestUrl: string) {
  const origin = appOrigin(env, requestUrl);
  if (!origin || !env.BETTER_AUTH_SECRET) return null;
  const signupAllowed = env.ALLOW_SIGNUP === "1";

  return betterAuth(
    buildAuthOptions({
      database: env.DB,
      secret: env.BETTER_AUTH_SECRET,
      origin,
      registration: {
        // A passkey can be created without being signed in: that is how you sign up.
        requireSession: false,
        resolveUser: () => {
          if (!signupAllowed) throw new APIError("FORBIDDEN", { message: "Sign-up is closed" });
          // Shown in the device's passkey picker. No personal data is asked at sign-up.
          const label = `Account created ${new Date().toISOString().slice(0, 10)}`;
          return { id: crypto.randomUUID(), name: label, displayName: label };
        },
        afterVerification: async ({ ctx, user }) => {
          // Signed-in user adding another passkey: nothing to create.
          if (await ctx.context.internalAdapter.findUserById(user.id)) return;
          if (!signupAllowed) throw new APIError("FORBIDDEN", { message: "Sign-up is closed" });
          const created = await ctx.context.internalAdapter.createUser(
            {
              id: user.id,
              name: user.name,
              // The library needs an email. `.invalid` can never receive mail; a real,
              // verified address is added later with the email fallback.
              email: `${user.id}@users.invalid`,
              emailVerified: false,
            },
            { method: "passkey" },
          );
          await createPersonalTenant(env.DB, created.id);
          return { userId: created.id };
        },
      },
    }),
  );
}
