import { z } from "zod";
import {
  BrakingZoneSchema,
  CURRENT_SESSION_SCHEMA,
  InsightSchema,
  LapSummarySchema,
  type LapTrace,
  type Session,
  SessionMetaSchema,
  SessionStatsSchema,
} from "../schema/index.js";

export const PROCESSED_BLOB_MAGIC = "PLSB" as const;
export const PROCESSED_BLOB_VERSION = 1 as const;

const HEADER_BYTES = 16;
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_FLOATS = 10_000_000;
const LAP_TRACE_CHANNEL_COUNT = 8;

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

export type ProcessedSessionErrorCode =
  | "INVALID_HEADER"
  | "UNSUPPORTED_VERSION"
  | "INVALID_MANIFEST"
  | "OUT_OF_BOUNDS"
  | "INVALID_SESSION";

export class ProcessedSessionError extends Error {
  readonly code: ProcessedSessionErrorCode;

  constructor(code: ProcessedSessionErrorCode, message: string) {
    super(message);
    this.name = "ProcessedSessionError";
    this.code = code;
  }
}

const ProcessedLapManifestSchema = z.object({
  lapNumber: z.number().int().positive(),
  timeMs: z.number().positive(),
  approx: z.boolean(),
  sampleCount: z.number().int().nonnegative(),
  brakingZones: z.array(BrakingZoneSchema),
});

export const ProcessedSessionManifestSchema = z.object({
  schemaVersion: z.literal(CURRENT_SESSION_SCHEMA),
  meta: SessionMetaSchema,
  stats: SessionStatsSchema,
  laps: z.array(LapSummarySchema).min(1),
  insights: z.array(InsightSchema),
  track: z.object({
    lengthM: z.number().nonnegative(),
    direction: z.enum(["clockwise", "counter-clockwise"]),
    pointCount: z.number().int().nonnegative(),
  }),
  lapTraces: z.array(ProcessedLapManifestSchema).min(1),
});

export type ProcessedSessionManifest = z.infer<typeof ProcessedSessionManifestSchema>;

function toUint8Array(input: ArrayBuffer | Uint8Array): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

function alignTo4(offset: number): number {
  return (offset + 3) & ~3;
}

function writeFloat32Array(dv: DataView, byteOffset: number, values: Float32Array): number {
  let cursor = byteOffset;
  for (let i = 0; i < values.length; i++) {
    dv.setFloat32(cursor, values[i] ?? 0, true);
    cursor += 4;
  }
  return cursor;
}

function readFloat32Array(
  dv: DataView,
  byteOffset: number,
  length: number,
): { values: Float32Array; nextOffset: number } {
  const values = new Float32Array(length);
  let cursor = byteOffset;
  for (let i = 0; i < length; i++) {
    values[i] = dv.getFloat32(cursor, true);
    cursor += 4;
  }
  return { values, nextOffset: cursor };
}

function getLapChannelArrays(trace: LapTrace): readonly Float32Array[] {
  return [
    trace.timeS,
    trace.speedKmh,
    trace.throttlePct,
    trace.brakePct,
    trace.steerDeg,
    trace.gear,
    trace.latG,
    trace.lonG,
  ];
}

/**
 * Serializes a validated `Session` into a compact, 4-byte-aligned binary buffer
 * (`PLSB` v1 header + UTF-8 JSON manifest + little-endian IEEE 754 `float32` payload)
 * ready to be gzipped and uploaded to `processed/<sessionId>/session.bin`.
 */
