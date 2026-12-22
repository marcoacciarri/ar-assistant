import { useState } from "react";
import { diagnosticsEnabled, setDiagnosticsEnabled } from "./setting";

/** The Account screen's switch for recording technical details of voice sessions on this device. */
export function DiagnosticsSettings() {
  const [on, setOn] = useState(diagnosticsEnabled);
  return (
    <section className="panel section">
      <h2>Fault-finding</h2>
      <label className="check-row" htmlFor="voice-diagnostics">
        <input
          id="voice-diagnostics"
          type="checkbox"
          checked={on}
          onChange={(e) => {
            setDiagnosticsEnabled(e.target.checked);
            setOn(e.target.checked);
          }}
        />
        Record technical details of voice sessions on this device
      </label>
      <p className="note">
        Switch this on if voice or the camera misbehaves, so the cause can be found: which browser, whether the
        microphone started and picks up sound, and any error shown. Never what is said or seen. It is kept with the
        session and deleted with it. Off unless you switch it on.
      </p>
    </section>
  );
}
