import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { TenantDb } from "../worker/db/tenant-db";
import app from "../worker/index";

const LOCAL = "http://localhost";
const devEnv = { ...env, DEV_AUTH: "1" };
const call = (path: string, init: RequestInit = {}, workerEnv: typeof env = devEnv) => app.request(`${LOCAL}${path}`, init, workerEnv);

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('t-a', 'A', 30, 0)"),
    env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('t-b', 'B', 30, 0)"),
  ]);
});

describe("consent record", () => {
  it("starts as not agreed, records agreement, and keeps the record when withdrawn", async () => {
    const alice = new TenantDb(env.DB, "t-a", "alice");
    expect(await alice.consentVersion("voice-ai")).toBeNull();

    await alice.grantConsent("voice-ai", 1, 1000);
    expect(await alice.consentVersion("voice-ai")).toBe(1);
    // Someone else's agreement is not Alice's, in the same tenant or another.
    expect(await new TenantDb(env.DB, "t-a", "bob").consentVersion("voice-ai")).toBeNull();
    expect(await new TenantDb(env.DB, "t-b", "alice").consentVersion("voice-ai")).toBeNull();

    await alice.withdrawConsent("voice-ai", 2000);
    expect(await alice.consentVersion("voice-ai")).toBeNull();
    const kept = await env.DB.prepare("SELECT granted_at, withdrawn_at FROM consents WHERE user_id = 'alice'").first();
    expect(kept).toEqual({ granted_at: 1000, withdrawn_at: 2000 });

    const audit = await env.DB.prepare("SELECT action FROM audit_log WHERE user_id = 'alice' ORDER BY created_at").all();
    expect(audit.results.map((r) => r.action)).toEqual(["consent.grant", "consent.withdraw"]);
  });

  it("asks again when the wording changes: an older version does not count", async () => {
    await call("/api/me"); // creates the local development user's workspace
    await new TenantDb(env.DB, "dev-tenant", "dev-user").grantConsent("voice-ai", 0);
    expect(await (await call("/api/consent")).json()).toEqual({ voiceAi: false });
  });
});

describe("conversation text", () => {
  it("is saved only into the owner's own work session and read only by the owner", async () => {
    const alice = new TenantDb(env.DB, "t-a", "alice");
    const session = await alice.createWorkSession("Fix the tap");
    await alice.addTranscriptEntry(session.id, "user", "It drips", 1);
    await alice.addTranscriptEntry(session.id, "assistant", "Turn off the water first", 2);
    expect((await alice.listTranscript(session.id)).map((e) => e.text)).toEqual(["It drips", "Turn off the water first"]);

    // Another user, or another tenant, can neither read nor write it.
    const bob = new TenantDb(env.DB, "t-a", "bob");
    const stranger = new TenantDb(env.DB, "t-b", "alice");
    await bob.addTranscriptEntry(session.id, "user", "planted", 3);
    await stranger.addTranscriptEntry(session.id, "user", "planted", 4);
    expect(await bob.listTranscript(session.id)).toEqual([]);
    expect(await stranger.listTranscript(session.id)).toEqual([]);
    expect(await alice.listTranscript(session.id)).toHaveLength(2);
  });
});

describe("live voice connection", () => {
  it("is refused without login, for a session that is not yours, and before consent", async () => {
    expect((await call("/agents/session-agent/anything", {}, env)).status).toBe(401);
    expect((await call("/agents/session-agent/not-a-session")).status).toBe(404);

    const created = await call("/api/work-sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Bike brakes" }),
    });
    const { id } = (await created.json()) as { id: string };
    expect((await call(`/agents/session-agent/${id}`)).status).toBe(403);
    expect(await (await call("/api/consent")).json()).toEqual({ voiceAi: false });

    expect(await (await call("/api/consent/voice-ai", { method: "PUT" })).json()).toEqual({ voiceAi: true });
    // With consent the request reaches the session's Durable Object (which wants a WebSocket).
    expect((await call(`/agents/session-agent/${id}`)).status).not.toBe(403);

    expect(await (await call("/api/consent/voice-ai", { method: "DELETE" })).json()).toEqual({ voiceAi: false });
    expect((await call(`/agents/session-agent/${id}`)).status).toBe(403);
  });

  it("is refused when another website tries to open it", async () => {
    const res = await call("/agents/session-agent/anything", { headers: { Origin: "https://evil.example" } });
    expect(res.status).toBe(403);
  });

  it("rejects an unknown kind of consent", async () => {
    expect((await call("/api/consent/everything", { method: "PUT" })).status).toBe(404);
  });
});
