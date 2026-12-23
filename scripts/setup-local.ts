// Gets a fresh clone ready to run on this computer. Safe to run again: it never
// overwrites a settings file that already exists.
//
//   npm run setup:local
//
// It does three things: writes .dev.vars (local settings, with a new random cookie
// secret), generates the Worker's types, and creates the local database's tables.
// It does not touch Cloudflare and needs no account.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const step = (text: string) => console.log(`\n== ${text}`);
const run = (...args: string[]) => execFileSync("npx", args, { stdio: "inherit", env: { ...process.env, CI: "1" } });

if (!existsSync("node_modules")) {
  console.error("Dependencies are not installed yet. Run: npm install");
  process.exit(1);
}

step("Local settings (.dev.vars)");
if (existsSync(".dev.vars")) {
  console.log("Already there; left as it is.");
} else {
  const secret = randomBytes(32).toString("base64");
  writeFileSync(".dev.vars", readFileSync(".dev.vars.example", "utf8").replace("replace-with-a-long-random-value", secret));
  console.log("Written, with a new random secret for signing login cookies.");
}

step("Types for the Worker's bindings");
run("wrangler", "types");

step("Tables in the local database (the list is shown twice: first what will be done, then the result)");
run("wrangler", "d1", "migrations", "apply", "DB", "--local", "--config", "wrangler.jsonc");

console.log(`
Ready. Start the app with:

  npm run dev            voice and answers use your Cloudflare account (needs: npx wrangler login)
  npm run dev:offline    everything except the AI, with no Cloudflare account

Then open the address it prints (use localhost, not 127.0.0.1) and choose "Create an account".
To check the whole setup at any time: npm run doctor`);
