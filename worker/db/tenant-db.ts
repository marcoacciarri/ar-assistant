import type { ConsentKind, Plan, TranscriptEntry, VoiceDiagnostics, WorkSession } from "../../contracts";

export const DAY_MS = 86_400_000;
/** No single saved line is longer than this, whoever sent it. The assistant's answers are far shorter. */
const MAX_TRANSCRIPT_LINE_CHARS = 4000;

type WorkSessionRow = {
  id: string;
  title: string;
  started_at: number;
  ended_at: number | null;
  expires_at: number;
};

const toWorkSession = (r: WorkSessionRow): WorkSession => ({
  id: r.id,
  title: r.title,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  expiresAt: r.expires_at,
});

/** The UTC date, e.g. "2026-12-23": the day daily limits are counted in. */
export const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

export type TenantSettings = { name: string; modelProvider: string; retentionDays: number };

/**
 * The only way route handlers reach business data. It is built from the signed-in
 * identity, so the tenant never comes from the request, and every statement here
 * filters on tenant_id. Do not run D1 queries on business tables anywhere else.
 */
export class TenantDb {
  constructor(
    private readonly db: D1Database,
    private readonly tenantId: string,
    private readonly userId: string,
  ) {}

  async settings(): Promise<TenantSettings | null> {
    const row = await this.db
      .prepare("SELECT name, model_provider, retention_days FROM tenants WHERE id = ?")
      .bind(this.tenantId)
      .first<{ name: string; model_provider: string; retention_days: number }>();
    return row && { name: row.name, modelProvider: row.model_provider, retentionDays: row.retention_days };
  }

