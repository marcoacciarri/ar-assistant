import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { createWorkSessionSchema, type AppConfig, type Me } from "../contracts";
import { createAuth, emailLoginEnabled } from "./auth";
import { requireIdentity, type AppEnv } from "./auth/identity";

const app = new Hono<AppEnv>().basePath("/api");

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

app.notFound((c) => c.json({ error: "not found" }, 404));

export default app;
