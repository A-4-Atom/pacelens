import { gzipSync } from "node:zlib";
import {
  LdParseError,
  LdxParseError,
  ProcessedSessionError,
  analyzeSession,
  encodeProcessedSession,
} from "@pacelens/core";
import { z } from "zod";
import type { ProcessorDeps } from "./deps.js";
import { SizeLimitError, gunzipWithLimit } from "./gunzipLimit.js";
import { withSessionSpan } from "./telemetry.js";

const SUBJECT_PATTERN = /(?:^|\/)([0-9a-fA-F-]{36})\/telemetry\.ld\.gz$/;
const UuidSchema = z.uuid();

export interface ProcessSessionResult {
  status: "ready" | "failed" | "skipped";
  error?: string;
}

export function extractSessionIdFromBlobSubject(subject: string): string | null {
  const match = SUBJECT_PATTERN.exec(subject);
  if (!match?.[1]) return null;
  const parsed = UuidSchema.safeParse(match[1]);
  return parsed.success ? parsed.data : null;
}

export function sanitizeErrorMessage(err: unknown): string {
  if (err instanceof SizeLimitError) {
    return err.message;
  }
  if (err instanceof LdParseError) {
    return `Invalid .ld telemetry file: ${err.message}`;
  }
  if (err instanceof LdxParseError) {
    return `Invalid .ldx beacon file: ${err.message}`;
  }
  if (err instanceof ProcessedSessionError) {
    return `Failed to serialize processed telemetry: ${err.message}`;
  }
  if (err instanceof Error) {
    const msg = err.message.trim();
    if (msg === "Missing raw telemetry.ld.gz") return msg;
    if (msg.startsWith("No valid laps")) return msg;
    if (/incorrect header check|unexpected end of file|invalid block type/i.test(msg)) {
      return "Uploaded telemetry file is not a valid gzip stream";
    }
  }
  return "Telemetry processing failed due to an invalid or unsupported recording";
}

async function downloadAndGunzip(
  deps: ProcessorDeps,
  sessionId: string,
  filename: "telemetry.ld.gz" | "telemetry.ldx.gz",
  maxBytes: number,
  required: boolean,
): Promise<Uint8Array | null> {
  const blob = await deps.getRawBlob(sessionId, filename);
  if (!blob) {
    if (required) {
      throw new Error(`Missing raw ${filename}`);
    }
    return null;
  }

  if (blob.contentLength > maxBytes) {
    throw new SizeLimitError(
      `${filename} compressed size (${blob.contentLength} bytes) exceeds ${maxBytes} byte limit`,
    );
  }

  const stream = await blob.stream();
  return gunzipWithLimit(stream, maxBytes);
}

async function cleanupDeletedSessionBlobs(deps: ProcessorDeps, sessionId: string): Promise<void> {
  await Promise.allSettled([deps.deleteProcessedBlob(sessionId), deps.deleteRawBlobs(sessionId)]);
}

/**
 * Pure, idempotent telemetry processing pipeline shared by the Event Grid trigger
 * and local HTTP trigger (`POST /api/local/process/:id`).
 */
export async function processSession(
  sessionId: string,
  deps: ProcessorDeps,
): Promise<ProcessSessionResult> {
  return withSessionSpan("pacelens.processSession", sessionId, async () => {
    const existing = await deps.getSession(sessionId);
    if (!existing) {
      deps.log?.warn("Session record not found; skipping processing", { sessionId });
      return { status: "skipped" };
    }

    if (existing.status === "ready" && existing.dataBlob) {
      deps.log?.info("Session already processed; skipping duplicate event", { sessionId });
      return { status: "ready" };
    }

    const markedProcessing = await deps.replaceSessionIfExists({
      ...existing,
      status: "processing",
    });
    if (!markedProcessing) {
      deps.log?.info("Session deleted before processing started; skipping", { sessionId });
      await cleanupDeletedSessionBlobs(deps, sessionId);
      return { status: "skipped" };
    }

    try {
      const ldBytes = await downloadAndGunzip(
        deps,
        sessionId,
        "telemetry.ld.gz",
        deps.maxLdBytes,
        true,
      );
      if (!ldBytes) {
        throw new Error("Missing raw telemetry.ld.gz");
      }

      const ldxBytes = await downloadAndGunzip(
        deps,
        sessionId,
        "telemetry.ldx.gz",
        deps.maxLdxBytes,
        false,
      );

      const session = analyzeSession(ldBytes, ldxBytes);
      const encoded = encodeProcessedSession(session);
      const gzipped = new Uint8Array(gzipSync(encoded));

      await deps.uploadProcessedBlob(sessionId, gzipped);

      const dataBlob = `processed/${sessionId}/session.bin`;
      const savedReady = await deps.replaceSessionIfExists({
        id: existing.id,
        schemaVersion: session.schemaVersion,
        status: "ready",
        createdAt: existing.createdAt,
        ttl: existing.ttl,
        ownerId: existing.ownerId,
        deleteTokenHash: existing.deleteTokenHash,
        meta: session.meta,
        stats: session.stats,
        laps: session.laps,
        insights: session.insights,
        dataBlob,
      });

      if (!savedReady) {
        deps.log?.info("Session deleted while processing; cleaning up blobs", { sessionId });
        await cleanupDeletedSessionBlobs(deps, sessionId);
        return { status: "skipped" };
      }

      deps.log?.info("Processed telemetry session", {
        sessionId,
        laps: session.laps.length,
        gzippedBytes: gzipped.byteLength,
      });

      return { status: "ready" };
    } catch (err) {
      const errorMessage = sanitizeErrorMessage(err);
      deps.log?.error("Failed to process telemetry session", {
        sessionId,
        error: errorMessage,
      });

      await deps.replaceSessionIfExists({
        ...existing,
        status: "failed",
        meta: null,
        stats: null,
        laps: null,
        insights: null,
        dataBlob: null,
        error: errorMessage,
      });

      try {
        await deps.deleteRawBlobs(sessionId);
      } catch (cleanupErr) {
        deps.log?.warn("Failed to clean up invalid raw blobs", {
          sessionId,
          error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
        });
      }

      return { status: "failed", error: errorMessage };
    }
  });
}

const STUCK_UPLOAD_AGE_MS = 60 * 60 * 1000; // 1 hour

/**
 * Marks sessions stuck in `uploading` for > 1 hour as `failed` and cleans up orphaned raw blobs.
 */
export async function cleanupStuckUploads(
  deps: ProcessorDeps,
  now: Date = new Date(),
): Promise<number> {
  const cutoffIso = new Date(now.getTime() - STUCK_UPLOAD_AGE_MS).toISOString();
  const stuck = await deps.listStuckUploadingSessions(cutoffIso);

  let cleaned = 0;
  for (const doc of stuck) {
    const updated = await deps.replaceSessionIfExists({
      ...doc,
      status: "failed",
      error: "Upload timed out before completion",
    });
    await deps.deleteRawBlobs(doc.id);
    if (updated) {
      cleaned++;
    }
  }

  if (cleaned > 0) {
    deps.log?.info("Cleaned up stuck uploading sessions", { count: cleaned });
  }
  return cleaned;
}
