import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

// The session screen, driven by typed commands: those are answered by the app itself,
// so nothing here needs the AI service. Chromium's pretend camera stands in for a real one.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test("a session by typing: commands, camera consent in place, camera on and off, no doubled lines", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await signUp(page);
  await page.getByLabel("What are you working on?").fill("Hang a shelf");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: "I agree" }).click();
  const startTalking = page.getByRole("button", { name: "Start talking" });
  await expect(startTalking).toBeEnabled();

  const type = async (text: string) => {
    await page.getByLabel("Type a message instead of speaking").fill(text);
    await page.getByRole("button", { name: "Send" }).click();
  };
  const lines = page.locator(".transcript .line");
  const replies = (text: string) => page.locator(".transcript .line.assistant").filter({ hasText: text });

  await type("camera off");
  await expect(replies("Camera off.")).toHaveCount(1);

  // "Camera on" before the camera was agreed to: asked in place, with the controls still there.
  await type("camera on");
  await expect(page.getByRole("heading", { name: "Before the assistant looks" })).toBeVisible();
  await expect(startTalking).toBeVisible();
  await page.getByRole("button", { name: "I agree" }).click();
  await expect(page.getByText("Camera on", { exact: true })).toBeVisible();
  await expect(page.getByLabel("What the camera sees")).toBeVisible();

  await type("camera off");
  await expect(page.getByLabel("What the camera sees")).toHaveCount(0);
  await expect(replies("Camera off.")).toHaveCount(2);

  // Opened again, what was said is there once: from the saved record, not doubled by a refresh.
  await page.reload();
  await expect(lines).toHaveCount(6);
  await type("camera off");
  await expect(replies("Camera off.")).toHaveCount(3);
  await expect(lines).toHaveCount(8);

  // The fault-finding switch is off unless switched on, and nothing is recorded while it is off.
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page.getByLabel("Record technical details of voice sessions on this device")).not.toBeChecked();

  expect(errors).toEqual([]);
});

test("a screen that fails keeps the tabs and offers a retry that works", async ({ page }) => {
  // The list of sessions fails from the very start, so the device never gets a copy to
  // fall back on (with a copy, the app shows that instead of an error).
  let failing = true;
  await page.route("**/api/work-sessions", (route) => (failing && route.request().method() === "GET" ? route.fulfill({ status: 500, json: { error: "boom" } }) : route.continue()));
  await signUp(page);
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Nothing here yet")).toBeVisible();
});

test("the daily limit says so, and commands keep working", async ({ page }) => {
  await signUp(page);
  await expect(page.getByText("0 of 10 minutes talking · 0 of 1 answers")).toBeVisible();
  await page.getByLabel("What are you working on?").fill("Limit check");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.getByRole("button", { name: "I agree" }).click();
  await expect(page.getByRole("button", { name: "Start talking" })).toBeEnabled();
  const type = async (text: string) => {
    await page.getByLabel("Type a message instead of speaking").fill(text);
    await page.getByRole("button", { name: "Send" }).click();
  };
  // The test server allows one answer a day (e2e/prepare.ts) and has no AI, so the first
  // question is counted but fails; the second must be refused before any AI is asked.
  await type("which screws do I need");
  await type("and which drill bit");
  await expect(page.getByRole("alert").filter({ hasText: "used today's answers" })).toBeVisible();
  await type("camera off");
  await expect(page.locator(".transcript .line.assistant").filter({ hasText: "Camera off." })).toHaveCount(1);
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  await expect(page.getByText("1 of 1 answers")).toBeVisible();
});
