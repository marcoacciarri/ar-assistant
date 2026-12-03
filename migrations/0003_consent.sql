-- A person's recorded agreement to a kind of processing. Kept as proof: withdrawing
-- sets withdrawn_at rather than deleting the row. `version` is the wording agreed to.
CREATE TABLE consents (
  id           TEXT PRIMARY KEY,
  tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('voice-ai')),
  version      INTEGER NOT NULL,
  granted_at   INTEGER NOT NULL,
  withdrawn_at INTEGER
);
CREATE INDEX consents_user ON consents (tenant_id, user_id, kind, granted_at DESC);
