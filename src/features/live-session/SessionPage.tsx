import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MAX_TYPED_CHARS,
  aiStatusSchema,
  answeredByMessageSchema,
  cameraRequestMessageSchema,
  endRequestMessageSchema,
  frameRequestMessageSchema,
  planMessageSchema,
} from "../../../contracts";
import { isStepCommand, parseVoiceCommand } from "../../../contracts/voice-commands";
import { api, ApiError } from "../../shared/lib/api";
import { Link, useNavigate } from "@tanstack/react-router";
import { useVoiceAgent } from "agents/voice/react";
import { installDirectPlayback } from "./directPlayback";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../shared/hooks/useOnline";
import { useWakeLock } from "../../shared/hooks/useWakeLock";
import { forgetPendingProgress } from "../../shared/lib/device-data";
import { speak } from "../../shared/lib/speak";
import { CameraIcon, CameraOffIcon, MicIcon, MicOffIcon } from "../../shared/ui/icons";
import { useAuth } from "../auth";
import { CameraConsent, useConsent, VoiceConsent } from "../consent";
import { useMediaDevices } from "../media-devices";
import { useOfflineEars } from "../offline-voice";
import { planQueryOptions, transcriptQueryOptions, useDeleteWorkSession, workSessionQueryOptions } from "../sessions-history";
import { PlanCard } from "./PlanCard";
import { useCamera } from "./useCamera";
import { useLocalSteps } from "./useLocalSteps";
import { useOutbox } from "./useOutbox";
import { useVoiceDiagnostics } from "./useVoiceDiagnostics";

/** "@cf/meta/llama-4-scout-17b-16e-instruct" → "llama-4-scout-17b-16e-instruct"; "anthropic/claude-…" → "claude-…". */
const modelLabel = (model: string) => model.split("/").at(-1) ?? model;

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
  const online = useOnline();

  // A saved copy is shown even if refreshing it just failed (no signal): only the server
  // answering "no such session" means it is really gone.
  if (session.data) {
    return (
      <>
        <h1 className="session-title">{session.data.title}</h1>
        {voiceAi ? <Conversation sessionId={sessionId} /> : <VoiceConsent />}
        {online && <DeleteSession sessionId={sessionId} />}
      </>
    );
  }
  if (session.isPending && !online) {
    return (
      <>
        <h1>Not saved on this device</h1>
        <p className="lead">You are offline, and this session has not been opened on this device before.</p>
        <Link to="/history" className="button secondary">
          Back to history
        </Link>
      </>
    );
  }
  if (session.isPending) return <p className="status">Loading…</p>;
  const gone = session.error instanceof ApiError && session.error.status === 404;
  return (
    <>
      <h1>{gone ? "Session not found" : "Could not open this session"}</h1>
      <p className="lead">
        {gone ? "It may have been deleted after its keep-until date." : "Check your connection and try again."}
      </p>
      <Link to="/history" className="button secondary">
        Back to history
      </Link>
    </>
  );
}

