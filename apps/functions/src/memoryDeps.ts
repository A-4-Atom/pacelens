import { Readable } from "node:stream";
import type { SessionSummary } from "@pacelens/core";
import { DEFAULT_MAX_DECOMPRESSED_LD_BYTES, DEFAULT_MAX_DECOMPRESSED_LDX_BYTES } from "./config.js";
import type { ProcessorDeps, RawBlobDownload } from "./deps.js";

export interface MemoryRawBlob {
  bytes: Uint8Array;
  reportedContentLength?: number;
}

export class InMemoryProcessorDeps implements ProcessorDeps {
  readonly sessions = new Map<string, SessionSummary>();
  readonly rawBlobs = new Map<string, MemoryRawBlob>();
  readonly processedBlobs = new Map<
    string,
    { bytes: Uint8Array; contentType: string; contentEncoding: string }
  >();
  maxLdBytes = DEFAULT_MAX_DECOMPRESSED_LD_BYTES;
  maxLdxBytes = DEFAULT_MAX_DECOMPRESSED_LDX_BYTES;

  getSession(id: string): Promise<SessionSummary | null> {
    const found = this.sessions.get(id);
    return Promise.resolve(found ? structuredClone(found) : null);
  }

  upsertSession(doc: SessionSummary): Promise<void> {
    this.sessions.set(doc.id, structuredClone(doc));
    return Promise.resolve();
  }

  replaceSessionIfExists(doc: SessionSummary): Promise<boolean> {
    if (!this.sessions.has(doc.id)) {
      return Promise.resolve(false);
    }
    this.sessions.set(doc.id, structuredClone(doc));
    return Promise.resolve(true);
  }

  listStuckUploadingSessions(cutoffIso: string): Promise<SessionSummary[]> {
    const out: SessionSummary[] = [];
    for (const doc of this.sessions.values()) {
      if (doc.status === "uploading" && doc.createdAt < cutoffIso) {
        out.push(structuredClone(doc));
      }
    }
    return Promise.resolve(out);
  }

  getRawBlob(
    sessionId: string,
    filename: "telemetry.ld.gz" | "telemetry.ldx.gz",
  ): Promise<RawBlobDownload | null> {
    const entry = this.rawBlobs.get(`${sessionId}/${filename}`);
    if (!entry) return Promise.resolve(null);
    return Promise.resolve({
      contentLength: entry.reportedContentLength ?? entry.bytes.byteLength,
      stream: () => Promise.resolve(Readable.from(Buffer.from(entry.bytes))),
    });
  }

  uploadProcessedBlob(sessionId: string, gzippedBytes: Uint8Array): Promise<void> {
    this.processedBlobs.set(`${sessionId}/session.bin`, {
      bytes: new Uint8Array(gzippedBytes),
      contentType: "application/octet-stream",
      contentEncoding: "gzip",
    });
    return Promise.resolve();
  }

  deleteProcessedBlob(sessionId: string): Promise<void> {
    for (const key of Array.from(this.processedBlobs.keys())) {
      if (key.startsWith(`${sessionId}/`)) {
        this.processedBlobs.delete(key);
      }
    }
    return Promise.resolve();
  }

  deleteRawBlobs(sessionId: string): Promise<void> {
    for (const key of Array.from(this.rawBlobs.keys())) {
      if (key.startsWith(`${sessionId}/`)) {
        this.rawBlobs.delete(key);
      }
    }
    return Promise.resolve();
  }
}
