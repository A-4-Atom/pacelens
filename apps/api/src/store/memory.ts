import type { SessionSummary } from "@pacelens/core";
import type {
  BlobStore,
  ProcessorNotifier,
  ReadUrlResult,
  SessionStore,
  UploadUrls,
} from "./types.js";

export class InMemorySessionStore implements SessionStore {
  readonly items = new Map<string, SessionSummary>();

  create(doc: SessionSummary): Promise<void> {
    if (this.items.has(doc.id)) {
      return Promise.reject(new Error(`Session ${doc.id} already exists`));
    }
    this.items.set(doc.id, structuredClone(doc));
    return Promise.resolve();
  }

  get(id: string): Promise<SessionSummary | null> {
    const found = this.items.get(id);
    return Promise.resolve(found ? structuredClone(found) : null);
  }

  delete(id: string): Promise<boolean> {
    return Promise.resolve(this.items.delete(id));
  }
}

export class InMemoryBlobStore implements BlobStore {
  readonly deletedSessions: string[] = [];

  createUploadUrls(sessionId: string, hasLdx: boolean): Promise<UploadUrls> {
    const ld = `https://memory.blob.local/raw/${sessionId}/telemetry.ld.gz?sig=upload`;
    if (hasLdx) {
      return Promise.resolve({
        ld,
        ldx: `https://memory.blob.local/raw/${sessionId}/telemetry.ldx.gz?sig=upload`,
      });
    }
    return Promise.resolve({ ld });
  }

  createReadUrl(blobPath: string): Promise<ReadUrlResult> {
    const clean = blobPath.replace(/^\/+/, "");
    return Promise.resolve({
      url: `https://memory.blob.local/${clean}?sig=read`,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    });
  }

  deleteSessionBlobs(sessionId: string): Promise<void> {
    this.deletedSessions.push(sessionId);
    return Promise.resolve();
  }
}

export class NoopProcessorNotifier implements ProcessorNotifier {
  readonly notifiedSessions: string[] = [];

  notifyUploaded(sessionId: string): Promise<void> {
    this.notifiedSessions.push(sessionId);
    return Promise.resolve();
  }
}
