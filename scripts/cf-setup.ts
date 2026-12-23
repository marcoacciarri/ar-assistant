// Sets the app up on YOUR Cloudflare account, or updates an existing setup.
// Safe to run again: each step is skipped when it is already done.
//
//   npm run cf:setup                      first-time setup, EU-only database
//   npm run cf:setup -- --no-eu           let Cloudflare place the database anywhere
//   npm run cf:setup -- --origin=https://app.example.com   use your own domain
//   npm run cf:setup -- --close-signup    stop accepting new accounts
//   npm run cf:setup -- --open-signup     accept new accounts again
//   npm run cf:setup -- --voice-model=@cf/meta/llama-4-scout-17b-16e-instruct
//       answer with this model for everyone. Use it when the account has no AI Gateway
//       credits for Claude; --voice-model=tenant goes back to each tenant's setting.
//   npm run cf:setup -- --email-from=login@example.com
//       turn on sign-in by emailed code for lost passkeys. The domain must first be
//       enabled for sending in your account: npx wrangler email sending enable example.com
//
//   npm run cf:setup -- --daily-minutes=30 --daily-answers=150
//       what one account may use of the AI per day (10 and 50 unless set; "none" = no limit)
//
// With several Cloudflare accounts, put CLOUDFLARE_ACCOUNT_ID=<id> in a .env file first.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { DeployLocal } from "./deploy-local.ts";

const DB_NAME = "ar-assistant-db";
const FILE = "deploy.local.json";
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

const settings: DeployLocal = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const save = () => writeFileSync(FILE, `${JSON.stringify(settings, null, 2)}\n`);
const step = (text: string) => console.log(`\n== ${text}`);

/** Runs a command, shows its output, and returns that output. `input` is piped to it. */
function run(command: string, commandArgs: string[], input?: string): string {
  try {
    const out = execFileSync(command, commandArgs, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] });
    process.stdout.write(out);
    return out;
  } catch (error) {
    const out = (error as { stdout?: string }).stdout ?? "";
    process.stdout.write(out);
    throw new Error(`"${command} ${commandArgs.join(" ")}" failed`, { cause: error });
  }
}
const wrangler = (...commandArgs: string[]) => run("npx", ["wrangler", ...commandArgs]);
const buildAndDeploy = () => {
  run("npm", ["run", "build"]);
  return wrangler("deploy");
};

// Stop with a plain instruction, rather than further down with an error that does not
// say what to do.
function stop(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}
for (const name of ["daily-minutes", "daily-answers"]) {
  const value = option(name);
  if (value !== undefined && !/^(?:none|[1-9]\d{0,5})$/.test(value)) stop(`--${name} must be a whole number from 1, or "none" for no limit.`);
}

