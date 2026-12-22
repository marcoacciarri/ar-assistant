import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

let codesSeen = 0;
/** Locally no email leaves the machine: the dev server prints it. Read the newest code from its log. */
async function emailedCode() {
  for (let i = 0; i < 100; i++) {
    const codes = [...readFileSync(".wrangler/e2e-server.log", "utf8").matchAll(/Subject: (\d{6}) is your/g)].map((m) => m[1]!);
    if (codes.length > codesSeen) {
      codesSeen = codes.length;
      return codes.at(-1)!;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("No sign-in code appeared in the dev server log.");
}

test("create an account with a passkey, start a session, sign out and back in", async ({ page }) => {
  // A simulated fingerprint reader that always says yes, built into Chromium.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { name: "What's the job?" })).toBeVisible();

  // Starting a job opens its session, which asks for consent before anything else.
  await page.getByLabel("What are you working on?").fill("Fix the tap");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fix the tap" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Before you start talking" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start talking" })).toHaveCount(0);
  await page.getByRole("button", { name: "I agree" }).click();
  await expect(page.getByRole("button", { name: "Start talking" })).toBeVisible();
  await expect(page.getByText("AI assistant")).toBeVisible();

  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Fix the tap" })).toBeVisible();

  // Signing out wipes what this device kept for offline use, not only the login.
  await page.evaluate(() => localStorage.setItem("plan-progress:some-session", '{"current":1,"done":false}'));
  await page.getByRole("button", { name: "Sign out" }).click();
  const signIn = page.getByRole("button", { name: "Sign in with a passkey" });
  await expect(signIn).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("plan-progress:some-session"))).toBeNull();
  // (As text, because this file is checked without the browser's own types.)
  const kept = await page.evaluate(`new Promise((resolve) => {
    const open = indexedDB.open("keyval-store");
    open.onsuccess = () => {
      const all = open.result.transaction("keyval").objectStore("keyval").getAll();
      all.onsuccess = () => resolve(all.result);
    };
  })`);
  // At most the note that nobody is signed in; never the previous person's sessions.
  expect(JSON.stringify(kept)).not.toContain("Fix the tap");

  await signIn.click();
  await expect(page.getByRole("heading", { name: "What's the job?" })).toBeVisible();
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Fix the tap" })).toBeVisible();

  // The agreement can be withdrawn, after which the session asks again.
  await page.getByRole("link", { name: "Account" }).click();
  await page.getByRole("button", { name: "Withdraw my agreement" }).click();
  await expect(page.getByText("You have not agreed")).toBeVisible();

  // Recovery: add an email (confirmed by code), then sign in with a code instead of the passkey.
  await page.getByLabel("Email address").fill("ada@example.com");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("6-digit code").fill(await emailedCode());
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("a sign-in code can be sent to ada@example.com")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Lost your passkey? Sign in by email" }).click();
  await page.getByLabel("Your recovery email").fill("ada@example.com");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("6-digit code").fill(await emailedCode());
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a passkey on this device" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("the API refuses data requests without a login", async ({ request }) => {
  expect((await request.get("/api/health")).status()).toBe(200);
  expect((await request.get("/api/me")).status()).toBe(401);
  expect((await request.get("/api/work-sessions")).status()).toBe(401);
});

test("the security policy still lets the microphone's audio worklet load", () => {
  // The voice library loads its capture worklet from a blob: address. When script-src
  // lacked blob:, the deployed app sent no sound and every session died after 5 seconds,
  // while development (which has no such policy) worked. Keep the two in step.
  const csp = readFileSync("public/_headers", "utf8").match(/Content-Security-Policy:.*/)?.[0] ?? "";
  expect(csp).toMatch(/script-src [^;]*blob:/);
});
