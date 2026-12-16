import type { BrakingZone, LapSummary, LapTrace, Session } from "../schema/index.js";

export interface LapDrivingStyle {
  lapNumber: number;
  fullThrottlePct: number;
  partialThrottlePct: number;
  brakingPct: number;
  coastingPct: number;
  trailBrakingPct: number;
  maxLatG: number;
  maxBrakeG: number;
}

export interface CornerSectorComparison {
  id: string;
  label: string;
  zoneIndex: number | null;
  startDistM: number;
  endDistM: number;
  jumpIdx: number;
  bestTimeS: number;
  selectedTimeS: number;
  deltaS: number;
  bestZone: BrakingZone | null;
  selectedZone: BrakingZone | null;
  brakePointDeltaM: number | null;
  bestBrakeDurationS: number | null;
  selectedBrakeDurationS: number | null;
  minSpeedDeltaKmh: number | null;
}

export interface SessionConsistency {
  timedLapCount: number;
  bestLapTimeMs: number;
  avgLapTimeMs: number;
  medianLapTimeMs: number;
  stdDevMs: number;
  consistencyPct: number | null;
  theoreticalBestMs: number;
  potentialGainMs: number;
}

interface SectorSpan {
  id: string;
  label: string;
  zoneIndex: number | null;
  startIdx: number;
  endIdx: number;
  bestZone: BrakingZone | null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function medianNumber(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Compute time-weighted driving-style metrics for a single normalized lap trace. */
export function computeLapDrivingStyle(lap: LapTrace): LapDrivingStyle {
  const n = lap.timeS.length;
  let totalWeight = 0;
  let fullThrottleW = 0;
  let partialThrottleW = 0;
  let brakingW = 0;
  let coastingW = 0;
  let trailBrakingW = 0;
  let maxLatG = 0;
  let maxBrakeG = 0;

  for (let i = 0; i < n; i++) {
    const lat = Math.abs(lap.latG[i] ?? 0);
    if (lat > maxLatG) maxLatG = lat;
    const decel = -(lap.lonG[i] ?? 0);
    if (decel > maxBrakeG) maxBrakeG = decel;

    if (i >= n - 1) continue;
    const dt = Math.max(0, (lap.timeS[i + 1] ?? 0) - (lap.timeS[i] ?? 0));
    if (dt <= 0) continue;

    const br = lap.brakePct[i] ?? 0;
    const th = lap.throttlePct[i] ?? 0;
    const st = Math.abs(lap.steerDeg[i] ?? 0);

    totalWeight += dt;
    if (br > 10) {
      brakingW += dt;
    } else if (th >= 95) {
      fullThrottleW += dt;
    } else if (th < 5) {
      coastingW += dt;
    } else {
      partialThrottleW += dt;
    }

    if (br > 5 && st >= 2) {
      trailBrakingW += dt;
    }
  }

  if (totalWeight <= 0) {
    return {
      lapNumber: lap.lapNumber,
      fullThrottlePct: 0,
      partialThrottlePct: 0,
      brakingPct: 0,
      coastingPct: 0,
      trailBrakingPct: 0,
      maxLatG: round2(maxLatG),
      maxBrakeG: round2(maxBrakeG),
    };
  }

  const toPct = (w: number) => round1((w / totalWeight) * 100);
  return {
    lapNumber: lap.lapNumber,
    fullThrottlePct: toPct(fullThrottleW),
    partialThrottlePct: toPct(partialThrottleW),
    brakingPct: toPct(brakingW),
    coastingPct: toPct(coastingW),
    trailBrakingPct: toPct(trailBrakingW),
    maxLatG: round2(maxLatG),
    maxBrakeG: round2(maxBrakeG),
  };
}

function buildSectorSpans(bestLap: LapTrace, gridStepM: number): SectorSpan[] {
  const n = bestLap.timeS.length;
  if (n < 2) return [];

  const step = gridStepM > 0 ? gridStepM : 5;
  const zones = [...bestLap.brakingZones].sort((a, b) => a.startDistM - b.startDistM);

  if (zones.length === 0) {
    const sectorCount = n >= 6 ? 3 : 1;
    const spans: SectorSpan[] = [];
    for (let s = 0; s < sectorCount; s++) {
      const startIdx = Math.floor((s * (n - 1)) / sectorCount);
      const endIdx = s === sectorCount - 1 ? n - 1 : Math.floor(((s + 1) * (n - 1)) / sectorCount);
      if (endIdx > startIdx) {
        spans.push({
          id: `sector-${s + 1}`,
          label: `Sector ${s + 1}`,
          zoneIndex: null,
          startIdx,
          endIdx,
          bestZone: null,
        });
      }
    }
    return spans;
  }

  const uniqueStarts: Array<{ startIdx: number; zone: BrakingZone }> = [];
  for (const zone of zones) {
    const idx = clamp(Math.round(zone.startDistM / step), 0, n - 2);
    const prev = uniqueStarts[uniqueStarts.length - 1];
    if (prev && idx <= prev.startIdx) continue;
    uniqueStarts.push({ startIdx: idx, zone });
  }

  if (uniqueStarts.length === 0) return [];

  const spans: SectorSpan[] = [];
  const first = uniqueStarts[0];
  if (first && first.startIdx > 0) {
    spans.push({
      id: "sf-straight",
      label: `S/F -> Zone ${first.zone.index}`,
      zoneIndex: null,
      startIdx: 0,
      endIdx: first.startIdx,
      bestZone: null,
    });
  }

  for (let i = 0; i < uniqueStarts.length; i++) {
    const cur = uniqueStarts[i];
    if (!cur) continue;
    const next = uniqueStarts[i + 1];
    const endIdx = next ? next.startIdx : n - 1;
    if (endIdx <= cur.startIdx) continue;
    spans.push({
      id: `zone-${cur.zone.index}`,
      label: `Zone ${cur.zone.index}`,
      zoneIndex: cur.zone.index,
      startIdx: cur.startIdx,
      endIdx,
      bestZone: cur.zone,
    });
  }

  return spans;
}

function measureZoneDurationS(lap: LapTrace, zone: BrakingZone, gridStepM: number): number | null {
  const n = lap.timeS.length;
  if (n < 2) return null;
  const step = gridStepM > 0 ? gridStepM : 5;
  const iStart = clamp(Math.round(zone.startDistM / step), 0, n - 1);
  const iEnd = clamp(Math.round(zone.endDistM / step), iStart, n - 1);
  return round2(Math.max(0, (lap.timeS[iEnd] ?? 0) - (lap.timeS[iStart] ?? 0)));
}

function findMatchingZone(
  selectedZones: BrakingZone[],
  bestZone: BrakingZone,
  usedIndices: Set<number>,
): BrakingZone | null {
  let bestMatch: BrakingZone | null = null;
  let bestDist = Infinity;

  for (const cand of selectedZones) {
    if (usedIndices.has(cand.index)) continue;
    const dist = Math.abs(cand.startDistM - bestZone.startDistM);
    const overlaps =
      cand.startDistM <= bestZone.endDistM + 100 && cand.endDistM + 100 >= bestZone.startDistM;
    if ((dist <= 150 || overlaps) && dist < bestDist) {
      bestDist = dist;
      bestMatch = cand;
    }
  }

  if (bestMatch) {
    usedIndices.add(bestMatch.index);
  }
  return bestMatch;
}

/**
 * Partition the lap at best-lap braking zones and compute per-zone time deltas
 * and braking comparison metrics for `selectedLap` relative to `bestLap`.
 */
export function buildCornerComparison(
  selectedLap: LapTrace,
  bestLap: LapTrace,
  gridStepM: number,
): CornerSectorComparison[] {
  const spans = buildSectorSpans(bestLap, gridStepM);
  if (spans.length === 0) return [];

  const step = gridStepM > 0 ? gridStepM : 5;
  const selLen = selectedLap.timeS.length;
  const bestLen = bestLap.timeS.length;
  const usedSelZones = new Set<number>();

  return spans.map((span) => {
    const bEnd = clamp(span.endIdx, 0, bestLen - 1);
    const bStart = clamp(span.startIdx, 0, bEnd);
    const sEnd = clamp(span.endIdx, 0, selLen - 1);
    const sStart = clamp(span.startIdx, 0, sEnd);

    const bestTimeS = Math.max(0, (bestLap.timeS[bEnd] ?? 0) - (bestLap.timeS[bStart] ?? 0));
    const selectedTimeS = Math.max(
      0,
      (selectedLap.timeS[sEnd] ?? 0) - (selectedLap.timeS[sStart] ?? 0),
    );
    const deltaS = selectedTimeS - bestTimeS;

    const selectedZone =
      span.bestZone === null
        ? null
        : selectedLap.lapNumber === bestLap.lapNumber
          ? span.bestZone
          : findMatchingZone(selectedLap.brakingZones, span.bestZone, usedSelZones);

    const bestBrakeDurationS = span.bestZone
      ? measureZoneDurationS(bestLap, span.bestZone, step)
      : null;
    const selectedBrakeDurationS = selectedZone
      ? measureZoneDurationS(selectedLap, selectedZone, step)
      : null;

    return {
      id: span.id,
      label: span.label,
      zoneIndex: span.zoneIndex,
      startDistM: Math.round(span.startIdx * step),
      endDistM: Math.round(span.endIdx * step),
      jumpIdx: sStart,
      bestTimeS,
      selectedTimeS,
      deltaS,
      bestZone: span.bestZone,
      selectedZone,
      brakePointDeltaM:
        span.bestZone && selectedZone ? selectedZone.startDistM - span.bestZone.startDistM : null,
      bestBrakeDurationS,
      selectedBrakeDurationS,
      minSpeedDeltaKmh:
        span.bestZone && selectedZone ? selectedZone.minSpeedKmh - span.bestZone.minSpeedKmh : null,
    };
  });
}

/**
 * Compute lap-time consistency statistics and an approximate theoretical best lap
 * by combining the fastest sector times across all timed laps in the session.
 */
export function computeSessionConsistency(
  laps: LapSummary[],
  lapTraces: LapTrace[],
  bestLapNumber: number,
  gridStepM: number,
): SessionConsistency {
  const bestLapSummary = laps.find((l) => l.lapNumber === bestLapNumber) ?? laps[0];
  const bestTrace = lapTraces.find((l) => l.lapNumber === bestLapNumber) ?? lapTraces[0];
  const bestLapTimeMs = bestLapSummary?.timeMs ?? bestTrace?.timeMs ?? 0;

  if (laps.length === 0) {
    return {
      timedLapCount: 0,
      bestLapTimeMs: 0,
      avgLapTimeMs: 0,
      medianLapTimeMs: 0,
      stdDevMs: 0,
      consistencyPct: null,
      theoreticalBestMs: 0,
      potentialGainMs: 0,
    };
  }

  const times = laps.map((l) => l.timeMs);
  const sum = times.reduce((acc, t) => acc + t, 0);
  const avgLapTimeMs = Math.round(sum / times.length);
  const medianLapTimeMs = Math.round(medianNumber(times));

  let stdDevMs = 0;
  let consistencyPct: number | null = null;
  if (times.length >= 2 && bestLapTimeMs > 0) {
    const variance = times.reduce((acc, t) => acc + (t - avgLapTimeMs) ** 2, 0) / times.length;
    stdDevMs = Math.round(Math.sqrt(variance));
    consistencyPct = round2(clamp(100 - (stdDevMs / bestLapTimeMs) * 100, 0, 100));
  }

  let theoreticalBestMs = bestLapTimeMs;
  if (bestTrace && lapTraces.length >= 2) {
    const spans = buildSectorSpans(bestTrace, gridStepM);
    if (spans.length > 0) {
      let sumMinMs = 0;
      for (const span of spans) {
        let minSectorMs = Infinity;
        for (const trace of lapTraces) {
          const n = trace.timeS.length;
          if (n < 2) continue;
          const endIdx = clamp(span.endIdx, 0, n - 1);
          const startIdx = clamp(span.startIdx, 0, endIdx);
          const traceTotalS = trace.timeS[n - 1] ?? 0;
          const scale = traceTotalS > 0 ? trace.timeMs / (traceTotalS * 1000) : 1;
          const sectorMs = Math.max(
            0,
            ((trace.timeS[endIdx] ?? 0) - (trace.timeS[startIdx] ?? 0)) * 1000 * scale,
          );
          if (sectorMs < minSectorMs) minSectorMs = sectorMs;
        }
        if (Number.isFinite(minSectorMs)) sumMinMs += minSectorMs;
      }
      if (sumMinMs > 0) {
        theoreticalBestMs = Math.min(bestLapTimeMs, Math.round(sumMinMs));
      }
    }
  }

  return {
    timedLapCount: laps.length,
    bestLapTimeMs,
    avgLapTimeMs,
    medianLapTimeMs,
    stdDevMs,
    consistencyPct,
    theoreticalBestMs,
    potentialGainMs: Math.max(0, Math.round(bestLapTimeMs - theoreticalBestMs)),
  };
}

/** Convenience wrapper computing depth analysis for a `Session` and selected lap. */
export function analyzeSessionDepth(
  session: Session,
  selectedLapNumber?: number,
): {
  drivingStyle: LapDrivingStyle | null;
  corners: CornerSectorComparison[];
  consistency: SessionConsistency;
} {
  const bestLap =
    session.lapTraces.find((l) => l.lapNumber === session.stats.bestLapNumber) ??
    session.lapTraces[0];
  const selectedLap = session.lapTraces.find((l) => l.lapNumber === selectedLapNumber) ?? bestLap;

  return {
    drivingStyle: selectedLap ? computeLapDrivingStyle(selectedLap) : null,
    corners:
      selectedLap && bestLap
        ? buildCornerComparison(selectedLap, bestLap, session.meta.gridStepM)
        : [],
    consistency: computeSessionConsistency(
      session.laps,
      session.lapTraces,
      session.stats.bestLapNumber,
      session.meta.gridStepM,
    ),
  };
}
