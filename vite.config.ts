import { existsSync, readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Settings that belong to one Cloudflare account, written by `npm run cf:setup`
 * and never committed. Absent on a fresh clone, where only local development runs.
 */
type DeployLocal = {
  database_id?: string;
  app_origin?: string;
  allow_signup?: boolean;
  email_from?: string;
  data_jurisdiction?: string;
  voice_model?: string;
  privacy_contact?: string;
};
const DEPLOY_LOCAL = "deploy.local.json";
const deployLocal: DeployLocal = existsSync(DEPLOY_LOCAL) ? JSON.parse(readFileSync(DEPLOY_LOCAL, "utf8")) : {};

export default defineConfig(({ command }) => ({
  // Changes with every build: the app's saved offline copy is only read by the build that wrote it.
  define: { "import.meta.env.BUILD_ID": JSON.stringify(Date.now().toString(36)) },
  plugins: [
    react(),
    cloudflare({
      // Browser tests (E2E=1) get their own throwaway local database; see e2e/prepare.ts.
      ...(process.env.E2E ? { persistState: { path: ".wrangler/e2e-state" } } : {}),
      // The AI (voice) runs on Cloudflare even in development, which needs a Cloudflare
      // login. LOCAL_ONLY=1 (`npm run dev:offline`, and the browser tests) skips that:
      // everything works except the assistant's answers.
      ...(process.env.LOCAL_ONLY || process.env.E2E ? { remoteBindings: false } : {}),
      // Only a production build gets the account's values; `vite dev` stays purely local.
      config: (config) => {
        if (command !== "build") return;
        const db = config.d1_databases?.find((d) => d.binding === "DB");
        if (db && deployLocal.database_id) db.database_id = deployLocal.database_id;
        config.vars = {
          ...config.vars,
          ...(deployLocal.app_origin ? { APP_ORIGIN: deployLocal.app_origin } : {}),
          ...(deployLocal.allow_signup ? { ALLOW_SIGNUP: "1" } : {}),
          ...(deployLocal.email_from ? { EMAIL_FROM: deployLocal.email_from } : {}),
          ...(deployLocal.data_jurisdiction ? { DATA_JURISDICTION: deployLocal.data_jurisdiction } : {}),
          ...(deployLocal.voice_model ? { VOICE_MODEL: deployLocal.voice_model } : {}),
          ...(deployLocal.privacy_contact ? { PRIVACY_CONTACT: deployLocal.privacy_contact } : {}),
        };
      },
    }),
  ],
}));
