import type { BrakingZone, LapTrace, Session } from "../schema/index.js";
import {
  buildCornerComparison,
  computeLapDrivingStyle,
  type CornerSectorComparison,
  type LapDrivingStyle,
} from "./depth.js";

export interface SessionComparisonResult {
  lapA: LapTrace;
  lapBAligned: LapTrace;
  venueMatch: boolean;
  lengthDiffM: number;
  lengthDiffPct: number;
  lapDeltaMs: number;
  topSpeedA: number;
  topSpeedB: number;
  corners: CornerSectorComparison[];
  styleA: LapDrivingStyle;
  styleB: LapDrivingStyle;
}

function interpolateArray(src: Float32Array, targetLen: number): Float32Array {
  const srcLen = src.length;
  const out = new Float32Array(targetLen);
  if (srcLen === 0 || targetLen === 0) return out;
  if (srcLen === 1) {
    out.fill(src[0] ?? 0);
    return out;
  }

  for (let i = 0; i < targetLen; i++) {
    const u = targetLen > 1 ? (i / (targetLen - 1)) * (srcLen - 1) : 0;
    const lo = Math.floor(u);
    const hi = Math.min(srcLen - 1, lo + 1);
    const f = u - lo;
    const vLo = src[lo] ?? 0;
    const vHi = src[hi] ?? vLo;
    out[i] = vLo + (vHi - vLo) * f;
  }
  return out;
}

function nearestArray(src: Float32Array, targetLen: number): Float32Array {
  const srcLen = src.length;
  const out = new Float32Array(targetLen);
  if (srcLen === 0 || targetLen === 0) return out;

  for (let i = 0; i < targetLen; i++) {
    const u = targetLen > 1 ? (i / (targetLen - 1)) * (srcLen - 1) : 0;
    const idx = Math.max(0, Math.min(srcLen - 1, Math.round(u)));
    out[i] = src[idx] ?? 0;
  }
  return out;
}

function scaleBrakingZones(
  zones: BrakingZone[],
  refLengthM: number,
  sourceLengthM: number,
): BrakingZone[] {
  if (zones.length === 0 || refLengthM <= 0 || sourceLengthM <= 0) return zones;
  const ratio = refLengthM / sourceLengthM;
  if (Math.abs(ratio - 1) < 0.001) return zones;
  return zones.map((z) => ({
    ...z,
    startDistM: Math.round((z.startDistM * ratio) / 5) * 5,
    endDistM: Math.round((z.endDistM * ratio) / 5) * 5,
  }));
}

function peakSpeed(trace: LapTrace): number {
  let max = 0;
  for (let i = 0; i < trace.speedKmh.length; i++) {
    const v = trace.speedKmh[i] ?? 0;
    if (v > max) max = v;
  }
  return Math.round(max);
}

/**
 * Resample `targetLap` onto `refLengthM` / `refGridCount` so two sessions can be overlaid
 * sample-for-sample on charts, track map, and corner comparisons.
 */
export function alignLapToReferenceGrid(
  targetLap: LapTrace,
  targetTrackLengthM: number,
  refGridCount: number,
  refTrackLengthM: number,
): LapTrace {
  if (
    targetLap.speedKmh.length === refGridCount &&
    Math.abs(targetTrackLengthM - refTrackLengthM) < 1
  ) {
    return targetLap;
  }

  return {
    lapNumber: targetLap.lapNumber,
    timeMs: targetLap.timeMs,
    approx: targetLap.approx,
    timeS: interpolateArray(targetLap.timeS, refGridCount),
    speedKmh: interpolateArray(targetLap.speedKmh, refGridCount),
    throttlePct: interpolateArray(targetLap.throttlePct, refGridCount),
    brakePct: interpolateArray(targetLap.brakePct, refGridCount),
    steerDeg: interpolateArray(targetLap.steerDeg, refGridCount),
    gear: nearestArray(targetLap.gear, refGridCount),
    latG: interpolateArray(targetLap.latG, refGridCount),
    lonG: interpolateArray(targetLap.lonG, refGridCount),
    brakingZones: scaleBrakingZones(targetLap.brakingZones, refTrackLengthM, targetTrackLengthM),
  };
}

/**
 * Compare a selected lap from `sessionA` against a reference lap from `sessionB`.
 * Defaults to each session's best lap when `lapNumberA` / `lapNumberB` are omitted.
 */
export function compareSessions(
  sessionA: Session,
  sessionB: Session,
  lapNumberA?: number,
  lapNumberB?: number,
): SessionComparisonResult {
  const lapA =
    sessionA.lapTraces.find((l) => l.lapNumber === lapNumberA) ??
    sessionA.lapTraces.find((l) => l.lapNumber === sessionA.stats.bestLapNumber) ??
    sessionA.lapTraces[0];
  const lapB =
    sessionB.lapTraces.find((l) => l.lapNumber === lapNumberB) ??
    sessionB.lapTraces.find((l) => l.lapNumber === sessionB.stats.bestLapNumber) ??
    sessionB.lapTraces[0];

  if (!lapA || !lapB) {
    throw new Error("Both sessions must contain at least one valid timed lap to compare.");
  }

  const lapBAligned = alignLapToReferenceGrid(
    lapB,
    sessionB.track.lengthM,
    lapA.speedKmh.length,
    sessionA.track.lengthM,
  );

  // Use a distinct synthetic number when passing to TrackMap/buildCornerComparison only internally
  // isn't needed if callers treat Session B as reference; we still compare with distinct lap identity
  // inside buildCornerComparison by giving lapBAligned a temporary different tag during matching.
  const lapBForCornerMatch: LapTrace =
    lapBAligned.lapNumber === lapA.lapNumber
      ? { ...lapBAligned, lapNumber: -lapBAligned.lapNumber }
      : lapBAligned;

  const lengthDiffM = Math.round(Math.abs(sessionA.track.lengthM - sessionB.track.lengthM));
  const maxLen = Math.max(1, sessionA.track.lengthM, sessionB.track.lengthM);
  const lengthDiffPct = Math.round((lengthDiffM / maxLen) * 1000) / 10;
  const venueMatch =
    sessionA.meta.venue.trim().toLowerCase() === sessionB.meta.venue.trim().toLowerCase();

  return {
    lapA,
    lapBAligned,
    venueMatch,
    lengthDiffM,
    lengthDiffPct,
    lapDeltaMs: lapA.timeMs - lapB.timeMs,
    topSpeedA: peakSpeed(lapA),
    topSpeedB: peakSpeed(lapBAligned),
    corners: buildCornerComparison(lapA, lapBForCornerMatch, sessionA.meta.gridStepM),
    styleA: computeLapDrivingStyle(lapA),
    styleB: computeLapDrivingStyle(lapBAligned),
  };
}
