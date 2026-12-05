import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { TenantDb } from "../worker/db/tenant-db";
import { parseVoiceCommand, speakStep } from "../worker/voice/commands";
import { planPrompt } from "../worker/voice/model";

const plan = { steps: ["Turn off the water.", "Open the tap.", "Swap the washer."] };

describe("spoken commands", () => {
  it("recognises step commands only when there is a plan", () => {
    for (const said of ["Next.", "Okay, next step please.", "Done!", "That's done.", "What's next?", "carry on"]) {
      expect(parseVoiceCommand(said, plan), said).toEqual({ kind: "next" });
      expect(parseVoiceCommand(said, null), said).toBeNull();
    }
    expect(parseVoiceCommand("Go back.", plan)).toEqual({ kind: "back" });
    expect(parseVoiceCommand("Previous step", plan)).toEqual({ kind: "back" });
    expect(parseVoiceCommand("Say that again.", plan)).toEqual({ kind: "repeat" });
    expect(parseVoiceCommand("Which step am I on?", plan)).toEqual({ kind: "repeat" });
    expect(parseVoiceCommand("Start over", plan)).toEqual({ kind: "restart" });
    expect(parseVoiceCommand("Cancel the steps.", plan)).toEqual({ kind: "drop-plan" });
  });

  it("jumps to a step by number or word, but not past the end", () => {
    expect(parseVoiceCommand("Go to step 2", plan)).toEqual({ kind: "go-to", step: 1 });
    expect(parseVoiceCommand("Step three.", plan)).toEqual({ kind: "go-to", step: 2 });
    expect(parseVoiceCommand("Go to step 9", plan)).toBeNull();
  });

  it("leaves ordinary sentences containing those words to the model", () => {
    for (const said of [
      "I'm done with the first nut but the next one is stuck.",
      "What comes next after I take the handle off?",
      "Should I go back and tighten it again?",
      "Is the camera on?",
      "I don't want to end the session yet.",
    ]) {
      expect(parseVoiceCommand(said, plan), said).toBeNull();
    }
  });

  it("makes a plan when asked to be walked through, even mid-sentence", () => {
    expect(parseVoiceCommand("My tap is dripping, walk me through fixing it.", null)).toEqual({ kind: "make-plan" });
    expect(parseVoiceCommand("Can you do this step by step?", plan)).toEqual({ kind: "make-plan" });
    expect(parseVoiceCommand("My tap is dripping.", null)).toBeNull();
  });

  it("switches the camera and ends the session by voice, with or without a plan", () => {
    expect(parseVoiceCommand("Camera on.", null)).toEqual({ kind: "camera", on: true });
    expect(parseVoiceCommand("Turn the camera off please", plan)).toEqual({ kind: "camera", on: false });
    expect(parseVoiceCommand("Switch on the camera", null)).toEqual({ kind: "camera", on: true });
    expect(parseVoiceCommand("End session.", null)).toEqual({ kind: "end-session" });
  });

  it("reads a step with its place in the plan", () => {
    expect(speakStep(plan, 1)).toBe("Step 2 of 3. Open the tap.");
  });

  it("tells the model which step the person is on", () => {
    expect(planPrompt(null)).toBe("");
    expect(planPrompt({ title: "Tap", steps: plan.steps, current: 1, done: false })).toMatch(/2\. Open the tap\.[\s\S]*on step 2/);
  });
});

describe("a session's plan", () => {
  beforeAll(async () => {
    await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('p-a', 'A', 30, 0)"),
      env.DB.prepare("INSERT INTO tenants (id, name, retention_days, created_at) VALUES ('p-b', 'B', 30, 0)"),
    ]);
  });

  it("is saved, moved and replaced only by the session's owner", async () => {
    const alice = new TenantDb(env.DB, "p-a", "alice");
    const session = await alice.createWorkSession("Fix the tap");
    expect(await alice.getPlan(session.id)).toBeNull();

    await alice.savePlan(session.id, "Tap", plan.steps);
    await alice.setPlanProgress(session.id, 2, false);
    expect(await alice.getPlan(session.id)).toEqual({ title: "Tap", steps: plan.steps, current: 2, done: false });

    // Another user in the same tenant, and the same user id in another tenant, get nowhere.
    for (const other of [new TenantDb(env.DB, "p-a", "bob"), new TenantDb(env.DB, "p-b", "alice")]) {
      expect(await other.getPlan(session.id)).toBeNull();
      await other.savePlan(session.id, "Planted", ["x", "y"]);
      await other.setPlanProgress(session.id, 0, true);
      await other.deletePlan(session.id);
    }
    expect(await alice.getPlan(session.id)).toEqual({ title: "Tap", steps: plan.steps, current: 2, done: false });

    // A new plan replaces the old one and starts at step one.
    await alice.savePlan(session.id, "New tap", ["a", "b"]);
    expect(await alice.getPlan(session.id)).toEqual({ title: "New tap", steps: ["a", "b"], current: 0, done: false });
    await alice.deletePlan(session.id);
    expect(await alice.getPlan(session.id)).toBeNull();
  });
});
