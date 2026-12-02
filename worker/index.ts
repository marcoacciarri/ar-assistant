import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { createWorkSessionSchema, type Me } from "../contracts";
import { requireIdentity, type AppEnv } from "./auth";

const app = new Hono<AppEnv>().basePath("/api");

app.use(secureHeaders());
app.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

app.get("/health", (c) => c.json({ ok: true }));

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
