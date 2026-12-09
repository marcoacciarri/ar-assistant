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
// With several Cloudflare accounts, put CLOUDFLARE_ACCOUNT_ID=<id> in a .env file first.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const DB_NAME = "ar-assistant-db";
const FILE = "deploy.local.json";
type DeployLocal = {
  database_id?: string;
  app_origin?: string;
  allow_signup?: boolean;
  email_from?: string;
  /** "eu": live conversations (Durable Objects) are kept in the EU, like the database. */
  data_jurisdiction?: string;
  /** One model for everyone, e.g. @cf/meta/llama-4-scout-17b-16e-instruct. Unset: per tenant. */
  voice_model?: string;
  privacy_contact?: string;
};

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

step("Checking your Cloudflare login");
wrangler("whoami");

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
New accounts: ${settings.allow_signup ? "OPEN. Create yours, then run: npm run cf:setup -- --close-signup" : "closed"}
Note: passkeys are tied to this address. If you move the app to another address
later, existing passkeys stop working.`);
