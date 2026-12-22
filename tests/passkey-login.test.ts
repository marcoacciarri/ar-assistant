import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../worker/index";
import { VirtualPasskey } from "./virtual-passkey";

const ORIGIN = "http://localhost";
const AUTH = `${ORIGIN}/api/auth`;
const signupOpen = { ...env, ALLOW_SIGNUP: "1" };
const signupClosed = { ...env };

/** Keeps cookies between calls, like a browser tab. */
class Browser {
  private cookies = new Map<string, string>();
  constructor(private readonly workerEnv: typeof env) {}

  async fetch(url: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    headers.set("Origin", ORIGIN);
    if (this.cookies.size) headers.set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    if (init.body) headers.set("Content-Type", "application/json");
    const res = await app.request(url, { ...init, headers }, this.workerEnv);
    for (const cookie of res.headers.getSetCookie()) {
      const [pair = "", ...attrs] = cookie.split(";");
      const [name = "", ...value] = pair.split("=");
      if (attrs.some((a) => /max-age=0/i.test(a))) this.cookies.delete(name.trim());
      else this.cookies.set(name.trim(), value.join("="));
    }
    return res;
  }

  async signUp(passkey: VirtualPasskey) {
    const options = await this.fetch(`${AUTH}/passkey/generate-register-options`);
    if (!options.ok) return options;
    const response = await passkey.register(await options.json());
    return this.fetch(`${AUTH}/passkey/verify-registration`, {
      method: "POST",
      body: JSON.stringify({ response, createSession: true }),
    });
  }

  async signIn(passkey: VirtualPasskey) {
    const options = await this.fetch(`${AUTH}/passkey/generate-authenticate-options`);
    const response = await passkey.signIn(await options.json());
    return this.fetch(`${AUTH}/passkey/verify-authentication`, { method: "POST", body: JSON.stringify({ response }) });
  }

  me = async () => this.fetch(`${ORIGIN}/api/me`);
}

type Me = { userId: string; tenantId: string; role: string };

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

