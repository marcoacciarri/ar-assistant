import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { waitUntil } from "cloudflare:workers";
import type { LimitVars } from "../limits";
import { APP_NAME, buildAuthOptions } from "./options";

export type AuthVars = {
  /** Secret that signs login cookies. Set with `wrangler secret put BETTER_AUTH_SECRET`. */
  BETTER_AUTH_SECRET?: string;
  /** The deployed app's origin, e.g. https://app.example.com. Not needed on localhost. */
  APP_ORIGIN?: string;
  /** "1" lets new people create an account. Anything else: existing accounts only. */
  ALLOW_SIGNUP?: string;
  /** Sender of sign-in codes, on a domain enabled for sending, e.g. login@example.com. Unset: passkeys only. */
  EMAIL_FROM?: string;
  /** Who runs this deployment and how to reach them about personal data; shown in the privacy notice. */
  PRIVACY_CONTACT?: string;
  DEV_AUTH?: string;
  /** "eu" keeps live conversations (Durable Objects) in the EU, like the database. */
  DATA_JURISDICTION?: string;
  /** Optional: force one model id for every tenant, e.g. while testing. */
  VOICE_MODEL?: string;
} & LimitVars;

/** Accounts start with a made-up address under this never-deliverable domain. */
export const PLACEHOLDER_EMAIL_DOMAIN = "@users.invalid";

/** Is the emailed-code fallback switched on for this deployment? */
export const emailLoginEnabled = (env: Partial<Env> & AuthVars) => Boolean(env.EMAIL_FROM && env.EMAIL);

async function sendCodeEmail(env: Env & AuthVars, to: string, code: string) {
  if (to.endsWith(PLACEHOLDER_EMAIL_DOMAIN)) return;
  const text = `Your ${APP_NAME} code is ${code}\n\nIt works for 10 minutes. If you did not ask for it, ignore this email: nobody can sign in without the code.`;
  await env.EMAIL.send({
    from: { name: APP_NAME, email: env.EMAIL_FROM! },
    to,
    subject: `${code} is your ${APP_NAME} code`,
    text,
    html: `<p>Your ${APP_NAME} code is</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>It works for 10 minutes. If you did not ask for it, ignore this email: nobody can sign in without the code.</p>`,
  });
}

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
      waitUntil,
      sendCode: emailLoginEnabled(env) ? (email, code) => sendCodeEmail(env, email, code) : undefined,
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
              email: `${user.id}${PLACEHOLDER_EMAIL_DOMAIN}`,
              emailVerified: false,
            },
            { method: "passkey" },
          );
          try {
            await createPersonalTenant(env.DB, created.id);
          } catch (error) {
            // No workspace, no account: do not leave a login behind that can do nothing.
            await env.DB.prepare('DELETE FROM "user" WHERE "id" = ?').bind(created.id).run();
            throw error;
          }
          return { userId: created.id };
        },
      },
    }),
  );
}
