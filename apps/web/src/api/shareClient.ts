import {
  type ClaimSessionResponse,
  ClaimSessionResponseSchema,
  type CreateSessionResponse,
  CreateSessionResponseSchema,
  type DevLoginResponse,
  DevLoginResponseSchema,
  type MeResponse,
  MeResponseSchema,
  type MySessionsResponse,
  MySessionsResponseSchema,
  type PublicSessionSummary,
  PublicSessionSummarySchema,
  type Session,
  SessionDataUrlResponseSchema,
  type SessionStatusResponse,
  SessionStatusResponseSchema,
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

export function listStoredDeleteTokens(): Array<{ sessionId: string; deleteToken: string }> {
  const items: Array<{ sessionId: string; deleteToken: string }> = [];
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(DELETE_TOKEN_PREFIX)) continue;
      const sessionId = key.slice(DELETE_TOKEN_PREFIX.length);
      const deleteToken = window.localStorage.getItem(key);
      if (sessionId && deleteToken) {
        items.push({ sessionId, deleteToken });
      }
    }
  } catch {
    // Ignore storage errors
  }
  return items;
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

function authHeaders(accessToken?: string | null): Record<string, string> {
  return accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
}

export async function createShareSession(
  hasLdx: boolean,
  accessToken?: string | null,
): Promise<CreateSessionResponse> {
  const res = await fetch(`${requireApiBaseUrl()}/api/sessions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(accessToken),
    },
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

export async function fetchPublicSessionSummary(
  sessionId: string,
  accessToken?: string | null,
): Promise<PublicSessionSummary> {
  const res = await fetch(`${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}`, {
    headers: authHeaders(accessToken),
  });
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

export async function deleteSharedSession(
  sessionId: string,
  deleteToken?: string | null,
  accessToken?: string | null,
): Promise<void> {
  const headers: Record<string, string> = {
    ...authHeaders(accessToken),
  };
  if (deleteToken) {
    headers["x-delete-token"] = deleteToken;
  }
  const res = await fetch(`${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    headers,
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to delete shared session"));
  }
  removeDeleteToken(sessionId);
}

export async function devLogin(email: string, name: string): Promise<DevLoginResponse> {
  const res = await fetch(`${requireApiBaseUrl()}/api/auth/dev-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, name }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to sign in"));
  }
  return DevLoginResponseSchema.parse(await res.json());
}

export async function fetchMe(accessToken: string): Promise<MeResponse> {
  const res = await fetch(`${requireApiBaseUrl()}/api/me`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to fetch user profile"));
  }
  return MeResponseSchema.parse(await res.json());
}

export async function fetchMySessions(accessToken: string): Promise<MySessionsResponse> {
  const res = await fetch(`${requireApiBaseUrl()}/api/me/sessions`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to load your sessions"));
  }
  return MySessionsResponseSchema.parse(await res.json());
}

export async function claimSharedSession(
  sessionId: string,
  deleteToken: string,
  accessToken: string,
): Promise<ClaimSessionResponse> {
  const res = await fetch(
    `${requireApiBaseUrl()}/api/sessions/${encodeURIComponent(sessionId)}/claim`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(accessToken),
      },
      body: JSON.stringify({ deleteToken }),
    },
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Failed to claim session"));
  }
  return ClaimSessionResponseSchema.parse(await res.json());
}
