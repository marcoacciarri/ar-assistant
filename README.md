# AR Assistant

A hands-free AI assistant you talk to while it sees through your camera, so your
hands stay on the job. It is an installable web app (PWA) for phones first and
AR glasses later, running entirely on Cloudflare.

"AR Assistant" is a working name.

## Status

Early. Phase 1 (the skeleton) is done; the assistant itself is not built yet.

| Phase | What | State |
|---|---|---|
| 1 | Accounts with passkeys, private workspaces, work-session history, tests, CI | Done |
| 2 | Live voice, install to home screen, keep screen awake | Next |
| 3 | Camera: the assistant sees what you see | Planned |
| 4 | Hands-free polish, step-by-step mode | Planned |
| 5 | Consent, data export and deletion, retention jobs | Planned |
| 6 | Offline mode with an on-device model | Planned |
| 7 | Your own manuals as knowledge, then AR glasses | Planned |

## How it is built

- **App**: React 19, Vite, TanStack Router and Query, in feature folders under `src/`.
- **Server**: one Cloudflare Worker (`worker/`) with a Hono API under `/api`.
- **Data**: Cloudflare D1. Every row belongs to a workspace (tenant), and all
  queries go through one data layer that scopes them by workspace and user.
- **Login**: passkeys only (Better Auth). No passwords. Creating an account asks
  for no personal details.
- **Privacy by default**: text transcripts are kept 30 days; audio and images
  are never stored.

## Run it locally

Needs Node 22 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars   # then put a long random value in BETTER_AUTH_SECRET
npm run types
npm run db:migrate:local
npm run dev
```

Open the address Vite prints (use `localhost`, not `127.0.0.1`: passkeys need a
name) and choose "Create an account".

## Checks

```bash
npm run lint        # includes the rules that keep feature folders apart
npm run typecheck
npm test            # runs in the Workers runtime: workspace isolation, passkey login
npm run test:e2e    # real browser with a simulated passkey, on a throwaway database
```

`npm run test:e2e` needs a browser: either `npx playwright install chromium`, or
use the Chrome you already have with `PW_CHANNEL=chrome npm run test:e2e`.

## Deploy your own

You need a Cloudflare account. The free plan is enough for Phase 1.

1. Create the database. The EU restriction can only be chosen at creation; leave
   the flag out if you do not want it.
   ```bash
   npx wrangler d1 create ar-assistant-db --jurisdiction=eu
   ```
   Put the `database_id` it prints into `wrangler.jsonc`, replacing the one there.
2. Create its tables.
   ```bash
   npx wrangler d1 migrations apply DB --remote
   ```
3. Set the secret that signs login cookies (any long random text).
   ```bash
   npx wrangler secret put BETTER_AUTH_SECRET
   ```
4. In `wrangler.jsonc`, set `APP_ORIGIN` to the exact address the app will be
   opened at. Passkeys are tied to this address: if it changes later, existing
   passkeys stop working.
5. Build and deploy.
   ```bash
   npm run build && npx wrangler deploy
   ```
6. Sign-up is closed by default. Set `ALLOW_SIGNUP` to `"1"` in `wrangler.jsonc`,
   deploy, create your account, then set it back and deploy again.

Without `BETTER_AUTH_SECRET` and `APP_ORIGIN` nobody can sign in. That is on purpose.

## License

MIT. See [LICENSE](LICENSE).
