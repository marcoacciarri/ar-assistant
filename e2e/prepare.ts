// Runs before the browser tests: gives the test server its own settings file and
// its own empty local database, so tests never touch a developer's data.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";

export const E2E_STATE = ".wrangler/e2e-state";

writeFileSync(
  ".dev.vars.e2e",
  `BETTER_AUTH_SECRET=${randomBytes(32).toString("base64")}\nALLOW_SIGNUP=1\nDEV_AUTH=0\nEMAIL_FROM=login@example.com\nDAILY_ANSWERS=1\n`,
);
rmSync(E2E_STATE, { recursive: true, force: true });
execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--config", "wrangler.jsonc", "--persist-to", E2E_STATE], {
  stdio: "inherit",
  env: { ...process.env, CI: "1" },
});