export function encodeProcessedSession(session: Session): Uint8Array {
  const pointCount = session.track.x.length;
  if (session.track.y.length !== pointCount) {
    throw new ProcessedSessionError(
      "INVALID_SESSION",
      `Track x/y length mismatch (${pointCount} vs ${session.track.y.length})`,
    );
  }

  let totalFloats = 2 * pointCount;
  const lapManifests: ProcessedSessionManifest["lapTraces"] = [];

  for (const trace of session.lapTraces) {
    const sampleCount = trace.timeS.length;
    for (const arr of getLapChannelArrays(trace)) {
      if (arr.length !== sampleCount) {
        throw new ProcessedSessionError(
          "INVALID_SESSION",
          `Lap ${trace.lapNumber} channel length mismatch (${arr.length} vs ${sampleCount})`,
        );
      }
    }
    totalFloats += LAP_TRACE_CHANNEL_COUNT * sampleCount;
    lapManifests.push({
      lapNumber: trace.lapNumber,
      timeMs: trace.timeMs,
      approx: trace.approx,
      sampleCount,
      brakingZones: trace.brakingZones,
    });
  }

  if (totalFloats > MAX_TOTAL_FLOATS) {
    throw new ProcessedSessionError(
      "OUT_OF_BOUNDS",
      `Total float count (${totalFloats}) exceeds limit (${MAX_TOTAL_FLOATS})`,
    );
  }

  const manifestCandidate: ProcessedSessionManifest = {
    schemaVersion: session.schemaVersion,
    meta: session.meta,
    stats: session.stats,
    laps: session.laps,
    insights: session.insights,
    track: {
      lengthM: session.track.lengthM,
      direction: session.track.direction,
      pointCount,
    },
    lapTraces: lapManifests,
  };

  const parsedManifest = ProcessedSessionManifestSchema.safeParse(manifestCandidate);
  if (!parsedManifest.success) {
    throw new ProcessedSessionError(
      "INVALID_SESSION",
      `Session manifest validation failed: ${parsedManifest.error.issues[0]?.message ?? "unknown error"}`,
    );
  }

  const manifestBytes = utf8Encoder.encode(JSON.stringify(parsedManifest.data));
  if (manifestBytes.byteLength > MAX_MANIFEST_BYTES) {
    throw new ProcessedSessionError(
      "OUT_OF_BOUNDS",
      `Manifest size (${manifestBytes.byteLength}) exceeds limit (${MAX_MANIFEST_BYTES})`,
    );
  }

  const payloadOffset = alignTo4(HEADER_BYTES + manifestBytes.byteLength);
  const payloadByteLength = totalFloats * 4;
  const out = new Uint8Array(payloadOffset + payloadByteLength);
  const dv = new DataView(out.buffer);

  // 16-byte PLSB header
  out[0] = PROCESSED_BLOB_MAGIC.charCodeAt(0);
  out[1] = PROCESSED_BLOB_MAGIC.charCodeAt(1);
  out[2] = PROCESSED_BLOB_MAGIC.charCodeAt(2);
  out[3] = PROCESSED_BLOB_MAGIC.charCodeAt(3);
  dv.setUint16(4, PROCESSED_BLOB_VERSION, true);
  dv.setUint16(6, 0, true);
  dv.setUint32(8, manifestBytes.byteLength, true);
  dv.setUint32(12, payloadByteLength, true);

  // UTF-8 manifest
  out.set(manifestBytes, HEADER_BYTES);

  // Little-endian float32 payload
  let cursor = payloadOffset;
  cursor = writeFloat32Array(dv, cursor, session.track.x);
  cursor = writeFloat32Array(dv, cursor, session.track.y);
  for (const trace of session.lapTraces) {
    for (const arr of getLapChannelArrays(trace)) {
      cursor = writeFloat32Array(dv, cursor, arr);
    }
  }

  return out;
}

/**
 * Decodes an uncompressed `PLSB` processed session buffer back into a full `Session`
 * with validated metadata and typed-array traces.
 */
