import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { TenantDb } from "../worker/db/tenant-db";
import app from "../worker/index";

const LOCAL = "http://localhost/api";

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('t-a', 'A', 30, 0)"),
    env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('t-b', 'B', 7, 0)"),
  ]);
});

describe("TenantDb keeps tenants apart", () => {
  it("does not let another tenant, or another user, read a work session", async () => {
    const alice = new TenantDb(env.DB, "t-a", "alice");
    const session = await alice.createWorkSession("Fix the tap");

    expect(await alice.getWorkSession(session.id)).toEqual(session);
    expect(await alice.listWorkSessions()).toHaveLength(1);

    const otherTenant = new TenantDb(env.DB, "t-b", "alice");
    expect(await otherTenant.getWorkSession(session.id)).toBeNull();
    expect(await otherTenant.listWorkSessions()).toEqual([]);

    const sameTenantOtherUser = new TenantDb(env.DB, "t-a", "bob");
    expect(await sameTenantOtherUser.getWorkSession(session.id)).toBeNull();
    expect(await sameTenantOtherUser.listWorkSessions()).toEqual([]);
  });

  it("sets the expiry from the tenant's own retention period", async () => {
    const now = 1_000_000;
    const a = await new TenantDb(env.DB, "t-a", "alice").createWorkSession("x", now);
    const b = await new TenantDb(env.DB, "t-b", "carol").createWorkSession("y", now);
    expect(a.expiresAt - now).toBe(30 * 86_400_000);
    expect(b.expiresAt - now).toBe(7 * 86_400_000);
  });

  it("refuses to write for a tenant that does not exist", async () => {
    await expect(new TenantDb(env.DB, "t-missing", "alice").createWorkSession("x")).rejects.toThrow();
  });
});

describe("API", () => {
  // A developer's own .dev.vars file can switch the development login on for the
  // test run, so each test states explicitly whether it is on or off.
  const signedOutEnv = { ...env, DEV_AUTH: undefined };
  const devEnv = { ...env, DEV_AUTH: "1" };

  it("answers the health check without login", async () => {
    const res = await app.request(`${LOCAL}/health`, {}, signedOutEnv);
    expect(res.status).toBe(200);
  });

  it("rejects every data route when nobody is signed in", async () => {
    for (const path of ["/me", "/work-sessions", "/work-sessions/abc"]) {
      const res = await app.request(`${LOCAL}${path}`, {}, signedOutEnv);
      expect(res.status, path).toBe(401);
    }
  });

  it("ignores the development login on any host that is not localhost", async () => {
    const res = await app.request("https://app.example.com/api/me", {}, devEnv);
    expect(res.status).toBe(401);
  });

  it("creates and lists work sessions for the local development user", async () => {
    const created = await app.request(
      `${LOCAL}/work-sessions`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Bike brakes" }) },
      devEnv,
    );
    expect(created.status).toBe(201);
    const session = (await created.json()) as { id: string };

    const one = await app.request(`${LOCAL}/work-sessions/${session.id}`, {}, devEnv);
    expect(one.status).toBe(200);

    const list = (await (await app.request(`${LOCAL}/work-sessions`, {}, devEnv)).json()) as unknown[];
    expect(list).toHaveLength(1);

    const me = (await (await app.request(`${LOCAL}/me`, {}, devEnv)).json()) as { tenantId: string };
    expect(me.tenantId).toBe("dev-tenant");
  });

  it("rejects an invalid body", async () => {
    const res = await app.request(
      `${LOCAL}/work-sessions`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "" }) },
      devEnv,
    );
    expect(res.status).toBe(400);
  });
});
