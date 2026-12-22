/// <reference lib="webworker" />
// Speech to text on the device, off the main thread so the screen stays responsive.
// Sound comes in, text goes out; nothing here talks to this app's server.
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";
import { SPEECH_MODEL, SPEECH_MODEL_REVISION } from "../../../contracts/speech-model";
import { RUNTIME_FILES, SPEECH_MODEL_HOST, type WorkerReply, type WorkerRequest } from "./model";

env.allowLocalModels = false;
env.remoteHost = `${self.location.origin}${SPEECH_MODEL_HOST}`;
// A failed download says which file it was: "Load failed" alone has cost a day once already.
env.fetch = async (input: string | URL, init?: RequestInit) => {
  try {
    return await fetch(input, init);
  } catch (error) {
    const url = new URL(String(input), self.location.origin);
    throw new Error(`${error instanceof Error ? error.message : String(error)} (${url.host}${url.pathname.slice(-60)})`, { cause: error });
  }
};
const wasm = env.backends.onnx.wasm;
if (wasm) {
  wasm.wasmPaths = RUNTIME_FILES;
  // More than one thread needs cross-origin isolation headers, which would break other parts of the app.
  wasm.numThreads = 1;
}

const reply = (message: WorkerReply) => postMessage(message);
let recogniser: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load() {
  // Several files download in parallel: report their sum.
  const files = new Map<string, { loaded: number; total: number }>();
  recogniser ??= pipeline("automatic-speech-recognition", SPEECH_MODEL, {
    revision: SPEECH_MODEL_REVISION,
    dtype: "q8",
    device: "wasm",
    progress_callback: (event) => {
      if (event.status !== "progress") return;
      files.set(event.file, { loaded: event.loaded, total: event.total });
      let loaded = 0;
      let total = 0;
      for (const file of files.values()) {
        loaded += file.loaded;
        total += file.total;
      }
      reply({ type: "progress", loaded, total });
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>;
  return recogniser;
}

/** Whisper writes sounds as "[BLANK_AUDIO]" or "(wind blowing)": those are not words anyone said. */
const spokenWords = (text: string) =>
  text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.type === "load") {
    load().then(
      () => reply({ type: "ready" }),
      (error) => {
        recogniser = null;
        reply({ type: "failed", message: String(error instanceof Error ? error.message : error).slice(0, 200) });
      },
    );
    return;
  }
  void load()
    .then((recognise) => recognise(request.audio))
    .then(
      (result) => reply({ type: "heard", id: request.id, text: spokenWords(Array.isArray(result) ? (result[0]?.text ?? "") : result.text) }),
      () => reply({ type: "heard", id: request.id, text: "" }),
    );
});
