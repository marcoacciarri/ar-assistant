// Shapes shared by the browser app and the Worker: one source of truth for validation.
import { z } from "zod";

export const roleSchema = z.enum(["owner", "admin", "member"]);
export type Role = z.infer<typeof roleSchema>;

export const meSchema = z.object({
  userId: z.string(),
  tenantId: z.string(),
  role: roleSchema,
  tenant: z.object({
    name: z.string(),
    modelProvider: z.string(),
    retentionDays: z.number().int(),
  }),
});
export type Me = z.infer<typeof meSchema>;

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
