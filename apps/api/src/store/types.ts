import type { SessionSummary } from "@pacelens/core";

export interface UploadUrls {
  ld: string;
  ldx?: string;
}

export interface ReadUrlResult {
  url: string;
  expiresAt: string;
}

export interface SessionStore {
  create(doc: SessionSummary): Promise<void>;
  get(id: string): Promise<SessionSummary | null>;
  replace(doc: SessionSummary): Promise<boolean>;
  listByOwner(ownerId: string): Promise<SessionSummary[]>;
  delete(id: string): Promise<boolean>;
}

export interface BlobStore {
  createUploadUrls(sessionId: string, hasLdx: boolean): Promise<UploadUrls>;
  createReadUrl(blobPath: string): Promise<ReadUrlResult>;
  deleteSessionBlobs(sessionId: string): Promise<void>;
}

export interface ProcessorNotifier {
  notifyUploaded(sessionId: string): Promise<void>;
}
