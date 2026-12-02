-- Multi-tenant core. Every business table carries tenant_id and is only ever
-- reached through worker/db/tenant-db.ts, which scopes each query to one tenant.
-- Login tables (user, session, account, passkey) will be added by the auth migration.

CREATE TABLE tenants (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  model_provider TEXT NOT NULL DEFAULT 'claude',
  retention_days INTEGER NOT NULL DEFAULT 30,
  created_at     INTEGER NOT NULL
);

CREATE TABLE memberships (
  user_id    TEXT NOT NULL,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, tenant_id)
);

-- A "work session" is one hands-free conversation (not a login session).
CREATE TABLE work_sessions (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  title      TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at   INTEGER,
  -- Retention: a scheduled job deletes rows past this time.
  expires_at INTEGER NOT NULL
);
CREATE INDEX work_sessions_tenant_user ON work_sessions (tenant_id, user_id, started_at DESC);
CREATE INDEX work_sessions_expires ON work_sessions (expires_at);

CREATE TABLE transcript_entries (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX transcript_entries_session ON transcript_entries (tenant_id, session_id, created_at);

-- Who did what, when. Never holds conversation content.
CREATE TABLE audit_log (
  id         TEXT PRIMARY KEY,
  tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  action     TEXT NOT NULL,
  target     TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX audit_log_tenant ON audit_log (tenant_id, created_at DESC);
