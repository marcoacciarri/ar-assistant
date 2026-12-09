import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import app from "../worker/index";
import { VirtualPasskey } from "./virtual-passkey";

const ORIGIN = "http://localhost";
const AUTH = `${ORIGIN}/api/auth`;

// Stands in for Cloudflare's email service and keeps what it was asked to send.
const outbox: { to: string; from: unknown; text: string }[] = [];
const EMAIL = {
  send: async (message: { to: string; from: unknown; text: string }) => {
    outbox.push(message);
    return { messageId: "test" };
  },
} as unknown as SendEmail;
const withEmail = { ...env, ALLOW_SIGNUP: "1", EMAIL, EMAIL_FROM: "login@example.com" };
const withoutEmail = { ...env, ALLOW_SIGNUP: "1", EMAIL };

/** The emails are sent in the background; give that a moment, then read the code. */
async function codeSentTo(address: string) {
  for (let i = 0; i < 50 && !outbox.some((m) => m.to === address); i++) await new Promise((r) => setTimeout(r, 10));
  return outbox.filter((m) => m.to === address).at(-1)?.text.match(/\b\d{6}\b/)?.[0];
}

class Browser {
  private cookies = new Map<string, string>();
  constructor(private readonly workerEnv: typeof withEmail | typeof withoutEmail = withEmail) {}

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
  post = (path: string, body: unknown) => this.fetch(`${AUTH}${path}`, { method: "POST", body: JSON.stringify(body) });

  async signUp() {
    const passkey = new VirtualPasskey(ORIGIN);
    const options = await this.fetch(`${AUTH}/passkey/generate-register-options`);
    const response = await passkey.register(await options.json());
    await this.fetch(`${AUTH}/passkey/verify-registration`, { method: "POST", body: JSON.stringify({ response, createSession: true }) });
    return passkey;
  }

  async addRecoveryEmail(address: string) {
    await this.post("/email-otp/request-email-change", { newEmail: address });
    return this.post("/email-otp/change-email", { newEmail: address, otp: await codeSentTo(address) });
  }

  me = async () => (await this.fetch(`${ORIGIN}/api/me`)).json() as Promise<{ tenantId: string; recoveryEmail: string | null }>;
  meStatus = async () => (await this.fetch(`${ORIGIN}/api/me`)).status;
}

const userCount = async () => (await env.DB.prepare("SELECT count(*) AS n FROM user").first<{ n: number }>())?.n;

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});
beforeEach(() => {
  outbox.length = 0;
});

describe("email fallback for a lost passkey", () => {
  it("adds a recovery email with a code, then signs in with a code after the passkey is lost", async () => {
    const browser = new Browser();
    await browser.signUp();
    const before = await browser.me();
    expect(before.recoveryEmail).toBeNull();

    expect((await browser.addRecoveryEmail("ada@example.com")).status).toBe(200);
    expect((await browser.me()).recoveryEmail).toBe("ada@example.com");
    expect(outbox[0]?.from).toEqual({ name: "AR Assistant", email: "login@example.com" });

    // A different device, with no passkey.
    const newPhone = new Browser();
    await newPhone.post("/email-otp/send-verification-otp", { email: "ada@example.com", type: "sign-in" });
    const signedIn = await newPhone.post("/sign-in/email-otp", { email: "ada@example.com", otp: await codeSentTo("ada@example.com") });
    expect(signedIn.status, await signedIn.clone().text()).toBe(200);
    expect((await newPhone.me()).tenantId).toBe(before.tenantId);
  });

  it("does not add the email until the code is confirmed, and rejects a wrong code", async () => {
    const browser = new Browser();
    await browser.signUp();
    await browser.post("/email-otp/request-email-change", { newEmail: "bob@example.com" });
    expect((await browser.me()).recoveryEmail).toBeNull();

    const real = await codeSentTo("bob@example.com");
    const wrong = real === "000000" ? "000001" : "000000";
    expect((await browser.post("/email-otp/change-email", { newEmail: "bob@example.com", otp: wrong })).status).not.toBe(200);
    expect((await browser.me()).recoveryEmail).toBeNull();
  });

  it("answers the same for an unknown address, sends nothing, and never creates an account", async () => {
    const users = await userCount();
    const browser = new Browser();
    const res = await browser.post("/email-otp/send-verification-otp", { email: "nobody@example.com", type: "sign-in" });
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    expect(outbox).toEqual([]);

    expect((await browser.post("/sign-in/email-otp", { email: "nobody@example.com", otp: "123456" })).status).not.toBe(200);
    expect(await browser.meStatus()).toBe(401);
    expect(await userCount()).toBe(users);
  });

  it("locks a code after three wrong guesses", async () => {
    const owner = new Browser();
    await owner.signUp();
    await owner.addRecoveryEmail("carol@example.com");

    const attacker = new Browser();
    await attacker.post("/email-otp/send-verification-otp", { email: "carol@example.com", type: "sign-in" });
    const real = (await codeSentTo("carol@example.com"))!;
    const wrong = real === "000000" ? "000001" : "000000";
    for (let i = 0; i < 3; i++) await attacker.post("/sign-in/email-otp", { email: "carol@example.com", otp: wrong });
    expect((await attacker.post("/sign-in/email-otp", { email: "carol@example.com", otp: real })).status).not.toBe(200);
    expect(await attacker.meStatus()).toBe(401);
  });

  it("is switched off entirely when no sender address is configured", async () => {
    const browser = new Browser(withoutEmail);
    await browser.signUp();
    expect((await browser.post("/email-otp/request-email-change", { newEmail: "dan@example.com" })).status).toBe(404);
    expect((await browser.post("/email-otp/send-verification-otp", { email: "dan@example.com", type: "sign-in" })).status).toBe(404);
    expect(outbox).toEqual([]);
  });

  it("tells the sign-in screen what this deployment offers", async () => {
    expect(await (await app.request(`${ORIGIN}/api/config`, {}, withEmail)).json()).toEqual({ signupOpen: true, emailLogin: true, privacyContact: null });
    expect(await (await app.request(`${ORIGIN}/api/config`, {}, { ...env, EMAIL })).json()).toEqual({ signupOpen: false, emailLogin: false, privacyContact: null });
  });
});
