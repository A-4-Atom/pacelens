import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import {
  CURRENT_SESSION_SCHEMA,
  CreateSessionRequestSchema,
  CreateSessionResponseSchema,
  DEFAULT_SESSION_TTL_SECONDS,
  DeleteSessionRequestSchema,
  SessionDataUrlResponseSchema,
  SessionStatusResponseSchema,
  type SessionSummary,
  toPublicSessionSummary,
} from "@pacelens/core";
import type { ApiConfig } from "./config.js";
import type { BlobStore, ProcessorNotifier, SessionStore } from "./store/types.js";

const UuidParamSchema = z.object({
  id: z.uuid(),
});

export interface AppDeps {
  config: ApiConfig;
  sessions: SessionStore;
  blobs: BlobStore;
  processorNotifier: ProcessorNotifier;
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

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, sessions, blobs, processorNotifier } = deps;

  const app = Fastify({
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
    allowedHeaders: ["Content-Type", "x-delete-token"],
  });

  await app.register(rateLimit, {
    global: false,
  });

  app.get("/health", () => ({
    ok: true,
    storageMode: config.storageMode,
  }));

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
      const parsedBody = CreateSessionRequestSchema.safeParse(request.body);
      if (!parsedBody.success) {
        return reply.code(400).send({
          error: "Invalid request body",
          details: parsedBody.error.issues[0]?.message,
        });
      }

      const sessionId = randomUUID();
      const deleteToken = randomBytes(32).toString("base64url");
      const deleteTokenHash = sha256Hex(deleteToken);

      const doc: SessionSummary = {
        id: sessionId,
        schemaVersion: CURRENT_SESSION_SCHEMA,
        status: "uploading",
        createdAt: new Date().toISOString(),
        ttl: DEFAULT_SESSION_TTL_SECONDS,
        ownerId: null,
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

      request.log.info({ sessionId, hasLdx: parsedBody.data.hasLdx }, "Created share session");
      return reply.code(201).send(response);
    },
  );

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
    const params = UuidParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid session ID" });
    }

    const doc = await sessions.get(params.data.id);
    if (!doc) {
      return reply.code(404).send({ error: "Session not found" });
    }

    return reply.code(200).send(toPublicSessionSummary(doc));
  });

  app.get("/api/sessions/:id/data", async (request, reply) => {
    const params = UuidParamSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid session ID" });
    }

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

    if (!deleteToken) {
      return reply.code(401).send({ error: "Missing delete token" });
    }

    const doc = await sessions.get(params.data.id);
    if (!doc) {
      return reply.code(404).send({ error: "Session not found" });
    }

    if (!tokensMatch(deleteToken, doc.deleteTokenHash)) {
      return reply.code(403).send({ error: "Invalid delete token" });
    }

    await blobs.deleteSessionBlobs(params.data.id);
    await sessions.delete(params.data.id);

    request.log.info({ sessionId: params.data.id }, "Deleted shared session");
    return reply.code(204).send();
  });

  return app;
}
