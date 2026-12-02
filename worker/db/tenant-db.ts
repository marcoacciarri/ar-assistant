import type { WorkSession } from "../../contracts";

const DAY_MS = 86_400_000;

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
}
