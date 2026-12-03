import { getAgentByName } from "agents";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import {
  consentKindSchema,
  createWorkSessionSchema,
  VOICE_AI_CONSENT_VERSION,
  type AppConfig,
  type ConsentState,
  type Me,
} from "../contracts";
import { createAuth, emailLoginEnabled } from "./auth";
import { requireIdentity, type AppEnv } from "./auth/identity";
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

app.get("/work-sessions/:id/transcript", async (c) => c.json(await c.get("tenantDb").listTranscript(c.req.param("id"))));

const consentState = async (c: { get: (key: "tenantDb") => AppEnv["Variables"]["tenantDb"] }): Promise<ConsentState> => ({
  voiceAi: (await c.get("tenantDb").consentVersion("voice-ai")) === VOICE_AI_CONSENT_VERSION,
});

app.get("/consent", async (c) => c.json(await consentState(c)));

app.put("/consent/:kind", async (c) => {
  const kind = consentKindSchema.safeParse(c.req.param("kind"));
  if (!kind.success) return c.json({ error: "unknown consent" }, 404);
  await c.get("tenantDb").grantConsent(kind.data, VOICE_AI_CONSENT_VERSION);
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
