import { SPEECH_MODEL, SPEECH_MODEL_REVISION } from "../contracts/speech-model";
import { getAgentByName } from "agents";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import {
  consentKindSchema,
  clientErrorSchema,
  createWorkSessionSchema,
  deleteAccountSchema,
  settingsUpdateSchema,
  planProgressSchema,
  CAMERA_AI_CONSENT_VERSION,
  CONSENT_VERSIONS,
  VOICE_AI_CONSENT_VERSION,
  voiceDiagnosticsSchema,
  type AiStatus,
  type AppConfig,
  type ConsentState,
  type Me,
  type Usage,
} from "../contracts";
import { createAuth, emailLoginEnabled } from "./auth";
import { deleteLoginStatements, exportLoginData } from "./auth/account-data";
import { purgeExpired } from "./db/retention";
import { dailyLimits } from "./limits";
import { requireIdentity, type AppEnv } from "./auth/identity";
import { OPEN_MODEL } from "./voice/model";
import { SessionAgent, sessionAgentName } from "./voice/session-agent";

const app = new Hono<AppEnv>();

app.use(secureHeaders());
// Nothing this API accepts is large: the biggest body is a batch of technical events.
app.use(bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "request too large" }, 413) }));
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
    privacyContact: c.env.PRIVACY_CONTACT?.trim() || null,
  } satisfies AppConfig),
);

// Sign-up, sign-in and sign-out. Public by nature; the library checks each call itself.
app.on(["GET", "POST"], ["/auth/*"], async (c) => {
  const auth = createAuth(c.env, c.req.url);
  return auth ? auth.handler(c.req.raw) : c.json({ error: "login is not configured" }, 503);
});

app.use(requireIdentity);

/**
 * Per-person limits, so one account cannot run up the deployment's AI bill or fill its
 * database: a general one on every signed-in request, and a much lower one on the few
 * routes that cost money or write rows on demand. Counted by Cloudflare per location,
 * so they are approximate; they stop loops, not a determined attacker with many accounts.
 */
const limit =
  (which: "LIMIT_REQUESTS" | "LIMIT_COSTLY"): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    const { success } = await c.env[which].limit({ key: c.get("identity").userId });
    if (!success) return c.json({ error: "too many requests" }, 429, { "Retry-After": "60" });
    await next();
  };
app.use(limit("LIMIT_REQUESTS"));
const costly = limit("LIMIT_COSTLY");

app.get("/me", async (c) => {
  const identity = c.get("identity");
  const tenant = await c.get("tenantDb").settings();
  if (!tenant) return c.json({ error: "unknown tenant" }, 403);
  return c.json({ ...identity, tenant } satisfies Me);
});

// What this account has used of the AI today, and may use. Enforced in the voice session, not here.
app.get("/usage", async (c) => {
  const limits = dailyLimits(c.env);
  return c.json({ ...(await c.get("tenantDb").usageToday()), voiceSecondsLimit: limits.voiceSeconds, answersLimit: limits.answers } satisfies Usage);
});

app.get("/work-sessions", async (c) => c.json(await c.get("tenantDb").listWorkSessions()));

app.post("/work-sessions", costly, async (c) => {
  const parsed = createWorkSessionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid body" }, 400);
  return c.json(await c.get("tenantDb").createWorkSession(parsed.data.title), 201);
});

app.get("/work-sessions/:id", async (c) => {
  const session = await c.get("tenantDb").getWorkSession(c.req.param("id"));
  return session ? c.json(session) : c.json({ error: "not found" }, 404);
});

/** The live-conversation object of one of the signed-in person's work sessions. Its name is built from the login, never from the request. */
function sessionAgent(c: Context<AppEnv>, sessionId: string) {
  const { tenantId, userId } = c.get("identity");
  const jurisdiction = c.env.DATA_JURISDICTION === "eu" ? { jurisdiction: "eu" as const } : {};
  return getAgentByName(c.env.SessionAgent, sessionAgentName({ tenantId, userId, sessionId }), jurisdiction);
}

/** Removes that object, and with it its own copy of the last lines. */
async function destroySessionAgent(c: Context<AppEnv>, sessionId: string) {
  await (await sessionAgent(c, sessionId)).expire();
}

app.delete("/work-sessions/:id", async (c) => {
  const id = c.req.param("id");
  if (!(await c.get("tenantDb").deleteWorkSession(id))) return c.json({ error: "not found" }, 404);
  await destroySessionAgent(c, id).catch((error) => console.error(JSON.stringify({ event: "agent.destroy_failed", message: String(error).slice(0, 200) })));
  return c.body(null, 204);
});

