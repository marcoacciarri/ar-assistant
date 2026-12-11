/**
 * The speech model that runs on the phone itself: OpenAI's open "Whisper tiny"
 * (English), in the 8-bit build published by the ONNX community on Hugging Face.
 * Small enough for any phone; good enough for short commands and plain questions.
 */
export const SPEECH_MODEL = "onnx-community/whisper-tiny.en";
export const SPEECH_MODEL_SIZE = "about 45 MB";
/** Model files are asked of this app, which fetches them from Hugging Face (see /api/speech-model in the Worker). */
export const SPEECH_MODEL_HOST = "/api/speech-model/";
/** Whisper expects sound at this rate. */
export const SPEECH_RATE = 16_000;

/** The runtime is served by this app (see scripts/copy-ort.mjs), never from a public CDN. */
const version = `?v=${encodeURIComponent(import.meta.env.ORT_VERSION)}`;
export const RUNTIME_FILES = { mjs: `/ort/ort-wasm-simd-threaded.mjs${version}`, wasm: `/ort/ort-wasm-simd-threaded.wasm${version}` };

const FLAG = "offline-voice-ready";
/** Set once the model has been fully downloaded and has loaded on this device. */
export const speechModelDownloaded = () => {
  try {
    return localStorage.getItem(FLAG) === "1";
  } catch {
    return false;
  }
};
export const markSpeechModelDownloaded = (ready: boolean) => {
  try {
    if (ready) localStorage.setItem(FLAG, "1");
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
