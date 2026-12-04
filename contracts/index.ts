// Shapes shared by the browser app and the Worker: one source of truth for validation.
import { z } from "zod";

export const roleSchema = z.enum(["owner", "admin", "member"]);
export type Role = z.infer<typeof roleSchema>;

export const meSchema = z.object({
  userId: z.string(),
  tenantId: z.string(),
  role: roleSchema,
  recoveryEmail: z.string().nullable(),
  tenant: z.object({
    name: z.string(),
    modelProvider: z.string(),
    retentionDays: z.number().int(),
  }),
});
export type Me = z.infer<typeof meSchema>;

/** What this deployment offers on the sign-in screen. */
export const appConfigSchema = z.object({
  signupOpen: z.boolean(),
  emailLogin: z.boolean(),
});
export type AppConfig = z.infer<typeof appConfigSchema>;

export const workSessionSchema = z.object({
  id: z.string(),
  title: z.string(),
  startedAt: z.number().int(),
  endedAt: z.number().int().nullable(),
  expiresAt: z.number().int(),
});
export type WorkSession = z.infer<typeof workSessionSchema>;

export const workSessionListSchema = z.array(workSessionSchema);

export const createWorkSessionSchema = z.object({
  title: z.string().trim().min(1).max(120),
});
export type CreateWorkSession = z.infer<typeof createWorkSessionSchema>;

/** Kinds of processing a person has to agree to before it happens. */
export const consentKindSchema = z.enum(["voice-ai"]);
export type ConsentKind = z.infer<typeof consentKindSchema>;

/**
 * Bump when the consent wording in the app changes in substance: everyone is then
 * asked again. The wording itself lives in src/features/consent.
 */
export const VOICE_AI_CONSENT_VERSION = 1;

export const consentStateSchema = z.object({
  /** True when the person has agreed to the current wording and not withdrawn. */
  voiceAi: z.boolean(),
});
export type ConsentState = z.infer<typeof consentStateSchema>;

export const transcriptEntrySchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  createdAt: z.number().int(),
});
export type TranscriptEntry = z.infer<typeof transcriptEntrySchema>;
export const transcriptSchema = z.array(transcriptEntrySchema);

/** A batch of technical events from a voice session. Never conversation content. */
export const voiceDiagnosticsSchema = z.object({
  events: z
    .array(z.object({ at: z.number().int(), kind: z.string().max(40), detail: z.string().max(300) }))
    .min(1)
    .max(50),
});
export type VoiceDiagnostics = z.infer<typeof voiceDiagnosticsSchema>;

/**
 * Whether the AI service behind the voice can answer right now. "daily-limit": the
 * deployment's Cloudflare account has used up its daily Workers AI allowance.
 */
export const aiStatusSchema = z.object({ state: z.enum(["ok", "daily-limit", "unavailable"]) });
export type AiStatus = z.infer<typeof aiStatusSchema>;
