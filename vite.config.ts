import { existsSync, readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import type { DeployLocal } from "./scripts/deploy-local.ts";

/**
 * Settings that belong to one Cloudflare account, written by `npm run cf:setup`
 * and never committed. Absent on a fresh clone, where only local development runs.
 */
const DEPLOY_LOCAL = "deploy.local.json";
const deployLocal: DeployLocal = existsSync(DEPLOY_LOCAL) ? JSON.parse(readFileSync(DEPLOY_LOCAL, "utf8")) : {};

/**
 * The speech library ships a WebGPU build of its engine and the bundler would copy it
 * into the app. It is unused (the app serves the smaller CPU build itself, see
 * scripts/copy-ort.mjs) and, at 27 MB, over Cloudflare's 25 MiB limit per file, so a
 * deploy would be refused. Leave it out of the build.
 */
const dropBundledSpeechEngine: Plugin = {
  name: "drop-bundled-speech-engine",
  generateBundle(_options, bundle) {
    for (const name of Object.keys(bundle)) {
      if (/ort-wasm[^/]*\.wasm$/.test(name)) delete bundle[name];
    }
  },
};

export default defineConfig(({ command }) => ({
  worker: { format: "es", plugins: () => [dropBundledSpeechEngine] },
  // Changes with every build: the app's saved offline copy is only read by the build that wrote it.
  define: {
    "import.meta.env.BUILD_ID": JSON.stringify(Date.now().toString(36)),
    // In the address of the speech engine's files, so a newer engine is never mistaken for a stored older one.
    "import.meta.env.ORT_VERSION": JSON.stringify(
      JSON.parse(readFileSync("node_modules/onnxruntime-web/package.json", "utf8")).version,
    ),
  },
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
          ...(deployLocal.daily_voice_minutes ? { DAILY_VOICE_MINUTES: deployLocal.daily_voice_minutes } : {}),
          ...(deployLocal.daily_answers ? { DAILY_ANSWERS: deployLocal.daily_answers } : {}),
        };
      },
    }),
  ],
}));
