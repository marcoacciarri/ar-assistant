import type { Context, MiddlewareHandler } from "hono";
import type { Role } from "../../contracts";
import { TenantDb } from "../db/tenant-db";
import { createAuth, LOCAL_HOSTS, PLACEHOLDER_EMAIL_DOMAIN, type AuthVars } from "./index";

export type Identity = {
  userId: string;
  tenantId: string;
  role: Role;
  /** The confirmed address that can receive a sign-in code if the passkey is lost. */
  recoveryEmail: string | null;
};

export type AppEnv = {
  Bindings: Env & AuthVars;
  Variables: { identity: Identity; tenantDb: TenantDb };
};

const DEV_IDENTITY: Identity = { userId: "dev-user", tenantId: "dev-tenant", role: "owner", recoveryEmail: null };

/** The signed-in user (from the login cookie) and the workspace they belong to. */
async function sessionIdentity(c: Context<AppEnv>): Promise<Identity | null> {
  const session = await createAuth(c.env, c.req.url)?.api.getSession({ headers: c.req.raw.headers });
  if (!session) return null;
  const membership = await c.env.DB.prepare(
    "SELECT tenant_id, role FROM memberships WHERE user_id = ? ORDER BY created_at LIMIT 1",
  )
    .bind(session.user.id)
    .first<{ tenant_id: string; role: Role }>();
  if (!membership) {
    // A login with no workspace is an account creation or deletion that was cut off half
    // way. It can do nothing, so finish the job: without this it could never be removed.
    await c.env.DB.prepare('DELETE FROM "user" WHERE "id" = ?').bind(session.user.id).run();
    console.warn(JSON.stringify({ event: "auth.orphan_login_removed" }));
    return null;
  }
  const { id, email, emailVerified } = session.user;
  const recoveryEmail = emailVerified && !email.endsWith(PLACEHOLDER_EMAIL_DOMAIN) ? email : null;
  return { userId: id, tenantId: membership.tenant_id, role: membership.role, recoveryEmail };
}

/** Shortcut for local development and tests: only with DEV_AUTH=1, only on localhost. */
async function devIdentity(c: Context<AppEnv>): Promise<Identity | null> {
  if (c.env.DEV_AUTH !== "1" || !LOCAL_HOSTS.has(new URL(c.req.url).hostname)) return null;
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, 'Local dev', ?)").bind(
      DEV_IDENTITY.tenantId,
      now,
    ),
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO memberships (user_id, tenant_id, role, created_at) VALUES (?, ?, ?, ?)",
    ).bind(DEV_IDENTITY.userId, DEV_IDENTITY.tenantId, DEV_IDENTITY.role, now),
  ]);
  return DEV_IDENTITY;
}

/** Fails closed: no valid login cookie and no local development shortcut means 401. */
export const requireIdentity: MiddlewareHandler<AppEnv> = async (c, next) => {
  const identity = (await sessionIdentity(c)) ?? (await devIdentity(c));
  if (!identity) return c.json({ error: "unauthenticated" }, 401);
  c.set("identity", identity);
  c.set("tenantDb", new TenantDb(c.env.DB, identity.tenantId, identity.userId));
  await next();
};
