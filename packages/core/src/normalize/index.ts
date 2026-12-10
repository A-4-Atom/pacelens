import type { LdChannel, LdFile } from "../ld/parseLd.js";

export const IGNORED_CHANNEL_PREFIXES = ["EN_"] as const;
export const IGNORED_CHANNEL_NAMES = new Set<string>(["TIME"]);

export interface NormalizedChannel {
  name: string;
  unit: string;
  freqHz: number;
  values: Float32Array;
}

export interface NormalizedChannels {
  byName: Map<string, NormalizedChannel>;
  durationS: number;
}

function isIgnoredChannel(name: string): boolean {
  if (IGNORED_CHANNEL_NAMES.has(name)) return true;
  return IGNORED_CHANNEL_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function convertChannelValues(channel: LdChannel): { unit: string; values: Float32Array } {
  const { name, unit, values } = channel;

  if (name === "SPEED" || name.startsWith("WHEEL_SPEED_")) {
    // ACC logs speeds in m/s; convert to km/h for display
    if (unit === "m/s" || unit === "") {
      const out = new Float32Array(values.length);
      for (let i = 0; i < values.length; i++) {
        out[i] = (values[i] ?? 0) * 3.6;
      }
      return { unit: "km/h", values: out };
    }
  }

  if (name === "STEERANGLE") {
    // Steering wheel deg -> road wheel deg per MoTeC ACC workspace convention (/ 11)
    const out = new Float32Array(values.length);
    for (let i = 0; i < values.length; i++) {
      out[i] = (values[i] ?? 0) / 11;
    }
    return { unit: "deg", values: out };
  }

  if (name === "G_LAT" || name === "G_LON") {
    // Labelled m/s2 in ACC header, but values are already in g
    return { unit: "g", values };
  }

  return { unit, values };
}

/**
 * Drops drifting `EN_*`/`TIME` channels, normalizes ACC units, and indexes channels by name.
 */
export function normalizeChannels(ld: LdFile): NormalizedChannels {
  const byName = new Map<string, NormalizedChannel>();
  let durationS = 0;

  for (const ch of ld.channels) {
    if (isIgnoredChannel(ch.name)) continue;
    const converted = convertChannelValues(ch);
    const freqHz = ch.freqHz > 0 ? ch.freqHz : 1;
    const chDuration = ch.sampleCount / freqHz;
    if (chDuration > durationS) {
      durationS = chDuration;
    }
    byName.set(ch.name, {
      name: ch.name,
      unit: converted.unit,
      freqHz,
      values: converted.values,
    });
  }

  return { byName, durationS };
}

/**
 * Linearly samples a uniformly sampled channel at timestamp `timeS` (seconds).
 */
export function sampleChannelAt(channel: NormalizedChannel | undefined, timeS: number): number {
  if (!channel || channel.values.length === 0) return 0;
  const pos = timeS * channel.freqHz;
  if (pos <= 0) return channel.values[0] ?? 0;
  const maxIdx = channel.values.length - 1;
  if (pos >= maxIdx) return channel.values[maxIdx] ?? 0;

  const i0 = Math.floor(pos);
  const i1 = Math.min(maxIdx, i0 + 1);
  const frac = pos - i0;
  const v0 = channel.values[i0] ?? 0;
  const v1 = channel.values[i1] ?? 0;
  return v0 + (v1 - v0) * frac;
}

/**
 * Nearest-neighbor sample for discrete channels like `GEAR`.
 */
export function sampleDiscreteAt(channel: NormalizedChannel | undefined, timeS: number): number {
  if (!channel || channel.values.length === 0) return 0;
  const idx = Math.round(timeS * channel.freqHz);
  const clamped = Math.max(0, Math.min(channel.values.length - 1, idx));
  return channel.values[clamped] ?? 0;
}
