import { describe, expect, it } from "vitest";
import { LdParseError, parseLd } from "../src/index.js";

interface SyntheticChannelSpec {
  name: string;
  shortName?: string;
  unit?: string;
  freqHz: number;
  datatypeA: number;
  datasize: number;
  shift?: number;
  mul?: number;
  scale?: number;
  dec?: number;
  writeSample: (dv: DataView, byteOffset: number, index: number) => void;
  sampleCount: number;
}

function writeCString(bytes: Uint8Array, offset: number, maxLen: number, value: string): void {
  const encoded = new TextEncoder().encode(value);
  const len = Math.min(maxLen - 1, encoded.length);
  bytes.set(encoded.subarray(0, len), offset);
}

function buildSyntheticLd(specs: SyntheticChannelSpec[]): Uint8Array {
  const metaStart = 0x200;
  const channelSize = 124;
  const dataStart = metaStart + specs.length * channelSize;

  let totalDataBytes = 0;
  for (const spec of specs) {
    totalDataBytes += spec.sampleCount * spec.datasize;
  }

  const out = new Uint8Array(dataStart + totalDataBytes);
  const dv = new DataView(out.buffer);

  dv.setUint32(0x00, 0x40, true);
  dv.setUint32(0x08, specs.length > 0 ? metaStart : 0, true);
  dv.setUint32(0x0c, dataStart, true);

  writeCString(out, 0x5e, 16, "08/12/2026");
  writeCString(out, 0x7e, 16, "14:07:16");
  writeCString(out, 0x9e, 64, "Driver");
  writeCString(out, 0xde, 64, "NSX GT3 EVO");
  writeCString(out, 0x15e, 64, "monza");

  let currentDataOffset = dataStart;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    if (!spec) continue;
    const ptr = metaStart + i * channelSize;
    const prevPtr = i > 0 ? metaStart + (i - 1) * channelSize : 0;
    const nextPtr = i + 1 < specs.length ? metaStart + (i + 1) * channelSize : 0;

    dv.setUint32(ptr + 0x00, prevPtr, true);
    dv.setUint32(ptr + 0x04, nextPtr, true);
    dv.setUint32(ptr + 0x08, currentDataOffset, true);
    dv.setUint32(ptr + 0x0c, spec.sampleCount, true);
    dv.setUint16(ptr + 0x12, spec.datatypeA, true);
    dv.setUint16(ptr + 0x14, spec.datasize, true);
    dv.setUint16(ptr + 0x16, spec.freqHz, true);
    dv.setInt16(ptr + 0x18, spec.shift ?? 0, true);
    dv.setInt16(ptr + 0x1a, spec.mul ?? 1, true);
    dv.setInt16(ptr + 0x1c, spec.scale ?? 1, true);
    dv.setInt16(ptr + 0x1e, spec.dec ?? 0, true);
    writeCString(out, ptr + 0x20, 32, spec.name);
    writeCString(out, ptr + 0x40, 8, spec.shortName ?? "");
    writeCString(out, ptr + 0x48, 12, spec.unit ?? "");

    for (let s = 0; s < spec.sampleCount; s++) {
      spec.writeSample(dv, currentDataOffset + s * spec.datasize, s);
    }
    currentDataOffset += spec.sampleCount * spec.datasize;
  }

  return out;
}

