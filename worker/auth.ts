import type { Context, MiddlewareHandler } from "hono";
import type { Role } from "../contracts";
import { TenantDb } from "./db/tenant-db";

export type Identity = { userId: string; tenantId: string; role: Role };

export type AppEnv = {
  Bindings: Env & { DEV_AUTH?: string };
  Variables: { identity: Identity; tenantDb: TenantDb };
};

const DEV_IDENTITY: Identity = { userId: "dev-user", tenantId: "dev-tenant", role: "owner" };
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Who is making this request? Fails closed: until passkey login lands, the only
 * identity is the local development one, and only with DEV_AUTH=1 on localhost.
 */
async function resolveIdentity(c: Context<AppEnv>): Promise<Identity | null> {
  const isLocal = LOCAL_HOSTS.has(new URL(c.req.url).hostname);
  if (c.env.DEV_AUTH === "1" && isLocal) {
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
  return null;
}

export const requireIdentity: MiddlewareHandler<AppEnv> = async (c, next) => {
  const identity = await resolveIdentity(c);
  if (!identity) return c.json({ error: "unauthenticated" }, 401);
  c.set("identity", identity);
  c.set("tenantDb", new TenantDb(c.env.DB, identity.tenantId, identity.userId));
  await next();
};
