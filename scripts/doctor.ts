// Says what is set up, what is not, and what to do next. Changes nothing.
//
//   npm run doctor               everything, in plain words
//   npm run --silent doctor -- --json    the same as JSON, for a script or an AI assistant
//                                        (--silent keeps npm's own banner out of it)
//   npm run doctor -- --local    only this computer: no Cloudflare, no network
//
// Each check has a status: "ok", "todo" (a step not done yet), "warn" (works, but
// worth knowing) or "fail" (something is wrong). Exit code 1 if anything failed.
// In the JSON: "failed" is true if any check failed, "done" is true when no step is
// left (warnings may remain), and "next" is the step to do now.
// "who" says who can do the fix: "agent" (a command) or "person" (a browser, a
// purchase or a decision that only the owner can make).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import type { DeployLocal } from "./deploy-local.ts";

type Status = "ok" | "todo" | "warn" | "fail";
type Check = { id: string; area: "local" | "cloudflare" | "deployment"; status: Status; message: string; fix?: string; who?: "agent" | "person" };

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const localOnly = args.includes("--local");
const checks: Check[] = [];
const add = (check: Check) => checks.push(check);
const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : null);
/** A KEY=value line from a settings file; undefined when absent or commented out. */
const setting = (text: string | null, key: string) => text?.match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]?.trim();

// ---- This computer ---------------------------------------------------------

const [major = 0, minor = 0] = process.versions.node.split(".").map(Number);
add(
  major > 22 || (major === 22 && minor >= 18)
    ? { id: "node", area: "local", status: "ok", message: `Node ${process.versions.node}` }
    : { id: "node", area: "local", status: "fail", message: `Node ${process.versions.node} is too old; 22.18 or newer is needed.`, fix: "Install a current Node from https://nodejs.org", who: "person" },
);

const installed = existsSync("node_modules/.package-lock.json");
add(
  installed
    ? { id: "dependencies", area: "local", status: "ok", message: "Dependencies are installed." }
    : { id: "dependencies", area: "local", status: "todo", message: "Dependencies are not installed.", fix: "npm install", who: "agent" },
);

const devVars = read(".dev.vars");
if (!devVars) {
  add({ id: "local-settings", area: "local", status: "todo", message: "No .dev.vars (local settings) yet.", fix: "npm run setup:local", who: "agent" });
} else if (!setting(devVars, "BETTER_AUTH_SECRET") || setting(devVars, "BETTER_AUTH_SECRET") === "replace-with-a-long-random-value") {
  add({ id: "local-settings", area: "local", status: "fail", message: ".dev.vars still has the placeholder cookie secret, so nobody can sign in locally.", fix: "Put a long random value in BETTER_AUTH_SECRET in .dev.vars (openssl rand -base64 32)", who: "agent" });
} else {
  add({ id: "local-settings", area: "local", status: "ok", message: ".dev.vars is in place." });
  if (setting(devVars, "DEV_AUTH") === "1") {
    add({ id: "dev-login", area: "local", status: "warn", message: "DEV_AUTH=1: on localhost the app skips login and acts as one fixed test user. Fine for development; set it back to 0 to try real sign-in." });
  }
}

add(
  existsSync("worker-configuration.d.ts")
    ? { id: "types", area: "local", status: "ok", message: "The Worker's types are generated." }
    : { id: "types", area: "local", status: "todo", message: "The Worker's types are not generated yet (type-checking and editors need them).", fix: "npm run setup:local", who: "agent" },
);

add(
  existsSync(".wrangler/state/v3/d1")
    ? { id: "local-database", area: "local", status: "ok", message: "A local database exists. After pulling new code, run npm run db:migrate:local to add any new tables." }
    : { id: "local-database", area: "local", status: "todo", message: "The local database has not been created yet.", fix: "npm run setup:local", who: "agent" },
);

// ---- Cloudflare ------------------------------------------------------------

const deploy: DeployLocal = JSON.parse(read("deploy.local.json") ?? "{}");

