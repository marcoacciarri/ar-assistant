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
  /** Who runs this deployment and how to reach them about personal data, if they have said. */
  privacyContact: z.string().nullable().default(null),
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
export const consentKindSchema = z.enum(["voice-ai", "camera-ai"]);
export type ConsentKind = z.infer<typeof consentKindSchema>;

/**
 * Bump when the consent wording in the app changes in substance: everyone is then
 * asked again. The wording itself lives in src/features/consent.
 */
export const VOICE_AI_CONSENT_VERSION = 1;
/** The camera is asked for separately, the first time someone switches it on. */
export const CAMERA_AI_CONSENT_VERSION = 1;
export const CONSENT_VERSIONS: Record<ConsentKind, number> = {
  "voice-ai": VOICE_AI_CONSENT_VERSION,
  "camera-ai": CAMERA_AI_CONSENT_VERSION,
};

export const consentStateSchema = z.object({
  /** True when the person has agreed to the current wording and not withdrawn. */
  voiceAi: z.boolean(),
  cameraAi: z.boolean(),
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

/**
 * Camera messages on the live voice connection, next to the voice library's own.
 * The server asks for one picture when a question arrives; the page answers with a
 * JPEG (base64) or null when the camera is off. Pictures are never stored.
 */
const cameraStateMessageSchema = z.object({ type: z.literal("camera"), on: z.boolean() });
const frameRequestMessageSchema = z.object({ type: z.literal("frame_request"), id: z.string() });
export const frameMessageSchema = z.object({
  type: z.literal("frame"),
  id: z.string().max(64),
  // About 1.5 MB of picture at most; a 1280-pixel JPEG is normally a tenth of that.
  jpeg: z.string().max(2_000_000).nullable(),
});
/** Sent after each answer: which model answered, and whether it was given a picture. */
const answeredByMessageSchema = z.object({ type: z.literal("answered_by"), model: z.string(), saw: z.boolean().optional() });

/** The step-by-step plan for a work session, and where the person is in it. */
export const planSchema = z.object({
  title: z.string(),
  steps: z.array(z.string()).min(1).max(12),
  /** 0-based index of the current step. */
  current: z.number().int().min(0),
  /** True once the last step has been finished. */
  done: z.boolean(),
});
export type Plan = z.infer<typeof planSchema>;
export const planResponseSchema = planSchema.nullable();

/** Server to page, on the live voice connection: the plan changed (null: there is none). */
const planMessageSchema = z.object({ type: z.literal("plan"), plan: planSchema.nullable() });
/** Server to page: the person asked by voice for the camera to be switched on or off. */
const cameraRequestMessageSchema = z.object({ type: z.literal("camera_request"), on: z.boolean() });
/** Server to page: the person asked by voice to end the session. */
const endRequestMessageSchema = z.object({ type: z.literal("end_request") });

/**
 * Server to page: this account has used up today's voice time or AI answers.
 * `goodbye` true: the call is still up while the assistant says so aloud, then ends.
 */
const limitReachedMessageSchema = z.object({ type: z.literal("limit_reached"), what: z.enum(["voice", "answers"]), goodbye: z.boolean() });

/** Everything the server sends the page on the live connection, besides the voice library's own messages. */
export const serverMessageSchema = z.discriminatedUnion("type", [
  frameRequestMessageSchema,
  answeredByMessageSchema,
  planMessageSchema,
  cameraRequestMessageSchema,
  endRequestMessageSchema,
  limitReachedMessageSchema,
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;
/** Everything the page sends the server on it, likewise. */
export const clientMessageSchema = z.discriminatedUnion("type", [cameraStateMessageSchema, frameMessageSchema]);

/** Page to server, after steps were moved through with no signal: where the person got to. */
export const planProgressSchema = z.object({ current: z.number().int().min(0).max(11), done: z.boolean() });
export type PlanProgress = z.infer<typeof planProgressSchema>;

/** How long new work sessions may be kept, in days. */
export const RETENTION_CHOICES = [7, 30, 90] as const;
export const settingsUpdateSchema = z.object({
  retentionDays: z.union([z.literal(7), z.literal(30), z.literal(90)]),
});
/** Deleting the account needs the word typed out, so it cannot happen by a stray tap or request. */
export const deleteAccountSchema = z.object({ confirm: z.literal("DELETE") });

/** A technical failure on the person's device (never content), so it can be diagnosed without asking them to read it out. */
export const clientErrorSchema = z.object({ where: z.string().max(40), message: z.string().max(400) });

/** The longest typed question. Enforced on the page and again on the server. */
export const MAX_TYPED_CHARS = 500;

/** What an account has used today (UTC) and may use; a null limit means there is none. */
export const usageSchema = z.object({
  voiceSeconds: z.number().int(),
  voiceSecondsLimit: z.number().int().nullable(),
  answers: z.number().int(),
  answersLimit: z.number().int().nullable(),
});
export type Usage = z.infer<typeof usageSchema>;
