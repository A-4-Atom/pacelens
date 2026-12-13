import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import {
  CURRENT_SESSION_SCHEMA,
  ClaimSessionResponseSchema,
  CreateSessionResponseSchema,
  DEFAULT_SESSION_TTL_SECONDS,
  DevLoginResponseSchema,
  MeResponseSchema,
  MySessionsResponseSchema,
  PublicSessionSummarySchema,
  SessionDataUrlResponseSchema,
  SessionStatusResponseSchema,
} from "@pacelens/core";
import { buildApp } from "../src/app.js";
import { EntraJwtVerifier, LocalJwtVerifier } from "../src/auth/verifier.js";
import { loadApiConfig } from "../src/config.js";
import {
  InMemoryBlobStore,
  InMemorySessionStore,
  NoopProcessorNotifier,
} from "../src/store/memory.js";

function createTestContext(overrides: Partial<NodeJS.ProcessEnv> = {}) {
  const config = loadApiConfig({
    PACELENS_STORAGE: "local",
    PACELENS_AUTH: "local",
    CORS_ORIGIN: "http://localhost:5173,https://pacelens.example",
    RATE_LIMIT_CREATE_MAX: "5",
    RATE_LIMIT_STATUS_MAX: "20",
    ...overrides,
  });
  const sessions = new InMemorySessionStore();
  const blobs = new InMemoryBlobStore();
  const processorNotifier = new NoopProcessorNotifier();
  const authVerifier = new LocalJwtVerifier(config.localAuthSecret!);

  return { config, sessions, blobs, processorNotifier, authVerifier, logger: false };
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
    expect(health.json()).toEqual({ ok: true, storageMode: "local", authMode: "local" });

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

    const otherClient = await app.inject({
      method: "POST",
      url: "/api/sessions",
      headers: { "x-forwarded-for": "203.0.113.42" },
      payload: { hasLdx: false },
    });
    expect(otherClient.statusCode).toBe(201);
  });

  it("supports dev login, owner-scoped sessions, claiming anonymous sessions, and owner delete", async () => {
    const ctx = createTestContext();
    const app = await buildApp(ctx);
    appsToClose.push(app);

    // Unauthenticated /api/me and /api/me/sessions return 401
    expect((await app.inject({ method: "GET", url: "/api/me" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/me/sessions" })).statusCode).toBe(401);

    // Invalid token returns 401
    const badAuth = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { authorization: "Bearer invalid.jwt.token" },
    });
    expect(badAuth.statusCode).toBe(401);

    // Sign in two distinct users
    const loginA = await app.inject({
      method: "POST",
      url: "/api/auth/dev-login",
      payload: { email: "alice@pacelens.dev", name: "Alice" },
    });
    expect(loginA.statusCode).toBe(200);
    const alice = DevLoginResponseSchema.parse(loginA.json());

    const loginB = await app.inject({
      method: "POST",
      url: "/api/auth/dev-login",
      payload: { email: "bob@pacelens.dev", name: "Bob" },
    });
    const bob = DevLoginResponseSchema.parse(loginB.json());

    const meRes = await app.inject({
      method: "GET",
      url: "/api/me",
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(MeResponseSchema.parse(meRes.json()).user.id).toBe(alice.user.id);

    // Alice creates an authenticated session -> ownerId set
    const ownedCreate = await app.inject({
      method: "POST",
      url: "/api/sessions",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { hasLdx: false },
    });
    expect(ownedCreate.statusCode).toBe(201);
    const owned = CreateSessionResponseSchema.parse(ownedCreate.json());

    // Anonymous user creates a session -> ownerId is null
    const anonCreate = await app.inject({
      method: "POST",
      url: "/api/sessions",
      payload: { hasLdx: false },
    });
    const anon = CreateSessionResponseSchema.parse(anonCreate.json());

    // Alice lists her sessions -> sees only owned session
    const aliceList1 = await app.inject({
      method: "GET",
      url: "/api/me/sessions",
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(aliceList1.statusCode).toBe(200);
    expect(MySessionsResponseSchema.parse(aliceList1.json()).sessions.map((s) => s.id)).toEqual([
      owned.sessionId,
    ]);

    // Claiming anonymous session with wrong deleteToken -> 403
    const badClaim = await app.inject({
      method: "POST",
      url: `/api/sessions/${anon.sessionId}/claim`,
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { deleteToken: "wrong-token" },
    });
    expect(badClaim.statusCode).toBe(403);

    // Alice claims anonymous session with valid deleteToken -> 200
    const goodClaim = await app.inject({
      method: "POST",
      url: `/api/sessions/${anon.sessionId}/claim`,
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { deleteToken: anon.deleteToken },
    });
    expect(goodClaim.statusCode).toBe(200);
    expect(ClaimSessionResponseSchema.parse(goodClaim.json()).session.isOwner).toBe(true);

    // Bob cannot claim Alice's already-owned session -> 409
    const stealClaim = await app.inject({
      method: "POST",
      url: `/api/sessions/${anon.sessionId}/claim`,
      headers: { authorization: `Bearer ${bob.token}` },
      payload: { deleteToken: anon.deleteToken },
    });
    expect(stealClaim.statusCode).toBe(409);

    // Bob cannot delete Alice's session without deleteToken -> 403
    const bobDelete = await app.inject({
      method: "DELETE",
      url: `/api/sessions/${owned.sessionId}`,
      headers: { authorization: `Bearer ${bob.token}` },
    });
    expect(bobDelete.statusCode).toBe(403);

    // Alice deletes her session using only her Bearer token (no deleteToken) -> 204
    const aliceDelete = await app.inject({
      method: "DELETE",
      url: `/api/sessions/${owned.sessionId}`,
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(aliceDelete.statusCode).toBe(204);
    expect(await ctx.sessions.get(owned.sessionId)).toBeNull();
  });

  it("verifies RS256 OIDC JWTs via EntraJwtVerifier and JWKS", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "test-key-1";
    jwk.alg = "RS256";
    jwk.use = "sig";

    const server = createServer((req, res) => {
      if (req.url === "/keys") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected server port");

    try {
      const verifier = new EntraJwtVerifier({
        authority: "https://example.ciamlogin.com/tenant-id/v2.0",
        audience: "client-app-id",
        issuer: "https://example.ciamlogin.com/tenant-id/v2.0",
        jwksUri: `http://127.0.0.1:${addr.port}/keys`,
      });

      const jwt = await new SignJWT({
        oid: "entra-oid-999",
        email: "driver@entra.example",
        name: "Entra Driver",
        idp: "google.com",
      })
        .setProtectedHeader({ alg: "RS256", kid: "test-key-1" })
        .setIssuer("https://example.ciamlogin.com/tenant-id/v2.0")
        .setAudience("client-app-id")
        .setSubject("sub-999")
        .setExpirationTime("5m")
        .sign(privateKey);

      const user = await verifier.verifyBearerToken(jwt);
      expect(user).toEqual({
        id: "entra-oid-999",
        email: "driver@entra.example",
        name: "Entra Driver",
        provider: "google.com",
      });

      await expect(verifier.verifyBearerToken("bad.token.here")).rejects.toThrow();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("verifies /common/v2.0 RS256 OIDC JWTs using {tenantid} issuer discovery template", async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "common-key-1";
    jwk.alg = "RS256";
    jwk.use = "sig";

    let baseUrl = "";
    const server = createServer((req, res) => {
      if (req.url === "/common/v2.0/.well-known/openid-configuration") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            issuer: `${baseUrl}/{tenantid}/v2.0`,
            jwks_uri: `${baseUrl}/keys`,
          }),
        );
        return;
      }
      if (req.url === "/keys") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ keys: [jwk] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected server port");
    baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const verifier = new EntraJwtVerifier({
        authority: `${baseUrl}/common/v2.0`,
        audience: "client-app-id",
      });

      const tid = "9188040d-6c67-4c5b-b112-36a304b66dad";
      const validJwt = await new SignJWT({
        oid: "msa-oid-123",
        tid,
        preferred_username: "driver@outlook.com",
        name: "MSA Driver",
      })
        .setProtectedHeader({ alg: "RS256", kid: "common-key-1" })
        .setIssuer(`${baseUrl}/${tid}/v2.0`)
        .setAudience("client-app-id")
        .setSubject("sub-msa-123")
        .setExpirationTime("5m")
        .sign(privateKey);

      const user = await verifier.verifyBearerToken(validJwt);
      expect(user).toEqual({
        id: "msa-oid-123",
        email: "driver@outlook.com",
        name: "MSA Driver",
        provider: "entra",
      });

      const mismatchedJwt = await new SignJWT({
        oid: "msa-oid-123",
        tid,
      })
        .setProtectedHeader({ alg: "RS256", kid: "common-key-1" })
        .setIssuer(`${baseUrl}/other-tenant/v2.0`)
        .setAudience("client-app-id")
        .setSubject("sub-msa-123")
        .setExpirationTime("5m")
        .sign(privateKey);

      await expect(verifier.verifyBearerToken(mismatchedJwt)).rejects.toThrow(
        "Token issuer does not match tenant claim.",
      );

      const missingTidJwt = await new SignJWT({
        oid: "msa-oid-123",
      })
        .setProtectedHeader({ alg: "RS256", kid: "common-key-1" })
        .setIssuer(`${baseUrl}/${tid}/v2.0`)
        .setAudience("client-app-id")
        .setSubject("sub-msa-123")
        .setExpirationTime("5m")
        .sign(privateKey);

      await expect(verifier.verifyBearerToken(missingTidJwt)).rejects.toThrow(
        "Token issuer does not match tenant claim.",
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
