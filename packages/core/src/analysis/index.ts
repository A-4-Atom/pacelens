export * from "./depth.js";
export * from "./compare.js";

import { buildDistanceTimeAxis, type SegmentedLap, segmentLaps } from "../laps/index.js";
import { parseLd } from "../ld/parseLd.js";
import { parseLdx } from "../ldx/parseLdx.js";
import {
  type NormalizedChannel,
  type NormalizedChannels,
  normalizeChannels,
  sampleChannelAt,
  sampleDiscreteAt,
} from "../normalize/index.js";
import {
  type BrakingZone,
  CURRENT_SESSION_SCHEMA,
  type Insight,
  type LapSummary,
  type LapTrace,
  type Session,
  SessionMetaValidationSchema,
} from "../schema/index.js";
import { buildTrackOutline } from "../track/index.js";

const DEFAULT_GRID_STEP_M = 5;
const BRAKE_ZONE_THRESHOLD_PCT = 20;
const MIN_BRAKE_ZONE_SAMPLES = 2;

export interface AnalyzeSessionOptions {
  gridStepM?: number;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function detectBrakingZones(
  brakePct: Float32Array,
  speedKmh: Float32Array,
  canonicalLengthM: number,
): BrakingZone[] {
  const zones: BrakingZone[] = [];
  const n = brakePct.length;
  if (n < 2) return zones;

  let start = -1;
  for (let i = 0; i < n; i++) {
    const braking = (brakePct[i] ?? 0) > BRAKE_ZONE_THRESHOLD_PCT;
    if (braking && start < 0) {
      start = i;
    }
    if ((!braking || i === n - 1) && start >= 0) {
      const end = braking && i === n - 1 ? i : i - 1;
      if (end - start + 1 >= MIN_BRAKE_ZONE_SAMPLES) {
        let minSpeed = Infinity;
        let maxBrake = 0;
        for (let k = start; k <= end; k++) {
          const v = speedKmh[k] ?? 0;
          const b = brakePct[k] ?? 0;
          if (v < minSpeed) minSpeed = v;
          if (b > maxBrake) maxBrake = b;
        }
        zones.push({
          index: zones.length + 1,
          startDistM: Math.round(((start / (n - 1)) * canonicalLengthM) / 5) * 5,
          endDistM: Math.round(((end / (n - 1)) * canonicalLengthM) / 5) * 5,
          entrySpeedKmh: Math.round(speedKmh[start] ?? 0),
          minSpeedKmh: Math.round(minSpeed === Infinity ? 0 : minSpeed),
          maxBrakePct: Math.round(maxBrake),
        });
      }
      start = -1;
    }
  }

  return zones;
}

function computeFractionNonZero(
  channel: NormalizedChannel | undefined,
  startTimeS: number,
  endTimeS: number,
): number | null {
  if (!channel || channel.values.length === 0) return null;
  const i0 = Math.max(0, Math.floor(startTimeS * channel.freqHz));
  const i1 = Math.min(channel.values.length, Math.ceil(endTimeS * channel.freqHz));
  const count = i1 - i0;
  if (count <= 0) return null;
  let active = 0;
  for (let i = i0; i < i1; i++) {
    if ((channel.values[i] ?? 0) > 0) active++;
  }
  return active / count;
}

function generateInsights(
  channels: NormalizedChannels,
  segmented: SegmentedLap[],
  traces: LapTrace[],
  bestIndex: number,
  canonicalLengthM: number,
): Insight[] {
  const insights: Insight[] = [];
  const bestTrace = traces[bestIndex];
  if (!bestTrace) return insights;

  const gridCount = bestTrace.speedKmh.length;

  // 1. Largest time-loss segment vs best lap across other timed laps
  if (traces.length >= 2 && gridCount >= 20) {
    const windowSize = Math.max(10, Math.floor(gridCount * 0.1));
    let worstLoss = 0;
    let worstStartIdx = 0;
    const losingLaps: number[] = [];

    for (let li = 0; li < traces.length; li++) {
      if (li === bestIndex) continue;
      const trace = traces[li];
      if (!trace) continue;
      for (let g = 0; g + windowSize < gridCount; g++) {
        const dStart = (trace.timeS[g] ?? 0) - (bestTrace.timeS[g] ?? 0);
        const dEnd = (trace.timeS[g + windowSize] ?? 0) - (bestTrace.timeS[g + windowSize] ?? 0);
        const segLoss = dEnd - dStart;
        if (segLoss > worstLoss) {
          worstLoss = segLoss;
          worstStartIdx = g;
        }
      }
    }

    if (worstLoss > 0.25) {
      for (let li = 0; li < traces.length; li++) {
        if (li === bestIndex) continue;
        const trace = traces[li];
        if (!trace) continue;
        const dStart = (trace.timeS[worstStartIdx] ?? 0) - (bestTrace.timeS[worstStartIdx] ?? 0);
        const dEnd =
          (trace.timeS[worstStartIdx + windowSize] ?? 0) -
          (bestTrace.timeS[worstStartIdx + windowSize] ?? 0);
        if (dEnd - dStart > 0.25) {
          losingLaps.push(trace.lapNumber);
        }
      }
      const startKm = ((worstStartIdx / (gridCount - 1)) * canonicalLengthM) / 1000;
      const endKm = (((worstStartIdx + windowSize) / (gridCount - 1)) * canonicalLengthM) / 1000;
      const lapList =
        losingLaps.length === 1
          ? `lap ${losingLaps[0]} loses`
          : losingLaps.length > 1
            ? `laps ${losingLaps.join(", ")} lose`
            : "other laps lose";
      insights.push({
        id: "time-loss-segment",
        title: "Biggest swing",
        detail: `${lapList} up to ${worstLoss.toFixed(2)} s against lap ${bestTrace.lapNumber} between ${startKm.toFixed(1)} and ${endKm.toFixed(1)} km.`,
        severity: "warn",
      });
    }
  }

  // 2. ABS intervention check (GT3 threshold braking commonly engages ABS 2–8% of a lap)
  const absCh = channels.byName.get("ABS");
  const absRates: number[] = [];
  for (const lap of segmented) {
    const frac = computeFractionNonZero(absCh, lap.startTimeS, lap.endTimeS);
    if (frac !== null) absRates.push(frac * 100);
  }
  if (absRates.length > 0) {
    const minAbs = Math.min(...absRates);
    const maxAbs = Math.max(...absRates);
    if (maxAbs >= 2) {
      insights.push({
        id: "abs-activity",
        title: "ABS activity",
        detail: `ABS is active for ${minAbs.toFixed(0)}–${maxAbs.toFixed(0)}% of each timed lap.`,
        severity: maxAbs >= 10 ? "warn" : "info",
      });
    }
  }

  // 3. Coasting share on best lap (throttle < 5% and brake < 5%)
  let coastSamples = 0;
  for (let i = 0; i < gridCount; i++) {
    if ((bestTrace.throttlePct[i] ?? 0) < 5 && (bestTrace.brakePct[i] ?? 0) < 5) {
      coastSamples++;
    }
  }
  const coastPct = gridCount > 0 ? (coastSamples / gridCount) * 100 : 0;
  if (coastPct >= 4) {
    insights.push({
      id: "coasting-share",
      title: "Coasting time",
      detail: `Coasting (no throttle or brake) accounts for ${coastPct.toFixed(1)}% of your best lap distance.`,
      severity: coastPct >= 8 ? "warn" : "info",
    });
  }

  // 4. Front bump-stop engagement (200 Hz channels)
  const bsLf = channels.byName.get("BUMPSTOPUP_RIDE_LF");
  const bsRf = channels.byName.get("BUMPSTOPUP_RIDE_RF");
  const bestSeg = segmented[bestIndex];
  if (bsLf && bsRf && bestSeg) {
    const lfFrac = computeFractionNonZero(bsLf, bestSeg.startTimeS, bestSeg.endTimeS);
    const rfFrac = computeFractionNonZero(bsRf, bestSeg.startTimeS, bestSeg.endTimeS);
    if (lfFrac !== null && rfFrac !== null && (lfFrac > 0.25 || rfFrac > 0.25)) {
      insights.push({
        id: "bump-stops",
        title: "Worth a look",
        detail: `Front-left bump stop is engaged ${Math.round(lfFrac * 100)}% of the lap (front-right ${Math.round(rfFrac * 100)}%). Check front ride height.`,
        severity: "warn",
      });
    }
  }

  return insights;
}

/**
 * Full `@pacelens/core` pipeline: turns `.ld` (and optional `.ldx`) bytes into a
 * validated `Session` with distance-resampled typed-array traces, track outline,
 * braking zones, stats, and rule-based insights.
 */
export function analyzeSession(
  ldInput: ArrayBuffer | Uint8Array,
  ldxInput?: string | ArrayBuffer | Uint8Array | null,
  options: AnalyzeSessionOptions = {},
): Session {
  const gridStepM = options.gridStepM ?? DEFAULT_GRID_STEP_M;
  const ld = parseLd(ldInput);
  const ldx = ldxInput !== undefined && ldxInput !== null ? parseLdx(ldxInput) : null;

  const channels = normalizeChannels(ld);
  const segmented = segmentLaps(channels, ldx);

  const canonicalLengthM = median(segmented.map((l) => l.rawDistanceM));
  const gridCount = Math.max(20, Math.round(canonicalLengthM / gridStepM) + 1);

  const speedCh = channels.byName.get("SPEED");
  const throttleCh = channels.byName.get("THROTTLE");
  const brakeCh = channels.byName.get("BRAKE");
  const steerCh = channels.byName.get("STEERANGLE");
  const gearCh = channels.byName.get("GEAR");
  const latGCh = channels.byName.get("G_LAT");
  const lonGCh = channels.byName.get("G_LON");

  let bestIndex = 0;
  for (let i = 1; i < segmented.length; i++) {
    const curr = segmented[i];
    const best = segmented[bestIndex];
    if (curr && best && curr.timeMs < best.timeMs) {
      bestIndex = i;
    }
  }

  const lapTraces: LapTrace[] = [];
  for (const lap of segmented) {
    const timeS = buildDistanceTimeAxis(speedCh, lap, canonicalLengthM, gridCount);
    const speedKmh = new Float32Array(gridCount);
    const throttlePct = new Float32Array(gridCount);
    const brakePct = new Float32Array(gridCount);
    const steerDeg = new Float32Array(gridCount);
    const gear = new Float32Array(gridCount);
    const latG = new Float32Array(gridCount);
    const lonG = new Float32Array(gridCount);

    for (let g = 0; g < gridCount; g++) {
      const absTime = lap.startTimeS + (timeS[g] ?? 0);
      speedKmh[g] = sampleChannelAt(speedCh, absTime);
      throttlePct[g] = sampleChannelAt(throttleCh, absTime);
      brakePct[g] = sampleChannelAt(brakeCh, absTime);
      steerDeg[g] = sampleChannelAt(steerCh, absTime);
      gear[g] = sampleDiscreteAt(gearCh, absTime);
      latG[g] = sampleChannelAt(latGCh, absTime);
      lonG[g] = sampleChannelAt(lonGCh, absTime);
    }

    const brakingZones = detectBrakingZones(brakePct, speedKmh, canonicalLengthM);

    lapTraces.push({
      lapNumber: lap.lapNumber,
      timeMs: lap.timeMs,
      approx: lap.approx,
      timeS,
      speedKmh,
      throttlePct,
      brakePct,
      steerDeg,
      gear,
      latG,
      lonG,
      brakingZones,
    });
  }

  const bestLapSeg = segmented[bestIndex];
  const bestLapTrace = lapTraces[bestIndex];
  if (!bestLapSeg || !bestLapTrace) {
    throw new Error("No valid laps found in telemetry session");
  }

  const track = buildTrackOutline(channels, bestLapSeg, bestLapTrace.timeS, canonicalLengthM);

  let topSpeedKmh = 0;
  for (const trace of lapTraces) {
    for (const v of trace.speedKmh) {
      if (v > topSpeedKmh) topSpeedKmh = v;
    }
  }
  const avgSpeedKmh = Math.round((canonicalLengthM / (bestLapSeg.timeMs / 1000)) * 3.6);
  const maxLapMs = Math.max(...segmented.map((l) => l.timeMs));
  const spreadMs = Math.max(0, maxLapMs - bestLapSeg.timeMs);

  const laps: LapSummary[] = segmented.map((l) => ({
    lapNumber: l.lapNumber,
    timeMs: l.timeMs,
    startTimeS: l.startTimeS,
    endTimeS: l.endTimeS,
    rawDistanceM: l.rawDistanceM,
    approx: l.approx,
  }));

  const insights = generateInsights(channels, segmented, lapTraces, bestIndex, canonicalLengthM);

  const stats = {
    bestLapNumber: bestLapSeg.lapNumber,
    bestLapTimeMs: bestLapSeg.timeMs,
    topSpeedKmh: Math.round(topSpeedKmh),
    avgSpeedKmh,
    spreadMs,
    timedLapCount: segmented.length,
    totalLapsRecorded: ldx?.details.totalLaps ?? null,
  };

  SessionMetaValidationSchema.parse({
    schemaVersion: CURRENT_SESSION_SCHEMA,
    stats,
    laps,
    insights,
  });

  return {
    schemaVersion: CURRENT_SESSION_SCHEMA,
    meta: {
      venue: ld.header.venue || "Unknown track",
      vehicle: ld.header.vehicle || "Unknown car",
      driver: ld.header.driver,
      date: ld.header.date,
      time: ld.header.time,
      hasLdx: ldx !== null && segmented.some((l) => !l.approx),
      gridStepM,
      gridCount,
    },
    stats,
    laps,
    lapTraces,
    track,
    insights,
  };
}
