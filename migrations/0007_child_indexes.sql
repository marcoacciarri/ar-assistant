-- Deleting a work session removes its conversation lines and technical events by
-- cascade, and the database finds those by session id alone. The existing indexes
-- start with the tenant, so every deleted session meant reading both tables in full.
CREATE INDEX IF NOT EXISTS transcript_entries_session ON transcript_entries (session_id);
CREATE INDEX IF NOT EXISTS voice_diagnostics_session ON voice_diagnostics (session_id);
-- The nightly clean-up finds old audit records by date.
CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log (created_at);