step("Checking your Cloudflare login");
type WhoAmI = { loggedIn?: boolean; accounts?: { id: string; name: string }[] };
let who: WhoAmI = {};
try {
  const out = execFileSync("npx", ["wrangler", "whoami", "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  who = JSON.parse(out.slice(out.indexOf("{"))) as WhoAmI;
} catch {
  // Treated as not logged in, below.
}
if (!who.loggedIn) {
  stop("Not logged in to Cloudflare (or it could not be reached).\nRun: npx wrangler login\nIt opens a browser, where the account's owner approves. Then run this again.");
}
const accounts = who.accounts ?? [];
const envFile = existsSync(".env") ? readFileSync(".env", "utf8") : "";
const chosenAccount = process.env.CLOUDFLARE_ACCOUNT_ID ?? envFile.match(/^CLOUDFLARE_ACCOUNT_ID=(.+)$/m)?.[1]?.trim();
if (accounts.length > 1 && !chosenAccount) {
  stop(
    `This login can use ${accounts.length} Cloudflare accounts:\n${accounts.map((a) => `  ${a.id}  ${a.name}`).join("\n")}\n` +
      "Choose one and put this line in a file named .env in this folder, then run this again:\n  CLOUDFLARE_ACCOUNT_ID=<the id>",
  );
}
if (chosenAccount && !accounts.some((a) => a.id === chosenAccount)) {
  stop("CLOUDFLARE_ACCOUNT_ID in .env is not one of the accounts this login can use. Check it with: npx wrangler whoami");
}
console.log(`Logged in. Account: ${accounts.find((a) => a.id === chosenAccount)?.name ?? accounts[0]?.name ?? "unknown"}`);

if (!settings.database_id) {
  step(`Creating the database "${DB_NAME}"${flag("no-eu") ? "" : " (data kept in the EU)"}`);
  let existing: string | undefined;
  try {
    existing = JSON.parse(run("npx", ["wrangler", "d1", "info", DB_NAME, "--json"])).uuid;
  } catch {
    // Not there yet: create it below.
  }
  if (existing) {
    console.log("A database with that name already exists in this account; using it.");
    settings.database_id = existing;
  } else {
    // The EU restriction can only be chosen when the database is created.
    const out = wrangler("d1", "create", DB_NAME, ...(flag("no-eu") ? [] : ["--jurisdiction=eu"]));
    settings.database_id = out.match(/"database_id":\s*"([0-9a-f-]{36})"/)?.[1];
    if (!flag("no-eu")) settings.data_jurisdiction = "eu";
    if (!settings.database_id) throw new Error("Could not read the new database's id from wrangler's output.");
  }
  save();
}

if (option("origin")) settings.app_origin = option("origin")!.replace(/\/+$/, "");
if (option("voice-model")) settings.voice_model = option("voice-model") === "tenant" ? undefined : option("voice-model");
if (option("email-from")) settings.email_from = option("email-from");
// Shown in the app's privacy notice: who runs this copy and how to reach them, e.g. "Jo Bloggs, jo@example.com".
if (option("privacy-contact")) settings.privacy_contact = option("privacy-contact");
// What one account may use of the AI per day. "none" lifts the limit.
if (option("daily-minutes")) settings.daily_voice_minutes = option("daily-minutes");
if (option("daily-answers")) settings.daily_answers = option("daily-answers");
if (flag("close-signup")) settings.allow_signup = false;
if (flag("open-signup")) settings.allow_signup = true;
// On first setup sign-up is open, so that you can create your own account.
settings.allow_signup ??= true;
save();

step("Creating or updating the database tables");
// Tables first, so new code never runs against an old database. After a build,
// wrangler reads the generated config, which carries the database id.
run("npm", ["run", "build"]);
wrangler("d1", "migrations", "apply", "DB", "--remote");

step("Deploying");
const deployed = wrangler("deploy");

if (!wrangler("secret", "list").includes("BETTER_AUTH_SECRET")) {
  step("Storing a new secret that signs login cookies");
  run("npx", ["wrangler", "secret", "put", "BETTER_AUTH_SECRET"], randomBytes(32).toString("base64"));
}

if (!settings.app_origin) {
  // Passkeys are tied to the app's address, so it has to be told what that address is.
  const url = deployed.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/)?.[0];
  if (!url) throw new Error("Could not find the app's address in wrangler's output. Run again with --origin=https://…");
  settings.app_origin = url;
  save();
  step(`Deploying again so the app knows its address: ${url}`);
  buildAndDeploy();
}

console.log(`
Done. Your app: ${settings.app_origin}
AI model: ${settings.voice_model ?? "per tenant (Claude first, needs AI Gateway credits)"}
Sign-in by emailed code: ${settings.email_from ? `on, sent from ${settings.email_from}` : "off (passkeys only)"}
Per account per day: ${settings.daily_voice_minutes ?? "10"} minutes of talking, ${settings.daily_answers ?? "50"} AI answers ("none" = no limit)
New accounts: ${settings.allow_signup ? "OPEN. Create yours, then run: npm run cf:setup -- --close-signup" : "closed"}
Note: passkeys are tied to this address. If you move the app to another address
later, existing passkeys stop working.`);
