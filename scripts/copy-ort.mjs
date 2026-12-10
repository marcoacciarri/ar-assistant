// Copies the speech engine's runtime (ONNX Runtime, WebAssembly build) from node_modules
// into public/ort, so the app serves it itself instead of fetching it from a public CDN.
// The plain CPU build is used on purpose: the WebGPU builds are over Cloudflare's 25 MiB
// per-file limit for static assets, and a tiny speech model does not need them.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const dist = dirname(createRequire(import.meta.url).resolve("onnxruntime-web"));
mkdirSync("public/ort", { recursive: true });
for (const file of ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) {
  copyFileSync(join(dist, file), join("public/ort", file));
}
