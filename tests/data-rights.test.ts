import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { SPEECH_MODEL_REVISION } from "../contracts/speech-model";
import { TenantDb } from "../worker/db/tenant-db";
import { purgeExpired } from "../worker/db/retention";
import app from "../worker/index";

const DAY = 86_400_000;
const devEnv = { ...env, DEV_AUTH: "1" };
const call = (path: string, init: RequestInit = {}) => app.request(`http://localhost${path}`, init, devEnv);
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const count = async (sql: string, ...binds: unknown[]) => (await env.DB.prepare(sql).bind(...binds).first<{ n: number }>())!.n;

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('r-a', 'A', 30, 0)"),
    env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('r-b', 'B', 30, 0)"),
    env.DB.prepare("INSERT INTO memberships (user_id, tenant_id, role, created_at) VALUES ('alice', 'r-a', 'owner', 0)"),
    env.DB.prepare("INSERT INTO memberships (user_id, tenant_id, role, created_at) VALUES ('bob', 'r-a', 'member', 0)"),
    env.DB.prepare("INSERT INTO memberships (user_id, tenant_id, role, created_at) VALUES ('carol', 'r-b', 'owner', 0)"),
  ]);
});

describe("the nightly clean-up", () => {
  it("deletes sessions past their keep-until date with everything in them, and nothing else", async () => {
    const alice = new TenantDb(env.DB, "r-a", "alice");
    const old = await alice.createWorkSession("Old job", 0); // expires at day 30
    const fresh = await alice.createWorkSession("Fresh job", 20 * DAY); // expires at day 50
    for (const s of [old, fresh]) {
      await alice.addTranscriptEntry(s.id, "user", "hello", 1);
      await alice.savePlan(s.id, "Plan", ["a", "b"]);
      await alice.addVoiceDiagnostics(s.id, [{ at: 1, kind: "status", detail: "idle" }]);
    }

    const purged = await purgeExpired(env.DB, 31 * DAY);
    expect(purged.workSessions).toBe(1);
    expect(await alice.getWorkSession(old.id)).toBeNull();
    for (const table of ["transcript_entries", "session_plans", "voice_diagnostics"]) {
      expect(await count(`SELECT count(*) AS n FROM ${table} WHERE session_id = ?`, old.id), table).toBe(0);
      expect(await count(`SELECT count(*) AS n FROM ${table} WHERE session_id = ?`, fresh.id), table).toBe(1);
    }
    expect((await alice.getWorkSession(fresh.id))?.title).toBe("Fresh job");
  });

  it("drops audit records after a year but keeps recent ones", async () => {
    const alice = new TenantDb(env.DB, "r-a", "alice");
    await alice.grantConsent("voice-ai", 1, 10 * DAY);
    await alice.grantConsent("camera-ai", 1, 400 * DAY);
    await purgeExpired(env.DB, 380 * DAY);
    const left = await env.DB.prepare("SELECT target FROM audit_log WHERE tenant_id = 'r-a' AND action = 'consent.grant'").all();
    expect(left.results.map((r) => r.target)).toEqual(["camera-ai@1"]);
  });
});

