-- Allow a second kind of consent: 'camera-ai' (a photo per question sent to the AI).
-- SQLite cannot change a CHECK in place, so the table is rebuilt; every existing
-- record is carried over unchanged.
CREATE TABLE consents_new (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('voice-ai', 'camera-ai')),
  version      INTEGER NOT NULL,
  granted_at   INTEGER NOT NULL,
  withdrawn_at INTEGER
);
INSERT INTO consents_new SELECT id, tenant_id, user_id, kind, version, granted_at, withdrawn_at FROM consents;
DROP TABLE consents;
ALTER TABLE consents_new RENAME TO consents;
CREATE INDEX consents_user ON consents (tenant_id, user_id, kind, granted_at DESC);
