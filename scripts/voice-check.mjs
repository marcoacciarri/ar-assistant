// Manual check of the real voice path, with a recorded question played into Chrome as
// the microphone. Not part of CI: it needs a Cloudflare login (the AI runs there).
//
// Run it against a production-style build, because the security headers in
// public/_headers only apply there and have broken the microphone before:
//
//   say -o /tmp/q.wav --data-format=LEI16@48000 "My kitchen tap is dripping."   (macOS)
//   DEV_AUTH=1 in .dev.vars, then: npm run build && npx vite preview --port 5190
//   node scripts/voice-check.mjs http://localhost:5190 /tmp/q.wav
//
// Healthy output shows "transcript" lines with the spoken words and no console errors.
import { chromium } from "@playwright/test";
//
// To check the camera too, give a third argument: a .y4m or .mjpeg file Chrome plays as
// the camera (ffmpeg -loop 1 -i photo.jpg -t 1 -pix_fmt yuv420p photo.y4m). Start the
// recorded question with a few seconds of silence so the camera is on before it is asked.
const [base, wav, video] = process.argv.slice(2);
if (!base || !wav) throw new Error("Usage: node scripts/voice-check.mjs <base-url> <question.wav> [camera.y4m]");
const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required", ...(video ? [`--use-file-for-fake-video-capture=${video}`] : [])] });
const ctx = await browser.newContext({ permissions: video ? ["microphone", "camera"] : ["microphone"] });
const page = await ctx.newPage();
const logs = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") logs.push(m.type() + ": " + m.text().slice(0, 260)); });
page.on("websocket", (ws) => ws.on("framereceived", (f) => { if (typeof f.payload === "string" && /"type":"(error|transcript"|status|frame_request|answered_by)/.test(f.payload)) logs.push("<= " + f.payload.slice(0, 160)); }));
await page.goto(base + "/");
await page.waitForSelector("h1");
const id = await page.evaluate(async () => {
  await fetch("/api/consent/voice-ai", { method: "PUT" });
  return (await fetch("/api/work-sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Voice probe" }) }).then((r) => r.json())).id;
});
await page.goto(base + "/session/" + id);
await page.getByRole("button", { name: "Start talking" }).click();
if (video) {
  await page.getByRole("button", { name: /camera/i }).click();
  await page.getByRole("button", { name: "I agree" }).click();
  await page.getByText("Camera on").waitFor();
}
await page.waitForTimeout(video ? 20000 : 14000);
console.log(logs.slice(0, 20).join("\n"));
console.log("--- PAGE: " + (await page.locator("main").innerText()).replace(/\n+/g, " | ").slice(0, 500));
await browser.close();
