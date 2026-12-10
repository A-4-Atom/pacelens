export const DEFAULT_MAX_LDX_BYTES = 256 * 1024;

export type LdxErrorCode = "SIZE_LIMIT_EXCEEDED" | "INVALID_XML";

export class LdxParseError extends Error {
  readonly code: LdxErrorCode;

  constructor(code: LdxErrorCode, message: string) {
    super(message);
    this.name = "LdxParseError";
    this.code = code;
  }
}

export interface LdxDetails {
  totalLaps: number | null;
  fastestTimeText: string | null;
  fastestTimeMs: number | null;
  fastestLapIndex: number | null;
}

export interface LdxFile {
  beaconsUs: number[];
  lapTimesMs: number[];
  details: LdxDetails;
}

export interface ParseLdxOptions {
  maxBytes?: number;
}

const utf8Decoder = new TextDecoder("utf-8");

function parseAttributes(tagContent: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([A-Za-z_][\w:-]*)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrPattern.exec(tagContent)) !== null) {
    const key = match[1];
    const value = match[2];
    if (key !== undefined && value !== undefined) {
      attrs[key] = value;
    }
  }
  return attrs;
}

/**
 * Parses a lap time string formatted like `2:03.157` or `63.157` into milliseconds.
 */
export function parseLapTimeMs(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const parts = trimmed.split(":");
  if (parts.length === 1) {
    const secs = Number(parts[0]);
    return Number.isFinite(secs) && secs >= 0 ? Math.round(secs * 1000) : null;
  }
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (Number.isFinite(mins) && Number.isFinite(secs) && mins >= 0 && secs >= 0) {
      return Math.round((mins * 60 + secs) * 1000);
    }
  }
  return null;
}

/**
 * Parses a MoTeC `.ldx` XML file into monotonic beacon timestamps (microseconds),
 * beacon-derived lap durations (milliseconds), and `<Details>` cross-check metadata.
 */
export function parseLdx(
  input: string | ArrayBuffer | Uint8Array,
  options: ParseLdxOptions = {},
): LdxFile {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_LDX_BYTES;
  let text: string;

  if (typeof input === "string") {
    if (input.length > maxBytes) {
      throw new LdxParseError(
        "SIZE_LIMIT_EXCEEDED",
        `.ldx string length (${input.length}) exceeds limit (${maxBytes})`,
      );
    }
    text = input;
  } else {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes.byteLength > maxBytes) {
      throw new LdxParseError(
        "SIZE_LIMIT_EXCEEDED",
        `.ldx size (${bytes.byteLength} bytes) exceeds limit (${maxBytes} bytes)`,
      );
    }
    text = utf8Decoder.decode(bytes);
  }

  if (!text.includes("<LDXFile")) {
    throw new LdxParseError("INVALID_XML", "Missing <LDXFile root element in .ldx file");
  }

  const beaconsUs: number[] = [];
  const beaconGroupMatch = /<MarkerGroup\b[^>]*Name="Beacons"[^>]*>([\s\S]*?)<\/MarkerGroup>/i.exec(
    text,
  );
  if (beaconGroupMatch?.[1]) {
    const markerPattern = /<Marker\b([^>]*)\/?>/gi;
    let markerMatch: RegExpExecArray | null;
    while ((markerMatch = markerPattern.exec(beaconGroupMatch[1])) !== null) {
      const attrs = parseAttributes(markerMatch[1] ?? "");
      if (attrs["Time"] !== undefined) {
        const timeUs = Number(attrs["Time"]);
        if (Number.isFinite(timeUs) && timeUs >= 0) {
          beaconsUs.push(timeUs);
        }
      }
    }
  }

  beaconsUs.sort((a, b) => a - b);

  const lapTimesMs: number[] = [];
  for (let i = 1; i < beaconsUs.length; i++) {
    const prev = beaconsUs[i - 1];
    const curr = beaconsUs[i];
    if (prev !== undefined && curr !== undefined) {
      lapTimesMs.push(Math.round((curr - prev) / 1000));
    }
  }

  let totalLaps: number | null = null;
  let fastestTimeText: string | null = null;
  let fastestTimeMs: number | null = null;
  let fastestLapIndex: number | null = null;

  const detailsMatch = /<Details\b[^>]*>([\s\S]*?)<\/Details>/i.exec(text);
  if (detailsMatch?.[1]) {
    const stringTagPattern = /<String\b([^>]*)\/?>/gi;
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = stringTagPattern.exec(detailsMatch[1])) !== null) {
      const attrs = parseAttributes(tagMatch[1] ?? "");
      const id = attrs["Id"];
      const value = attrs["Value"];
      if (!id || value === undefined) continue;

      if (id === "Total Laps") {
        const parsed = Number.parseInt(value, 10);
        if (Number.isFinite(parsed)) {
          totalLaps = parsed;
        }
      } else if (id === "Fastest Time") {
        fastestTimeText = value;
        fastestTimeMs = parseLapTimeMs(value);
      } else if (id === "Fastest Lap") {
        const parsed = Number.parseInt(value, 10);
        if (Number.isFinite(parsed)) {
          fastestLapIndex = parsed;
        }
      }
    }
  }

  return {
    beaconsUs,
    lapTimesMs,
    details: {
      totalLaps,
      fastestTimeText,
      fastestTimeMs,
      fastestLapIndex,
    },
  };
}
