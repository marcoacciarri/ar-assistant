import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside the real Workers runtime with a throwaway local D1 database.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        // Tests never call Cloudflare: the AI binding is not reached by any test,
        // and CI has no Cloudflare login.
        remoteBindings: false,
        // Tests state their own settings so a developer's .dev.vars cannot change the outcome.
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations, BETTER_AUTH_SECRET: "test-only-secret-0123456789abcdef", DEV_AUTH: "", ALLOW_SIGNUP: "", APP_ORIGIN: "", EMAIL_FROM: "" },
        },
      }),
    ],
    test: { include: ["tests/**/*.test.ts"] },
  };
});
