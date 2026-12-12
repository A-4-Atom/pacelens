import {
  CreateSessionResponseSchema,
  type CreateSessionResponse,
  PublicSessionSummarySchema,
  type PublicSessionSummary,
  type Session,
  SessionDataUrlResponseSchema,
  SessionStatusResponseSchema,
  type SessionStatusResponse,
  decodeProcessedSession,
} from "@pacelens/core";

const DELETE_TOKEN_PREFIX = "pacelens:deleteToken:";

export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL;
  return typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
}

export function isShareConfigured(): boolean {
  return getApiBaseUrl().length > 0;
}

function requireApiBaseUrl(): string {
  const base = getApiBaseUrl();
  if (!base) {
    throw new Error("Share API is not configured (VITE_API_BASE_URL is empty)");
  }
  return base;
}

export function saveDeleteToken(sessionId: string, deleteToken: string): void {
  try {
    window.localStorage.setItem(`${DELETE_TOKEN_PREFIX}${sessionId}`, deleteToken);
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

export function getDeleteToken(sessionId: string): string | null {
  try {
    return window.localStorage.getItem(`${DELETE_TOKEN_PREFIX}${sessionId}`);
  } catch {
    return null;
  }
}

export function removeDeleteToken(sessionId: string): void {
  try {
    window.localStorage.removeItem(`${DELETE_TOKEN_PREFIX}${sessionId}`);
  } catch {
    // Ignore storage errors
  }
}

export async function gzipArrayBuffer(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const cs = new CompressionStream("gzip");
  const compressedStream = new Blob([buffer]).stream().pipeThrough(cs);
  return new Response(compressedStream).arrayBuffer();
}

async function maybeGunzipBuffer(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const header = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (header[0] !== 0x1f || header[1] !== 0x8b) {
    return buffer;
  }
  const ds = new DecompressionStream("gzip");
  const decompressedStream = new Blob([buffer]).stream().pipeThrough(ds);
  return new Response(decompressedStream).arrayBuffer();
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim().length > 0) {
      return body.error;
    }
  } catch {
    // Non-JSON response
  }
  return `${fallback} (${res.status})`;
}

export async function createShareSession(hasLdx: boolean): Promise<CreateSessionResponse> {
  const res = await fetch(`${requireApiBaseUrl()}/api/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hasLdx }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to create share session"));
  }
  return CreateSessionResponseSchema.parse(await res.json());
}

export async function uploadRawGzippedBlob(sasUrl: string, buffer: ArrayBuffer): Promise<void> {
  const gz = await gzipArrayBuffer(buffer);
  const res = await fetch(sasUrl, {
    method: "PUT",
    headers: {
      "x-ms-blob-type": "BlockBlob",
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "gzip",
    },
    body: gz,
  });
  if (!res.ok) {
    throw new Error(`Blob upload failed (${res.status})`);
  }
}

export async function triggerLocalProcessor(sessionId: string): Promise<void> {
  const res = await fetch(
    `${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}/process`,
    { method: "POST" },
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to trigger telemetry processor"));
  }
}

export async function fetchSessionStatus(sessionId: string): Promise<SessionStatusResponse> {
  const res = await fetch(
    `${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}/status`,
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to fetch session status"));
  }
  return SessionStatusResponseSchema.parse(await res.json());
}

export async function fetchPublicSessionSummary(sessionId: string): Promise<PublicSessionSummary> {
  const res = await fetch(`${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}`);
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to load shared session"));
  }
  return PublicSessionSummarySchema.parse(await res.json());
}

export async function fetchProcessedSession(sessionId: string): Promise<Session> {
  const urlRes = await fetch(
    `${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}/data`,
  );
  if (!urlRes.ok) {
    throw new Error(await readErrorMessage(urlRes, "Failed to fetch processed session URL"));
  }
  const { url } = SessionDataUrlResponseSchema.parse(await urlRes.json());

  const blobRes = await fetch(url);
  if (!blobRes.ok) {
    throw new Error(`Failed to download processed telemetry (${blobRes.status})`);
  }
  const rawBuffer = await blobRes.arrayBuffer();
  const decodedBuffer = await maybeGunzipBuffer(rawBuffer);
  return decodeProcessedSession(decodedBuffer);
}

export async function deleteSharedSession(sessionId: string, deleteToken: string): Promise<void> {
  const res = await fetch(`${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    headers: {
      "x-delete-token": deleteToken,
    },
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to delete shared session"));
  }
  removeDeleteToken(sessionId);
}
