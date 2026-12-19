import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  alignLapToReferenceGrid,
  analyzeSession,
  analyzeSessionDepth,
  buildCornerComparison,
  compareSessions,
  computeLapDrivingStyle,
  computeSessionConsistency,
} from "../src/index.js";

const FIXTURES_DIR = resolve(import.meta.dirname, "../../../fixtures");
const TRIMMED_LD_GZ = resolve(FIXTURES_DIR, "monza-sample.ldz");
const TRIMMED_LDX = resolve(FIXTURES_DIR, "monza-sample.ldx");
const RBR_TRIMMED_LD_GZ = resolve(FIXTURES_DIR, "red-bull-ring-sample.ldz");
const RBR_TRIMMED_LDX = resolve(FIXTURES_DIR, "red-bull-ring-sample.ldx");

const LARGE_DIR = resolve(import.meta.dirname, "../../../fixtures-large");
const MONZA_LD = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ld");
const MONZA_LDX = resolve(LARGE_DIR, "monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ldx");
const HAS_MONZA = existsSync(MONZA_LD) && existsSync(MONZA_LDX);

function buildSyntheticOvalLd(): { ld: Uint8Array; ldx: string } {
  const hz = 20;
  const lapSec = 30;
  const totalSec = 65;
  const n = totalSec * hz;
  const specs = [
    { name: "SPEED", unit: "m/s" },
    { name: "THROTTLE", unit: "%" },
    { name: "BRAKE", unit: "%" },
    { name: "ROTY", unit: "rad/s" },
    { name: "GEAR", unit: "no" },
    { name: "G_LAT", unit: "m/s2" },
    { name: "G_LON", unit: "m/s2" },
  ];

  const metaStart = 0x200;
  const chSize = 124;
  const dataStart = metaStart + specs.length * chSize;
  const out = new Uint8Array(dataStart + specs.length * n * 4);
  const dv = new DataView(out.buffer);
  const writeStr = (off: number, max: number, s: string) => {
    const enc = new TextEncoder().encode(s);
    out.set(enc.subarray(0, max - 1), off);
  };

  dv.setUint32(0x00, 0x40, true);
  dv.setUint32(0x08, metaStart, true);
  dv.setUint32(0x0c, dataStart, true);
  writeStr(0x5e, 16, "08/12/2026");
  writeStr(0x7e, 16, "12:00:00");
  writeStr(0xde, 64, "Test GT3");
  writeStr(0x15e, 64, "test_oval");

  let off = dataStart;
  for (let c = 0; c < specs.length; c++) {
    const spec = specs[c];
    if (!spec) continue;
    const ptr = metaStart + c * chSize;
    dv.setUint32(ptr + 0x00, c > 0 ? metaStart + (c - 1) * chSize : 0, true);
    dv.setUint32(ptr + 0x04, c + 1 < specs.length ? metaStart + (c + 1) * chSize : 0, true);
    dv.setUint32(ptr + 0x08, off, true);
    dv.setUint32(ptr + 0x0c, n, true);
    dv.setUint16(ptr + 0x12, 7, true);
    dv.setUint16(ptr + 0x14, 4, true);
    dv.setUint16(ptr + 0x16, hz, true);
    dv.setInt16(ptr + 0x1a, 1, true);
    dv.setInt16(ptr + 0x1c, 1, true);
    writeStr(ptr + 0x20, 32, spec.name);
    writeStr(ptr + 0x48, 12, spec.unit);

    for (let i = 0; i < n; i++) {
      const t = i / hz;
      const inBrake = (t >= 15 && t < 18) || (t >= 45 && t < 48);
      let val = 0;
      if (spec.name === "SPEED") val = inBrake ? 30 : 60;
      else if (spec.name === "THROTTLE") val = inBrake ? 0 : 100;
      else if (spec.name === "BRAKE") val = inBrake ? 90 : 0;
      else if (spec.name === "ROTY") val = -(2 * Math.PI) / lapSec;
      else if (spec.name === "GEAR") val = inBrake ? 2 : 5;
      else if (spec.name === "G_LAT") val = 1.2;
      else if (spec.name === "G_LON") val = inBrake ? -1.8 : 0.4;
      dv.setFloat32(off + i * 4, val, true);
    }
    off += n * 4;
  }

  const ldx = `<?xml version="1.0"?>
<LDXFile><Layers><Layer><MarkerBlock><MarkerGroup Name="Beacons">
<Marker Time="5000000"/>
<Marker Time="35000000"/>
<Marker Time="64000000"/>
</MarkerGroup></MarkerBlock></Layer><Details><String Id="Total Laps" Value="3"/></Details></Layers></LDXFile>`;

  return { ld: out, ldx };
}

