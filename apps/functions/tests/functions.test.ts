import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  CURRENT_SESSION_SCHEMA,
  DEFAULT_SESSION_TTL_SECONDS,
  decodeProcessedSession,
  type SessionSummary,
} from "@pacelens/core";
import { InMemoryProcessorDeps } from "../src/memoryDeps.js";
import { SizeLimitError, gunzipWithLimit } from "../src/gunzipLimit.js";
import {
  cleanupStuckUploads,
  extractSessionIdFromBlobSubject,
  processSession,
} from "../src/processSession.js";

const FIXTURES_DIR = resolve(import.meta.dirname, "../../../fixtures");
const MONZA_LDZ = resolve(FIXTURES_DIR, "monza-sample.ldz");
const MONZA_LDX = resolve(FIXTURES_DIR, "monza-sample.ldx");
const RBR_LDZ = resolve(FIXTURES_DIR, "red-bull-ring-sample.ldz");
const RBR_LDX = resolve(FIXTURES_DIR, "red-bull-ring-sample.ldx");

const SESSION_ID = "b7c12a34-5678-4abc-9def-0123456789ab";

function makeUploadingSession(id = SESSION_ID, createdAt = "2026-12-12T10:00:00Z"): SessionSummary {
  return {
    id,
    schemaVersion: CURRENT_SESSION_SCHEMA,
    status: "uploading",
    createdAt,
    ttl: DEFAULT_SESSION_TTL_SECONDS,
    ownerId: null,
    deleteTokenHash: "a".repeat(64),
    meta: null,
    stats: null,
    laps: null,
    insights: null,
    dataBlob: null,
  };
}

