-- The step-by-step plan for a work session: at most one per session, replaced when
-- a new one is made. Deleted with its work session, so the same retention applies.
CREATE TABLE session_plans (
  session_id   TEXT PRIMARY KEY REFERENCES work_sessions(id) ON DELETE CASCADE,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  -- JSON array of strings, one short sentence per step.
  steps        TEXT NOT NULL,
  -- 0-based index of the step the person is on.
  current_step INTEGER NOT NULL DEFAULT 0,
  -- 1 once the person has said the last step is done.
  done         INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX session_plans_tenant ON session_plans (tenant_id);