describe("analyzeSession", () => {
  it("runs the full pipeline on synthetic 2-lap data", () => {
    const { ld, ldx } = buildSyntheticOvalLd();
    const session = analyzeSession(ld, ldx);

    expect(session.schemaVersion).toBe(1);
    expect(session.meta.venue).toBe("test_oval");
    expect(session.meta.vehicle).toBe("Test GT3");
    expect(session.laps).toHaveLength(2);
    expect(session.stats.bestLapTimeMs).toBe(29_000);
    expect(session.track.direction).toBe("clockwise");
    expect(session.track.x[0]).toBeCloseTo(session.track.x[session.track.x.length - 1] ?? 999, 3);
    expect(session.lapTraces[0]?.brakingZones.length).toBeGreaterThanOrEqual(1);
  });

  it("supports fallback lap detection when .ldx is omitted", () => {
    const { ld } = buildSyntheticOvalLd();
    const session = analyzeSession(ld);
    expect(session.meta.hasLdx).toBe(false);
    expect(session.laps.length).toBeGreaterThanOrEqual(1);
    expect(session.laps.every((l) => l.approx)).toBe(true);
  });

  it("falls back cleanly and marks hasLdx false when .ldx beacons exceed .ld duration", () => {
    const { ld } = buildSyntheticOvalLd();
    const mismatchedLdx = `<?xml version="1.0"?>
<LDXFile><Layers><Layer><MarkerBlock><MarkerGroup Name="Beacons">
<Marker Time="500000000"/>
<Marker Time="620000000"/>
</MarkerGroup></MarkerBlock></Layer></Layers></LDXFile>`;
    const session = analyzeSession(ld, mismatchedLdx);
    expect(session.meta.hasLdx).toBe(false);
    expect(session.laps.every((l) => l.approx)).toBe(true);
  });

  it("uses singular grammar when only one lap loses significant time", () => {
    const { ld, ldx } = buildSyntheticOvalLd();
    // Make lap 1 shorter (28 s) and lap 2 longer (31 s) so lap 2 is the sole losing lap
    const unevenLdx = ldx.replace('Time="35000000"', 'Time="33000000"');

    const session = analyzeSession(ld, unevenLdx);
    const timeLoss = session.insights.find((i) => i.id === "time-loss-segment");
    expect(timeLoss).toBeDefined();
    expect(timeLoss?.detail).toMatch(/^lap 2 loses up to /);
  });

  it("includes a flying-start leading lap when distance matches beacon laps within 3%", () => {
    const { ld } = buildSyntheticOvalLd();
    // Beacons at 30s and 60s: 0->30s (1,710m) matches 30->60s (1,710m) and starts at 60 m/s
    const flyingStartLdx = `<?xml version="1.0"?>
<LDXFile><Layers><Layer><MarkerBlock><MarkerGroup Name="Beacons">
<Marker Time="30000000"/>
<Marker Time="60000000"/>
</MarkerGroup></MarkerBlock></Layer></Layers></LDXFile>`;
    const session = analyzeSession(ld, flyingStartLdx);
    expect(session.laps.map((l) => l.lapNumber)).toEqual([1, 2]);
    expect(session.laps[0]?.startTimeS).toBe(0);
    expect(session.laps[0]?.timeMs).toBe(30_000);
    expect(session.laps[1]?.timeMs).toBe(30_000);
  });

  it("rejects a stationary pit-lane start even if leading distance is within 3%", () => {
    const { ld } = buildSyntheticOvalLd();
    const dv = new DataView(ld.buffer, ld.byteOffset, ld.byteLength);
    const speedDataPtr = dv.getUint32(0x200 + 0x08, true);
    // Set t = 0 speed sample to 0 m/s (stationary pit start)
    dv.setFloat32(speedDataPtr, 0, true);

    const pitStartLdx = `<?xml version="1.0"?>
<LDXFile><Layers><Layer><MarkerBlock><MarkerGroup Name="Beacons">
<Marker Time="30000000"/>
<Marker Time="60000000"/>
</MarkerGroup></MarkerBlock></Layer></Layers></LDXFile>`;
    const session = analyzeSession(ld, pitStartLdx);
    expect(session.laps.map((l) => l.lapNumber)).toEqual([2]);
    expect(session.laps[0]?.startTimeS).toBe(30);
  });

  it("analyzes committed trimmed Monza fixture within 500ms budget and rejects 6.4s leading stub", () => {
    const ldBytes = gunzipSync(readFileSync(TRIMMED_LD_GZ));
    const ldxBytes = readFileSync(TRIMMED_LDX);

    const t0 = performance.now();
    const session = analyzeSession(ldBytes, ldxBytes);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(500);
    expect(session.meta.venue).toBe("monza");
    expect(session.meta.vehicle).toBe("NSX GT3 EVO");
    expect(session.stats.timedLapCount).toBe(2);
    expect(session.laps.map((l) => l.lapNumber)).toEqual([2, 3]);
    expect(session.stats.bestLapTimeMs).toBe(123_157);
    expect(session.stats.topSpeedKmh).toBeGreaterThanOrEqual(269);
    expect(session.track.direction).toBe("clockwise");
    expect(session.track.lengthM).toBeGreaterThan(5600);
    expect(session.track.lengthM).toBeLessThan(5950);
    expect(session.insights.some((i) => i.id === "bump-stops")).toBe(true);
  });

  it("analyzes committed trimmed Red Bull Ring fixture within 500ms budget and recovers flying-start Lap 1", () => {
    const ldBytes = gunzipSync(readFileSync(RBR_TRIMMED_LD_GZ));
    const ldxBytes = readFileSync(RBR_TRIMMED_LDX);

    const t0 = performance.now();
    const session = analyzeSession(ldBytes, ldxBytes);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(500);
    expect(session.meta.venue).toBe("red_bull_ring");
    expect(session.meta.vehicle).toBe("NSX GT3 EVO");
    expect(session.stats.timedLapCount).toBe(2);
    expect(session.laps.map((l) => l.lapNumber)).toEqual([1, 2]);
    expect(session.laps[0]?.timeMs).toBe(99_209);
    expect(session.laps[1]?.timeMs).toBe(98_644);
    expect(session.stats.bestLapNumber).toBe(2);
    expect(session.stats.bestLapTimeMs).toBe(98_644);
    expect(session.stats.topSpeedKmh).toBeGreaterThanOrEqual(235);
    expect(session.track.direction).toBe("clockwise");
    expect(session.track.lengthM).toBeGreaterThan(4200);
    expect(session.track.lengthM).toBeLessThan(4400);
  });

  it.skipIf(!HAS_MONZA)("produces validated full Monza Session within 1.5s budget", () => {
    const ldBytes = readFileSync(MONZA_LD);
    const ldxBytes = readFileSync(MONZA_LDX);

    const t0 = performance.now();
    const session = analyzeSession(ldBytes, ldxBytes);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(1500);
    expect(session.stats.timedLapCount).toBe(5);
    expect(session.stats.bestLapNumber).toBe(5);
    expect(session.stats.bestLapTimeMs).toBe(123_157);
    expect(session.lapTraces[3]?.brakingZones.length).toBeGreaterThanOrEqual(4);
    expect(session.insights.some((i) => i.id === "bump-stops")).toBe(true);
  });

  it("computes corner time loss, driving style, consistency, and theoretical best lap on Monza fixture", () => {
    const ldBytes = gunzipSync(readFileSync(TRIMMED_LD_GZ));
    const ldxBytes = readFileSync(TRIMMED_LDX);
    const session = analyzeSession(ldBytes, ldxBytes);

    const bestLap = session.lapTraces.find((l) => l.lapNumber === session.stats.bestLapNumber)!;
    const slowerLap = session.lapTraces.find((l) => l.lapNumber !== session.stats.bestLapNumber)!;

    const style = computeLapDrivingStyle(bestLap);
    const bucketSum =
      style.fullThrottlePct + style.partialThrottlePct + style.brakingPct + style.coastingPct;
    expect(bucketSum).toBeGreaterThan(99);
    expect(bucketSum).toBeLessThan(101);
    expect(style.fullThrottlePct).toBeGreaterThan(40);
    expect(style.brakingPct).toBeGreaterThan(5);
    expect(style.trailBrakingPct).toBeGreaterThan(0);
    expect(style.maxLatG).toBeGreaterThan(1);
    expect(style.maxBrakeG).toBeGreaterThan(0.5);

    const corners = buildCornerComparison(slowerLap, bestLap, session.meta.gridStepM);
    expect(corners.length).toBeGreaterThanOrEqual(4);
    const totalDeltaS = corners.reduce((acc, c) => acc + c.deltaS, 0);
    const expectedGapS = (slowerLap.timeMs - bestLap.timeMs) / 1000;
    expect(Math.abs(totalDeltaS - expectedGapS)).toBeLessThan(0.15);

    const consistency = computeSessionConsistency(
      session.laps,
      session.lapTraces,
      session.stats.bestLapNumber,
      session.meta.gridStepM,
    );
    expect(consistency.timedLapCount).toBe(2);
    expect(consistency.consistencyPct).not.toBeNull();
    expect(consistency.consistencyPct!).toBeGreaterThan(95);
    expect(consistency.theoreticalBestMs).toBeLessThanOrEqual(consistency.bestLapTimeMs);
    expect(consistency.potentialGainMs).toBe(
      consistency.bestLapTimeMs - consistency.theoreticalBestMs,
    );

    const depth = analyzeSessionDepth(session, slowerLap.lapNumber);
    expect(depth.drivingStyle?.lapNumber).toBe(slowerLap.lapNumber);
    expect(depth.corners.length).toBe(corners.length);
  });

  it("compares two sessions, aligns grids when lengths differ, and flags track mismatch", () => {
    const monza = analyzeSession(
      gunzipSync(readFileSync(TRIMMED_LD_GZ)),
      readFileSync(TRIMMED_LDX),
    );
    const rbr = analyzeSession(
      gunzipSync(readFileSync(RBR_TRIMMED_LD_GZ)),
      readFileSync(RBR_TRIMMED_LDX),
    );

    const bestLap = monza.lapTraces.find((l) => l.lapNumber === monza.stats.bestLapNumber)!;
    const slowerLap = monza.lapTraces.find((l) => l.lapNumber !== monza.stats.bestLapNumber)!;

    // Same-track comparison (e.g. slower lap vs best lap as separate sessions)
    const sameTrack = compareSessions(monza, monza, slowerLap.lapNumber, bestLap.lapNumber);
    expect(sameTrack.venueMatch).toBe(true);
    expect(sameTrack.lengthDiffM).toBe(0);
    expect(sameTrack.lapDeltaMs).toBe(slowerLap.timeMs - bestLap.timeMs);
    expect(sameTrack.corners.length).toBeGreaterThanOrEqual(4);
    expect(sameTrack.styleA.lapNumber).toBe(slowerLap.lapNumber);
    expect(sameTrack.styleB.lapNumber).toBe(bestLap.lapNumber);

    // Cross-track alignment test (verifies grid resampling + mismatch detection)
    const rbrBest = rbr.lapTraces.find((l) => l.lapNumber === rbr.stats.bestLapNumber)!;
    const alignedRbr = alignLapToReferenceGrid(
      rbrBest,
      rbr.track.lengthM,
      bestLap.speedKmh.length,
      monza.track.lengthM,
    );
    expect(alignedRbr.speedKmh.length).toBe(bestLap.speedKmh.length);
    expect(alignedRbr.timeS[0]).toBe(0);
    expect(alignedRbr.timeS[alignedRbr.timeS.length - 1]).toBeCloseTo(
      rbrBest.timeS[rbrBest.timeS.length - 1] ?? 0,
      3,
    );

    const crossTrack = compareSessions(monza, rbr);
    expect(crossTrack.venueMatch).toBe(false);
    expect(crossTrack.lengthDiffPct).toBeGreaterThan(5);
    expect(crossTrack.lapBAligned.speedKmh.length).toBe(crossTrack.lapA.speedKmh.length);
  });
});
