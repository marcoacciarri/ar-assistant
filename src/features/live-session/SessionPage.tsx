import { useQuery } from "@tanstack/react-query";
import { aiStatusSchema } from "../../../contracts";
import { api } from "../../shared/lib/api";
import { Link } from "@tanstack/react-router";
import { useVoiceAgent } from "agents/voice/react";
import { installDirectPlayback } from "./directPlayback";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useWakeLock } from "../../shared/hooks/useWakeLock";
import { MicIcon, MicOffIcon } from "../../shared/ui/icons";
import { useAuth } from "../auth";
import { useConsent, VoiceConsent } from "../consent";
import { useMediaDevices } from "../media-devices";
import { workSessionQueryOptions } from "../sessions-history";
import { useVoiceDiagnostics } from "./useVoiceDiagnostics";

/** "@cf/meta/llama-4-scout-17b-16e-instruct" → "llama-4-scout-17b-16e-instruct"; "anthropic/claude-…" → "claude-…". */
function modelLabel(message: unknown): string | null {
  if (typeof message !== "object" || message === null) return null;
  const { type, model } = message as { type?: unknown; model?: unknown };
  return type === "answered_by" && typeof model === "string" ? (model.split("/").at(-1) ?? model) : null;
}

/** The next midnight UTC (when Cloudflare's daily allowance resets), as a local clock time. */
function nextUtcMidnight() {
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(reset);
}

const STATUS_TEXT = {
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
} as const;

/** The hands-free conversation for one work session. */
export default function SessionPage({ sessionId }: { sessionId: string }) {
  const { tenantId } = useAuth();
  const { voiceAi } = useConsent();
  const session = useQuery(workSessionQueryOptions(tenantId, sessionId));

  if (session.isPending) return <p className="status">Loading…</p>;
  if (session.isError || !session.data) {
    return (
      <>
        <h1>Session not found</h1>
        <p className="lead">It may have been deleted after its keep-until date.</p>
        <Link to="/history" className="button secondary">
          Back to history
        </Link>
      </>
    );
  }
  return (
    <>
      <h1 className="session-title">{session.data.title}</h1>
      {voiceAi ? <Conversation sessionId={sessionId} /> : <VoiceConsent />}
    </>
  );
}

installDirectPlayback();

/** Mounted only once consent is on record, so no connection is even attempted before that. */
function Conversation({ sessionId }: { sessionId: string }) {
  const { mic, refreshMic } = useMediaDevices();
  const voice = useVoiceAgent({
    agent: "SessionAgent",
    name: sessionId,
    // On a phone the microphone also hears the assistant through the loudspeaker. The
    // library's defaults (0.05 for 2 chunks) let that echo cut the assistant off mid-
    // sentence; these ask for clearly louder, longer speech before treating it as you
    // talking over it.
    interruptThreshold: 0.12,
    interruptChunks: 4,
  });
  // "In a session" means the microphone is live. A typed question also makes the
  // assistant think, but must not show the microphone as on.
  const [started, setStarted] = useState(false);
  const inCall = started && !(voice.status === "idle" && Boolean(voice.error));
  useWakeLock(inCall);
  useVoiceDiagnostics(sessionId, voice, inCall);

  const answeredBy = modelLabel(voice.lastCustomMessage);

  // Only when something has gone wrong: ask the server whether the AI service itself is the reason.
  const aiStatus = useQuery({
    queryKey: ["ai-status", voice.error],
    queryFn: () => api("/ai-status", aiStatusSchema),
    enabled: Boolean(voice.error),
    staleTime: 60_000,
    retry: false,
  });

  // Keep the newest line in view without the person touching the screen.
  const bottom = useRef<HTMLDivElement>(null);
  const spoken = voice.transcript.length + (voice.interimTranscript?.length ?? 0);
  useEffect(() => {
    if (spoken > 0) bottom.current?.scrollIntoView({ block: "end" });
  }, [spoken]);

  // Leaving the screen ends the session: the microphone must never stay on unseen.
  const { endCall } = voice;
  useEffect(() => endCall, [endCall]);

  // Typing is the fallback for a noisy room, or for anyone who cannot or would rather not speak.
  const [typed, setTyped] = useState("");
  const sendTyped = (event: FormEvent) => {
    event.preventDefault();
    if (!typed.trim()) return;
    voice.sendText(typed.trim());
    setTyped("");
  };

  const start = async () => {
    await voice.startCall();
    setStarted((await refreshMic()) !== "denied");
  };
  const end = () => {
    voice.endCall();
    setStarted(false);
  };

  return (
    <>
      <div className="call-status" data-status={voice.status}>
        <span className="ai-badge">AI assistant</span>
        <span role="status">{inCall && voice.isMuted ? "Microphone muted" : STATUS_TEXT[!inCall && voice.status === "listening" ? "idle" : voice.status]}</span>
        {inCall && <span className="mic-live">Microphone on</span>}
      </div>
      {answeredBy && <p className="note">Last answer by: {answeredBy}</p>}

      <div className="transcript" aria-live="polite">
        {voice.transcript.length === 0 && !voice.interimTranscript && (
          <p className="lead">
            {inCall ? "Go ahead, tell me what you are working on." : "Start the session, then just talk. Say what you are doing and where you are stuck."}
          </p>
        )}
        {voice.transcript.map((line, i) => (
          <p key={i} className={`line ${line.role}`}>
            <span className="who">{line.role === "user" ? "You" : "Assistant"}</span>
            {line.text}
          </p>
        ))}
        {voice.interimTranscript && (
          <p className="line user interim">
            <span className="who">You</span>
            {voice.interimTranscript}
          </p>
        )}
        <div ref={bottom} />
      </div>

      {mic === "denied" && (
        <p className="message" role="alert">
          The microphone is blocked for this site. Allow it in your browser's site settings, then start again.
        </p>
      )}
      {mic === "unsupported" && (
        <p className="message" role="alert">
          This browser cannot use the microphone here.
        </p>
      )}
      {voice.error && mic !== "denied" && (
        <p className="message" role="alert">
          {aiStatus.data?.state === "daily-limit"
            ? `The AI service has reached its free daily limit, so the assistant cannot listen or answer until it resets at ${nextUtcMidnight()}. Whoever runs this app can lift the limit by upgrading its Cloudflare plan.`
            : aiStatus.data?.state === "unavailable"
              ? "The AI service is not responding right now. Try again in a minute."
              : voice.error}
        </p>
      )}
      {!voice.connected && (
        <p className="message" role="status">
          <span className="spinner" />
          Connecting…
        </p>
      )}

      <form className="type-instead" onSubmit={sendTyped}>
        <label htmlFor="typed-message" className="visually-hidden">
          Type a message instead of speaking
        </label>
        <input
          id="typed-message"
          type="text"
          placeholder="Or type here"
          autoComplete="off"
          maxLength={500}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="button secondary" disabled={!voice.connected || !typed.trim()}>
          Send
        </button>
      </form>

      <div className="call-controls">
        {inCall ? (
          <>
            <button type="button" className="button secondary" aria-pressed={voice.isMuted} onClick={voice.toggleMute}>
              {voice.isMuted ? <MicOffIcon /> : <MicIcon />}
              {voice.isMuted ? "Unmute" : "Mute"}
            </button>
            <button type="button" className="button danger" onClick={end}>
              End session
            </button>
          </>
        ) : (
          <button type="button" className="button big" disabled={!voice.connected || mic === "unsupported"} onClick={() => void start()}>
            <MicIcon />
            Start talking
          </button>
        )}
      </div>
    </>
  );
}
