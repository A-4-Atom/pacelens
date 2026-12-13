import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { z } from "zod";
import {
  type AuthUser,
  CURRENT_SESSION_SCHEMA,
  ClaimSessionRequestSchema,
  ClaimSessionResponseSchema,
  CreateSessionRequestSchema,
  CreateSessionResponseSchema,
  DEFAULT_SESSION_TTL_SECONDS,
  DeleteSessionRequestSchema,
  DevLoginRequestSchema,
  DevLoginResponseSchema,
  MeResponseSchema,
  MySessionsResponseSchema,
  SessionDataUrlResponseSchema,
  SessionStatusResponseSchema,
  type SessionSummary,
  toPublicSessionSummary,
} from "@pacelens/core";
import { AuthError, type AuthVerifier, NoopAuthVerifier } from "./auth/verifier.js";
import type { ApiConfig } from "./config.js";
import type { BlobStore, ProcessorNotifier, SessionStore } from "./store/types.js";
import { setSessionSpanAttribute } from "./telemetry.js";

const UuidParamSchema = z.object({
  id: z.uuid(),
});

export interface AppDeps {
  config: ApiConfig;
  sessions: SessionStore;
  blobs: BlobStore;
  processorNotifier: ProcessorNotifier;
  authVerifier?: AuthVerifier;
  logger?: boolean;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function tokensMatch(token: string, expectedHashHex: string): boolean {
  const actualBuf = Buffer.from(sha256Hex(token), "hex");
  const expectedBuf = Buffer.from(expectedHashHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

function extractBearerToken(request: FastifyRequest): string | null {
  const raw = request.headers.authorization;
  if (typeof raw !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match?.[1]?.trim() || null;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, sessions, blobs, processorNotifier } = deps;
  const authVerifier: AuthVerifier = deps.authVerifier ?? new NoopAuthVerifier();

  const app = Fastify({
    trustProxy: true,
    logger: deps.logger ?? true,
    bodyLimit: 16 * 1024,
  });

  await app.register(helmet, {
    crossOriginResourcePolicy: { policy: "cross-origin" },
  });

  const allowedOrigins = new Set(config.corsOrigins);
  await app.register(cors, {
    origin(origin, cb) {
      if (!origin || allowedOrigins.has(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error("Origin not allowed by CORS"), false);
    },
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "x-delete-token", "Authorization"],
  });

  await app.register(rateLimit, {
    global: false,
  });

  async function authenticateOptional(request: FastifyRequest): Promise<AuthUser | null> {
    const token = extractBearerToken(request);
    if (!token) return null;
    return authVerifier.verifyBearerToken(token);
  }

  app.get("/health", () => ({
    ok: true,
    storageMode: config.storageMode,
    authMode: config.authMode,
  }));

  if (config.authMode === "local" && authVerifier.signLocalToken) {
    const signLocalToken = authVerifier.signLocalToken.bind(authVerifier);
    app.post(
      "/api/auth/dev-login",
      {
        config: {
          rateLimit: {
            max: config.rateLimitCreateMax,
            timeWindow: "1 minute",
          },
        },
      },
      async (request, reply) => {
        const parsed = DevLoginRequestSchema.safeParse(request.body);
        if (!parsed.success) {
          return reply.code(400).send({
            error: "Invalid login payload",
            details: parsed.error.issues[0]?.message,
          });
        }
        const res = await signLocalToken(parsed.data.email, parsed.data.name);
        return reply.code(200).send(DevLoginResponseSchema.parse(res));
      },
    );
  }

  app.get("/api/me", async (request, reply) => {
    let user: AuthUser | null;
    try {
      user = await authenticateOptional(request);
    } catch (err) {
      return reply
        .code(401)
        .send({ error: err instanceof AuthError ? err.message : "Unauthorized" });
    }
    if (!user) {
      return reply.code(401).send({ error: "Authentication required" });
    }
    return reply.code(200).send(MeResponseSchema.parse({ user }));
  });

  app.get("/api/me/sessions", async (request, reply) => {
    let user: AuthUser | null;
    try {
      user = await authenticateOptional(request);
    } catch (err) {
      return reply
        .code(401)
        .send({ error: err instanceof AuthError ? err.message : "Unauthorized" });
    }
    if (!user) {
      return reply.code(401).send({ error: "Authentication required" });
    }

    const owned = await sessions.listByOwner(user.id);
    const publicSessions = owned.map((doc) => toPublicSessionSummary(doc, user.id));
    return reply.code(200).send(MySessionsResponseSchema.parse({ sessions: publicSessions }));
  });

  app.post(
    "/api/sessions",
    {
      config: {
        rateLimit: {
          max: config.rateLimitCreateMax,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, reply) => {
      let user: AuthUser | null;
      try {
        user = await authenticateOptional(request);
      } catch (err) {
        return reply
          .code(401)
          .send({ error: err instanceof AuthError ? err.message : "Unauthorized" });
      }

      const parsedBody = CreateSessionRequestSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "Invalid request body",
          details: parsedBody.error.issues[0]?.message,
        });
      }

      const sessionId = randomUUID();
      setSessionSpanAttribute(sessionId);
      const deleteToken = randomBytes(32).toString("base64url");
      const deleteTokenHash = sha256Hex(deleteToken);

      const doc: SessionSummary = {
        id: sessionId,
        schemaVersion: CURRENT_SESSION_SCHEMA,
        status: "uploading",
        createdAt: new Date().toISOString(),
        ttl: DEFAULT_SESSION_TTL_SECONDS,
        ownerId: user?.id ?? null,
        deleteTokenHash,
        meta: null,
        stats: null,
        laps: null,
        insights: null,
        dataBlob: null,
      };

      await sessions.create(doc);
      const uploadUrls = await blobs.createUploadUrls(sessionId, parsedBody.data.hasLdx);

      const response = CreateSessionResponseSchema.parse({
        sessionId,
        uploadUrls,
        deleteToken,
      });

      request.log.info(
        { sessionId, hasLdx: parsedBody.data.hasLdx, hasOwner: Boolean(user) },
        "Created share session",
      );
      return reply.code(201).send(response);
    },
  );

  app.post("/api/sessions/:id/claim", async (request, reply) => {
    let user: AuthUser | null;
    try {
      user = await authenticateOptional(request);
    } catch (err) {
      return reply
        .code(401)
        .send({ error: err instanceof AuthError ? err.message : "Unauthorized" });
    }
    if (!user) {
      return reply.code(401).send({ error: "Authentication required" });
    }

    const params = UuidParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid session ID" });
    }
    setSessionSpanAttribute(params.data.id);

    const parsedBody = ClaimSessionRequestSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: "Missing deleteToken" });
    }

