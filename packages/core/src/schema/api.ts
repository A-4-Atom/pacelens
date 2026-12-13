import { z } from "zod";
import {
  CURRENT_SESSION_SCHEMA,
  InsightSchema,
  LapSummarySchema,
  SessionMetaSchema,
  SessionStatsSchema,
} from "./session.js";

export const DEFAULT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export const SessionStatusSchema = z.enum(["uploading", "processing", "ready", "failed"]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const CreateSessionRequestSchema = z.object({
  hasLdx: z.boolean(),
});
export type CreateSessionRequest = z.infer<typeof CreateSessionRequestSchema>;

export const CreateSessionResponseSchema = z.object({
  sessionId: z.uuid(),
  uploadUrls: z.object({
    ld: z.url(),
    ldx: z.url().optional(),
  }),
  deleteToken: z.string().min(1),
});
export type CreateSessionResponse = z.infer<typeof CreateSessionResponseSchema>;

export const SessionStatusResponseSchema = z.object({
  status: SessionStatusSchema,
  error: z.string().optional(),
});
export type SessionStatusResponse = z.infer<typeof SessionStatusResponseSchema>;

export const SessionSummarySchema = z.object({
  id: z.uuid(),
  schemaVersion: z.literal(CURRENT_SESSION_SCHEMA),
  status: SessionStatusSchema,
  createdAt: z.iso.datetime(),
  ttl: z.number().int().positive(),
  ownerId: z.string().nullable(),
  deleteTokenHash: z.string().min(1),
  meta: SessionMetaSchema.nullable(),
  stats: SessionStatsSchema.nullable(),
  laps: z.array(LapSummarySchema).min(1).nullable(),
  insights: z.array(InsightSchema).nullable(),
  dataBlob: z.string().min(1).nullable(),
  error: z.string().optional(),
});
export type SessionSummary = z.infer<typeof SessionSummarySchema>;

export const PublicSessionSummarySchema = SessionSummarySchema.omit({
  deleteTokenHash: true,
  ownerId: true,
  ttl: true,
  dataBlob: true,
}).extend({
  hasOwner: z.boolean().optional(),
  isOwner: z.boolean().optional(),
});
export type PublicSessionSummary = z.infer<typeof PublicSessionSummarySchema>;

export const SessionDataUrlResponseSchema = z.object({
  url: z.url(),
  expiresAt: z.iso.datetime(),
});
export type SessionDataUrlResponse = z.infer<typeof SessionDataUrlResponseSchema>;

export const DeleteSessionRequestSchema = z.object({
  deleteToken: z.string().min(1),
});
export type DeleteSessionRequest = z.infer<typeof DeleteSessionRequestSchema>;

export const AuthModeSchema = z.enum(["none", "local", "entra"]);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const AuthUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().nullable(),
  name: z.string().nullable(),
  provider: z.string().nullable(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const MeResponseSchema = z.object({
  user: AuthUserSchema,
});
export type MeResponse = z.infer<typeof MeResponseSchema>;

export const MySessionsResponseSchema = z.object({
  sessions: z.array(PublicSessionSummarySchema),
});
export type MySessionsResponse = z.infer<typeof MySessionsResponseSchema>;

export const ClaimSessionRequestSchema = z.object({
  deleteToken: z.string().min(1),
});
export type ClaimSessionRequest = z.infer<typeof ClaimSessionRequestSchema>;

export const ClaimSessionResponseSchema = z.object({
  session: PublicSessionSummarySchema,
});
export type ClaimSessionResponse = z.infer<typeof ClaimSessionResponseSchema>;

export const DevLoginRequestSchema = z.object({
  email: z.email(),
  name: z.string().trim().min(1).max(80),
});
export type DevLoginRequest = z.infer<typeof DevLoginRequestSchema>;

export const DevLoginResponseSchema = z.object({
  token: z.string().min(1),
  user: AuthUserSchema,
});
export type DevLoginResponse = z.infer<typeof DevLoginResponseSchema>;

/** Strips internal and secret fields before returning a session summary to the browser. */
export function toPublicSessionSummary(
  summary: SessionSummary,
  viewerUserId?: string | null,
): PublicSessionSummary {
  const {
    deleteTokenHash: _deleteTokenHash,
    ownerId,
    ttl: _ttl,
    dataBlob: _dataBlob,
    ...publicFields
  } = summary;
  return {
    ...publicFields,
    hasOwner: ownerId !== null,
    isOwner: Boolean(viewerUserId && ownerId === viewerUserId),
  };
}
