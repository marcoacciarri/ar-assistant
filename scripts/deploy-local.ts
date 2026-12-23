/**
 * The shape of deploy.local.json: this deployment's own values, written by
 * `npm run cf:setup` and merged into the Worker's configuration at build time by
 * vite.config.ts. The file is machine-specific and never committed; it is absent on a
 * fresh clone, where only local development runs. It holds no secrets.
 */
export type DeployLocal = {
  database_id?: string;
  app_origin?: string;
  allow_signup?: boolean;
  email_from?: string;
  /** "eu": live conversations (Durable Objects) are kept in the EU, like the database. */
  data_jurisdiction?: string;
  /** One model for everyone, e.g. @cf/meta/llama-4-scout-17b-16e-instruct. Unset: per tenant. */
  voice_model?: string;
  privacy_contact?: string;
  /** What one account may use of the AI per day: a whole number, or "none". Unset: 10 minutes and 50 answers. */
  daily_voice_minutes?: string;
  daily_answers?: string;
};
