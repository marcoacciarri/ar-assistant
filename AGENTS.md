# AGENTS.md

Instructions for an AI coding assistant working in this repository. Humans: the
[README](README.md) covers the same ground in prose.

**What this is.** AR Assistant: an installable web app (PWA) you talk to hands-free
while it looks through the phone's camera. One Cloudflare Worker serves the React app
and its API; data is in Cloudflare D1; each live conversation is a Durable Object; speech
and the AI model run on Workers AI. The app holds no AI vendor key.

**The usual job: "install this for me".** The person has cloned the repo and wants it
running on their own Cloudflare account. Follow [Install](#install). Do not improvise
a different route: the scripts exist because the manual one has traps.

## First command, every time

```bash
npm run --silent doctor -- --json
```

It changes nothing. It reports every setup step as `ok`, `todo`, `warn` or `fail`.
`next` is the step to do now, with what to do in `fix`; `who` says who can do it:
`agent` (run the command) or `person` (stop and ask, see below). `failed` is true if
any check failed; `done` is true when no step is left (`warn` lines are optional and
worth reading out). Run it again after each step. If dependencies are missing it says
so; run `npm install` and repeat. `--local` skips Cloudflare and the network; without
`--silent`, npm prints a banner before the JSON.

The doctor cannot see two things: whether the person has created their account in the
app, and whether they have been told what voice costs. Those are in [Install](#install).

## Stop and ask the person

These need a human. Say what is needed and why, then wait. Never work around them.

| When | What to ask for |
|---|---|
| `npx wrangler login` | It opens a browser; the account's owner must approve. Run it, tell them to look at the browser. |
| Several Cloudflare accounts | Which one to use. Never pick for them. Put the id in `.env` (see `.env.example`). |
| Before the first deploy | Three choices that are awkward or impossible to change later: the address, the database's region, the AI model. See step 2. |
| A brand-new Cloudflare account | The first deploy may ask them to choose a `workers.dev` subdomain in the dashboard (Workers & Pages). |
| Anything that costs money | Workers Paid plan, AI Gateway credits, a domain. Explain what it buys (see [Costs](#costs-and-the-ai-model)); the purchase is theirs. |
| Creating the first account in the app | A passkey needs their fingerprint, face or PIN on their own device. Give them the address. |
| Closing sign-up | Their decision, after they have their account. Open sign-up lets anyone with the address use their AI allowance. |
| The privacy contact | The name and address shown in the app's privacy notice. Never invent one. |
| An own domain, or email recovery | Needs a domain of theirs on Cloudflare DNS, and changes its mail records. |

## Install

Needs Node 22.18 or newer and git. Everything else is installed by npm.

### 1. On this computer

```bash
npm install
npm run setup:local
```

`setup:local` writes `.dev.vars` (local settings with a fresh random secret; never
overwrites an existing one), generates the Worker's types and creates the local
database. No Cloudflare account needed.

Check: `npm run doctor -- --local` shows every "local" line as `ok`.

To try it locally:

```bash
npm run dev:offline   # everything except the AI; no Cloudflare account
npm run dev           # with voice and answers; needs `npx wrangler login`
```

Open the printed address with `localhost` (not `127.0.0.1`: passkeys need a name) and
choose "Create an account". Dev servers run until stopped: start them in the
background or in the person's own terminal, never as a blocking command.

### 2. On their Cloudflare account

First the login, which the person approves in a browser:

```bash
npx wrangler login
```

Then ask these three things **before the first deploy**, and tell them what voice
costs (see [Costs](#costs-and-the-ai-model)):

1. **The address.** The default is a free `…workers.dev` address, which is fine. If
   they want their own domain instead, it is best chosen now: passkeys are tied to the
   address, so moving later means every account has to be created again. (Starting on
   the default and moving before anyone but a test account exists loses nothing.)
2. **Where the data lives.** The database is created restricted to the EU. That can
   only be decided now. Anyone who does not want it adds `--no-eu`.
3. **The AI model.** Do they have AI Gateway credits on this account? If not, or they
   do not know, pin the open model now (`--voice-model`, below). It can be changed at
   any time.

Then deploy, with the options that follow from their answers, for example:

```bash
npm run cf:setup -- --voice-model=@cf/meta/llama-4-scout-17b-16e-instruct
```

`cf:setup` is safe to run again at any time; each step is skipped when already done.
It creates the D1 database (EU-only by default), creates its tables, builds, deploys,
stores a random cookie-signing secret, and deploys once more so the app knows its own
address. It ends by printing the address. It writes this deployment's values to
`deploy.local.json` (ignored by git; holds no secret; do not delete it).

Options, all `npm run cf:setup -- <option>`:

| Option | Effect |
|---|---|
| `--no-eu` | Let Cloudflare place the database anywhere. Only works at first creation. |
| `--origin=https://app.example.com` | Use their own domain. Decide before anyone creates an account: passkeys are tied to the address. |
| `--close-signup` / `--open-signup` | Stop or allow new accounts. |
| `--voice-model=<id>` | One AI model for everyone; `tenant` to undo. See below. |
| `--privacy-contact="Name, address"` | Who runs this copy, for the in-app privacy notice. |
| `--daily-minutes=<n>`, `--daily-answers=<n>` | What one account may use of the AI per day; `none` lifts it. Default 10 minutes of talking and 50 answers. |
| `--email-from=login@example.com` | Turn on sign-in by emailed code. See [Email recovery](#email-recovery). |

### 3. First account, then finish

1. Give the person the address. They choose "Create an account" on their own device.
2. Ask whether to close sign-up; if yes: `npm run cf:setup -- --close-signup`.
3. Ask for the privacy contact; then `npm run cf:setup -- --privacy-contact="…"`.
4. `npm run doctor`: read out anything still `todo` or `warn`.

On a phone, the app is installed from the browser: Android offers "Install the app" on
the Account screen; on iPhone it is Share, then "Add to Home Screen".

### Updating later

```bash
git pull
npm install
npm run cf:setup      # applies any new database tables, then deploys
```

`npm run deploy` is enough when there are no new files in `migrations/`.

## Costs and the AI model

Say this plainly before they rely on voice; it is the most common surprise.

- **Free plan**: the app, database and login run free. Workers AI gives 10,000
  "neurons" a day. Listening costs 700 a minute and spoken answers come on top, so
  that is **about ten minutes of conversation a day**, shared by everyone using the
  deployment. It resets at 00:00 UTC; the app says so when it runs out.
- **Per-account limit**: separately, the app gives each account 10 minutes of talking
  and 50 answers a day (UTC). On the paid plan, ask the person whether to raise it. It
  does not cap the deployment as a whole: several accounts each get their own.
- **Workers Paid plan**: lifts the daily limit and bills usage beyond it. Needed
  for real use.
- **Which model answers**: by default the app asks for Claude through Cloudflare's AI
  Gateway, which needs Unified Billing credits on the account (dashboard, AI Gateway).
  Without credits it falls back to an open model automatically, but each answer first
  waits about two seconds for the refusal. So **without credits, pin the open model**:

  ```bash
  npm run cf:setup -- --voice-model=@cf/meta/llama-4-scout-17b-16e-instruct
  ```

  The model must accept images if the camera is to work. The session screen shows which
  model gave the last answer. Models are defined in `worker/voice/model.ts`.
- **No AI key is ever needed or stored.** Do not add one, and do not ask for one.

## Email recovery

Optional. Without it a lost passkey means a lost account. It needs a domain on
Cloudflare DNS in the same account, and enabling it adds mail records to that domain,
including a strict DMARC policy: check with the person first if the domain already
sends mail from elsewhere.

```bash
npx wrangler email sending enable example.com
npm run cf:setup -- --email-from=login@example.com
```

## When something goes wrong

| Symptom | Cause and fix |
|---|---|
| `npm install` reports vulnerabilities | Tell the person the count. `npm audit fix` is safe to offer; never `npm audit fix --force`, which changes major versions. |
| `npm install` fails inside a package's own install step (for example esbuild) | Usually a dropped download. Run it again before looking further. |
| A command stops asking which account | Several accounts, none chosen. Ask the person; write `CLOUDFLARE_ACCOUNT_ID=<id>` to `.env`. |
| "Not logged in" although they logged in | Often the network, not the login. Retry once before asking them to log in again. |
| Deploy fails: an asset is over 25 MiB | The build was bypassed. Always deploy with `npm run deploy` or `npm run cf:setup`, never bare `wrangler deploy`. |
| The app opens but nobody can sign in (503 on `/api/auth/…`) | The cookie secret or the app's address is missing. `npm run cf:setup`. On purpose: no secret, no login. |
| "Create an account" is missing | Sign-up is closed. `npm run cf:setup -- --open-signup`. |
| Passkey fails locally | Opened as `127.0.0.1` or over a plain-http LAN address. Use `localhost`, or a real https address. |
| Passkeys stopped working after a move | They are tied to the address. Moving the app invalidates them; this cannot be undone from here. |
| Voice: "Speech recognition failed to start", or it stops after working | The free daily AI allowance is used up. It resets at 00:00 UTC, or they upgrade the plan. Your own test calls spend the same allowance. |
| Microphone or camera dead on the deployed app but fine locally | The dev server does not apply the security policy in `public/_headers`. Reproduce on a production build: `npm run build && npx vite preview`. |
| Testing on a phone against this computer | Camera and microphone need https. Deploy, or use a tunnel and set `APP_ORIGIN` in `.dev.vars` to the tunnel's address. |
| Type errors about `Env` or bindings | `npm run types` (also after any change to `wrangler.jsonc`). |
| Email code never arrives | The sending domain is not enabled, or `--email-from` was never set. `npm run doctor` shows which. |
| Voice misbehaves on one device | Account screen, "Fault-finding": switch it on, reproduce, then read the `voice_diagnostics` table. It never holds what was said. |

## Never

- Never commit or print `.dev.vars`, `.env` or `deploy.local.json`, and never put an
  account id, database id or secret in a tracked file. A clone must stay deployable
  on anyone's account.
- Never set `DEV_AUTH=1` anywhere but local `.dev.vars`. It skips login.
- Never run `wrangler deploy` without a build, and never hand-edit generated files
  (`worker-configuration.d.ts`, `dist/`, `public/ort/`, `migrations/0002_auth.sql`).
- Never delete or recreate the database to fix a problem: the EU setting cannot be
  changed afterwards, and the data is the person's.
- Never change an existing file in `migrations/`. Add a new numbered one.
- Never store audio or pictures, and never log what was said or seen. Logs carry
  event names, counts and timings only.
- Never weaken the consent checks, the per-workspace scoping in
  `worker/db/tenant-db.ts`, or the security headers to make something work.

## Working on the code

Run all four before saying a change is done:

```bash
npm run lint
npm run typecheck
npm test                              # Workers runtime, throwaway database, no Cloudflare login
PW_CHANNEL=chrome npm run test:e2e    # real browser; or `npx playwright install chromium` first
```

| Path | What lives there |
|---|---|
| `src/app/` | Providers, router, offline start-up. Wires features together. |
| `src/features/<name>/` | One feature each; others import only its `index.ts` (the linter enforces this). |
| `src/shared/` | UI pieces, hooks and helpers with no knowledge of features. |
| `worker/index.ts` | Every API route. `worker/auth/` login, `worker/db/` data, `worker/voice/` the live conversation. |
| `contracts/` | Types and validation shared by browser and server. The only thing both may import. |
| `migrations/` | Database tables, applied in order. |
| `public/sw.js`, `public/_headers` | Offline shell; security headers. |
| `scripts/` | `cf-setup`, `setup-local`, `doctor`. |
| `tests/`, `e2e/` | Server tests; browser tests. |

Conventions that matter here:

- Server data goes through TanStack Query (`queryOptions` per feature, keys starting
  with the workspace id). No fetching in `useEffect`. The live voice stream is the one
  exception; it is not a query.
- Every database statement goes through `TenantDb`, which scopes it to the signed-in
  workspace and user. The workspace comes from the login, never from the request.
- Anything personal kept on the device is removed by `src/shared/lib/device-data.ts`
  on sign-out. New on-device storage must be added there.
- Comments say why, in plain words. Text shown to people is plain English, no jargon.
- Cloudflare's products change often. Check current documentation
  (https://developers.cloudflare.com/workers/llms.txt) before relying on memory for
  bindings, limits or `wrangler` options.
