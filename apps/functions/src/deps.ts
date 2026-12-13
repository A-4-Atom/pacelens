import type { Readable } from "node:stream";
import type { SessionSummary } from "@pacelens/core";

export interface RawBlobDownload {
  contentLength: number;
  stream: () => Promise<Readable>;
}

export interface ProcessorLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface ProcessorDeps {
  getSession(id: string): Promise<SessionSummary | null>;
  /** Replaces an existing session document; returns false if the session was deleted. */
  replaceSessionIfExists(doc: SessionSummary): Promise<boolean>;
  listStuckUploadingSessions(cutoffIso: string): Promise<SessionSummary[]>;
  getRawBlob(
    sessionId: string,
    filename: "telemetry.ld.gz" | "telemetry.ldx.gz",
  ): Promise<RawBlobDownload | null>;
  uploadProcessedBlob(sessionId: string, gzippedBytes: Uint8Array): Promise<void>;
  deleteProcessedBlob(sessionId: string): Promise<void>;
  deleteRawBlobs(sessionId: string): Promise<void>;
  maxLdBytes: number;
  maxLdxBytes: number;
  log?: ProcessorLogger;
}