/** Two taps, so a session is never deleted by a slip of the thumb. */
function DeleteSession({ sessionId }: { sessionId: string }) {
  const { tenantId } = useAuth();
  const navigate = useNavigate();
  const remove = useDeleteWorkSession(tenantId);
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className="link-button delete-session" onClick={() => setConfirming(true)}>
        Delete this session
      </button>
    );
  }
  return (
    <div className="delete-session">
      <p className="message" role="alert">
        {remove.isError ? "Could not delete it. Check your connection and try again." : "Delete this session, its conversation and its steps? This cannot be undone."}
      </p>
      <div className="call-controls">
        <button type="button" className="button secondary" onClick={() => setConfirming(false)}>
          Keep it
        </button>
        <button
          type="button"
          className="button danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(sessionId, { onSuccess: () => void navigate({ to: "/history" }) })}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

installDirectPlayback();

/** Mounted only once consent is on record, so no connection is even attempted before that. */
function Conversation({ sessionId }: { sessionId: string }) {
  const { tenantId } = useAuth();
  const queryClient = useQueryClient();
  const plan = useQuery(planQueryOptions(tenantId, sessionId)).data ?? null;
  const online = useOnline();
  // What was said before this screen was opened, from the server's record (or the copy
  // of it kept on this device). Lines spoken from now on come live from the voice connection.
  const [openedAt] = useState(() => Date.now());
  const saved = useQuery(transcriptQueryOptions(tenantId, sessionId)).data;
  const earlier = saved?.filter((line) => line.createdAt < openedAt) ?? [];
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

  // With no connection the steps can still be moved through: by the buttons, or by voice
  // where the phone can recognise speech by itself.
  const moveLocally = useLocalSteps(tenantId, sessionId, plan, online && voice.connected);
  // Anything else said offline that looks like a real sentence is kept as a question for later.
  const outbox = useOutbox(sessionId);
  const [lastHeard, setLastHeard] = useState("");
  const offlineEars = useOfflineEars((said) => {
    setLastHeard(said);
    const command = parseVoiceCommand(said, plan);
    if (command && isStepCommand(command)) return moveLocally(command);
    if (said.trim().split(/\s+/).length >= 4) {
      outbox.add(said.trim());
      speak("Saved for when you are back online.");
    }
  });
  // "Unreachable" rather than "offline": phones in flight mode do not always admit to being offline.
  const unreachable = !voice.connected && (!online || Boolean(voice.error));
  const { stop: stopOfflineEars } = offlineEars;
  useEffect(() => {
    if (!unreachable) stopOfflineEars();
  }, [unreachable, stopOfflineEars]);

  // The camera is a separate switch with its own consent, asked the first time it is used.
  const { cameraAi } = useConsent();
  const camera = useCamera();
  const [askingCameraConsent, setAskingCameraConsent] = useState(false);
  const cameraOn = camera.state === "on" && cameraAi;
  useVoiceDiagnostics(sessionId, voice, inCall, camera.state);

  // Tell the server whether there is a picture to ask for (again after every reconnect).
  const { sendJSON, connected, lastCustomMessage } = voice;
  useEffect(() => {
    if (connected) sendJSON({ type: "camera", on: cameraOn });
  }, [connected, cameraOn, sendJSON]);

  // The server's own messages: "send me a picture for this question", and "this model answered".
  const [answer, setAnswer] = useState<{ model: string; saw: boolean } | null>(null);
  const [lastSeenMessage, setLastSeenMessage] = useState<unknown>(null);
  if (lastCustomMessage !== lastSeenMessage) {
    setLastSeenMessage(lastCustomMessage);
    const answered = answeredByMessageSchema.safeParse(lastCustomMessage);
    if (answered.success) setAnswer({ model: modelLabel(answered.data.model), saw: answered.data.saw ?? false });
    // "Camera on", said aloud, before the camera has been agreed to: ask first.
    const wanted = cameraRequestMessageSchema.safeParse(lastCustomMessage);
    if (wanted.success && wanted.data.on && !cameraAi) setAskingCameraConsent(true);
  }
  const { takePhoto, start: startCamera, stop: stopCamera } = camera;
  const { endCall } = voice;
  const handledMessage = useRef<unknown>(null);
  useEffect(() => {
    // Each message is acted on exactly once, even if the camera changes state afterwards.
    if (handledMessage.current === lastCustomMessage) return;
    handledMessage.current = lastCustomMessage;

    const frame = frameRequestMessageSchema.safeParse(lastCustomMessage);
    if (frame.success) return sendJSON({ type: "frame", id: frame.data.id, jpeg: cameraOn ? takePhoto() : null });

    // The plan was made or moved by voice: the step card follows.
    const planned = planMessageSchema.safeParse(lastCustomMessage);
    if (planned.success) {
      // The server's word is newer than any step position still waiting to be sent from this device.
      forgetPendingProgress(sessionId);
      return void queryClient.setQueryData(planQueryOptions(tenantId, sessionId).queryKey, planned.data.plan);
    }

    // "Camera on" / "camera off", said aloud.
    const cameraRequest = cameraRequestMessageSchema.safeParse(lastCustomMessage);
    if (cameraRequest.success) {
      if (!cameraRequest.data.on) stopCamera();
      else if (cameraAi) void startCamera();
      return;
    }

    // "End session", said aloud: let the goodbye be heard first.
    if (endRequestMessageSchema.safeParse(lastCustomMessage).success) {
      const timer = setTimeout(() => {
        endCall();
        stopCamera();
        setStarted(false);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [lastCustomMessage, cameraOn, cameraAi, takePhoto, startCamera, stopCamera, endCall, sendJSON, queryClient, tenantId, sessionId]);

  const turnCameraOn = () => {
    if (cameraAi) void camera.start();
    else setAskingCameraConsent(true);
  };

  // Only when something has gone wrong: ask the server whether the AI service itself is the reason.
  const aiStatus = useQuery({
    queryKey: ["ai-status", voice.error],
    queryFn: () => api("/ai-status", aiStatusSchema),
    enabled: Boolean(voice.error),
    staleTime: 60_000,
    retry: false,
    meta: { persist: false },
  });

  // After every finished turn, fetch the saved conversation again so the copy on this device is current.
  const { turnMetrics } = voice;
  useEffect(() => {
    if (turnMetrics) void queryClient.invalidateQueries({ queryKey: transcriptQueryOptions(tenantId, sessionId).queryKey });
  }, [turnMetrics, queryClient, tenantId, sessionId]);

  // Keep the newest line in view without the person touching the screen.
  const bottom = useRef<HTMLDivElement>(null);
  const spoken = earlier.length + voice.transcript.length + (voice.interimTranscript?.length ?? 0);
  useEffect(() => {
    if (spoken > 0) bottom.current?.scrollIntoView({ block: "end" });
  }, [spoken]);
  // The step card and the camera shrink the conversation box: keep the newest line in view then too.
  const transcriptBox = useCallback((box: HTMLDivElement | null) => {
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => bottom.current?.scrollIntoView({ block: "end" }));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Leaving the screen ends the session: the microphone must never stay on unseen.
  useEffect(() => endCall, [endCall]);

  // Typing is the fallback for a noisy room, or for anyone who cannot or would rather not speak.
  const [typed, setTyped] = useState("");
  const sendTyped = (event: FormEvent) => {
    event.preventDefault();
    if (!typed.trim()) return;
    // Connected: ask now. Otherwise keep it on this device to ask later.
    if (voice.connected) voice.sendText(typed.trim());
    else outbox.add(typed.trim());
    setTyped("");
  };

  const start = async () => {
    await voice.startCall();
    setStarted((await refreshMic()) !== "denied");
  };
  const end = () => {
    voice.endCall();
    camera.stop();
    setStarted(false);
  };

  if (askingCameraConsent) {
    return (
      <CameraConsent
        onDecline={() => setAskingCameraConsent(false)}
        onAgreed={() => {
          // Agreeing is the go-ahead to switch the camera on.
          setAskingCameraConsent(false);
          void camera.start();
        }}
      />
    );
  }

  return (
    <>
      <div className="call-status" data-status={voice.status}>
        <span className="ai-badge">AI assistant</span>
        <span role="status">{!online ? "Offline" : inCall && voice.isMuted ? "Microphone muted" : STATUS_TEXT[!inCall && voice.status === "listening" ? "idle" : voice.status]}</span>
        {inCall && <span className="mic-live">Microphone on</span>}
      </div>
      {answer && (
        <p className="note">
          Last answer by: {answer.model}
          {answer.saw && " · looked at the camera"}
        </p>
      )}

      {camera.state === "on" && (
        <div className="camera-view">
          <video ref={camera.preview} autoPlay muted playsInline aria-label="What the camera sees" />
          <span className="camera-live">Camera on</span>
          <button type="button" className="button secondary" onClick={camera.stop}>
            <CameraOffIcon />
            Turn camera off
          </button>
        </div>
      )}

      {plan && (
        // Connected: the assistant moves the step and says it. Otherwise the phone does both itself.
        <PlanCard plan={plan} onCommand={(say) => (voice.connected ? voice.sendText(say) : moveLocally({ kind: say }))} />
      )}
      {unreachable && !offlineEars.available && (
        <p className="note">
          To use your voice with no signal, download "Voice without signal" on the Account screen while you are
          online. Until then the step buttons work, and typed questions are saved for later.
        </p>
      )}
      {unreachable && offlineEars.available && (
        <div className="offline-voice">
          {offlineEars.state === "listening" || offlineEars.state === "starting" ? (
            <button type="button" className="button secondary" onClick={offlineEars.stop}>
              <MicOffIcon />
              {offlineEars.state === "starting" ? "Getting ready…" : "Stop listening"}
            </button>
          ) : (
            <button type="button" className="button secondary" onClick={offlineEars.start}>
              <MicIcon />
              Listen without signal
            </button>
          )}
          <p className="note" role="status">
            {offlineEars.state === "listening" &&
              (lastHeard ? `Heard: "${lastHeard}"` : 'Listening on this phone only. Say "next", "back" or "repeat", or ask something to save it for later.')}
            {offlineEars.state === "failed" && "Could not start listening. Check that the microphone is allowed, or use the buttons."}
            {offlineEars.state === "off" && "Understands you on this phone itself. Nothing is sent anywhere."}
          </p>
        </div>
      )}

      {outbox.items.length > 0 && (
        <section className="panel section saved-questions" aria-label="Questions saved while offline">
          <h2>Saved while offline</h2>
          <ul className="plain-list">
            {outbox.items.map((item) => (
              <li key={item.id}>
                <span>{item.text}</span>
                <span className="saved-actions">
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={!voice.connected}
                    onClick={() => {
                      voice.sendText(item.text);
                      outbox.remove(item.id);
                    }}
                  >
                    Ask now
                  </button>
                  <button type="button" className="button secondary small" onClick={() => outbox.remove(item.id)}>
                    Remove
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {!voice.connected && <p className="note">They stay on this phone until you ask them with a connection.</p>}
        </section>
      )}

      <div className="transcript" aria-live="polite" ref={transcriptBox}>
        {earlier.length === 0 && voice.transcript.length === 0 && !voice.interimTranscript && (
          <p className="lead">
            {inCall ? "Go ahead, tell me what you are working on." : "Start the session, then just talk. Say what you are doing and where you are stuck."}{" "}
            {!plan && 'Say "walk me through it" to get the steps on screen.'}
          </p>
        )}
        {earlier.map((line) => (
          <p key={line.id} className={`line ${line.role}`}>
            <span className="who">{line.role === "user" ? "You" : "Assistant"}</span>
            {line.text}
          </p>
        ))}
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
      {camera.state === "denied" && (
        <p className="message" role="alert">
          The camera is blocked for this site. Allow it in your browser's site settings, then try again.
        </p>
      )}
      {camera.state === "unavailable" && (
        <p className="message" role="alert">
          The camera could not be started on this device.
        </p>
      )}
      {voice.error && mic !== "denied" && online && (
        <p className="message" role="alert">
          {aiStatus.data?.state === "daily-limit"
            ? `The AI service has reached its free daily limit, so the assistant cannot listen or answer until it resets at ${nextUtcMidnight()}. Whoever runs this app can lift the limit by upgrading its Cloudflare plan.`
            : aiStatus.data?.state === "unavailable"
              ? "The AI service is not responding right now. Try again in a minute."
              : voice.error}
        </p>
      )}
      {!voice.connected && online && (
        <p className="message" role="status">
          <span className="spinner" />
          Connecting…
        </p>
      )}

      {inCall && camera.state !== "on" && (
        <button type="button" className="button secondary" disabled={camera.state === "starting"} onClick={turnCameraOn}>
          <CameraIcon />
          {camera.state === "starting" ? "Starting camera…" : "Show the assistant (camera)"}
        </button>
      )}

      <form className="type-instead" onSubmit={sendTyped}>
        <label htmlFor="typed-message" className="visually-hidden">
          Type a message instead of speaking
        </label>
        <input
          id="typed-message"
          type="text"
          placeholder={voice.connected ? "Or type here" : "Type a question for later"}
          autoComplete="off"
          maxLength={MAX_TYPED_CHARS}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <button type="submit" className="button secondary" disabled={!typed.trim()}>
          {voice.connected ? "Send" : "Save"}
        </button>
      </form>

      {(online || inCall) && <div className="call-controls">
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
      </div>}
    </>
  );
}