describe("deleting one session", () => {
  it("works only for its owner, and takes its conversation with it", async () => {
    await call("/api/me");
    const mine = new TenantDb(env.DB, "dev-tenant", "dev-user");
    const session = await mine.createWorkSession("Shelf");
    await mine.addTranscriptEntry(session.id, "user", "hello");
    const theirs = await new TenantDb(env.DB, "r-a", "alice").createWorkSession("Not yours");

    expect((await call(`/api/work-sessions/${theirs.id}`, { method: "DELETE" })).status).toBe(404);
    expect(await new TenantDb(env.DB, "r-a", "alice").getWorkSession(theirs.id)).not.toBeNull();

    expect((await call(`/api/work-sessions/${session.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await mine.getWorkSession(session.id)).toBeNull();
    expect(await mine.listTranscript(session.id)).toEqual([]);
    expect((await call(`/api/work-sessions/${session.id}`, { method: "DELETE" })).status).toBe(404);
  });
});

describe("download my data", () => {
  it("contains this person's sessions, words, steps and consents, and nobody else's", async () => {
    await call("/api/me");
    const mine = new TenantDb(env.DB, "dev-tenant", "dev-user");
    const session = await mine.createWorkSession("Export me");
    await mine.addTranscriptEntry(session.id, "user", "my own words");
    await mine.savePlan(session.id, "Plan", ["first", "second"]);
    await mine.grantConsent("voice-ai", 1);
    const alice = new TenantDb(env.DB, "r-a", "alice");
    await alice.addTranscriptEntry((await alice.createWorkSession("Private")).id, "user", "alice's secret words");

    const res = await call("/api/me/export");
    expect(res.headers.get("Content-Disposition")).toMatch(/attachment/);
    const text = await res.text();
    const data = JSON.parse(text) as { workSessions: { title: string; conversation: { text: string }[]; plan: { steps: string[] } | null }[]; consents: unknown[] };
    const exported = data.workSessions.find((s) => s.title === "Export me")!;
    expect(exported.conversation.map((l) => l.text)).toEqual(["my own words"]);
    expect(exported.plan?.steps).toEqual(["first", "second"]);
    expect(data.consents.length).toBeGreaterThan(0);
    expect(text).not.toContain("alice's secret words");
    expect(text).not.toContain("Private");
  });
});

describe("a technical failure reported by the device", () => {
  it("lands in that person's own activity log, and only in the agreed shape", async () => {
    await call("/api/me");
    expect((await call("/api/client-errors", json("POST", { where: "offline-voice", message: "Load failed | iPhone" }))).status).toBe(204);
    expect((await call("/api/client-errors", json("POST", { where: "x", message: "y".repeat(401) }))).status).toBe(400);
    const rows = await env.DB.prepare("SELECT tenant_id, target FROM audit_log WHERE action = 'client.error:offline-voice'").all();
    expect(rows.results).toEqual([{ tenant_id: "dev-tenant", target: "Load failed | iPhone" }]);
  });
});

describe("the speech model relay", () => {
  it("passes on only the one published model's files, and only to someone signed in", async () => {
    await call("/api/me");
    for (const path of [
      `/api/speech-model/some-org/other-model/resolve/${SPEECH_MODEL_REVISION}/config.json`,
      `/api/speech-model/onnx-community/whisper-tiny.en/resolve/${SPEECH_MODEL_REVISION}/../../../other/resolve/${SPEECH_MODEL_REVISION}/x`,
      "/api/speech-model/onnx-community/whisper-tiny.en/tree/main",
      // Not the pinned version: whatever is newest on the model's page is never fetched.
      "/api/speech-model/onnx-community/whisper-tiny.en/resolve/main/config.json",
      "/api/speech-model/",
    ]) {
      expect((await call(path)).status, path).toBe(404);
    }
    const signedOut = await app.request(`http://localhost/api/speech-model/onnx-community/whisper-tiny.en/resolve/${SPEECH_MODEL_REVISION}/config.json`, {}, env);
    expect(signedOut.status).toBe(401);
  });
});

describe("how long sessions are kept", () => {
  it("can be changed by the owner to an allowed value, and applies to new sessions", async () => {
    await call("/api/me");
    expect((await call("/api/settings", json("PUT", { retentionDays: 3650 }))).status).toBe(400);
    expect((await call("/api/settings", json("PUT", { retentionDays: 7 }))).status).toBe(204);
    const created = (await (await call("/api/work-sessions", json("POST", { title: "Short-lived" }))).json()) as { startedAt: number; expiresAt: number };
    expect(created.expiresAt - created.startedAt).toBe(7 * DAY);
    await call("/api/settings", json("PUT", { retentionDays: 30 }));
  });
});

describe("deleting an account", () => {
  it("in a shared workspace removes only that person's data", async () => {
    const bob = new TenantDb(env.DB, "r-a", "bob");
    const alice = new TenantDb(env.DB, "r-a", "alice");
    await bob.createWorkSession("Bob's job");
    const kept = await alice.createWorkSession("Alice stays");
    await bob.deleteMyData();
    expect(await bob.listWorkSessions()).toEqual([]);
    expect(await count("SELECT count(*) AS n FROM memberships WHERE tenant_id = 'r-a' AND user_id = 'bob'")).toBe(0);
    expect((await alice.getWorkSession(kept.id))?.title).toBe("Alice stays");
    expect(await count("SELECT count(*) AS n FROM tenants WHERE id = 'r-a'")).toBe(1);
  });

  it("of the only person in a workspace removes the workspace and everything in it", async () => {
    const carol = new TenantDb(env.DB, "r-b", "carol");
    const session = await carol.createWorkSession("Carol's job");
    await carol.addTranscriptEntry(session.id, "user", "hello");
    await carol.grantConsent("voice-ai", 1);
    await carol.deleteMyData();
    for (const table of ["tenants", "memberships", "work_sessions", "transcript_entries", "consents", "audit_log"]) {
      const column = table === "tenants" ? "id" : "tenant_id";
      expect(await count(`SELECT count(*) AS n FROM ${table} WHERE ${column} = 'r-b'`), table).toBe(0);
    }
  });

  it("needs the word DELETE, then leaves nothing and signs the person out of their data", async () => {
    await call("/api/me");
    const mine = new TenantDb(env.DB, "dev-tenant", "dev-user");
    await mine.createWorkSession("Going away");
    expect((await call("/api/me", json("DELETE", { confirm: "yes" }))).status).toBe(400);
    expect((await mine.listWorkSessions()).length).toBeGreaterThan(0);

    expect((await call("/api/me", json("DELETE", { confirm: "DELETE" }))).status).toBe(204);
    expect(await count("SELECT count(*) AS n FROM work_sessions WHERE tenant_id = 'dev-tenant'")).toBe(0);
    expect(await count("SELECT count(*) AS n FROM tenants WHERE id = 'dev-tenant'")).toBe(0);
  });
});
