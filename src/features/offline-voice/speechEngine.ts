// "?worker&url": the build bundles the worker and its speech library into their own file and gives its address.
// oxlint-disable-next-line import/default -- the linter cannot see that the build tool provides this export
import workerUrl from "./stt.worker?worker&url";
import {
  markSpeechModelDownloaded,
  MODEL_CACHE,
  RUNTIME_FILES,
  speechModelDownloaded,
  speechModelOutdated,
  type WorkerReply,
  type WorkerRequest,
} from "./model";

type Progress = (fraction: number) => void;

/**
 * One background worker for the whole app holds the speech model in memory. It is only
 * started when someone downloads the model or starts listening offline.
 */
let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let nextId = 1;
const waiting = new Map<number, (text: string) => void>();
const watchers = new Set<Progress>();

const dropModelFiles = () => ("caches" in globalThis ? caches.delete(MODEL_CACHE).catch(() => false) : Promise.resolve(false));

/**
 * The app files offline listening needs, for the service worker to keep (see
 * src/app/offline.ts). Empty unless this device has downloaded the speech model.
 */
export const offlineVoiceFiles = () => (speechModelDownloaded() ? [workerUrl, RUNTIME_FILES.mjs, RUNTIME_FILES.wasm] : []);

function start() {
  if (worker) return worker;
  worker = new Worker(workerUrl, { type: "module" });
  worker.addEventListener("message", (event: MessageEvent<WorkerReply>) => {
    const reply = event.data;
    if (reply.type === "progress" && reply.total > 0) watchers.forEach((watch) => watch(reply.loaded / reply.total));
    if (reply.type === "heard") {
      waiting.get(reply.id)?.(reply.text);
      waiting.delete(reply.id);
    }
  });
  return worker;
}

/** Downloads the model if this device does not have it yet, and gets it ready to listen. */
export function loadSpeechModel(onProgress?: Progress): Promise<void> {
  if (onProgress) watchers.add(onProgress);
  const done = () => {
    if (onProgress) watchers.delete(onProgress);
  };
  ready ??= (speechModelOutdated() ? dropModelFiles() : Promise.resolve(false)).then(
    () =>
      new Promise<void>((resolve, reject) => {
        const engine = start();
        const listen = (event: MessageEvent<WorkerReply>) => {
          if (event.data.type !== "ready" && event.data.type !== "failed") return;
          engine.removeEventListener("message", listen);
          if (event.data.type === "ready") {
            markSpeechModelDownloaded(true);
            resolve();
          } else {
            ready = null;
            reject(new Error(event.data.message));
          }
        };
        engine.addEventListener("message", listen);
        // A worker that cannot even start (blocked, out of memory) says so here, not in a message.
        engine.addEventListener(
          "error",
          (event) => {
            engine.removeEventListener("message", listen);
            worker = null;
            ready = null;
            reject(new Error(`worker: ${event.message || "could not start"}`));
          },
          { once: true },
        );
        engine.postMessage({ type: "load" } satisfies WorkerRequest);
      }),
  );
  return ready.finally(done);
}

/** Sound (16 kHz, mono) in, the words in it out. Empty when nothing intelligible was said. */
export function transcribe(audio: Float32Array): Promise<string> {
  const id = nextId++;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    start().postMessage({ type: "transcribe", id, audio } satisfies WorkerRequest, [audio.buffer]);
  });
}

/**
 * Removes the downloaded model from this device and stops the worker. The engine that ran
 * it (kept by the service worker) goes at the next start of the app, once it is no longer
 * on the list of files to keep.
 */
export async function removeSpeechModel() {
  worker?.terminate();
  worker = null;
  ready = null;
  waiting.clear();
  markSpeechModelDownloaded(false);
  await dropModelFiles();
}
