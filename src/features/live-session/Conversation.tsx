import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useVoiceAgent } from "agents/voice/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isStepCommand, parseVoiceCommand } from "../../../contracts/voice-commands";
import { useOnline } from "../../shared/hooks/useOnline";
import { useWakeLock } from "../../shared/hooks/useWakeLock";
import { forgetPendingProgress } from "../../shared/lib/device-data";
import { speak } from "../../shared/lib/speak";
import { CameraIcon, CameraOffIcon } from "../../shared/ui/icons";
import { useAuth } from "../auth";
import { CameraConsent, useConsent } from "../consent";
import { diagnosticsEnabled } from "../diagnostics";
import { useMicPermission } from "../media-devices";
import { useOfflineEars } from "../offline-voice";
import { planQueryOptions } from "../sessions-history";
import { CallControls, TypeInstead } from "./CallControls";
import { installDirectPlayback } from "./directPlayback";
import { OfflineVoicePanel } from "./OfflineVoicePanel";
import { PlanCard } from "./PlanCard";
import { SavedQuestions } from "./SavedQuestions";
import { SessionAlerts } from "./SessionAlerts";
import { Transcript } from "./Transcript";
import { useCamera } from "./useCamera";
import { useLocalSteps } from "./useLocalSteps";
import { useOutbox } from "./useOutbox";
import { useServerMessages } from "./useServerMessages";
import { VoiceDiagnostics } from "./useVoiceDiagnostics";

installDirectPlayback();

/** "@cf/meta/llama-4-scout-17b-16e-instruct" → "llama-4-scout-17b-16e-instruct"; "anthropic/claude-…" → "claude-…". */
const modelLabel = (model: string) => model.split("/").at(-1) ?? model;

const STATUS_TEXT = {
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
} as const;

/** How long the goodbye is given to be heard before a spoken "end session" takes effect. */
const GOODBYE_MS = 3000;
/** The same, when the server says today's talking time is used up (a longer sentence). */
const LIMIT_GOODBYE_MS = 7000;

/**
 * The live conversation for one session: the voice connection, the camera, the step
 * card, and what still works when the assistant cannot be reached. It wires those
 * together; each part's own behaviour lives in its own file. Mounted only once consent
 * is on record, so no connection is even attempted before that.
 */
