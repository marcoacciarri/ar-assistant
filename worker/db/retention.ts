import { DAY_MS, utcDay } from "./tenant-db";

/** How long "who did what" records are kept. They never hold conversation content. */
export const AUDIT_LOG_DAYS = 365;

/**
 * The nightly clean-up, run by the Cron Trigger in wrangler.jsonc. It is the one piece
 * of code that deliberately works across every tenant, which is why it lives outside
 * TenantDb: it can only delete what has already expired, and reads nothing back.
 *
 * - Work sessions past their keep-until date go, and with them (by cascade) their
 *   conversation text, step plan and technical voice events.
 * - Audit records older than a year go.
 * - Daily usage counts of past days go.
 * - Expired logins and used-up sign-in codes go.
 * - Sign-in attempt counters (filed under the visitor's network address) untouched for a day go.
 *
 * Each session's Durable Object deletes its own copy at the same moment (SessionAgent.expire).
 */
export async function purgeExpired(db: D1Database, now = Date.now()) {
  const iso = new Date(now).toISOString(); // the login tables store dates as ISO text
  const [expired, , audit, logins, codes] = await db.batch([
    // Counted first: a delete's own "rows changed" figure also counts the rows that go by cascade.
    db.prepare("SELECT count(*) AS n FROM work_sessions WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM work_sessions WHERE expires_at <= ?").bind(now),
    db.prepare("DELETE FROM audit_log WHERE created_at <= ?").bind(now - AUDIT_LOG_DAYS * DAY_MS),
    db.prepare('DELETE FROM "session" WHERE "expiresAt" <= ?').bind(iso),
    db.prepare('DELETE FROM "verification" WHERE "expiresAt" <= ?').bind(iso),
    db.prepare('DELETE FROM "rateLimit" WHERE "lastRequest" <= ?').bind(now - DAY_MS),
    db.prepare("DELETE FROM daily_usage WHERE day < ?").bind(utcDay(now)),
  ]);
  return {
    workSessions: (expired?.results[0] as { n: number } | undefined)?.n ?? 0,
    auditRecords: audit?.meta.changes ?? 0,
    logins: logins?.meta.changes ?? 0,
    codes: codes?.meta.changes ?? 0,
  };
}
