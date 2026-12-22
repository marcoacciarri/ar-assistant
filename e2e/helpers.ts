import type { Page } from "@playwright/test";

/** A simulated fingerprint reader that always says yes, built into Chromium. */
export async function addVirtualPasskey(page: Page) {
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
}

/** A brand-new account, signed in, on the home screen. */
export async function signUp(page: Page) {
  await addVirtualPasskey(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByRole("heading", { name: "What's the job?" }).waitFor();
}