if (!localOnly && installed) {
  type WhoAmI = { loggedIn?: boolean; accounts?: { id: string; name: string }[] };
  let who: WhoAmI | null = null;
  try {
    const out = execFileSync("npx", ["wrangler", "whoami", "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1" } });
    who = JSON.parse(out.slice(out.indexOf("{"))) as WhoAmI;
  } catch {
    who = null;
  }
  if (!who?.loggedIn) {
    add({
      id: "cloudflare-login",
      area: "cloudflare",
      status: "todo",
      message: "Not logged in to Cloudflare (or it could not be reached). Needed to deploy, and for voice and AI answers even in local development.",
      fix: "npx wrangler login   (opens a browser: the account's owner has to approve it)",
      who: "person",
    });
  } else {
    const accounts = who.accounts ?? [];
    const chosen = process.env.CLOUDFLARE_ACCOUNT_ID ?? setting(read(".env"), "CLOUDFLARE_ACCOUNT_ID");
    add({ id: "cloudflare-login", area: "cloudflare", status: "ok", message: `Logged in to Cloudflare (${accounts.length} account${accounts.length === 1 ? "" : "s"}: ${accounts.map((a) => a.name).join(", ")}).` });
    if (accounts.length > 1 && !chosen) {
      add({
        id: "cloudflare-account",
        area: "cloudflare",
        status: "todo",
        message: "This login can use several Cloudflare accounts and none is chosen, so commands would stop to ask which.",
        fix: "Ask the owner which account to use, then put CLOUDFLARE_ACCOUNT_ID=<its id> in a file named .env (see .env.example). Ids: npx wrangler whoami",
        who: "person",
      });
    } else if (chosen && !accounts.some((a) => a.id === chosen)) {
      add({ id: "cloudflare-account", area: "cloudflare", status: "fail", message: "CLOUDFLARE_ACCOUNT_ID in .env is not one of the accounts this login can use.", fix: "Correct it in .env. Ids: npx wrangler whoami", who: "person" });
    }
  }
}

// ---- The deployed app ------------------------------------------------------

