# AR Assistant

A hands-free AI assistant you talk to while it sees through your camera, so your
hands stay on the job. It is an installable web app (PWA) for phones first and
AR glasses later, running entirely on Cloudflare.

"AR Assistant" is a working name.

## Status

Working, and still early. You talk to the assistant and it answers out loud, it can look through the camera, walk you through a job step by step, and keep the steps going with no signal.

| Phase | What | State |
|---|---|---|
| 1 | Accounts with passkeys and email recovery, private workspaces, work-session history, tests, CI | Done |
| 2 | Live voice, consent, install to home screen, keep screen awake | Done |
| 3 | Camera: one photo goes with each question, with its own consent; nothing is saved | Done |
| 4 | Step-by-step mode, spoken commands (next, back, camera on, end session), history and steps readable offline | Done |
| 5 | Your data: nightly deletion of expired sessions, download everything, delete a session or the account, privacy notice | Done |
| 6 | Voice without signal: an optional on-device speech model (45 MB) for "next / back / repeat"; questions asked offline are saved and asked later | Done |
| 7 | Your own manuals as knowledge, then AR glasses | Planned |

## Install it with an AI assistant

The quickest way to get your own copy running is to let an AI coding assistant do
it. Clone this repository, open the folder in the assistant you use (Claude Code,
Cursor, Codex, Copilot, Gemini CLI or similar), and say:

> Set this app up for me on my Cloudflare account. Follow AGENTS.md.

[AGENTS.md](AGENTS.md) tells it exactly what to run, what to check, and when to stop
and ask you: logging in to Cloudflare, anything that costs money, creating your
account in the app, and what to put in the privacy notice. You need a Cloudflare
account (free is enough to try it) and Node 22.18 or newer.

At any point, this says what is set up and what the next step is:

```bash
npm run doctor
```

Prefer to do it by hand? The two sections below, "Run it locally" and "Deploy your
own", are the same steps.

## How it is built

- **App**: React 19, Vite, TanStack Router and Query, in feature folders under `src/`.
- **Server**: one Cloudflare Worker (`worker/`) with a Hono API under `/api`.
- **Data**: Cloudflare D1. Every row belongs to a workspace (tenant), and all
  queries go through one data layer that scopes them by workspace and user.
- **Login**: passkeys (Better Auth). No passwords. Creating an account asks for
  no personal details. Optional fallback for a lost passkey: a recovery email you
  add and confirm yourself, which can then receive a one-time sign-in code.
- **Voice**: one Durable Object per work session (Cloudflare Agents SDK) turns
  speech into text, asks the model and speaks the answer. Speech and the model run
  on Workers AI through AI Gateway, so the app holds no AI vendor key.
- **Consent first**: the microphone is never used, and no connection is opened,
  until the person has agreed; the agreement is recorded and can be withdrawn.
- **Privacy by default**: text transcripts are kept 30 days unless you choose 7
  or 90 on the Account screen; audio and images are never stored.
- **Limits per person**: each account is limited in how many requests it can
  make a minute, and in how much of the AI it can use a day (10 minutes of
  talking and 50 answers unless you change it).

## Run it locally

Needs Node 22.18 or newer (the scripts are TypeScript run directly by Node).

```bash
npm install
npm run setup:local   # local settings with a random secret, types, local database
npm run dev
```

The assistant's voice and answers run on Cloudflare even in development, so
`npm run dev` needs `npx wrangler login` first (Workers AI has a free daily
allowance). To try everything else without a Cloudflare account, use
`npm run dev:offline`.

Open the address Vite prints (use `localhost`, not `127.0.0.1`: passkeys need a
name) and choose "Create an account".

## Checks

```bash
npm run lint        # includes the rules that keep feature folders apart
npm run typecheck
npm test            # runs in the Workers runtime: workspace isolation, login, consent,
                    # data rights, step commands, typed sessions
npm run test:e2e    # real browser with a simulated passkey and camera, on a throwaway database
```

`npm run test:e2e` needs a browser: either `npx playwright install chromium`, or
use the Chrome you already have with `PW_CHANNEL=chrome npm run test:e2e`.

## Deploy your own

You need a Cloudflare account (the free plan is enough to try it; see the note on
voice below) and to be logged in with `npx wrangler login`. Then:

```bash
npm run cf:setup
```

That one command, on your own account:

1. creates the database, restricted to the EU (add `-- --no-eu` if you do not want
   that; it can only be chosen at creation),
2. creates its tables,
3. deploys the app and prints its address,
4. stores a random secret that signs login cookies,
5. opens sign-up so that you can create your account.

Open the address, choose "Create an account", then close sign-up:

```bash
npm run cf:setup -- --close-signup
```

Good to know:

- Nothing about your account is committed. The database id and the app's address
  live in `deploy.local.json`, which git ignores. Keep that file.
- How much of the AI one account may use a day: `npm run cf:setup -- --daily-minutes=30 --daily-answers=150`
  (`none` for no limit). It counts per account, so with sign-up open somebody could
  still make several accounts; close sign-up if that matters.
- Say who runs your copy, for the in-app privacy notice: `npm run cf:setup -- --privacy-contact="Your name, you@example.com"`.
- Later deploys: `npm run deploy`. After pulling new migrations: `npm run cf:setup`
  again (it is safe to repeat).
- Your own domain: `npm run cf:setup -- --origin=https://app.example.com`, and add
  the domain to the Worker in the Cloudflare dashboard. Passkeys are tied to the
  address, so choose it before creating accounts: moving later breaks existing passkeys.
- Which AI answers: by default the app asks for Claude through Cloudflare's AI
  Gateway, which needs Unified Billing credits on your account (AI Gateway in the
  dashboard). Without credits it falls back automatically to an open model on
  Workers AI, and the session screen shows which model gave the last answer.
  That first, refused attempt costs about two seconds per answer, so without
  credits pin the open model:
  `npm run cf:setup -- --voice-model=@cf/meta/llama-4-scout-17b-16e-instruct`
- Voice needs more than the free plan for real use. Workers AI gives 10,000 free
  "neurons" a day; listening alone costs 700 per minute and the spoken answers come
  on top, so the free allowance lasts roughly ten minutes of conversation a day.
  When it runs out the app says so and voice stops until 00:00 UTC. The Workers
  Paid plan lifts the limit and bills usage beyond the free allowance.
- Sign-in by emailed code (the lost-passkey fallback) is off until you give it a
  sender. You need a domain on Cloudflare DNS in the same account:
  ```bash
  npx wrangler email sending enable example.com
  npm run cf:setup -- --email-from=login@example.com
  ```
  Enabling sending adds mail records to the domain, including a strict DMARC
  policy; check that first if the domain already sends mail from elsewhere.
- Several Cloudflare accounts: put `CLOUDFLARE_ACCOUNT_ID=<id>` in a `.env` file first
  (see `.env.example`; `npx wrangler whoami` lists the ids).
- Without the cookie secret and the app address nobody can sign in. That is on purpose.

## License

MIT. See [LICENSE](LICENSE).