export function Conversation({ sessionId }: { sessionId: string }) {
  const { tenantId } = useAuth();
  const queryClient = useQueryClient();
  const plan = useQuery(planQueryOptions(tenantId, sessionId)).data ?? null;
  const online = useOnline();
  const { mic, refreshMic } = useMicPermission();
  const { cameraAi } = useConsent();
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
  // Leaving the screen ends the call and frees the microphone: the library does that itself when it disconnects.
  const { connected, sendJSON, sendText, startCall, endCall } = voice;

  // "In a session" means the microphone is live. A typed question also makes the
  // assistant think, but must not show the microphone as on.
  const [started, setStarted] = useState(false);
  const inCall = started && !(voice.status === "idle" && Boolean(voice.error));
  useWakeLock(inCall);

  // With no connection the steps can still be moved through: by the buttons, or by voice
  // where the phone has the speech model.
  const moveLocally = useLocalSteps(tenantId, sessionId, plan, online && connected);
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
  const unreachable = !connected && (!online || Boolean(voice.error));
  const { stop: stopOfflineEars } = offlineEars;
  useEffect(() => {
    if (!unreachable) stopOfflineEars();
  }, [unreachable, stopOfflineEars]);

  // The camera is a separate switch with its own consent, asked the first time it is used.
  const camera = useCamera();
  const { start: startCamera, stop: stopCamera, takePhoto } = camera;
  const [askingCameraConsent, setAskingCameraConsent] = useState(false);
  const cameraOn = camera.state === "on" && cameraAi;
  const turnCameraOn = () => {
    if (cameraAi) void startCamera();
    else setAskingCameraConsent(true);
  };
  // Tell the server whether there is a picture to ask for (again after every reconnect).
  useEffect(() => {
    if (connected) sendJSON({ type: "camera", on: cameraOn });
  }, [connected, cameraOn, sendJSON]);

  const [limit, setLimit] = useState<"voice" | "answers" | null>(null);
  const start = async () => {
    setLimit(null);
    // If the microphone was refused last time, the library still counts that call as
    // running and would ignore a new start: the screen said "listening" and heard nothing.
    endCall();
    await startCall();
    const allowed = (await refreshMic()) !== "denied";
    if (!allowed) endCall();
    setStarted(allowed);
  };
  const end = useCallback(() => {
    endCall();
    stopCamera();
    setStarted(false);
  }, [endCall, stopCamera]);
  const goodbye = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(goodbye.current), []);

  const [answer, setAnswer] = useState<{ model: string; saw: boolean } | null>(null);
  useServerMessages(voice.lastCustomMessage, {
    // "Send me a picture for this question."
    frame_request: ({ id }) => sendJSON({ type: "frame", id, jpeg: cameraOn ? takePhoto() : null }),
    answered_by: ({ model, saw }) => setAnswer({ model: modelLabel(model), saw: saw ?? false }),
    // The plan was made or moved by voice: the step card follows. The server's word is
    // newer than any step position still waiting to be sent from this device.
    plan: (message) => {
      forgetPendingProgress(sessionId);
      queryClient.setQueryData(planQueryOptions(tenantId, sessionId).queryKey, message.plan);
    },
    // "Camera on" / "camera off", said aloud. Before the camera has been agreed to: ask first.
    camera_request: ({ on }) => {
      if (!on) stopCamera();
      else turnCameraOn();
    },
    // "End session", said aloud: let the goodbye be heard first.
    end_request: () => {
      clearTimeout(goodbye.current);
      goodbye.current = setTimeout(end, GOODBYE_MS);
    },
    // Today's allowance is used up. For talking time that ends the call, after it has been
    // said aloud; without answers the call goes on, because spoken commands still work.
    limit_reached: ({ what, goodbye: spoken }) => {
      if (what === "answers") return setLimit(what);
      const stop = () => {
        end();
        setLimit(what);
      };
      clearTimeout(goodbye.current);
      if (spoken) goodbye.current = setTimeout(stop, LIMIT_GOODBYE_MS);
      else stop();
    },
  });

  // Connected: the assistant moves the step and says it. Otherwise the phone does both itself.
  const stepCommand = useCallback(
    (say: "back" | "repeat" | "next") => (connected ? sendText(say) : moveLocally({ kind: say })),
    [connected, sendText, moveLocally],
  );
  // Connected: ask now. Otherwise keep it on this device to ask later.
  const sendTyped = (text: string) => (connected ? sendText(text) : outbox.add(text));

  const [recordDiagnostics] = useState(diagnosticsEnabled);
  const shownStatus = !online ? "Offline" : inCall && voice.isMuted ? "Microphone muted" : STATUS_TEXT[!inCall && voice.status === "listening" ? "idle" : voice.status];
  const hint =
    (inCall ? "Go ahead, tell me what you are working on." : "Start the session, then just talk. Say what you are doing and where you are stuck.") +
    (plan ? "" : ' Say "walk me through it" to get the steps on screen.');

  return (
    <>
      <div className="call-status" data-status={voice.status}>
        <span className="pill">AI assistant</span>
        <span role="status">{shownStatus}</span>
        {inCall && <span className="pill live">Microphone on</span>}
      </div>
      {answer && (
        <p className="note">
          Last answer by: {answer.model}
          {answer.saw && " · looked at the camera"}
        </p>
      )}

      {/* Asked in place, with the microphone badge and the End button still in view. */}
      {askingCameraConsent && (
        <CameraConsent
          onDecline={() => setAskingCameraConsent(false)}
          onAgreed={() => {
            // Agreeing is the go-ahead to switch the camera on.
            setAskingCameraConsent(false);
            void startCamera();
          }}
        />
      )}
      {camera.state === "on" && (
        <div className="camera-view">
          <video ref={camera.preview} autoPlay muted playsInline aria-label="What the camera sees" />
          <span className="pill camera-live">Camera on</span>
          <button type="button" className="button secondary" onClick={stopCamera}>
            <CameraOffIcon />
            Turn camera off
          </button>
        </div>
      )}

      {plan && <PlanCard plan={plan} onCommand={stepCommand} />}
      {unreachable && <OfflineVoicePanel ears={offlineEars} lastHeard={lastHeard} />}
      <SavedQuestions
        items={outbox.items}
        connected={connected}
        onRemove={outbox.remove}
        onAsk={(item) => {
          sendText(item.text);
          outbox.remove(item.id);
        }}
      />

      <Transcript sessionId={sessionId} live={voice.transcript} interim={voice.interimTranscript} finishedTurn={voice.turnMetrics} hint={hint} />
      <SessionAlerts mic={mic} camera={camera.state} voiceError={voice.error} connected={connected} online={online} limit={limit} />

      {inCall && camera.state !== "on" && !askingCameraConsent && (
        <button type="button" className="button secondary" disabled={camera.state === "starting"} onClick={turnCameraOn}>
          <CameraIcon />
          {camera.state === "starting" ? "Starting camera…" : "Show the assistant (camera)"}
        </button>
      )}
      <TypeInstead connected={connected} onSend={sendTyped} />
      {(online || inCall) && (
        <CallControls
          inCall={inCall}
          muted={voice.isMuted}
          canStart={connected && mic !== "unsupported"}
          onStart={() => void start()}
          onEnd={end}
          onToggleMute={voice.toggleMute}
        />
      )}
      {recordDiagnostics && <VoiceDiagnostics sessionId={sessionId} voice={voice} inCall={inCall} camera={camera.state} />}
    </>
  );
}
