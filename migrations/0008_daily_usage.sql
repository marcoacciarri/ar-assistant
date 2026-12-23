-- How much of the AI each account has used today, so one account cannot spend the whole
-- deployment's allowance. Amounts only, never content. One row per person per UTC day
-- (the day Cloudflare's own allowance follows); the nightly clean-up removes past days.
CREATE TABLE daily_usage (
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL,
  -- UTC date, e.g. 2026-12-23.
  day           TEXT NOT NULL,
  -- Seconds with the microphone live, added up over every session.
  voice_seconds INTEGER NOT NULL DEFAULT 0,
  -- Questions passed to the AI model, spoken or typed. Spoken commands ("next") are free.
  answers       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, user_id, day)
);