  async listWorkSessions(): Promise<WorkSession[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, title, started_at, ended_at, expires_at FROM work_sessions
         WHERE tenant_id = ? AND user_id = ? ORDER BY started_at DESC LIMIT 100`,
      )
      .bind(this.tenantId, this.userId)
      .all<WorkSessionRow>();
    return results.map(toWorkSession);
  }

  async getWorkSession(id: string): Promise<WorkSession | null> {
    const row = await this.db
      .prepare(
        `SELECT id, title, started_at, ended_at, expires_at FROM work_sessions
         WHERE tenant_id = ? AND user_id = ? AND id = ?`,
      )
      .bind(this.tenantId, this.userId, id)
      .first<WorkSessionRow>();
    return row && toWorkSession(row);
  }

  async createWorkSession(title: string, now = Date.now()): Promise<WorkSession> {
    const settings = await this.settings();
    if (!settings) throw new Error("Unknown tenant");
    const row: WorkSessionRow = {
      id: crypto.randomUUID(),
      title,
      started_at: now,
      ended_at: null,
      expires_at: now + settings.retentionDays * DAY_MS,
    };
    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO work_sessions (id, tenant_id, user_id, title, started_at, ended_at, expires_at)
           VALUES (?, ?, ?, ?, ?, NULL, ?)`,
        )
        .bind(row.id, this.tenantId, this.userId, row.title, row.started_at, row.expires_at),
      this.db
        .prepare(
          `INSERT INTO audit_log (id, tenant_id, user_id, action, target, created_at)
           VALUES (?, ?, ?, 'work_session.create', ?, ?)`,
        )
        .bind(crypto.randomUUID(), this.tenantId, this.userId, row.id, now),
    ]);
    return toWorkSession(row);
  }

  /** Deletes one work session and, by cascade, its conversation, steps and technical events. False if it was not this person's. */
  async deleteWorkSession(id: string, now = Date.now()): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM work_sessions WHERE id = ? AND tenant_id = ? AND user_id = ?")
      .bind(id, this.tenantId, this.userId)
      .run();
    if (result.meta.changes === 0) return false;
    await this.audit("work_session.delete", id, now).run();
    return true;
  }

  /** Records a technical failure reported by this person's device in the activity log. */
  async recordClientError(where: string, message: string, now = Date.now()): Promise<void> {
    await this.audit(`client.error:${where}`, message, now).run();
  }

  /** How long new work sessions are kept. Sessions that already exist keep their date. */
  async setRetentionDays(days: number, now = Date.now()): Promise<void> {
    await this.db.batch([
      this.db.prepare("UPDATE tenants SET retention_days = ? WHERE id = ?").bind(days, this.tenantId),
      this.audit("tenant.retention", String(days), now),
    ]);
  }

  /** What this person has used of the AI today. */
  async usageToday(now = Date.now()): Promise<{ voiceSeconds: number; answers: number }> {
    const row = await this.db
      .prepare("SELECT voice_seconds, answers FROM daily_usage WHERE tenant_id = ? AND user_id = ? AND day = ?")
      .bind(this.tenantId, this.userId, utcDay(now))
      .first<{ voice_seconds: number; answers: number }>();
    return { voiceSeconds: row?.voice_seconds ?? 0, answers: row?.answers ?? 0 };
  }

  /** Adds time with the microphone live, and returns today's total. */
  async addVoiceSeconds(seconds: number, now = Date.now()): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO daily_usage (tenant_id, user_id, day, voice_seconds) VALUES (?, ?, ?, ?)
         ON CONFLICT (tenant_id, user_id, day) DO UPDATE SET voice_seconds = voice_seconds + excluded.voice_seconds
         RETURNING voice_seconds`,
      )
      .bind(this.tenantId, this.userId, utcDay(now), seconds)
      .first<{ voice_seconds: number }>();
    return row?.voice_seconds ?? seconds;
  }

  /**
   * Counts one question to the AI, unless today's limit (null: none) is already used up:
   * then nothing changes and the answer is false. Checked and counted in one statement,
   * so questions asked at the same moment in two sessions cannot both take the last one.
   */
  async claimAnswer(limit: number | null, now = Date.now()): Promise<boolean> {
    const result = await this.db
      .prepare(
        `INSERT INTO daily_usage (tenant_id, user_id, day, answers) VALUES (?1, ?2, ?3, 1)
         ON CONFLICT (tenant_id, user_id, day) DO UPDATE SET answers = answers + 1 WHERE ?4 IS NULL OR answers < ?4
         RETURNING answers`,
      )
      .bind(this.tenantId, this.userId, utcDay(now), limit)
      .first();
    return result !== null;
  }

  /** Ids of every work session this person has, for deleting each one's live-conversation object. */
  async allWorkSessionIds(): Promise<string[]> {
    const { results } = await this.db
      .prepare("SELECT id FROM work_sessions WHERE tenant_id = ? AND user_id = ?")
      .bind(this.tenantId, this.userId)
      .all<{ id: string }>();
    return results.map((r) => r.id);
  }

  /** Everything this app holds about this person in this workspace, for "download my data". */
  async exportData() {
    const mine = [this.tenantId, this.userId] as const;
    const [workspace, sessions, transcript, plans, consents, audit, usage, diagnostics] = await this.db.batch([
      this.db.prepare("SELECT name, model_provider, retention_days, created_at FROM tenants WHERE id = ?").bind(this.tenantId),
      this.db
        .prepare("SELECT id, title, started_at, ended_at, expires_at FROM work_sessions WHERE tenant_id = ? AND user_id = ? ORDER BY started_at")
        .bind(...mine),
      this.db
        .prepare(
          `SELECT e.session_id, e.role, e.text, e.created_at FROM transcript_entries e
           JOIN work_sessions s ON s.id = e.session_id
           WHERE e.tenant_id = ? AND s.tenant_id = ? AND s.user_id = ? ORDER BY e.created_at`,
        )
        .bind(this.tenantId, ...mine),
      this.db
        .prepare(
          `SELECT p.session_id, p.title, p.steps, p.current_step, p.done, p.updated_at FROM session_plans p
           JOIN work_sessions s ON s.id = p.session_id
           WHERE p.tenant_id = ? AND s.tenant_id = ? AND s.user_id = ?`,
        )
        .bind(this.tenantId, ...mine),
      this.db.prepare("SELECT kind, version, granted_at, withdrawn_at FROM consents WHERE tenant_id = ? AND user_id = ? ORDER BY granted_at").bind(...mine),
      this.db.prepare("SELECT action, target, created_at FROM audit_log WHERE tenant_id = ? AND user_id = ? ORDER BY created_at").bind(...mine),
      this.db.prepare("SELECT day, voice_seconds, answers FROM daily_usage WHERE tenant_id = ? AND user_id = ? ORDER BY day").bind(...mine),
      this.db
        .prepare(
          `SELECT d.session_id, d.at, d.kind, d.detail FROM voice_diagnostics d
           JOIN work_sessions s ON s.id = d.session_id
           WHERE d.tenant_id = ? AND s.tenant_id = ? AND s.user_id = ? ORDER BY d.at`,
        )
        .bind(this.tenantId, ...mine),
    ]);
    type Row = Record<string, unknown>;
    const rows = (result: D1Result | undefined) => (result?.results ?? []) as Row[];
    const bySession = (all: Row[], id: unknown) =>
      all
        .filter((r) => r.session_id === id)
        .map((r) => Object.fromEntries(Object.entries(r).filter(([key]) => key !== "session_id")) as Row);
    return {
      workspace: rows(workspace)[0] ?? null,
      workSessions: rows(sessions).map((s) => ({
        ...s,
        conversation: bySession(rows(transcript), s.id),
        plan: bySession(rows(plans), s.id).map((p) => ({ ...p, steps: JSON.parse(String(p.steps)) as string[] }))[0] ?? null,
        technicalEvents: bySession(rows(diagnostics), s.id),
      })),
      consents: rows(consents),
      activityLog: rows(audit),
      dailyUsage: rows(usage),
    };
  }

  /**
   * Deletes everything this person has here. A workspace with nobody else in it goes
   * entirely (and with it, by cascade, every row that belongs to it). In a shared
   * workspace only this person's own rows go.
   *
   * `alsoRun` goes in the same all-or-nothing batch: the statements that remove the
   * person's login. Done separately, a failure in between left a login with no
   * workspace, which could neither be used nor deleted.
   */
  async deleteMyData(alsoRun: D1PreparedStatement[] = [], now = Date.now()): Promise<void> {
    const others = await this.db
      .prepare("SELECT count(*) AS n FROM memberships WHERE tenant_id = ? AND user_id != ?")
      .bind(this.tenantId, this.userId)
      .first<{ n: number }>();
    if (!others?.n) {
      await this.db.batch([this.db.prepare("DELETE FROM tenants WHERE id = ?").bind(this.tenantId), ...alsoRun]);
      return;
    }
    const mine = [this.tenantId, this.userId] as const;
    await this.db.batch([
      this.db.prepare("DELETE FROM work_sessions WHERE tenant_id = ? AND user_id = ?").bind(...mine),
      this.db.prepare("DELETE FROM consents WHERE tenant_id = ? AND user_id = ?").bind(...mine),
      this.db.prepare("DELETE FROM daily_usage WHERE tenant_id = ? AND user_id = ?").bind(...mine),
      this.db.prepare("DELETE FROM memberships WHERE tenant_id = ? AND user_id = ?").bind(...mine),
      this.audit("account.delete", this.userId, now),
      ...alsoRun,
    ]);
  }

  /** The version of the wording this person currently agrees to, or null (never agreed, or withdrew). */
  async consentVersion(kind: ConsentKind): Promise<number | null> {
    const row = await this.db
      .prepare(
        "SELECT version FROM consents WHERE tenant_id = ? AND user_id = ? AND kind = ? AND withdrawn_at IS NULL ORDER BY granted_at DESC LIMIT 1",
      )
      .bind(this.tenantId, this.userId, kind)
      .first<{ version: number }>();
    return row?.version ?? null;
  }

  async grantConsent(kind: ConsentKind, version: number, now = Date.now()): Promise<void> {
    // Already agreed to this wording: nothing new to record.
    if ((await this.consentVersion(kind)) === version) return;
    await this.db.batch([
      this.db
        .prepare("INSERT INTO consents (id, tenant_id, user_id, kind, version, granted_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), this.tenantId, this.userId, kind, version, now),
      this.audit("consent.grant", `${kind}@${version}`, now),
    ]);
  }

  async withdrawConsent(kind: ConsentKind, now = Date.now()): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(
          "UPDATE consents SET withdrawn_at = ? WHERE tenant_id = ? AND user_id = ? AND kind = ? AND withdrawn_at IS NULL",
        )
        .bind(now, this.tenantId, this.userId, kind),
      this.audit("consent.withdraw", kind, now),
    ]);
  }

  /** Saves one spoken line. Does nothing if the work session is not this person's. */
  async addTranscriptEntry(sessionId: string, role: TranscriptEntry["role"], text: string, now = Date.now()): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO transcript_entries (id, tenant_id, session_id, role, text, created_at)
         SELECT ?, tenant_id, id, ?, ?, ? FROM work_sessions WHERE id = ? AND tenant_id = ? AND user_id = ?`,
      )
      .bind(crypto.randomUUID(), role, text.slice(0, MAX_TRANSCRIPT_LINE_CHARS), now, sessionId, this.tenantId, this.userId)
      .run();
  }

  async listTranscript(sessionId: string): Promise<TranscriptEntry[]> {
    const { results } = await this.db
      .prepare(
        `SELECT e.id, e.role, e.text, e.created_at FROM transcript_entries e
         JOIN work_sessions s ON s.id = e.session_id
         WHERE e.session_id = ? AND e.tenant_id = ? AND s.tenant_id = ? AND s.user_id = ?
         ORDER BY e.created_at`,
      )
      .bind(sessionId, this.tenantId, this.tenantId, this.userId)
      .all<{ id: string; role: TranscriptEntry["role"]; text: string; created_at: number }>();
    return results.map((r) => ({ id: r.id, role: r.role, text: r.text, createdAt: r.created_at }));
  }

  /** The work session's step-by-step plan, or null. Only the session's owner can read it. */
  async getPlan(sessionId: string): Promise<Plan | null> {
    const row = await this.db
      .prepare(
        `SELECT p.title, p.steps, p.current_step, p.done FROM session_plans p
         JOIN work_sessions s ON s.id = p.session_id
         WHERE p.session_id = ? AND p.tenant_id = ? AND s.tenant_id = ? AND s.user_id = ?`,
      )
      .bind(sessionId, this.tenantId, this.tenantId, this.userId)
      .first<{ title: string; steps: string; current_step: number; done: number }>();
    if (!row) return null;
    return { title: row.title, steps: JSON.parse(row.steps) as string[], current: row.current_step, done: row.done === 1 };
  }

  /** Saves a new plan (replacing any earlier one), starting at step one. Does nothing if the session is not this person's. */
  async savePlan(sessionId: string, title: string, steps: string[], now = Date.now()): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO session_plans (session_id, tenant_id, title, steps, current_step, done, updated_at)
         SELECT id, tenant_id, ?, ?, 0, 0, ? FROM work_sessions WHERE id = ? AND tenant_id = ? AND user_id = ?
         ON CONFLICT (session_id) DO UPDATE SET title = excluded.title, steps = excluded.steps, current_step = 0, done = 0, updated_at = excluded.updated_at`,
      )
      .bind(title, JSON.stringify(steps), now, sessionId, this.tenantId, this.userId)
      .run();
  }

  /** Moves to a step, or marks the plan finished. Does nothing if the session is not this person's. */
  async setPlanProgress(sessionId: string, current: number, done: boolean, now = Date.now()): Promise<void> {
    await this.db
      .prepare(
        `UPDATE session_plans SET current_step = ?, done = ?, updated_at = ?
         WHERE session_id = ? AND tenant_id = ?
           AND session_id IN (SELECT id FROM work_sessions WHERE tenant_id = ? AND user_id = ?)`,
      )
      .bind(current, done ? 1 : 0, now, sessionId, this.tenantId, this.tenantId, this.userId)
      .run();
  }

  /** Removes the plan. Does nothing if the session is not this person's. */
  async deletePlan(sessionId: string): Promise<void> {
    await this.db
      .prepare(
        `DELETE FROM session_plans WHERE session_id = ? AND tenant_id = ?
           AND session_id IN (SELECT id FROM work_sessions WHERE tenant_id = ? AND user_id = ?)`,
      )
      .bind(sessionId, this.tenantId, this.tenantId, this.userId)
      .run();
  }

  /** Stores technical voice events. Does nothing if the work session is not this person's. */
  async addVoiceDiagnostics(sessionId: string, events: VoiceDiagnostics["events"]): Promise<void> {
    await this.db.batch(
      events.map((e) =>
        this.db
          .prepare(
            `INSERT INTO voice_diagnostics (id, tenant_id, session_id, at, kind, detail)
             SELECT ?, tenant_id, id, ?, ?, ? FROM work_sessions WHERE id = ? AND tenant_id = ? AND user_id = ?`,
          )
          .bind(crypto.randomUUID(), e.at, e.kind, e.detail, sessionId, this.tenantId, this.userId),
      ),
    );
  }

  private audit(action: string, target: string, now: number) {
    return this.db
      .prepare("INSERT INTO audit_log (id, tenant_id, user_id, action, target, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), this.tenantId, this.userId, action, target, now);
  }
}
