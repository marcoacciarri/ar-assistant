-- Technical events from the browser during a voice session (microphone started,
-- connection dropped, an error message, timings). Never what was said. Lets a
-- problem on one person's phone be diagnosed. Deleted with the work session.
CREATE TABLE voice_diagnostics (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
  at         INTEGER NOT NULL,
  kind       TEXT NOT NULL,
  detail     TEXT NOT NULL
);
CREATE INDEX voice_diagnostics_session ON voice_diagnostics (tenant_id, session_id, at);