if (!deploy.database_id || !deploy.app_origin) {
  add({
    id: "deployment",
    area: "deployment",
    status: "todo",
    message: existsSync("deploy.local.json") ? "Deployment was started but not finished (deploy.local.json is incomplete)." : "Not deployed from this folder yet (no deploy.local.json).",
    // Deploying is a command, but what comes before it is the owner's: logging in, and
    // choosing the address, the database's region and the AI model.
    fix: "See \"On their Cloudflare account\" in AGENTS.md: the owner logs in (npx wrangler login) and answers three questions, then npm run cf:setup",
    who: "person",
  });
} else if (localOnly) {
  add({ id: "deployment", area: "deployment", status: "ok", message: `Deployed to ${deploy.app_origin} (not contacted: --local).` });
} else {
  const get = async (path: string, triesLeft = 2): Promise<{ status: number; body: Record<string, unknown> | null }> => {
    try {
      const res = await fetch(deploy.app_origin + path, { signal: AbortSignal.timeout(15_000) });
      return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> | null };
    } catch (error) {
      // One hiccup on the network should not read as "the app is down".
      if (triesLeft <= 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return get(path, triesLeft - 1);
    }
  };
  try {
    const health = await get("/api/health");
    if (health.status !== 200) throw new Error(`answered ${health.status}`);
    add({ id: "deployment", area: "deployment", status: "ok", message: `The app is live at ${deploy.app_origin}` });

    // Login only works once the cookie secret is stored and the app knows its own address.
    const login = await get("/api/auth/get-session");
    add(
      login.status === 503
        ? { id: "login", area: "deployment", status: "fail", message: "Login is switched off: the cookie secret or the app's address is missing on the deployed app.", fix: "npm run cf:setup", who: "agent" }
        : { id: "login", area: "deployment", status: "ok", message: "Login is configured." },
    );

    const config = (await get("/api/config")).body ?? {};
    add(
      config.signupOpen
        ? { id: "sign-up", area: "deployment", status: "warn", message: "New accounts are OPEN: anyone with the address can create one and use the AI allowance. Leave it open only if that is wanted.", fix: "npm run cf:setup -- --close-signup   (once the owner has created their account)", who: "person" }
        : { id: "sign-up", area: "deployment", status: "ok", message: "New accounts are closed. To let someone in: npm run cf:setup -- --open-signup" },
    );
    add(
      config.privacyContact
        ? { id: "privacy-contact", area: "deployment", status: "ok", message: `The privacy notice names who runs this copy: ${String(config.privacyContact)}` }
        : { id: "privacy-contact", area: "deployment", status: "todo", message: "The in-app privacy notice does not say who runs this copy.", fix: 'npm run cf:setup -- --privacy-contact="Name, contact address"   (ask the owner what to put)', who: "person" },
    );
    add(
      config.emailLogin
        ? { id: "email-recovery", area: "deployment", status: "ok", message: `Sign-in by emailed code (for a lost passkey) is on, sent from ${deploy.email_from}.` }
        : { id: "email-recovery", area: "deployment", status: "warn", message: "Sign-in by emailed code is off, so a lost passkey means a lost account. Optional; needs a domain on Cloudflare DNS in the same account.", fix: "See \"Email recovery\" in AGENTS.md", who: "person" },
    );
    add({
      id: "daily-limits",
      area: "deployment",
      status: "ok",
      message: `Each account may use ${deploy.daily_voice_minutes ?? "10"} minutes of talking and ${deploy.daily_answers ?? "50"} AI answers a day. To change: npm run cf:setup -- --daily-minutes=30 --daily-answers=150 ("none" = no limit)`,
    });
    add(
      deploy.voice_model
        ? { id: "ai-model", area: "deployment", status: "ok", message: `Answers come from ${deploy.voice_model} for everyone.` }
        : { id: "ai-model", area: "deployment", status: "warn", message: "Answers ask for Claude first, which needs AI Gateway credits on the account; without them each answer waits about two seconds before the open model takes over.", fix: "Either the owner adds credits (AI Gateway in the Cloudflare dashboard), or pin the open model: npm run cf:setup -- --voice-model=@cf/meta/llama-4-scout-17b-16e-instruct", who: "person" },
    );
  } catch (error) {
    add({ id: "deployment", area: "deployment", status: "fail", message: `${deploy.app_origin} did not answer (${error instanceof Error ? error.message : String(error)}).`, fix: "Check this computer's connection and run npm run doctor again. If it still does not answer: npm run cf:setup", who: "agent" });
  }
}

// ---- Report ----------------------------------------------------------------

const next = checks.find((c) => c.status === "fail") ?? checks.find((c) => c.status === "todo");
const failed = checks.some((c) => c.status === "fail");

if (asJson) {
  console.log(JSON.stringify({ failed, done: !next, next: next ? { id: next.id, fix: next.fix, who: next.who } : null, checks }, null, 2));
} else {
  const marks: Record<Status, string> = { ok: "ok  ", todo: "TODO", warn: "note", fail: "FAIL" };
  for (const area of ["local", "cloudflare", "deployment"] as const) {
    const mine = checks.filter((c) => c.area === area);
    if (mine.length === 0) continue;
    console.log(`\n${{ local: "This computer", cloudflare: "Cloudflare", deployment: "The deployed app" }[area]}`);
    for (const check of mine) {
      console.log(`  [${marks[check.status]}] ${check.message}`);
      if (check.fix && check.status !== "ok") console.log(`         -> ${check.fix}${check.who === "person" ? "  [needs the owner]" : ""}`);
    }
  }
  console.log(next ? `\nNext step: ${next.fix}${next.who === "person" ? "  [needs the owner]" : ""}` : "\nNothing left to do. Notes above are optional.");
}
process.exit(failed ? 1 : 0);
