import { SPEECH_MODEL_REVISION } from "../../../contracts/speech-model";

export const SPEECH_MODEL_SIZE = "about 45 MB";
/** Model files are asked of this app, which fetches them from Hugging Face (see /api/speech-model in the Worker). */
export const SPEECH_MODEL_HOST = "/api/speech-model/";
/** Whisper expects sound at this rate. */
export const SPEECH_RATE = 16_000;

/** The runtime is served by this app (see scripts/copy-ort.mjs), never from a public CDN. */
const version = `?v=${encodeURIComponent(import.meta.env.ORT_VERSION)}`;
export const RUNTIME_FILES = { mjs: `/ort/ort-wasm-simd-threaded.mjs${version}`, wasm: `/ort/ort-wasm-simd-threaded.wasm${version}` };

const FLAG = "offline-voice-ready";
/** The library's own name for where it keeps downloaded model files (Cache Storage). */
export const MODEL_CACHE = "transformers-cache";
const flag = () => {
  try {
    return localStorage.getItem(FLAG);
  } catch {
    return null;
  }
};
/** Set once the model has been fully downloaded and has loaded on this device: holds which version. */
export const speechModelDownloaded = () => flag() === SPEECH_MODEL_REVISION;
/** A different version was downloaded earlier: its files are dead weight and should go before fetching anew. */
export const speechModelOutdated = () => flag() !== null && !speechModelDownloaded();
export const markSpeechModelDownloaded = (ready: boolean) => {
  try {
    if (ready) localStorage.setItem(FLAG, SPEECH_MODEL_REVISION);
    else localStorage.removeItem(FLAG);
  } catch {
    // Storage refused (private browsing): the model simply has to be fetched again next time.
  }
};

export type WorkerRequest = { type: "load" } | { type: "transcribe"; id: number; audio: Float32Array };
export type WorkerReply =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready" }
  | { type: "failed"; message: string }
  | { type: "heard"; id: number; text: string };