describe("@pacelens/functions processor", () => {
  it("extracts UUID sessionId from Event Grid blob subjects", () => {
    expect(
      extractSessionIdFromBlobSubject(
        `/blobServices/default/containers/raw/blobs/${SESSION_ID}/telemetry.ld.gz`,
      ),
    ).toBe(SESSION_ID);
    expect(
      extractSessionIdFromBlobSubject(
        `/blobServices/default/containers/raw/blobs/${SESSION_ID}/telemetry.ldx.gz`,
      ),
    ).toBeNull();
    expect(extractSessionIdFromBlobSubject("/blobs/not-a-uuid/telemetry.ld.gz")).toBeNull();
  });

  it("processes Monza and Red Bull Ring fixtures end-to-end and is idempotent", async () => {
    const deps = new InMemoryProcessorDeps();
    await deps.upsertSession(makeUploadingSession());

    deps.rawBlobs.set(`${SESSION_ID}/telemetry.ld.gz`, {
      bytes: new Uint8Array(readFileSync(MONZA_LDZ)),
    });
    deps.rawBlobs.set(`${SESSION_ID}/telemetry.ldx.gz`, {
      bytes: new Uint8Array(gzipSync(readFileSync(MONZA_LDX))),
    });

    const res1 = await processSession(SESSION_ID, deps);
    expect(res1).toEqual({ status: "ready" });

    const doc = await deps.getSession(SESSION_ID);
    expect(doc?.status).toBe("ready");
    expect(doc?.meta?.venue).toBe("monza");
    expect(doc?.meta?.hasLdx).toBe(true);
    expect(doc?.stats?.bestLapTimeMs).toBe(123_157);
    expect(doc?.dataBlob).toBe(`processed/${SESSION_ID}/session.bin`);

    const processed = deps.processedBlobs.get(`${SESSION_ID}/session.bin`);
    expect(processed?.contentType).toBe("application/octet-stream");
    expect(processed?.contentEncoding).toBe("gzip");
    if (!processed) throw new Error("Expected processed blob");

    const decoded = decodeProcessedSession(gunzipSync(processed.bytes));
    expect(decoded.meta.venue).toBe("monza");
    expect(decoded.laps).toHaveLength(2);

    // Duplicate Event Grid delivery is a safe no-op
    const res2 = await processSession(SESSION_ID, deps);
    expect(res2).toEqual({ status: "ready" });

    // Also verify Red Bull Ring end-to-end
    const rbrId = "c8d23b45-6789-4def-8abc-1234567890cd";
    await deps.upsertSession(makeUploadingSession(rbrId));
    deps.rawBlobs.set(`${rbrId}/telemetry.ld.gz`, {
      bytes: new Uint8Array(readFileSync(RBR_LDZ)),
    });
    deps.rawBlobs.set(`${rbrId}/telemetry.ldx.gz`, {
      bytes: new Uint8Array(gzipSync(readFileSync(RBR_LDX))),
    });

    expect(await processSession(rbrId, deps)).toEqual({ status: "ready" });
    const rbrDoc = await deps.getSession(rbrId);
    expect(rbrDoc?.meta?.venue).toBe("red_bull_ring");
    expect(rbrDoc?.stats?.bestLapTimeMs).toBe(98_644);
  });

  it("falls back cleanly when .ldx is missing", async () => {
    const deps = new InMemoryProcessorDeps();
    await deps.upsertSession(makeUploadingSession());
    deps.rawBlobs.set(`${SESSION_ID}/telemetry.ld.gz`, {
      bytes: new Uint8Array(readFileSync(RBR_LDZ)),
    });

    const res = await processSession(SESSION_ID, deps);
    expect(res).toEqual({ status: "ready" });

    const doc = await deps.getSession(SESSION_ID);
    expect(doc?.meta?.hasLdx).toBe(false);
    expect(doc?.laps?.every((l) => l.approx)).toBe(true);
  });

  it("aborts decompression bombs and rejects oversized blobs", async () => {
    // 128 KB of zeros compresses to ~160 bytes: enforce 64 KB limit
    const bomb = gzipSync(Buffer.alloc(128 * 1024, 0));
    await expect(gunzipWithLimit(Readable.from(bomb), 64 * 1024)).rejects.toThrow(SizeLimitError);

    const deps = new InMemoryProcessorDeps();
    deps.maxLdxBytes = 64 * 1024;
    await deps.upsertSession(makeUploadingSession());
    deps.rawBlobs.set(`${SESSION_ID}/telemetry.ld.gz`, {
      bytes: new Uint8Array(readFileSync(MONZA_LDZ)),
    });
    deps.rawBlobs.set(`${SESSION_ID}/telemetry.ldx.gz`, {
      bytes: new Uint8Array(bomb),
    });

    const res = await processSession(SESSION_ID, deps);
    expect(res.status).toBe("failed");
    expect(res.error).toMatch(/exceeds/i);
    // Invalid raw blobs cleaned up
    expect(deps.rawBlobs.has(`${SESSION_ID}/telemetry.ld.gz`)).toBe(false);
    expect(deps.rawBlobs.has(`${SESSION_ID}/telemetry.ldx.gz`)).toBe(false);

    // Pre-download contentLength rejection
    const deps2 = new InMemoryProcessorDeps();
    deps2.maxLdBytes = 1024;
    await deps2.upsertSession(makeUploadingSession());
    deps2.rawBlobs.set(`${SESSION_ID}/telemetry.ld.gz`, {
      bytes: new Uint8Array(gzipSync(Buffer.from("small"))),
      reportedContentLength: 2048,
    });
    const res2 = await processSession(SESSION_ID, deps2);
    expect(res2.status).toBe("failed");
    expect(res2.error).toMatch(/compressed size/i);
  });

  it("marks corrupt .ld uploads as failed with sanitized error and removes raw blobs", async () => {
    const deps = new InMemoryProcessorDeps();
    await deps.upsertSession(makeUploadingSession());
    deps.rawBlobs.set(`${SESSION_ID}/telemetry.ld.gz`, {
      bytes: new Uint8Array(gzipSync(Buffer.from("not-a-valid-ld-file"))),
    });

    const res = await processSession(SESSION_ID, deps);
    expect(res.status).toBe("failed");
    expect(res.error).toMatch(/Invalid \.ld telemetry file/i);

    const doc = await deps.getSession(SESSION_ID);
    expect(doc?.status).toBe("failed");
    expect(deps.rawBlobs.size).toBe(0);
  });

  it("cleans up sessions stuck in uploading for more than 1 hour", async () => {
    const deps = new InMemoryProcessorDeps();
    const staleId = "11111111-1111-4111-8111-111111111111";
    const freshId = "22222222-2222-4222-8222-222222222222";

    await deps.upsertSession(makeUploadingSession(staleId, "2026-12-12T08:00:00Z"));
    await deps.upsertSession(makeUploadingSession(freshId, "2026-12-12T09:45:00Z"));
    deps.rawBlobs.set(`${staleId}/telemetry.ldx.gz`, { bytes: new Uint8Array([1, 2, 3]) });
    deps.rawBlobs.set(`${freshId}/telemetry.ldx.gz`, { bytes: new Uint8Array([1, 2, 3]) });

    const cleaned = await cleanupStuckUploads(deps, new Date("2026-12-12T10:00:00Z"));
    expect(cleaned).toBe(1);

    expect((await deps.getSession(staleId))?.status).toBe("failed");
    expect(deps.rawBlobs.has(`${staleId}/telemetry.ldx.gz`)).toBe(false);

    expect((await deps.getSession(freshId))?.status).toBe("uploading");
    expect(deps.rawBlobs.has(`${freshId}/telemetry.ldx.gz`)).toBe(true);
  });

  it("does not resurrect a session deleted mid-processing and cleans up processed blobs", async () => {
    const deps = new InMemoryProcessorDeps();
    await deps.upsertSession(makeUploadingSession());
    deps.rawBlobs.set(`${SESSION_ID}/telemetry.ld.gz`, {
      bytes: new Uint8Array(readFileSync(MONZA_LDZ)),
    });

    // Simulate user deleting the session right as the processed blob finishes uploading
    const origUpload = deps.uploadProcessedBlob.bind(deps);
    deps.uploadProcessedBlob = async (id, bytes) => {
      await origUpload(id, bytes);
      deps.sessions.delete(id);
    };

    const res = await processSession(SESSION_ID, deps);
    expect(res).toEqual({ status: "skipped" });
    expect(await deps.getSession(SESSION_ID)).toBeNull();
    expect(deps.processedBlobs.size).toBe(0);
    expect(deps.rawBlobs.size).toBe(0);
  });
});
