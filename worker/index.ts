import { getAgentByName } from "agents";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import {
  consentKindSchema,
  createWorkSessionSchema,
  planProgressSchema,
  CAMERA_AI_CONSENT_VERSION,
  CONSENT_VERSIONS,
  VOICE_AI_CONSENT_VERSION,
  voiceDiagnosticsSchema,
  type AiStatus,
  type AppConfig,
  type ConsentState,
  type Me,
} from "../contracts";
import { createAuth, emailLoginEnabled } from "./auth";
import { requireIdentity, type AppEnv } from "./auth/identity";
import { OPEN_MODEL } from "./voice/model";
import { SessionAgent, sessionAgentName } from "./voice/session-agent";

const api = new Hono<AppEnv>();
const app = api;

app.use(secureHeaders());
app.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

// A browser sends Origin on every cross-site write; refuse those outright.
app.use(async (c, next) => {
  const origin = c.req.header("Origin");
  const isWrite = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (isWrite && origin && origin !== new URL(c.req.url).origin) return c.json({ error: "cross-site request" }, 403);
  await next();
});

app.get("/health", (c) => c.json({ ok: true }));

// What the sign-in screen may offer. Public, and says nothing about any account.
app.get("/config", (c) =>
  c.json({
    signupOpen: c.env.ALLOW_SIGNUP === "1",
    emailLogin: emailLoginEnabled(c.env),
  } satisfies AppConfig),
);

// Sign-up, sign-in and sign-out. Public by nature; the library checks each call itself.
app.on(["GET", "POST"], ["/auth/*"], async (c) => {
  const auth = createAuth(c.env, c.req.url);
  return auth ? auth.handler(c.req.raw) : c.json({ error: "login is not configured" }, 503);
});

app.use(requireIdentity);

app.get("/me", async (c) => {
  const identity = c.get("identity");
  const tenant = await c.get("tenantDb").settings();
  if (!tenant) return c.json({ error: "unknown tenant" }, 403);
  return c.json({ ...identity, tenant } satisfies Me);
});

app.get("/work-sessions", async (c) => c.json(await c.get("tenantDb").listWorkSessions()));

app.post("/work-sessions", async (c) => {
  const parsed = createWorkSessionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid body" }, 400);
  return c.json(await c.get("tenantDb").createWorkSession(parsed.data.title), 201);
});

app.get("/work-sessions/:id", async (c) => {
  const session = await c.get("tenantDb").getWorkSession(c.req.param("id"));
  return session ? c.json(session) : c.json({ error: "not found" }, 404);
});

app.get("/work-sessions/:id/plan", async (c) => c.json(await c.get("tenantDb").getPlan(c.req.param("id"))));

// Steps moved through with no signal are reported here once the phone is back online.
app.put("/work-sessions/:id/plan/progress", async (c) => {
  const parsed = planProgressSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid body" }, 400);
  const db = c.get("tenantDb");
  const plan = await db.getPlan(c.req.param("id"));
  if (!plan) return c.json({ error: "not found" }, 404);
  if (parsed.data.current >= plan.steps.length) return c.json({ error: "no such step" }, 400);
  await db.setPlanProgress(c.req.param("id"), parsed.data.current, parsed.data.done);
  return c.json(await db.getPlan(c.req.param("id")));
});

app.get("/work-sessions/:id/transcript", async (c) => c.json(await c.get("tenantDb").listTranscript(c.req.param("id"))));

/**
 * Asked by the app only after a voice session failed to start, to explain why. It
 * makes the smallest possible AI call: one token from the model the voice falls back to.
 */
app.get("/ai-status", async (c) => {
  try {
    await c.env.AI.run(OPEN_MODEL as keyof AiModels, { messages: [{ role: "user", content: "hi" }], max_tokens: 1 });
    return c.json({ state: "ok" } satisfies AiStatus);
  } catch (error) {
    const message = String(error instanceof Error ? error.message : error);
    console.error(JSON.stringify({ event: "ai.unavailable", message: message.slice(0, 200) }));
    const state = /daily free allocation|4006/i.test(message) ? "daily-limit" : "unavailable";
    return c.json({ state } satisfies AiStatus);
  }
});

// Technical events from the browser's side of a voice session, to diagnose device problems.
app.post("/work-sessions/:id/diagnostics", async (c) => {
  const parsed = voiceDiagnosticsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid body" }, 400);
  await c.get("tenantDb").addVoiceDiagnostics(c.req.param("id"), parsed.data.events);
  return c.body(null, 204);
});

const consentState = async (c: { get: (key: "tenantDb") => AppEnv["Variables"]["tenantDb"] }): Promise<ConsentState> => ({
  voiceAi: (await c.get("tenantDb").consentVersion("voice-ai")) === VOICE_AI_CONSENT_VERSION,
  cameraAi: (await c.get("tenantDb").consentVersion("camera-ai")) === CAMERA_AI_CONSENT_VERSION,
});

app.get("/consent", async (c) => c.json(await consentState(c)));

app.put("/consent/:kind", async (c) => {
  const kind = consentKindSchema.safeParse(c.req.param("kind"));
  if (!kind.success) return c.json({ error: "unknown consent" }, 404);
  await c.get("tenantDb").grantConsent(kind.data, CONSENT_VERSIONS[kind.data]);
  return c.json(await consentState(c));
});

app.delete("/consent/:kind", async (c) => {
  const kind = consentKindSchema.safeParse(c.req.param("kind"));
  if (!kind.success) return c.json({ error: "unknown consent" }, 404);
  await c.get("tenantDb").withdrawConsent(kind.data);
  return c.json(await consentState(c));
});

/**
 * The live voice connection (a WebSocket) for one work session. The browser names
 * only the work session; who it belongs to comes from the login, and the Durable
 * Object is addressed by tenant + user + session, so nobody can reach another's.
 */
const voice = new Hono<AppEnv>();
// Browsers always send Origin when opening a WebSocket: refuse any other site's page.
voice.use(async (c, next) => {
  const origin = c.req.header("Origin");
  if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: "cross-site request" }, 403);
  await next();
});
voice.use(requireIdentity);
voice.on("ALL", ["/session-agent/:sessionId", "/session-agent/:sessionId/*"], async (c) => {
  const { tenantId, userId } = c.get("identity");
  const db = c.get("tenantDb");
  const sessionId = c.req.param("sessionId");
  if (!(await db.getWorkSession(sessionId))) return c.json({ error: "not found" }, 404);
  if ((await db.consentVersion("voice-ai")) !== VOICE_AI_CONSENT_VERSION) return c.json({ error: "consent required" }, 403);
  const jurisdiction = c.env.DATA_JURISDICTION === "eu" ? { jurisdiction: "eu" as const } : {};
  const agent = await getAgentByName(c.env.SessionAgent, sessionAgentName({ tenantId, userId, sessionId }), jurisdiction);
  return agent.fetch(c.req.raw);
});

const root = new Hono<AppEnv>();
root.route("/api", api);
root.route("/agents", voice);
root.notFound((c) => c.json({ error: "not found" }, 404));

export { SessionAgent };
export default root;
