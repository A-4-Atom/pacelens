import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  analyzeSession,
  decodeProcessedSession,
  encodeProcessedSession,
  PROCESSED_BLOB_MAGIC,
  PROCESSED_BLOB_VERSION,
  ProcessedSessionError,
  type Session,
} from "../src/index.js";

const FIXTURES_DIR = resolve(import.meta.dirname, "../../../fixtures");
const MONZA_LDZ = resolve(FIXTURES_DIR, "monza-sample.ldz");
const MONZA_LDX = resolve(FIXTURES_DIR, "monza-sample.ldx");
const RBR_LDZ = resolve(FIXTURES_DIR, "red-bull-ring-sample.ldz");
const RBR_LDX = resolve(FIXTURES_DIR, "red-bull-ring-sample.ldx");

function expectSessionsIdentical(actual: Session, expected: Session): void {
  expect(actual.schemaVersion).toBe(expected.schemaVersion);
  expect(actual.meta).toEqual(expected.meta);
  expect(actual.stats).toEqual(expected.stats);
  expect(actual.laps).toEqual(expected.laps);
  expect(actual.insights).toEqual(expected.insights);

  expect(actual.track.lengthM).toBe(expected.track.lengthM);
  expect(actual.track.direction).toBe(expected.track.direction);
  expect(actual.track.x).toEqual(expected.track.x);
  expect(actual.track.y).toEqual(expected.track.y);

  expect(actual.lapTraces).toHaveLength(expected.lapTraces.length);
  for (let i = 0; i < expected.lapTraces.length; i++) {
    const a = actual.lapTraces[i];
    const e = expected.lapTraces[i];
    expect(a).toBeDefined();
    expect(e).toBeDefined();
    if (!a || !e) continue;

    expect(a.lapNumber).toBe(e.lapNumber);
    expect(a.timeMs).toBe(e.timeMs);
    expect(a.approx).toBe(e.approx);
    expect(a.brakingZones).toEqual(e.brakingZones);
    expect(a.timeS).toEqual(e.timeS);
    expect(a.speedKmh).toEqual(e.speedKmh);
    expect(a.throttlePct).toEqual(e.throttlePct);
    expect(a.brakePct).toEqual(e.brakePct);
    expect(a.steerDeg).toEqual(e.steerDeg);
    expect(a.gear).toEqual(e.gear);
    expect(a.latG).toEqual(e.latG);
    expect(a.lonG).toEqual(e.lonG);
  }
}

describe("ProcessedSession binary codec", () => {
  it("round-trips Monza trimmed fixture identically and compresses compactly", () => {
    const session = analyzeSession(gunzipSync(readFileSync(MONZA_LDZ)), readFileSync(MONZA_LDX));

    const encoded = encodeProcessedSession(session);
    const headerMagic = String.fromCharCode(
      encoded[0] ?? 0,
      encoded[1] ?? 0,
      encoded[2] ?? 0,
      encoded[3] ?? 0,
    );
    expect(headerMagic).toBe(PROCESSED_BLOB_MAGIC);
    expect(new DataView(encoded.buffer).getUint16(4, true)).toBe(PROCESSED_BLOB_VERSION);

    const decoded = decodeProcessedSession(encoded);
    expectSessionsIdentical(decoded, session);

    const gzipped = gzipSync(encoded);
    expect(gzipped.byteLength).toBeLessThan(150_000);
  });

  it("round-trips Red Bull Ring trimmed fixture identically (including without .ldx fallback)", () => {
    const withLdx = analyzeSession(gunzipSync(readFileSync(RBR_LDZ)), readFileSync(RBR_LDX));
    expectSessionsIdentical(decodeProcessedSession(encodeProcessedSession(withLdx)), withLdx);

    const withoutLdx = analyzeSession(gunzipSync(readFileSync(RBR_LDZ)));
    expect(withoutLdx.meta.hasLdx).toBe(false);
    expectSessionsIdentical(decodeProcessedSession(encodeProcessedSession(withoutLdx)), withoutLdx);
  });

  it("decodes cleanly from ArrayBuffer and unaligned subarray Uint8Array", () => {
    const session = analyzeSession(gunzipSync(readFileSync(MONZA_LDZ)), readFileSync(MONZA_LDX));
    const encoded = encodeProcessedSession(session);

    const ab = new ArrayBuffer(encoded.byteLength);
    new Uint8Array(ab).set(encoded);
    const fromArrayBuffer = decodeProcessedSession(ab);
    expectSessionsIdentical(fromArrayBuffer, session);

    // Offset by 3 bytes inside a larger buffer so byteOffset is not 4-byte aligned
    const padded = new Uint8Array(encoded.byteLength + 7);
    padded.set(encoded, 3);
    const unalignedSlice = padded.subarray(3, 3 + encoded.byteLength);
    expectSessionsIdentical(decodeProcessedSession(unalignedSlice), session);
  });

  it("rejects malformed headers, unsupported versions, corrupt manifests, and truncated payloads", () => {
    const session = analyzeSession(gunzipSync(readFileSync(MONZA_LDZ)), readFileSync(MONZA_LDX));
    const valid = encodeProcessedSession(session);

    expect(() => decodeProcessedSession(new Uint8Array(4))).toThrow(ProcessedSessionError);

    const badMagic = valid.slice();
    badMagic[0] = 0x58; // "XLSB"
    expect(() => decodeProcessedSession(badMagic)).toThrow(/magic/i);

    const badVersion = valid.slice();
    new DataView(badVersion.buffer).setUint16(4, 99, true);
    expect(() => decodeProcessedSession(badVersion)).toThrow(/version/i);

    const truncated = valid.subarray(0, valid.byteLength - 4);
    expect(() => decodeProcessedSession(truncated)).toThrow(/bounds/i);

    const withTrailing = new Uint8Array(valid.byteLength + 4);
    withTrailing.set(valid, 0);
    expect(() => decodeProcessedSession(withTrailing)).toThrow(/bounds/i);

    const corruptManifest = valid.slice();
    corruptManifest[16] = 0x7b; // '{'
    corruptManifest[17] = 0x21; // '!' invalid JSON
    expect(() => decodeProcessedSession(corruptManifest)).toThrow(/manifest/i);
  });

  it("rejects inconsistent typed-array lengths on encode", () => {
    const session = analyzeSession(gunzipSync(readFileSync(MONZA_LDZ)), readFileSync(MONZA_LDX));
    const badTrack: Session = {
      ...session,
      track: {
        ...session.track,
        y: new Float32Array(session.track.x.length - 1),
      },
    };
    expect(() => encodeProcessedSession(badTrack)).toThrow(ProcessedSessionError);

    const firstTrace = session.lapTraces[0];
    if (!firstTrace) throw new Error("Expected first trace");
    const badTrace: Session = {
      ...session,
      lapTraces: [
        {
          ...firstTrace,
          speedKmh: new Float32Array(firstTrace.timeS.length - 1),
        },
        ...session.lapTraces.slice(1),
      ],
    };
    expect(() => encodeProcessedSession(badTrace)).toThrow(ProcessedSessionError);
  });
});
