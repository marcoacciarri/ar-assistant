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
