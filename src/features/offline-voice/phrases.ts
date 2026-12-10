import { SPEECH_RATE } from "./model";

/** Loudness above which sound counts as someone speaking. */
const SPEAKING = 0.02;
/** A phrase ends after this much quiet. */
const QUIET_MS = 800;
const MIN_MS = 300;
const MAX_MS = 12_000;
/** Sound kept from just before speech was detected, so the first syllable is not clipped. */
const LEAD_IN_MS = 300;

/** Straight-line resampling to the rate the speech model expects. Plenty for speech. */
function toSpeechRate(samples: Float32Array, rate: number) {
  if (rate === SPEECH_RATE) return samples;
  const out = new Float32Array(Math.floor((samples.length * SPEECH_RATE) / rate));
  const step = rate / SPEECH_RATE;
  for (let i = 0; i < out.length; i++) {
    const at = i * step;
    const before = Math.floor(at);
    const after = Math.min(before + 1, samples.length - 1);
    out[i] = samples[before]! + (samples[after]! - samples[before]!) * (at - before);
  }
  return out;
}

/**
 * Listens to the microphone and hands over one spoken phrase at a time, cut where the
 * person pauses. `shouldIgnore` is asked continuously, so the phone's own voice reading
 * a step aloud is never taken for the person speaking. Returns a function that stops it
 * and releases the microphone. Sound never leaves this function except to `onPhrase`.
 */
export async function listenForPhrases(onPhrase: (audio: Float32Array) => void, shouldIgnore: () => boolean): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const context = new AudioContext();
  if (context.state === "suspended") await context.resume();
  const source = context.createMediaStreamSource(stream);
  // Deprecated in favour of worklets, but it needs no extra file and works on every phone browser.
  const tap = context.createScriptProcessor(4096, 1, 1);
  const rate = context.sampleRate;
  const chunkMs = (4096 / rate) * 1000;

  let leadIn: Float32Array[] = [];
  let phrase: Float32Array[] = [];
  let quietMs = 0;
  const reset = () => {
    leadIn = [];
    phrase = [];
    quietMs = 0;
  };
  const finish = () => {
    const chunks = phrase;
    reset();
    if (chunks.length * chunkMs < MIN_MS + QUIET_MS) return;
    const joined = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      joined.set(chunk, offset);
      offset += chunk.length;
    }
    onPhrase(toSpeechRate(joined, rate));
  };

  tap.onaudioprocess = (event) => {
    if (shouldIgnore()) return reset();
    const chunk = new Float32Array(event.inputBuffer.getChannelData(0));
    let sum = 0;
    for (const sample of chunk) sum += sample * sample;
    const loud = Math.sqrt(sum / chunk.length) > SPEAKING;

    if (phrase.length === 0) {
      if (!loud) {
        leadIn.push(chunk);
        if (leadIn.length * chunkMs > LEAD_IN_MS) leadIn.shift();
        return;
      }
      phrase = [...leadIn, chunk];
      leadIn = [];
      return;
    }
    phrase.push(chunk);
    quietMs = loud ? 0 : quietMs + chunkMs;
    if (quietMs >= QUIET_MS || phrase.length * chunkMs >= MAX_MS) finish();
  };
  source.connect(tap);
  // A script processor only runs while connected onwards; it writes silence, so nothing is heard.
  tap.connect(context.destination);

  return () => {
    tap.onaudioprocess = null;
    source.disconnect();
    tap.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    void context.close().catch(() => {});
  };
}