// "Download my data": everything held about the signed-in person, as one JSON file.
app.get("/me/export", costly, async (c) => {
  const identity = c.get("identity");
  const [data, login] = await Promise.all([c.get("tenantDb").exportData(), exportLoginData(c.env.DB, identity.userId)]);
  c.header("Content-Disposition", `attachment; filename="ar-assistant-my-data.json"`);
  return c.json({
    exportedAt: new Date().toISOString(),
    note: "Photos and audio are never stored, so none appear here. Times are milliseconds since 1970 (UTC) unless written out.",
    you: { userId: identity.userId, role: identity.role, ...login },
    ...data,
  });
});

// "Delete my account": everything goes, now. Needs the word DELETE in the request.
app.delete("/me", async (c) => {
  const parsed = deleteAccountSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "confirmation required" }, 400);
  const db = c.get("tenantDb");
  const ids = await db.allWorkSessionIds();
  // Best effort: an object that cannot be reached now still deletes itself on its session's keep-until date.
  await Promise.allSettled(ids.map((id) => destroySessionAgent(c, id)));
  // The workspace and the login go together or not at all.
  await db.deleteMyData(await deleteLoginStatements(c.env.DB, c.get("identity").userId));
  console.log(JSON.stringify({ event: "account.deleted", workSessions: ids.length }));
  return c.body(null, 204);
});

/**
 * The on-device speech model, fetched from Hugging Face by this Worker and passed on.
 * Phones ask this app instead of Hugging Face directly: a real iPhone refused the direct
 * cross-site download ("Load failed"), and this way Hugging Face never sees the phone.
 * Only files of the one published model, at the one pinned version, can be asked for, so
 * this is not an open relay.
 */
const SPEECH_MODEL_FILE = new RegExp(`^${SPEECH_MODEL.replace(".", "\\.")}/resolve/${SPEECH_MODEL_REVISION}/[A-Za-z0-9_][A-Za-z0-9_.\\-/]*$`);
app.get("/speech-model/*", costly, async (c) => {
  const file = c.req.path.replace(/^.*?\/speech-model\//, "");
  if (!SPEECH_MODEL_FILE.test(file) || file.includes("..")) return c.json({ error: "not found" }, 404);
  const upstream = await fetch(`https://huggingface.co/${file}`, { headers: { "User-Agent": "ar-assistant" } });
  if (!upstream.ok || !upstream.body) return c.json({ error: "model file unavailable" }, upstream.status === 404 ? 404 : 502);
  const headers = new Headers({ "Content-Type": upstream.headers.get("Content-Type") ?? "application/octet-stream" });
  const length = upstream.headers.get("Content-Length");
  if (length) headers.set("Content-Length", length);
  return new Response(upstream.body, { headers });
});

// A technical failure on the person's device, kept in their activity log so it can be diagnosed.
app.post("/client-errors", costly, async (c) => {
  const parsed = clientErrorSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid body" }, 400);
  await c.get("tenantDb").recordClientError(parsed.data.where, parsed.data.message);
  return c.body(null, 204);
});

// How long new work sessions are kept. A workspace setting, so only its owner may change it.
app.put("/settings", async (c) => {
  if (c.get("identity").role !== "owner") return c.json({ error: "forbidden" }, 403);
  const parsed = settingsUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid body" }, 400);
  await c.get("tenantDb").setRetentionDays(parsed.data.retentionDays);
  return c.body(null, 204);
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
app.get("/ai-status", costly, async (c) => {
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
app.post("/work-sessions/:id/diagnostics", costly, async (c) => {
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

app.put("/consent/:kind", costly, async (c) => {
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
voice.use(limit("LIMIT_COSTLY"));
voice.on("ALL", ["/session-agent/:sessionId", "/session-agent/:sessionId/*"], async (c) => {
  const db = c.get("tenantDb");
  const sessionId = c.req.param("sessionId");
  if (!(await db.getWorkSession(sessionId))) return c.json({ error: "not found" }, 404);
  if ((await db.consentVersion("voice-ai")) !== VOICE_AI_CONSENT_VERSION) return c.json({ error: "consent required" }, 403);
  return (await sessionAgent(c, sessionId)).fetch(c.req.raw);
});

const root = new Hono<AppEnv>();
root.route("/api", app);
root.route("/agents", voice);
root.notFound((c) => c.json({ error: "not found" }, 404));

export { SessionAgent };

/** The nightly clean-up (see the Cron Trigger in wrangler.jsonc). Logs counts only. */
async function scheduled(_controller: ScheduledController, env: Env) {
  console.log(JSON.stringify({ event: "retention.purge", ...(await purgeExpired(env.DB)) }));
}

// The Hono app handles requests (and is what the tests call); `scheduled` is added for the cron.
export default Object.assign(root, { scheduled });
