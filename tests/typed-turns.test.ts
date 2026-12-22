import { applyD1Migrations, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_TYPED_CHARS, type TranscriptEntry } from "../contracts";
import app from "../worker/index";
import { sessionAgentName, type SessionAgent } from "../worker/voice/session-agent";

const LOCAL = "http://localhost";
const devEnv = { ...env, DEV_AUTH: "1" };
const call = (path: string, init: RequestInit = {}) => app.request(`${LOCAL}${path}`, init, devEnv);
const json = { "Content-Type": "application/json" };

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

/** Opens the session's live connection the way the page does, and collects what the server sends. */
async function connect(sessionId: string) {
  const res = await call(`/agents/session-agent/${sessionId}`, { headers: { Upgrade: "websocket" } });
  const socket = res.webSocket;
  if (!socket) throw new Error(`no WebSocket, status ${res.status}`);
  const received: { type?: string; text?: string }[] = [];
  socket.addEventListener("message", (event) => {
    if (typeof event.data === "string") received.push(JSON.parse(event.data));
  });
  socket.accept();
  const type = (text: string) => socket.send(JSON.stringify({ type: "text_message", text }));
  return { socket, received, type };
}

const transcript = async (id: string) => (await (await call(`/api/work-sessions/${id}/transcript`)).json()) as TranscriptEntry[];

async function until(check: () => Promise<boolean> | boolean) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("timed out waiting");
}

/**
 * Typed questions are read by the voice library before the app's own code, and need no
 * call to be started. These check the app's rules still apply on that path. Only spoken
 * commands are used, which are answered without the AI model.
 */
describe("a session used by typing only", () => {
  it("answers commands, refuses over-long text, stops when agreement is withdrawn, and schedules its own deletion", async () => {
    await call("/api/consent/voice-ai", { method: "PUT" });
    const created = await call("/api/work-sessions", { method: "POST", headers: json, body: JSON.stringify({ title: "Typed only" }) });
    const { id } = (await created.json()) as { id: string };
    const { socket, received, type } = await connect(id);

    type("camera on");
    await until(async () => (await transcript(id)).length === 2);
    expect((await transcript(id)).map((line) => line.text)).toEqual(["camera on", "Turning the camera on."]);
    expect(received.some((message) => message.type === "camera_request")).toBe(true);

    // No call was ever started, yet the object knows when to delete its own copy.
    const me = (await (await call("/api/me")).json()) as { tenantId: string; userId: string };
    const stub = env.SessionAgent.get(env.SessionAgent.idFromName(sessionAgentName({ tenantId: me.tenantId, userId: me.userId, sessionId: id })));
    const schedules = await runInDurableObject(stub, (agent: SessionAgent) => agent.getSchedules());
    expect(schedules.map((schedule) => schedule.callback)).toEqual(["expire"]);

    // Far over the typed limit: dropped before anything stores it or sends it to the AI.
    type("x".repeat(MAX_TYPED_CHARS * 10));
    type("camera off");
    await until(async () => (await transcript(id)).length === 4);
    expect((await transcript(id)).map((line) => line.text.length)).toEqual([9, 22, 10, 11]);

    // Agreement withdrawn while the connection stays open: the next turn is refused and not stored.
    await call("/api/consent/voice-ai", { method: "DELETE" });
    type("camera on");
    await until(() => received.some((message) => /can no longer be used/.test(message.text ?? "")));
    expect(await transcript(id)).toHaveLength(4);
    socket.close();
  });
});
