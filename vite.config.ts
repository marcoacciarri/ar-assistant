import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Browser tests (E2E=1) get their own throwaway local database; see e2e/prepare.ts.
  plugins: [react(), cloudflare(process.env.E2E ? { persistState: { path: ".wrangler/e2e-state" } } : {})],
});
