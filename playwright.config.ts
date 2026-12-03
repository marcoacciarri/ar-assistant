import { defineConfig, devices } from "@playwright/test";

const PORT = 5199;

// Smoke tests in a real browser against the real dev server (Worker + local D1).
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  // Passkeys are simulated through Chrome's developer protocol, so Chromium only.
  // PW_CHANNEL=chrome uses the Chrome already installed instead of Playwright's own download.
  projects: [{ name: "phone", use: { ...devices["Pixel 7"], channel: process.env.PW_CHANNEL } }],
  webServer: {
    command: `node --no-warnings e2e/prepare.ts && npx vite --port ${PORT} --strictPort --bypass-lock 2>&1 | tee .wrangler/e2e-server.log`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    // The server log is kept so a test can read the sign-in code that would have been emailed.
    // CLOUDFLARE_ENV=e2e makes the dev server read .dev.vars.e2e; E2E moves its database.
    // The server warns that wrangler.jsonc has no "e2e" environment: expected, harmless.
    env: { CLOUDFLARE_ENV: "e2e", E2E: "1" },
  },
});
