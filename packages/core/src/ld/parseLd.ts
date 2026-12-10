import { decodeFloat16 } from "./float16.js";

export const DEFAULT_MAX_LD_BYTES = 80 * 1024 * 1024;
export const DEFAULT_MAX_CHANNELS = 512;
export const DEFAULT_MAX_SAMPLES_PER_CHANNEL = 5_000_000;
export const DEFAULT_MAX_TOTAL_SAMPLES = 25_000_000;

const LD_MIN_HEADER_BYTES = 0x1a0;
const LD_EXPECTED_MARKER = 0x40;
const CHANNEL_STRUCT_BYTES = 124;

export type LdErrorCode =
  | "SIZE_LIMIT_EXCEEDED"
  | "INVALID_HEADER"
  | "OUT_OF_BOUNDS"
  | "CYCLE_DETECTED"
  | "UNSUPPORTED_CHANNEL_FORMAT";

export class LdParseError extends Error {
  readonly code: LdErrorCode;

  constructor(code: LdErrorCode, message: string) {
    super(message);
    this.name = "LdParseError";
    this.code = code;
  }
}

export interface LdHeader {
  venue: string;
  vehicle: string;
  driver: string;
  date: string;
  time: string;
  metaPtr: number;
  dataPtr: number;
  eventPtr: number;
}

export type LdSampleType = "float16" | "float32" | "int16" | "int32" | "int8";

export interface LdChannel {
  name: string;
  shortName: string;
  unit: string;
  freqHz: number;
  sampleType: LdSampleType;
  sampleCount: number;
  shift: number;
  mul: number;
  scale: number;
  dec: number;
  values: Float32Array;
}

export interface LdFile {
  header: LdHeader;
  channels: LdChannel[];
}

export interface ParseLdOptions {
  maxBytes?: number;
  maxChannels?: number;
  maxSamplesPerChannel?: number;
  maxTotalSamples?: number;
}

const latin1Decoder = new TextDecoder("latin1");

function toUint8Array(input: ArrayBuffer | Uint8Array): Uint8Array {
  return input instanceof Uint8Array ? input : new Uint8Array(input);
}

function readCString(bytes: Uint8Array, offset: number, maxLength: number): string {
  if (offset < 0 || offset + maxLength > bytes.byteLength) {
    return "";
  }
  const slice = bytes.subarray(offset, offset + maxLength);
  const nullIndex = slice.indexOf(0);
  const bounded = nullIndex === -1 ? slice : slice.subarray(0, nullIndex);
  return latin1Decoder.decode(bounded).trim();
}

function resolveSampleType(datatypeA: number, datasize: number): LdSampleType {
  if (datatypeA === 7) {
    if (datasize === 4) return "float32";
    if (datasize === 2) return "float16";
  } else if (datatypeA === 3 || datatypeA === 5) {
    if (datasize === 2) return "int16";
    if (datasize === 4) return "int32";
    if (datasize === 1) return "int8";
  }

  throw new LdParseError(
    "UNSUPPORTED_CHANNEL_FORMAT",
    `Unsupported channel format: datatype=${datatypeA}, datasize=${datasize}`,
  );
}

