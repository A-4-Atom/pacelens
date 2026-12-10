import type { LdxFile } from "../ldx/parseLdx.js";
import type { NormalizedChannel, NormalizedChannels } from "../normalize/index.js";

export interface SegmentedLap {
  lapNumber: number;
  startTimeS: number;
  endTimeS: number;
  timeMs: number;
  rawDistanceM: number;
  approx: boolean;
}

const MIN_TIMED_LAP_S = 25;
const LEADING_LAP_DIST_TOLERANCE = 0.03;
const FLYING_START_MIN_SPEED_KMH = 20;

function medianNumber(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function integrateDistance(
  speedKmh: NormalizedChannel | undefined,
  startS: number,
  endS: number,
): number {
  if (!speedKmh || speedKmh.values.length === 0) return 0;
  const dt = 1 / speedKmh.freqHz;
  const i0 = Math.max(0, Math.floor(startS * speedKmh.freqHz));
  const i1 = Math.min(speedKmh.values.length, Math.ceil(endS * speedKmh.freqHz));
  let distM = 0;
  for (let i = i0; i < i1; i++) {
    distM += ((speedKmh.values[i] ?? 0) / 3.6) * dt;
  }
  return distM;
}

/**
 * Fallback lap detection when `.ldx` beacons are unavailable or fall outside the `.ld` duration.
 * Estimates lap intervals from full-session yaw accumulation (~360 deg per closed lap), which
 * assumes a simple closed loop (start/finish alignment is approximate and figure-8 layouts with
 * ~0 deg net yaw will not split reliably).
 */
function detectFallbackLaps(channels: NormalizedChannels): SegmentedLap[] {
  const roty = channels.byName.get("ROTY");
  const speed = channels.byName.get("SPEED");

  if (!roty || roty.values.length < 10) {
    const dur = Math.max(1, channels.durationS);
    return [
      {
        lapNumber: 1,
        startTimeS: 0,
        endTimeS: dur,
        timeMs: Math.round(dur * 1000),
        rawDistanceM: Math.max(100, integrateDistance(speed, 0, dur)),
        approx: true,
      },
    ];
  }

  const boundaries: number[] = [];
  const dt = 1 / roty.freqHz;
  let accumYaw = 0;
  let lapStartS = 0;
  let movingStarted = false;

  for (let i = 0; i < roty.values.length; i++) {
    const t = i * dt;
    const spd = speed ? (speed.values[Math.floor(t * speed.freqHz)] ?? 0) : 50;
    if (!movingStarted) {
      if (spd > 20) {
        movingStarted = true;
        lapStartS = t;
      }
      continue;
    }

    accumYaw += (roty.values[i] ?? 0) * dt;
    if (Math.abs(accumYaw) >= Math.PI * 2 && t - lapStartS >= MIN_TIMED_LAP_S) {
      if (boundaries.length === 0) {
        boundaries.push(lapStartS);
      }
      boundaries.push(t);
      lapStartS = t;
      accumYaw = 0;
    }
  }

  const laps: SegmentedLap[] = [];
  for (let i = 1; i < boundaries.length; i++) {
    const startTimeS = boundaries[i - 1] ?? 0;
    const endTimeS = boundaries[i] ?? 0;
    const timeMs = Math.round((endTimeS - startTimeS) * 1000);
    if (endTimeS - startTimeS >= MIN_TIMED_LAP_S) {
      laps.push({
        lapNumber: i,
        startTimeS,
        endTimeS,
        timeMs,
        rawDistanceM: Math.max(100, integrateDistance(speed, startTimeS, endTimeS)),
        approx: true,
      });
    }
  }

  if (laps.length === 0) {
    const dur = Math.max(1, channels.durationS);
    laps.push({
      lapNumber: 1,
      startTimeS: 0,
      endTimeS: dur,
      timeMs: Math.round(dur * 1000),
      rawDistanceM: Math.max(100, integrateDistance(speed, 0, dur)),
      approx: true,
    });
  }

  return laps;
}

/**
 * Segments timed laps from `.ldx` beacons (or falls back to approximate yaw-based detection).
 * Includes the leading `0 -> beacon[0]` segment as Lap 1 when the car started at flying speed
 * and its distance matches the median beacon-to-beacon lap within 3%; otherwise marks it as an
 * out-lap/stub and starts timed laps at Lap 2 when `beacon[0] > 5s`.
 */
export function segmentLaps(channels: NormalizedChannels, ldx?: LdxFile | null): SegmentedLap[] {
  const speed = channels.byName.get("SPEED");

  if (ldx && ldx.beaconsUs.length >= 2) {
    const firstBeaconS = (ldx.beaconsUs[0] ?? 0) / 1e6;
    const beaconLaps: Array<Omit<SegmentedLap, "lapNumber">> = [];

    for (let i = 1; i < ldx.beaconsUs.length; i++) {
      const startTimeS = (ldx.beaconsUs[i - 1] ?? 0) / 1e6;
      const endTimeS = (ldx.beaconsUs[i] ?? 0) / 1e6;
      if (endTimeS <= startTimeS) continue;
      if (endTimeS > channels.durationS + 1) continue;

      const timeMs = Math.round((endTimeS - startTimeS) * 1000);
      const rawDistanceM = Math.max(100, integrateDistance(speed, startTimeS, endTimeS));
      beaconLaps.push({
        startTimeS,
        endTimeS,
        timeMs,
        rawDistanceM,
        approx: false,
      });
    }

    if (beaconLaps.length > 0) {
      const medianDistM = medianNumber(beaconLaps.map((l) => l.rawDistanceM));
      const startSpeedKmh = speed?.values[0] ?? 0;
      const leadDistM = integrateDistance(speed, 0, firstBeaconS);
      const distRelDiff = medianDistM > 0 ? Math.abs(leadDistM - medianDistM) / medianDistM : 1;

      const includeLeadingLap =
        firstBeaconS >= MIN_TIMED_LAP_S &&
        firstBeaconS <= channels.durationS + 1 &&
        startSpeedKmh > FLYING_START_MIN_SPEED_KMH &&
        distRelDiff <= LEADING_LAP_DIST_TOLERANCE;

      const allLaps = includeLeadingLap
        ? [
            {
              startTimeS: 0,
              endTimeS: firstBeaconS,
              timeMs: Math.round(firstBeaconS * 1000),
              rawDistanceM: Math.max(100, leadDistM),
              approx: false,
            },
            ...beaconLaps,
          ]
        : beaconLaps;

      const firstLapNumber = includeLeadingLap ? 1 : firstBeaconS > 5 ? 2 : 1;
      return allLaps.map((lap, idx) => ({
        lapNumber: firstLapNumber + idx,
        ...lap,
      }));
    }
  }

  return detectFallbackLaps(channels);
}

export interface ResampledLapGrid {
  lapNumber: number;
  timeMs: number;
  approx: boolean;
  /** Elapsed time from lap start at each common distance step (seconds). */
  timeS: Float32Array;
}

/**
 * Computes the elapsed time at each uniform normalized distance sample `[0..lapLengthM]`
 * by integrating speed over the lap and normalizing total distance to `canonicalLengthM`.
 */
export function buildDistanceTimeAxis(
  speedKmh: NormalizedChannel | undefined,
  lap: SegmentedLap,
  canonicalLengthM: number,
  gridCount: number,
): Float32Array {
  const out = new Float32Array(gridCount);
  const durS = lap.endTimeS - lap.startTimeS;
  if (!speedKmh || speedKmh.values.length === 0 || gridCount <= 1) {
    for (let g = 0; g < gridCount; g++) {
      out[g] = (g / Math.max(1, gridCount - 1)) * durS;
    }
    return out;
  }

  const stepDt = 1 / speedKmh.freqHz;
  const startIdx = Math.max(0, Math.floor(lap.startTimeS * speedKmh.freqHz));
  const endIdx = Math.min(speedKmh.values.length - 1, Math.ceil(lap.endTimeS * speedKmh.freqHz));
  const nSamples = Math.max(2, endIdx - startIdx + 1);

  const times = new Float64Array(nSamples);
  const dists = new Float64Array(nSamples);
  times[0] = 0;
  dists[0] = 0;

  for (let k = 1; k < nSamples; k++) {
    const idxPrev = startIdx + k - 1;
    const idxCurr = startIdx + k;
    const vPrev = Math.max(0.5, (speedKmh.values[idxPrev] ?? 0) / 3.6);
    const vCurr = Math.max(0.5, (speedKmh.values[idxCurr] ?? 0) / 3.6);
    const tCurr = Math.min(durS, k * stepDt);
    const prevT = times[k - 1] ?? 0;
    const dt = Math.max(0, tCurr - prevT);
    times[k] = tCurr;
    dists[k] = (dists[k - 1] ?? 0) + 0.5 * (vPrev + vCurr) * dt;
  }

  const totalDist = dists[nSamples - 1] ?? 1;
  const scale = totalDist > 0 ? canonicalLengthM / totalDist : 1;

  let cursor = 0;
  for (let g = 0; g < gridCount; g++) {
    const targetM = (g / (gridCount - 1)) * canonicalLengthM;
    while (cursor < nSamples - 2 && (dists[cursor + 1] ?? 0) * scale < targetM) {
      cursor++;
    }
    const d0 = (dists[cursor] ?? 0) * scale;
    const d1 = (dists[cursor + 1] ?? 0) * scale;
    const t0 = times[cursor] ?? 0;
    const t1 = times[cursor + 1] ?? durS;
    const span = d1 - d0;
    const frac = span > 1e-6 ? Math.max(0, Math.min(1, (targetM - d0) / span)) : 0;
    out[g] = t0 + (t1 - t0) * frac;
  }

  out[0] = 0;
  out[gridCount - 1] = durS;
  return out;
}
