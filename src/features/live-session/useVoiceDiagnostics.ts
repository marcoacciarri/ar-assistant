import { useCallback, useEffect, useRef } from "react";
import { apiResponse } from "../../shared/lib/api";

type Voice = {
  status: string;
  connected: boolean;
  error: string | null;
  outputDeviceError: string | null;
  isMuted: boolean;
  audioLevel: number;
  turnMetrics: unknown;
};

type DiagnosticEvent = { at: number; kind: string; detail: string };

const clip = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value) ?? "").slice(0, 300);

/**
 * Records what the voice session does on this device (never what is said) and sends
 * it to the server, so that "it does not work on my phone" can be diagnosed: which
 * browser, did the microphone start, is it picking up sound, what error appeared.
 * Only used while the person has switched fault-finding on (Account screen).
 */
function useVoiceDiagnostics(sessionId: string, voice: Voice, inCall: boolean, camera: string) {
  const queue = useRef<DiagnosticEvent[]>([]);
  const peak = useRef(0);
  const record = useCallback((kind: string, detail: unknown = "") => {
    queue.current.push({ at: Date.now(), kind, detail: clip(detail) });
  }, []);

  // Send what has gathered every few seconds, and once more when the page goes away.
  useEffect(() => {
    const path = `/work-sessions/${encodeURIComponent(sessionId)}/diagnostics`;
    const flush = (leaving = false) => {
      if (queue.current.length === 0) return;
      const body = JSON.stringify({ events: queue.current.splice(0, 50) });
      void apiResponse(path, { method: "POST", body, keepalive: leaving }).catch(() => {});
    };
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    record("device", `${navigator.userAgent} | standalone=${standalone} | worklet=${"AudioWorkletNode" in window}`);

    // Watch the audio engine the voice library creates: on iPhones it can be put to
    // sleep ("suspended" or "interrupted") by a permission prompt, a call, or the lock screen.
    const OriginalAudioContext = window.AudioContext;
    if (OriginalAudioContext) {
      window.AudioContext = class extends OriginalAudioContext {
        constructor(options?: AudioContextOptions) {
          super(options);
          record("audio-context", `created state=${this.state} rate=${this.sampleRate}`);
          this.addEventListener("statechange", () => record("audio-context", `state=${this.state}`));
        }
      };
    }

    // The voice library reports microphone and playback problems on the console only.
    const original = { error: console.error, warn: console.warn };
    const tap = (level: "error" | "warn") =>
      (...args: unknown[]) => {
        record(`console.${level}`, args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : clip(a))).join(" "));
        original[level](...args);
      };
    console.error = tap("error");
    console.warn = tap("warn");
    // The voice library's own timeline ("[voice:client] playback.started" and the like):
    // event names and numbers only, never what was said.
    const originalInfo = console.info;
    console.info = (...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].startsWith("[voice:")) {
        const { timestamp: _timestamp, ...data } = (args[1] ?? {}) as Record<string, unknown>;
        record("voice", `${args[0].slice(7)} ${Object.keys(data).length ? clip(data) : ""}`.trim());
        return;
      }
      originalInfo(...args);
    };
    const onError = (e: ErrorEvent) => record("window.error", e.message);
    const onRejection = (e: PromiseRejectionEvent) => record("unhandled", e.reason instanceof Error ? `${e.reason.name}: ${e.reason.message}` : clip(e.reason));
    const onVisibility = () => record("visibility", document.visibilityState);
    const onLeave = () => flush(true);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onLeave);
    const timer = setInterval(flush, 3000);
    return () => {
      clearInterval(timer);
      if (OriginalAudioContext) window.AudioContext = OriginalAudioContext;
      console.error = original.error;
      console.warn = original.warn;
      console.info = originalInfo;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onLeave);
      flush(true);
    };
  }, [sessionId, record]);

  useEffect(() => {
    record("connected", String(voice.connected));
  }, [record, voice.connected]);
  useEffect(() => {
    record("status", voice.status);
  }, [record, voice.status]);
  useEffect(() => {
    record("in-call", String(inCall));
  }, [record, inCall]);
  useEffect(() => {
    record("camera", camera);
  }, [record, camera]);
  useEffect(() => {
    record("muted", String(voice.isMuted));
  }, [record, voice.isMuted]);
  useEffect(() => {
    if (voice.error) record("error", voice.error);
  }, [record, voice.error]);
  useEffect(() => {
    if (voice.outputDeviceError) record("output-error", voice.outputDeviceError);
  }, [record, voice.outputDeviceError]);
  useEffect(() => {
    if (voice.turnMetrics) record("turn", voice.turnMetrics);
  }, [record, voice.turnMetrics]);

  // Is the microphone actually picking anything up? The loudest level in each 2 seconds.
  useEffect(() => {
    peak.current = Math.max(peak.current, voice.audioLevel);
  }, [voice.audioLevel]);
  useEffect(() => {
    if (!inCall) return;
    const timer = setInterval(() => {
      record("mic-peak", peak.current.toFixed(3));
      peak.current = 0;
    }, 2000);
    return () => clearInterval(timer);
  }, [record, inCall]);
}

/** Mounted only while fault-finding is switched on, so that otherwise none of the above runs at all. */
export function VoiceDiagnostics({ sessionId, voice, inCall, camera }: { sessionId: string; voice: Voice; inCall: boolean; camera: string }) {
  useVoiceDiagnostics(sessionId, voice, inCall, camera);
  return null;
}