describe("parseLd synthetic & fuzz", () => {
  it("decodes float32, float16, int16, int32 with scaling", () => {
    const f16Values = [0x3c00, 0x4000, 0xc000]; // 1, 2, -2
    const bytes = buildSyntheticLd([
      {
        name: "SPEED",
        unit: "m/s",
        freqHz: 60,
        datatypeA: 7,
        datasize: 4,
        sampleCount: 3,
        writeSample: (dv, off, i) => dv.setFloat32(off, [10, 25.5, 74.93][i] ?? 0, true),
      },
      {
        name: "HALF",
        unit: "g",
        freqHz: 20,
        datatypeA: 7,
        datasize: 2,
        sampleCount: 3,
        writeSample: (dv, off, i) => dv.setUint16(off, f16Values[i] ?? 0, true),
      },
      {
        name: "SCALED_I16",
        unit: "deg",
        freqHz: 20,
        datatypeA: 3,
        datasize: 2,
        mul: 2,
        scale: 4,
        dec: 1,
        shift: 5,
        sampleCount: 2,
        writeSample: (dv, off, i) => dv.setInt16(off, [100, -200][i] ?? 0, true),
      },
      {
        name: "RAW_I32",
        unit: "no",
        freqHz: 20,
        datatypeA: 5,
        datasize: 4,
        sampleCount: 2,
        writeSample: (dv, off, i) => dv.setInt32(off, [123456, -789][i] ?? 0, true),
      },
    ]);

    const parsed = parseLd(bytes);
    expect(parsed.header.venue).toBe("monza");
    expect(parsed.header.vehicle).toBe("NSX GT3 EVO");
    expect(parsed.channels).toHaveLength(4);
    expect(parsed.channels[0]?.values[2]).toBeCloseTo(74.93, 2);
    expect(Array.from(parsed.channels[1]?.values ?? [])).toEqual([1, 2, -2]);
    // 100 * (2 / 4) * 10^-1 + 5 = 10; -200 * 0.05 + 5 = -5
    expect(Array.from(parsed.channels[2]?.values ?? [])).toEqual([10, -5]);
    expect(Array.from(parsed.channels[3]?.values ?? [])).toEqual([123456, -789]);
  });

  it("rejects cyclic channel linked lists, invalid headers, and oversized limits", () => {
    const valid = buildSyntheticLd([
      {
        name: "SPEED",
        freqHz: 60,
        datatypeA: 7,
        datasize: 4,
        sampleCount: 2,
        writeSample: (dv, off) => dv.setFloat32(off, 50, true),
      },
    ]);

    const cyclic = new Uint8Array(valid);
    new DataView(cyclic.buffer).setUint32(0x200 + 0x04, 0x200, true);
    expect(() => parseLd(cyclic)).toThrowError(LdParseError);

    const badMarker = new Uint8Array(valid);
    new DataView(badMarker.buffer).setUint32(0x00, 0x99, true);
    expect(() => parseLd(badMarker)).toThrowError(LdParseError);

    expect(() => parseLd(valid, { maxBytes: 100 })).toThrowError(LdParseError);
    expect(() => parseLd(valid, { maxSamplesPerChannel: 1 })).toThrowError(LdParseError);
  });

  it("never crashes uncaught on truncated or fuzzed buffers", () => {
    const valid = buildSyntheticLd([
      {
        name: "SPEED",
        freqHz: 60,
        datatypeA: 7,
        datasize: 4,
        sampleCount: 16,
        writeSample: (dv, off, i) => dv.setFloat32(off, i * 3.5, true),
      },
    ]);

    // Every prefix truncation must either throw LdParseError cleanly or succeed if unused tail
    for (let cut = 0; cut < valid.length; cut += 7) {
      const slice = valid.subarray(0, cut);
      try {
        parseLd(slice);
      } catch (err) {
        expect(err).toBeInstanceOf(LdParseError);
      }
    }

    // Deterministic pseudo-random mutations
    let seed = 42;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };

    for (let trial = 0; trial < 50; trial++) {
      const mutated = new Uint8Array(valid);
      for (let m = 0; m < 8; m++) {
        const idx = nextRand() % mutated.length;
        mutated[idx] = nextRand() & 0xff;
      }
      try {
        parseLd(mutated);
      } catch (err) {
        expect(err).toBeInstanceOf(LdParseError);
      }
    }
  });

  it("enforces total decoded-sample budget across channels to prevent memory amplification", () => {
    const bytes = buildSyntheticLd([
      {
        name: "CH1",
        freqHz: 20,
        datatypeA: 7,
        datasize: 4,
        sampleCount: 10,
        writeSample: (dv, off, i) => dv.setFloat32(off, i, true),
      },
      {
        name: "CH2",
        freqHz: 20,
        datatypeA: 7,
        datasize: 4,
        sampleCount: 10,
        writeSample: (dv, off, i) => dv.setFloat32(off, i, true),
      },
      {
        name: "CH3",
        freqHz: 20,
        datatypeA: 7,
        datasize: 4,
        sampleCount: 10,
        writeSample: (dv, off, i) => dv.setFloat32(off, i, true),
      },
    ]);

    // Point all 3 channels at the first channel's data range (aliasing/amplification)
    const dv = new DataView(bytes.buffer);
    const ch1DataPtr = dv.getUint32(0x200 + 0x08, true);
    dv.setUint32(0x200 + 124 + 0x08, ch1DataPtr, true);
    dv.setUint32(0x200 + 2 * 124 + 0x08, ch1DataPtr, true);

    expect(parseLd(bytes, { maxTotalSamples: 30 }).channels).toHaveLength(3);

    try {
      parseLd(bytes, { maxTotalSamples: 25 });
      expect.unreachable("Expected SIZE_LIMIT_EXCEEDED");
    } catch (err) {
      expect(err).toBeInstanceOf(LdParseError);
      expect((err as LdParseError).code).toBe("SIZE_LIMIT_EXCEEDED");
    }
  });
});