function decodeSamples(
  dv: DataView,
  dataOffset: number,
  sampleCount: number,
  sampleType: LdSampleType,
  mul: number,
  scale: number,
  dec: number,
  shift: number,
): Float32Array {
  const values = new Float32Array(sampleCount);
  const safeScale = scale === 0 ? 1 : scale;
  const factor = (mul / safeScale) * 10 ** -dec;
  const needsTransform = factor !== 1 || shift !== 0;

  if (sampleType === "float32") {
    for (let i = 0; i < sampleCount; i++) {
      const raw = dv.getFloat32(dataOffset + i * 4, true);
      values[i] = needsTransform ? raw * factor + shift : raw;
    }
    return values;
  }

  if (sampleType === "float16") {
    for (let i = 0; i < sampleCount; i++) {
      const raw = decodeFloat16(dv.getUint16(dataOffset + i * 2, true));
      values[i] = needsTransform ? raw * factor + shift : raw;
    }
    return values;
  }

  if (sampleType === "int16") {
    for (let i = 0; i < sampleCount; i++) {
      const raw = dv.getInt16(dataOffset + i * 2, true);
      values[i] = needsTransform ? raw * factor + shift : raw;
    }
    return values;
  }

  if (sampleType === "int32") {
    for (let i = 0; i < sampleCount; i++) {
      const raw = dv.getInt32(dataOffset + i * 4, true);
      values[i] = needsTransform ? raw * factor + shift : raw;
    }
    return values;
  }

  for (let i = 0; i < sampleCount; i++) {
    const raw = dv.getInt8(dataOffset + i);
    values[i] = needsTransform ? raw * factor + shift : raw;
  }
  return values;
}

function readEventMetadata(
  bytes: Uint8Array,
  dv: DataView,
  eventPtr: number,
): { venue: string; vehicle: string } {
  if (eventPtr === 0 || eventPtr + 0x484 > bytes.byteLength) {
    return { venue: "", vehicle: "" };
  }

  let venue = readCString(bytes, eventPtr, 64);
  let vehicle = "";

  const venuePtr = dv.getUint32(eventPtr + 0x480, true);
  if (venuePtr !== 0 && venuePtr + 0x44e <= bytes.byteLength) {
    const linkedVenue = readCString(bytes, venuePtr, 64);
    if (linkedVenue.length > 0) {
      venue = linkedVenue;
    }
    const vehiclePtr = dv.getUint32(venuePtr + 0x44a, true);
    if (vehiclePtr !== 0 && vehiclePtr + 64 <= bytes.byteLength) {
      vehicle = readCString(bytes, vehiclePtr, 64);
    }
  }

  return { venue, vehicle };
}

/**
 * Parses a MoTeC `.ld` binary telemetry log using DataView/typed arrays only.
 * Enforces strict bounds checks and limits so untrusted files fail safely.
 */
