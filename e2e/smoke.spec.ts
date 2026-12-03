import { expect, test } from "@playwright/test";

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
  await expect(page.getByRole("heading", { name: "You're signed in." })).toBeVisible();
  await expect(page.getByText("Owner")).toBeVisible();

  await page.getByRole("link", { name: "Start a work session" }).click();
  await expect(page.getByText("Nothing here yet")).toBeVisible();
  await page.getByLabel("What are you working on?").fill("Fix the tap");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Fix the tap" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  const signIn = page.getByRole("button", { name: "Sign in with a passkey" });
  await expect(signIn).toBeVisible();

  await signIn.click();
  await expect(page.getByRole("heading", { name: "You're signed in." })).toBeVisible();
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Fix the tap" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("the API refuses data requests without a login", async ({ request }) => {
  expect((await request.get("/api/health")).status()).toBe(200);
  expect((await request.get("/api/me")).status()).toBe(401);
  expect((await request.get("/api/work-sessions")).status()).toBe(401);
});
