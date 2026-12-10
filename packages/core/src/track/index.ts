import type { SegmentedLap } from "../laps/index.js";
import { type NormalizedChannels, sampleChannelAt } from "../normalize/index.js";
import type { TrackOutline } from "../schema/index.js";

/**
 * Reconstructs a closed 2D track outline without GPS by integrating yaw rate (`ROTY`)
 * and `SPEED` over one clean, complete timed lap, then distributing loop-closure drift
 * linearly across the lap and resampling onto the shared distance grid.
 */
export function buildTrackOutline(
  channels: NormalizedChannels,
  lap: SegmentedLap,
  bestLapTimeS: Float32Array,
  canonicalLengthM: number,
): TrackOutline {
  const speed = channels.byName.get("SPEED");
  const roty = channels.byName.get("ROTY");
  const gridCount = bestLapTimeS.length;

  const x = new Float32Array(gridCount);
  const y = new Float32Array(gridCount);

  if (!speed || !roty || gridCount < 2) {
    return { lengthM: canonicalLengthM, direction: "clockwise", x, y };
  }

  // Integrate at 60 Hz across the chosen reference lap
  const simHz = 60;
  const dt = 1 / simHz;
  const durS = Math.max(dt, lap.endTimeS - lap.startTimeS);
  const steps = Math.max(2, Math.ceil(durS * simHz));

  const rawX = new Float64Array(steps);
  const rawY = new Float64Array(steps);
  let heading = 0;
  let totalTurnRad = 0;

  for (let i = 1; i < steps; i++) {
    const absTime = lap.startTimeS + i * dt;
    const vMs = Math.max(0, sampleChannelAt(speed, absTime) / 3.6);
    const yawRate = sampleChannelAt(roty, absTime);
    heading += yawRate * dt;
    totalTurnRad += yawRate * dt;
    rawX[i] = (rawX[i - 1] ?? 0) + vMs * Math.cos(heading) * dt;
    rawY[i] = (rawY[i - 1] ?? 0) + vMs * Math.sin(heading) * dt;
  }

  // Force loop closure by distributing endpoint drift linearly
  const errX = rawX[steps - 1] ?? 0;
  const errY = rawY[steps - 1] ?? 0;
  for (let i = 0; i < steps; i++) {
    const frac = i / (steps - 1);
    rawX[i] = (rawX[i] ?? 0) - errX * frac;
    rawY[i] = (rawY[i] ?? 0) - errY * frac;
  }

  // Sample closed path at each distance-grid timestamp of the reference lap
  for (let g = 0; g < gridCount; g++) {
    const relTime = bestLapTimeS[g] ?? 0;
    const pos = Math.max(0, Math.min(steps - 1, relTime * simHz));
    const i0 = Math.floor(pos);
    const i1 = Math.min(steps - 1, i0 + 1);
    const frac = pos - i0;
    x[g] = (rawX[i0] ?? 0) + ((rawX[i1] ?? 0) - (rawX[i0] ?? 0)) * frac;
    y[g] = (rawY[i0] ?? 0) + ((rawY[i1] ?? 0) - (rawY[i0] ?? 0)) * frac;
  }

  x[gridCount - 1] = x[0] ?? 0;
  y[gridCount - 1] = y[0] ?? 0;

  return {
    lengthM: Math.round(canonicalLengthM),
    direction: totalTurnRad < 0 ? "clockwise" : "counter-clockwise",
    x,
    y,
  };
}
