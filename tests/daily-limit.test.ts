import { applyD1Migrations, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { TranscriptEntry, Usage } from "../contracts";
import { purgeExpired } from "../worker/db/retention";
import { TenantDb, utcDay } from "../worker/db/tenant-db";
import app from "../worker/index";
import { dailyLimits } from "../worker/limits";
import { sessionAgentName, type SessionAgent } from "../worker/voice/session-agent";

const devEnv = { ...env, DEV_AUTH: "1" };
const call = (path: string, init: RequestInit = {}) => app.request(`http://localhost${path}`, init, devEnv);
const me = () => new TenantDb(env.DB, "dev-tenant", "dev-user");

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
  await call("/api/me");
  await call("/api/consent/voice-ai", { method: "PUT" });
});
beforeEach(async () => void (await env.DB.prepare("DELETE FROM daily_usage").run()));

async function until(check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting");
}

/** Opens a new session's live connection, with stand-ins for the speech services so that a real call can run. */
async function openSession() {
  const created = await call("/api/work-sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Limits" }) });
  const { id } = (await created.json()) as { id: string };
  const stub = env.SessionAgent.get(env.SessionAgent.idFromName(sessionAgentName({ tenantId: "dev-tenant", userId: "dev-user", sessionId: id })));
  const socket = (await call(`/agents/session-agent/${id}`, { headers: { Upgrade: "websocket" } })).webSocket!;
  const received: { type?: string; status?: string; what?: string; goodbye?: boolean; text?: string }[] = [];
  socket.addEventListener("message", (event) => {
    if (typeof event.data === "string") received.push(JSON.parse(event.data));
  });
  socket.accept();
  await runInDurableObject(stub, (agent: SessionAgent) => {
    agent.transcriber = { createSession: () => ({ feed() {}, close() {} }) } as never;
    agent.tts = { synthesize: async () => new ArrayBuffer(8) } as never;
    agent.meterEveryMs = 50; // each count adds at least one second
  });
  return { id, received, socket, send: (message: object) => socket.send(JSON.stringify(message)) };
}

describe("reading the limits", () => {
  it("has defaults, can be changed or lifted, and a typing mistake does not lift them", () => {
    expect(dailyLimits({})).toEqual({ voiceSeconds: 600, answers: 50 });
    expect(dailyLimits({ DAILY_VOICE_MINUTES: "30", DAILY_ANSWERS: "none" })).toEqual({ voiceSeconds: 1800, answers: null });
    expect(dailyLimits({ DAILY_VOICE_MINUTES: "0", DAILY_ANSWERS: "lots" })).toEqual({ voiceSeconds: 600, answers: 50 });
  });
});

describe("counting", () => {
  it("never gives more answers than the limit, even asked all at once, and is per person and per day", async () => {
    const claims = await Promise.all(Array.from({ length: 10 }, () => me().claimAnswer(3)));
    expect(claims.filter(Boolean)).toHaveLength(3);
    expect((await me().usageToday()).answers).toBe(3);
    expect(await new TenantDb(env.DB, "dev-tenant", "someone-else").claimAnswer(3)).toBe(true);
    expect(await me().claimAnswer(3, Date.now() + 86_400_000)).toBe(true);
    expect(await me().claimAnswer(null)).toBe(true);
  });

  it("is forgotten by the nightly clean-up once the day is over", async () => {
    const now = Date.now();
    await me().addVoiceSeconds(5, now - 86_400_000);
    await me().addVoiceSeconds(7, now);
    await purgeExpired(env.DB, now);
    expect((await env.DB.prepare("SELECT day, voice_seconds FROM daily_usage").all()).results).toEqual([{ day: utcDay(now), voice_seconds: 7 }]);
  });
});

describe("in a live session", () => {
  it("counts a call's time while it runs, and stops counting when it ends or the connection drops", async () => {
    const first = await openSession();
    first.send({ type: "start_call" });
    await until(async () => (await me().usageToday()).voiceSeconds >= 2);
    first.send({ type: "end_call" });
    await until(() => first.received.at(-1)?.status === "idle");
    await new Promise((resolve) => setTimeout(resolve, 100));
    const afterEnd = (await me().usageToday()).voiceSeconds;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await me().usageToday()).voiceSeconds).toBe(afterEnd);

    const second = await openSession();
    second.send({ type: "start_call" });
    await until(async () => (await me().usageToday()).voiceSeconds > afterEnd);
    second.socket.close();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const afterDrop = (await me().usageToday()).voiceSeconds;
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await me().usageToday()).voiceSeconds).toBe(afterDrop);
  });

  it("says so aloud once when the time runs out during a call, then refuses a new call", async () => {
    await me().addVoiceSeconds(598);
    const { received, send, socket } = await openSession();
    send({ type: "start_call" });
    await until(() => received.some((message) => message.type === "limit_reached"));
    await until(() => received.some((message) => /today's talking time/.test(message.text ?? "")));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(received.filter((message) => message.type === "limit_reached")).toEqual([{ type: "limit_reached", what: "voice", goodbye: true }]);
    send({ type: "end_call" });
    received.length = 0;
    send({ type: "start_call" });
    await until(() => received.some((message) => message.type === "limit_reached"));
    expect(received.find((message) => message.type === "limit_reached")).toMatchObject({ what: "voice", goodbye: false });
    socket.close();
  });

  it("refuses a question past the limit without storing it, while commands still work", async () => {
    for (let i = 0; i < 50; i++) await me().claimAnswer(50);
    const { id, received, send, socket } = await openSession();
    send({ type: "text_message", text: "which drill bit do I need" });
    await until(() => received.some((message) => /used all of today's answers/.test(message.text ?? "")));
    expect(received.some((message) => message.type === "limit_reached" && message.what === "answers")).toBe(true);
    send({ type: "text_message", text: "camera off" });
    const lines = async () => (await (await call(`/api/work-sessions/${id}/transcript`)).json()) as TranscriptEntry[];
    await until(async () => (await lines()).length === 2);
    expect((await lines()).map((line) => line.text)).toEqual(["camera off", "Camera off."]);
    expect((await (await call("/api/usage")).json()) as Usage).toMatchObject({ answers: 50, answersLimit: 50, voiceSecondsLimit: 600 });
    socket.close();
  });
});
