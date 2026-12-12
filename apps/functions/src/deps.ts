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
  upsertSession(doc: SessionSummary): Promise<void>;
  listStuckUploadingSessions(cutoffIso: string): Promise<SessionSummary[]>;
  getRawBlob(
    sessionId: string,
    filename: "telemetry.ld.gz" | "telemetry.ldx.gz",
  ): Promise<RawBlobDownload | null>;
  uploadProcessedBlob(sessionId: string, gzippedBytes: Uint8Array): Promise<void>;
  deleteRawBlobs(sessionId: string): Promise<void>;
  maxLdBytes: number;
  maxLdxBytes: number;
  log?: ProcessorLogger;
}
