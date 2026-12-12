import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  CURRENT_SESSION_SCHEMA,
  CreateSessionResponseSchema,
  DEFAULT_SESSION_TTL_SECONDS,
  PublicSessionSummarySchema,
  SessionDataUrlResponseSchema,
  SessionStatusResponseSchema,
} from "@pacelens/core";
import { buildApp } from "../src/app.js";
import { loadApiConfig } from "../src/config.js";
import {
  InMemoryBlobStore,
  InMemorySessionStore,
  NoopProcessorNotifier,
} from "../src/store/memory.js";

function createTestContext(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  const config = loadApiConfig({
    PACELENS_STORAGE: "local",
    CORS_ORIGIN: "http://localhost:5173,https://pacelens.example",
    RATE_LIMIT_CREATE_MAX: "5",
    RATE_LIMIT_STATUS_MAX: "20",
    ...overrides,
  });
  const sessions = new InMemorySessionStore();
  const blobs = new InMemoryBlobStore();
  const processorNotifier = new NoopProcessorNotifier();

  return { config, sessions, blobs, processorNotifier, logger: false };
}

describe("@pacelens/api", () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      await appsToClose.pop()?.close();
    }
  });

  it("supports create -> process -> status -> summary -> data -> delete lifecycle", async () => {
    const ctx = createTestContext();
    const app = await buildApp(ctx);
    appsToClose.push(app);

    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ ok: true, storageMode: "local" });

    // Create session with .ldx
    const createdRes = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { hasLdx: true },
    });
    expect(createdRes.statusCode).toBe(201);
    const created = CreateSessionResponseSchema.parse(createdRes.json());
    expect(created.uploadUrls.ld).toContain(created.sessionId);
    expect(created.uploadUrls.ldx).toContain(created.sessionId);

    // Stored record keeps hashed token, not plaintext
    const stored = await ctx.sessions.get(created.sessionId);
    expect(stored).not.toBeNull();
    expect(stored?.status).toBe("uploading");
    expect(stored?.ttl).toBe(DEFAULT_SESSION_TTL_SECONDS);
    const expectedHash = createHash("sha256").update(created.deleteToken).digest("hex");
    expect(stored?.deleteTokenHash).toBe(expectedHash);

    // Trigger local processor hook
    const triggerRes = await app.inject({
      method: "POST",
      url: `/api/sessions/${created.sessionId}/process`,
    });
    expect(triggerRes.statusCode).toBe(202);
    expect(ctx.processorNotifier.notifiedSessions).toEqual([created.sessionId]);

    // Data endpoint returns 409 while still uploading
    const notReadyRes = await app.inject({
      method: "GET",
      url: `/api/sessions/${created.sessionId}/data`,
    });
    expect(notReadyRes.statusCode).toBe(409);

    // Simulate Function marking session ready
    if (!stored) throw new Error("expected stored session");
    ctx.sessions.items.set(created.sessionId, {
      ...stored,
      status: "ready",
      meta: {
        venue: "monza",
        vehicle: "NSX GT3 EVO",
        driver: "Test",
        date: "08/12/2026",
        time: "14:07:16",
        hasLdx: true,
        gridStepM: 5,
        gridCount: 1159,
      },
      stats: {
        bestLapNumber: 2,
        bestLapTimeMs: 123_157,
        topSpeedKmh: 269,
        avgSpeedKmh: 169,
        spreadMs: 885,
        timedLapCount: 2,
        totalLapsRecorded: 3,
      },
      laps: [
        {
          lapNumber: 2,
          timeMs: 123_157,
          startTimeS: 6.4,
          endTimeS: 129.557,
          rawDistanceM: 5790,
          approx: false,
        },
      ],
      insights: [],
      dataBlob: `processed/${created.sessionId}/session.bin`,
    });

    const statusRes = await app.inject({
      method: "GET",
      url: `/api/sessions/${created.sessionId}/status`,
    });
    expect(statusRes.statusCode).toBe(200);
    expect(SessionStatusResponseSchema.parse(statusRes.json())).toEqual({ status: "ready" });

    // Public summary strips deleteTokenHash, ownerId, ttl, dataBlob
    const summaryRes = await app.inject({
      method: "GET",
      url: `/api/sessions/${created.sessionId}`,
    });
    expect(summaryRes.statusCode).toBe(200);
    const summaryBody = summaryRes.json<Record<string, unknown>>();
    expect(PublicSessionSummarySchema.parse(summaryBody).schemaVersion).toBe(
      CURRENT_SESSION_SCHEMA,
    );
    expect("deleteTokenHash" in summaryBody).toBe(false);
    expect("ttl" in summaryBody).toBe(false);
    expect("ownerId" in summaryBody).toBe(false);
    expect("dataBlob" in summaryBody).toBe(false);

    // Data endpoint returns signed read URL
    const dataRes = await app.inject({
      method: "GET",
      url: `/api/sessions/${created.sessionId}/data`,
    });
    expect(dataRes.statusCode).toBe(200);
    const dataPayload = SessionDataUrlResponseSchema.parse(dataRes.json());
    expect(dataPayload.url).toContain(`processed/${created.sessionId}/session.bin`);

    // Wrong deleteToken -> 403
    const badDel = await app.inject({
      method: "DELETE",
      url: `/api/sessions/${created.sessionId}`,
      headers: { "x-delete-token": "wrong-token" },
    });
    expect(badDel.statusCode).toBe(403);

    // Valid deleteToken -> 204 + blobs & doc removed
    const goodDel = await app.inject({
      method: "DELETE",
      url: `/api/sessions/${created.sessionId}`,
      headers: { "x-delete-token": created.deleteToken },
    });
    expect(goodDel.statusCode).toBe(204);
    expect(ctx.blobs.deletedSessions).toEqual([created.sessionId]);
    expect(await ctx.sessions.get(created.sessionId)).toBeNull();
  });

  it("validates inputs, enforces CORS, and rate-limits create requests", async () => {
    const ctx = createTestContext({ RATE_LIMIT_CREATE_MAX: "2" });
    const app = await buildApp(ctx);
    appsToClose.push(app);

    const badBody = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { hasLdx: "yes" },
    });
    expect(badBody.statusCode).toBe(400);

    const badUuid = await app.inject({
      method: "GET",
      url: "/api/sessions/not-a-uuid/status",
    });
    expect(badUuid.statusCode).toBe(400);

    const missing = await app.inject({
      method: "GET",
      url: "/api/sessions/b7c12a34-5678-4abc-9def-0123456789ab",
    });
    expect(missing.statusCode).toBe(404);

    // Allowed CORS origin
    const allowedCors = await app.inject({
      method: "OPTIONS",
      url: "/api/sessions",
      headers: {
        origin: "https://pacelens.example",
        "access-control-request-method": "POST",
      },
    });
    expect(allowedCors.headers["access-control-allow-origin"]).toBe("https://pacelens.example");

    // Disallowed CORS origin
    const blockedCors = await app.inject({
      method: "GET",
      url: "/health",
      headers: {
        origin: "https://evil.example",
      },
    });
    expect(blockedCors.statusCode).toBe(500);
  });

  it("rate-limits session creation", async () => {
    const ctx = createTestContext({ RATE_LIMIT_CREATE_MAX: "2" });
    const app = await buildApp(ctx);
    appsToClose.push(app);

    const r1 = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { hasLdx: false },
    });
    const r2 = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { hasLdx: false },
    });
    const r3 = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { hasLdx: false },
    });
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);
    expect(r3.statusCode).toBe(429);
  });
});