describe("passkey login", () => {
  it("signs up with a passkey, gets a private workspace, signs out and back in", async () => {
    const browser = new Browser(signupOpen);
    const passkey = new VirtualPasskey(ORIGIN);

    expect((await browser.me()).status).toBe(401);
    const signedUp = await browser.signUp(passkey);
    expect(signedUp.status, await signedUp.clone().text()).toBe(200);

    const me = (await (await browser.me()).json()) as Me;
    expect(me.role).toBe("owner");

    const created = await browser.fetch(`${ORIGIN}/api/work-sessions`, { method: "POST", body: JSON.stringify({ title: "Mine" }) });
    expect(created.status).toBe(201);

    expect((await browser.fetch(`${AUTH}/sign-out`, { method: "POST", body: "{}" })).status).toBe(200);
    expect((await browser.me()).status).toBe(401);

    const signedIn = await browser.signIn(passkey);
    expect(signedIn.status, await signedIn.clone().text()).toBe(200);
    expect(((await (await browser.me()).json()) as Me).tenantId).toBe(me.tenantId);
  });

  it("gives two accounts separate workspaces that cannot see each other's data", async () => {
    const alice = new Browser(signupOpen);
    const bob = new Browser(signupOpen);
    await alice.signUp(new VirtualPasskey(ORIGIN));
    await bob.signUp(new VirtualPasskey(ORIGIN));

    const aliceMe = (await (await alice.me()).json()) as Me;
    const bobMe = (await (await bob.me()).json()) as Me;
    expect(aliceMe.tenantId).not.toBe(bobMe.tenantId);

    const session = (await (
      await alice.fetch(`${ORIGIN}/api/work-sessions`, { method: "POST", body: JSON.stringify({ title: "Alice only" }) })
    ).json()) as { id: string };
    expect((await bob.fetch(`${ORIGIN}/api/work-sessions/${session.id}`)).status).toBe(404);
    expect(await (await bob.fetch(`${ORIGIN}/api/work-sessions`)).json()).toEqual([]);
  });

  it("deletes a real account in one step: login, passkeys, workspace and all", async () => {
    const browser = new Browser(signupOpen);
    await browser.signUp(new VirtualPasskey(ORIGIN));
    const me = (await (await browser.me()).json()) as Me;
    const rows = (table: string, column: string, value: string) =>
      env.DB.prepare(`SELECT count(*) AS n FROM "${table}" WHERE "${column}" = ?`).bind(value).first<{ n: number }>().then((row) => row!.n);
    expect(await rows("passkey", "userId", me.userId)).toBe(1);

    const gone = await browser.fetch(`${ORIGIN}/api/me`, { method: "DELETE", body: JSON.stringify({ confirm: "DELETE" }) });
    expect(gone.status).toBe(204);
    expect(await rows("user", "id", me.userId)).toBe(0);
    expect(await rows("passkey", "userId", me.userId)).toBe(0);
    expect(await rows("session", "userId", me.userId)).toBe(0);
    expect(await rows("tenants", "id", me.tenantId)).toBe(0);
    expect((await browser.me()).status).toBe(401);
  });

  it("removes a login that was left without a workspace, instead of leaving it stuck", async () => {
    const browser = new Browser(signupOpen);
    await browser.signUp(new VirtualPasskey(ORIGIN));
    const me = (await (await browser.me()).json()) as Me;
    // What an account deletion cut off half way used to leave behind.
    await env.DB.prepare("DELETE FROM tenants WHERE id = ?").bind(me.tenantId).run();

    expect((await browser.me()).status).toBe(401);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM "user" WHERE "id" = ?').bind(me.userId).first()).toEqual({ n: 0 });
  });

  it("refuses new accounts when sign-up is closed, and creates nothing", async () => {
    const before = await env.DB.prepare("SELECT count(*) AS n FROM user").first<{ n: number }>();
    const res = await new Browser(signupClosed).signUp(new VirtualPasskey(ORIGIN));
    expect(res.status).toBe(403);
    const after = await env.DB.prepare("SELECT count(*) AS n FROM user").first<{ n: number }>();
    expect(after?.n).toBe(before?.n);
  });

  it("still lets an existing account sign in when sign-up is closed", async () => {
    const passkey = new VirtualPasskey(ORIGIN);
    await new Browser(signupOpen).signUp(passkey);
    const later = new Browser(signupClosed);
    expect((await later.signIn(passkey)).status).toBe(200);
    expect((await later.me()).status).toBe(200);
  });

  it("rejects a passkey answer made for another website", async () => {
    const browser = new Browser(signupOpen);
    const res = await browser.signUp(new VirtualPasskey("https://evil.example", "localhost"));
    expect(res.status).toBe(400);
    expect((await browser.me()).status).toBe(401);
  });

  it("rejects a sign-in from a passkey the server has never seen", async () => {
    const stranger = new VirtualPasskey(ORIGIN);
    await stranger.register({ challenge: "x", user: { id: "nobody" } });
    const browser = new Browser(signupOpen);
    expect((await browser.signIn(stranger)).status).not.toBe(200);
    expect((await browser.me()).status).toBe(401);
  });

  it("has no password sign-up or sign-in", async () => {
    const browser = new Browser(signupOpen);
    const body = JSON.stringify({ email: "a@example.com", password: "correct horse battery", name: "A" });
    expect((await browser.fetch(`${AUTH}/sign-up/email`, { method: "POST", body })).status).not.toBe(200);
    expect((await browser.fetch(`${AUTH}/sign-in/email`, { method: "POST", body })).status).not.toBe(200);
    expect((await browser.me()).status).toBe(401);
  });

  it("turns login off entirely when it is not configured", async () => {
    const noSecret = { ...env, BETTER_AUTH_SECRET: undefined };
    expect((await app.request(`${AUTH}/get-session`, {}, noSecret)).status).toBe(503);
    // A deployed Worker without APP_ORIGIN must not trust whatever host it is called on.
    expect((await app.request("https://app.example.com/api/auth/get-session", {}, env)).status).toBe(503);
  });

  it("refuses writes sent from another website", async () => {
    const res = await app.request(
      `${ORIGIN}/api/work-sessions`,
      { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: JSON.stringify({ title: "x" }) },
      { ...env, DEV_AUTH: "1" },
    );
    expect(res.status).toBe(403);
  });
});