export function decodeProcessedSession(input: ArrayBuffer | Uint8Array): Session {
  const bytes = toUint8Array(input);
  if (bytes.byteLength < HEADER_BYTES) {
    throw new ProcessedSessionError(
      "INVALID_HEADER",
      `Buffer too small (${bytes.byteLength} bytes; expected at least ${HEADER_BYTES})`,
    );
  }

  const magic = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0, bytes[2] ?? 0, bytes[3] ?? 0);
  if (magic !== PROCESSED_BLOB_MAGIC) {
    throw new ProcessedSessionError(
      "INVALID_HEADER",
      `Invalid magic bytes: expected ${PROCESSED_BLOB_MAGIC}`,
    );
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = dv.getUint16(4, true);
  if (version !== PROCESSED_BLOB_VERSION) {
    throw new ProcessedSessionError(
      "UNSUPPORTED_VERSION",
      `Unsupported processed blob version: ${version}`,
    );
  }

  const manifestByteLength = dv.getUint32(8, true);
  const payloadByteLength = dv.getUint32(12, true);

  if (manifestByteLength === 0 || manifestByteLength > MAX_MANIFEST_BYTES) {
    throw new ProcessedSessionError(
      "OUT_OF_BOUNDS",
      `Invalid manifest length (${manifestByteLength})`,
    );
  }

  const manifestEnd = HEADER_BYTES + manifestByteLength;
  const payloadOffset = alignTo4(manifestEnd);
  if (payloadOffset > bytes.byteLength) {
    throw new ProcessedSessionError(
      "OUT_OF_BOUNDS",
      `Manifest extends beyond buffer (${payloadOffset} > ${bytes.byteLength})`,
    );
  }

  if (payloadOffset + payloadByteLength !== bytes.byteLength) {
    throw new ProcessedSessionError(
      "OUT_OF_BOUNDS",
      `Payload bounds mismatch (expected ${payloadOffset + payloadByteLength} bytes, got ${bytes.byteLength})`,
    );
  }

  let rawManifest: unknown;
  try {
    const manifestJson = utf8Decoder.decode(bytes.subarray(HEADER_BYTES, manifestEnd));
    rawManifest = JSON.parse(manifestJson);
  } catch (err) {
    throw new ProcessedSessionError(
      "INVALID_MANIFEST",
      `Failed to parse manifest JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const parsedManifest = ProcessedSessionManifestSchema.safeParse(rawManifest);
  if (!parsedManifest.success) {
    throw new ProcessedSessionError(
      "INVALID_MANIFEST",
      `Invalid processed session manifest: ${parsedManifest.error.issues[0]?.message ?? "unknown error"}`,
    );
  }

  const manifest = parsedManifest.data;
  let expectedFloats = 2 * manifest.track.pointCount;
  for (const lap of manifest.lapTraces) {
    expectedFloats += LAP_TRACE_CHANNEL_COUNT * lap.sampleCount;
    if (expectedFloats > MAX_TOTAL_FLOATS) {
      throw new ProcessedSessionError(
        "OUT_OF_BOUNDS",
        `Total float count exceeds limit (${MAX_TOTAL_FLOATS})`,
      );
    }
  }

  const expectedPayloadBytes = expectedFloats * 4;
  if (expectedPayloadBytes !== payloadByteLength) {
    throw new ProcessedSessionError(
      "OUT_OF_BOUNDS",
      `Payload byte length mismatch (manifest expects ${expectedPayloadBytes}, header says ${payloadByteLength})`,
    );
  }

  let cursor = payloadOffset;
  const trackX = readFloat32Array(dv, cursor, manifest.track.pointCount);
  cursor = trackX.nextOffset;
  const trackY = readFloat32Array(dv, cursor, manifest.track.pointCount);
  cursor = trackY.nextOffset;

  const lapTraces: LapTrace[] = [];
  for (const lap of manifest.lapTraces) {
    const n = lap.sampleCount;
    const timeS = readFloat32Array(dv, cursor, n);
    cursor = timeS.nextOffset;
    const speedKmh = readFloat32Array(dv, cursor, n);
    cursor = speedKmh.nextOffset;
    const throttlePct = readFloat32Array(dv, cursor, n);
    cursor = throttlePct.nextOffset;
    const brakePct = readFloat32Array(dv, cursor, n);
    cursor = brakePct.nextOffset;
    const steerDeg = readFloat32Array(dv, cursor, n);
    cursor = steerDeg.nextOffset;
    const gear = readFloat32Array(dv, cursor, n);
    cursor = gear.nextOffset;
    const latG = readFloat32Array(dv, cursor, n);
    cursor = latG.nextOffset;
    const lonG = readFloat32Array(dv, cursor, n);
    cursor = lonG.nextOffset;

    lapTraces.push({
      lapNumber: lap.lapNumber,
      timeMs: lap.timeMs,
      approx: lap.approx,
      timeS: timeS.values,
      speedKmh: speedKmh.values,
      throttlePct: throttlePct.values,
      brakePct: brakePct.values,
      steerDeg: steerDeg.values,
      gear: gear.values,
      latG: latG.values,
      lonG: lonG.values,
      brakingZones: lap.brakingZones,
    });
  }

  return {
    schemaVersion: manifest.schemaVersion,
    meta: manifest.meta,
    stats: manifest.stats,
    laps: manifest.laps,
    lapTraces,
    track: {
      lengthM: manifest.track.lengthM,
      direction: manifest.track.direction,
      x: trackX.values,
      y: trackY.values,
    },
    insights: manifest.insights,
  };
}
