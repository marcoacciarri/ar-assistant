import { useState, type FormEvent } from "react";
import { MAX_TYPED_CHARS } from "../../../contracts";
import { MicIcon, MicOffIcon } from "../../shared/ui/icons";

/** Typing is the fallback for a noisy room, or for anyone who cannot or would rather not speak. */
export function TypeInstead({ connected, onSend }: { connected: boolean; onSend: (text: string) => void }) {
  const [typed, setTyped] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!typed.trim()) return;
    onSend(typed.trim());
    setTyped("");
  };
  return (
    <form className="type-instead" onSubmit={submit}>
      <label htmlFor="typed-message" className="visually-hidden">
        Type a message instead of speaking
      </label>
      <input
        id="typed-message"
        type="text"
        placeholder={connected ? "Or type here" : "Type a question for later"}
        autoComplete="off"
        maxLength={MAX_TYPED_CHARS}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <button type="submit" className="button secondary" disabled={!typed.trim()}>
        {connected ? "Send" : "Save"}
      </button>
    </form>
  );
}

type Props = {
  inCall: boolean;
  muted: boolean;
  canStart: boolean;
  onStart: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
};

/** Start, or mute and end. The microphone is only ever switched on from here. */
export function CallControls({ inCall, muted, canStart, onStart, onEnd, onToggleMute }: Props) {
  return (
    <div className="call-controls">
      {inCall ? (
        <>
          <button type="button" className="button secondary" aria-pressed={muted} onClick={onToggleMute}>
            {muted ? <MicOffIcon /> : <MicIcon />}
            {muted ? "Unmute" : "Mute"}
          </button>
          <button type="button" className="button danger" onClick={onEnd}>
            End session
          </button>
        </>
      ) : (
        <button type="button" className="button big" disabled={!canStart} onClick={onStart}>
          <MicIcon />
          Start talking
        </button>
      )}
    </div>
  );
}