    const doc = await sessions.get(params.data.id);
    if (!doc) {
      return reply.code(404).send({ error: "Session not found" });
    }

    if (!tokensMatch(parsedBody.data.deleteToken, doc.deleteTokenHash)) {
      return reply.code(403).send({ error: "Invalid delete token" });
    }

    if (doc.ownerId !== null && doc.ownerId !== user.id) {
      return reply.code(409).send({ error: "Session is already owned by another account" });
    }

    if (doc.ownerId === user.id) {
      return reply
        .code(200)
        .send(ClaimSessionResponseSchema.parse({ session: toPublicSessionSummary(doc, user.id) }));
    }

    const updated: SessionSummary = { ...doc, ownerId: user.id };
    const replaced = await sessions.replace(updated);
    if (!replaced) {
      return reply.code(404).send({ error: "Session not found" });
    }

    request.log.info({ sessionId: doc.id, ownerId: user.id }, "Claimed anonymous session");
    return reply
      .code(200)
      .send(
        ClaimSessionResponseSchema.parse({ session: toPublicSessionSummary(updated, user.id) }),
      );
  });

  app.get(
    "/api/sessions/:id/status",
    {
      config: {
        rateLimit: {
          max: config.rateLimitStatusMax,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, reply) => {
      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid session ID" });
      }
      setSessionSpanAttribute(params.data.id);

      const doc = await sessions.get(params.data.id);
      if (!doc) {
        return reply.code(404).send({ error: "Session not found" });
      }

      const payload = SessionStatusResponseSchema.parse({
        status: doc.status,
        ...(doc.error !== undefined ? { error: doc.error } : {}),
      });
      return reply.code(200).send(payload);
    },
  );

  app.get("/api/sessions/:id", async (request, reply) => {
    let user: AuthUser | null = null;
    try {
      user = await authenticateOptional(request);
    } catch {
      // Treat expired/stale bearer tokens on public summary GET as anonymous viewer
      user = null;
    }

    const params = UuidParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid session ID" });
    }
    setSessionSpanAttribute(params.data.id);

    const doc = await sessions.get(params.data.id);
    if (!doc) {
      return reply.code(404).send({ error: "Session not found" });
    }

    return reply.code(200).send(toPublicSessionSummary(doc, user?.id ?? null));
  });

  app.get("/api/sessions/:id/data", async (request, reply) => {
    const params = UuidParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid session ID" });
    }
    setSessionSpanAttribute(params.data.id);

    const doc = await sessions.get(params.data.id);
    if (!doc) {
      return reply.code(404).send({ error: "Session not found" });
    }

    if (doc.status !== "ready" || !doc.dataBlob) {
      return reply.code(409).send({
        error: "Session data is not ready",
        status: doc.status,
      });
    }

    const readUrl = await blobs.createReadUrl(doc.dataBlob);
    return reply.code(200).send(SessionDataUrlResponseSchema.parse(readUrl));
  });

  app.post("/api/sessions/:id/process", async (request, reply) => {
    const params = UuidParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid session ID" });
    }
    setSessionSpanAttribute(params.data.id);

    const doc = await sessions.get(params.data.id);
    if (!doc) {
      return reply.code(404).send({ error: "Session not found" });
    }

    if (config.storageMode === "local" && doc.status === "uploading") {
      try {
        await processorNotifier.notifyUploaded(params.data.id);
      } catch (err) {
        request.log.error({ err, sessionId: params.data.id }, "Local processor trigger failed");
        return reply.code(502).send({ error: "Failed to trigger local telemetry processor" });
      }
    }

    return reply.code(202).send({ accepted: true });
  });

  app.delete("/api/sessions/:id", async (request, reply) => {
    const params = UuidParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid session ID" });
    }
    setSessionSpanAttribute(params.data.id);

    let user: AuthUser | null = null;
    const hasAuthHeader = typeof request.headers.authorization === "string";
    if (hasAuthHeader) {
      try {
        user = await authenticateOptional(request);
      } catch (err) {
        return reply
          .code(401)
          .send({ error: err instanceof AuthError ? err.message : "Unauthorized" });
      }
    }

    const headerToken = request.headers["x-delete-token"];
    let deleteToken: string | undefined =
      typeof headerToken === "string" && headerToken.trim().length > 0
        ? headerToken.trim()
        : undefined;

    if (!deleteToken && request.body !== undefined && request.body !== null) {
      const bodyParsed = DeleteSessionRequestSchema.safeParse(request.body);
      if (bodyParsed.success) {
        deleteToken = bodyParsed.data.deleteToken;
      }
    }

    if (!user && !deleteToken) {
      return reply.code(401).send({ error: "Missing delete token or authorization" });
    }

    const doc = await sessions.get(params.data.id);
    if (!doc) {
      return reply.code(404).send({ error: "Session not found" });
    }

    const ownerAuthorized = Boolean(user && doc.ownerId !== null && doc.ownerId === user.id);
    const tokenAuthorized = Boolean(deleteToken && tokensMatch(deleteToken, doc.deleteTokenHash));

    if (!ownerAuthorized && !tokenAuthorized) {
      return reply.code(403).send({ error: "Not authorized to delete this session" });
    }

    await blobs.deleteSessionBlobs(params.data.id);
    await sessions.delete(params.data.id);

    request.log.info(
      { sessionId: params.data.id, deletedByOwner: ownerAuthorized },
      "Deleted shared session",
    );
    return reply.code(204).send();
  });

  return app;
}
