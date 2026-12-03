/// <reference types="@cloudflare/vitest-plugin/types" />
import type { D1Migration } from "cloudflare:test";

declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[];
      BETTER_AUTH_SECRET?: string;
      DEV_AUTH?: string;
      ALLOW_SIGNUP?: string;
      APP_ORIGIN?: string;
      EMAIL_FROM?: string;
    }
  }
}