export function parseLd(input: ArrayBuffer | Uint8Array, options: ParseLdOptions = {}): LdFile {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_LD_BYTES;
  const maxChannels = options.maxChannels ?? DEFAULT_MAX_CHANNELS;
  const maxSamplesPerChannel = options.maxSamplesPerChannel ?? DEFAULT_MAX_SAMPLES_PER_CHANNEL;
  const maxTotalSamples = options.maxTotalSamples ?? DEFAULT_MAX_TOTAL_SAMPLES;

  const bytes = toUint8Array(input);
  if (bytes.byteLength > maxBytes) {
    throw new LdParseError(
      "SIZE_LIMIT_EXCEEDED",
      `.ld file size (${bytes.byteLength} bytes) exceeds limit (${maxBytes} bytes)`,
    );
  }

  if (bytes.byteLength < LD_MIN_HEADER_BYTES) {
    throw new LdParseError(
      "INVALID_HEADER",
      `.ld file too short (${bytes.byteLength} bytes; minimum ${LD_MIN_HEADER_BYTES})`,
    );
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const marker = dv.getUint32(0x00, true);
  if (marker !== LD_EXPECTED_MARKER) {
    throw new LdParseError(
      "INVALID_HEADER",
      `Unexpected .ld header marker 0x${marker.toString(16)} (expected 0x${LD_EXPECTED_MARKER.toString(16)})`,
    );
  }

  const metaPtr = dv.getUint32(0x08, true);
  const dataPtr = dv.getUint32(0x0c, true);
  const eventPtr = dv.getUint32(0x24, true);

  if (metaPtr !== 0 && metaPtr + CHANNEL_STRUCT_BYTES > bytes.byteLength) {
    throw new LdParseError(
      "OUT_OF_BOUNDS",
      `Channel metaPtr 0x${metaPtr.toString(16)} out of bounds`,
    );
  }
  if (dataPtr > bytes.byteLength) {
    throw new LdParseError("OUT_OF_BOUNDS", `Data pointer 0x${dataPtr.toString(16)} out of bounds`);
  }

  const date = readCString(bytes, 0x5e, 16);
  const time = readCString(bytes, 0x7e, 16);
  const driver = readCString(bytes, 0x9e, 64);
  const headerVehicle = readCString(bytes, 0xde, 64);
  const headerVenue = readCString(bytes, 0x15e, 64);
  const eventMeta = readEventMetadata(bytes, dv, eventPtr);

  const header: LdHeader = {
    venue: headerVenue || eventMeta.venue,
    vehicle: headerVehicle || eventMeta.vehicle,
    driver,
    date,
    time,
    metaPtr,
    dataPtr,
    eventPtr,
  };

  const channels: LdChannel[] = [];
  const visited = new Set<number>();
  let totalSamples = 0;
  let ptr = metaPtr;

  while (ptr !== 0) {
    if (visited.has(ptr)) {
      throw new LdParseError(
        "CYCLE_DETECTED",
        `Cycle in channel metadata at 0x${ptr.toString(16)}`,
      );
    }
    visited.add(ptr);

    if (channels.length >= maxChannels) {
      throw new LdParseError("SIZE_LIMIT_EXCEEDED", `Channel count exceeds limit (${maxChannels})`);
    }

    if (ptr + CHANNEL_STRUCT_BYTES > bytes.byteLength) {
      throw new LdParseError(
        "OUT_OF_BOUNDS",
        `Channel header at 0x${ptr.toString(16)} exceeds file length`,
      );
    }

    const nextPtr = dv.getUint32(ptr + 0x04, true);
    const channelDataPtr = dv.getUint32(ptr + 0x08, true);
    const sampleCount = dv.getUint32(ptr + 0x0c, true);
    const datatypeA = dv.getUint16(ptr + 0x12, true);
    const datasize = dv.getUint16(ptr + 0x14, true);
    const freqHz = dv.getUint16(ptr + 0x16, true);
    const shift = dv.getInt16(ptr + 0x18, true);
    const mul = dv.getInt16(ptr + 0x1a, true);
    const scale = dv.getInt16(ptr + 0x1c, true);
    const dec = dv.getInt16(ptr + 0x1e, true);
    const name = readCString(bytes, ptr + 0x20, 32);
    const shortName = readCString(bytes, ptr + 0x40, 8);
    const unit = readCString(bytes, ptr + 0x48, 12);

    if (sampleCount > maxSamplesPerChannel) {
      throw new LdParseError(
        "SIZE_LIMIT_EXCEEDED",
        `Channel "${name}" sampleCount (${sampleCount}) exceeds limit (${maxSamplesPerChannel})`,
      );
    }

    if (totalSamples + sampleCount > maxTotalSamples) {
      throw new LdParseError(
        "SIZE_LIMIT_EXCEEDED",
        `Total decoded samples (${totalSamples + sampleCount}) exceeds limit (${maxTotalSamples})`,
      );
    }
    totalSamples += sampleCount;

    const sampleType = resolveSampleType(datatypeA, datasize);
    const requiredBytes = sampleCount * datasize;
    if (channelDataPtr + requiredBytes > bytes.byteLength) {
      throw new LdParseError(
        "OUT_OF_BOUNDS",
        `Channel "${name}" data range [${channelDataPtr}, ${channelDataPtr + requiredBytes}) exceeds file length (${bytes.byteLength})`,
      );
    }

    const values = decodeSamples(
      dv,
      channelDataPtr,
      sampleCount,
      sampleType,
      mul,
      scale,
      dec,
      shift,
    );

    channels.push({
      name,
      shortName,
      unit,
      freqHz,
      sampleType,
      sampleCount,
      shift,
      mul,
      scale,
      dec,
      values,
    });

    ptr = nextPtr;
  }

  return { header, channels };
}
