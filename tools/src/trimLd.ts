import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { parseLd, parseLdx } from "@pacelens/core";

export interface TrimOptions {
  startS: number;
  endS: number;
}

const CHANNEL_STRUCT_BYTES = 124;

function formatLapTime(ms: number): string {
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec - mins * 60).toFixed(3).padStart(6, "0");
  return `${mins}:${secs}`;
}

/**
 * Trims a real MoTeC `.ld` + `.ldx` pair to `[startS, endS]` while preserving
 * all 55 channels and raw binary sample encoding.
 */
export function trimTelemetryPair(
  ldBytes: Uint8Array,
  ldxText: string,
  options: TrimOptions,
): { ld: Uint8Array; ldx: string } {
  const { startS, endS } = options;
  if (endS <= startS || startS < 0) {
    throw new Error(`Invalid trim range [${startS}, ${endS}]`);
  }

  // Validate input first using @pacelens/core
  const parsedLd = parseLd(ldBytes);
  const parsedLdx = parseLdx(ldxText);

  const srcDv = new DataView(ldBytes.buffer, ldBytes.byteOffset, ldBytes.byteLength);
  const metaPtr = parsedLd.header.metaPtr;
  const origDataPtr = parsedLd.header.dataPtr;

  interface ChannelSlice {
    origPtr: number;
    newSampleCount: number;
    origDataOffset: number;
    datasize: number;
    byteLen: number;
  }

  const slices: ChannelSlice[] = [];
  let ptr = metaPtr;
  const totalDurationS = parsedLd.channels.reduce(
    (max, ch) => Math.max(max, ch.freqHz > 0 ? ch.sampleCount / ch.freqHz : 0),
    0,
  );
  const clampedEndS = Math.min(endS, totalDurationS);

  while (ptr !== 0) {
    const nextPtr = srcDv.getUint32(ptr + 0x04, true);
    const dataOffset = srcDv.getUint32(ptr + 0x08, true);
    const sampleCount = srcDv.getUint32(ptr + 0x0c, true);
    const datasize = srcDv.getUint16(ptr + 0x14, true);
    const freqHz = srcDv.getUint16(ptr + 0x16, true);

    const chDurS = freqHz > 0 ? sampleCount / freqHz : 0;
    const isDriftingChannel = chDurS > totalDurationS * 0.99 && Math.abs(freqHz - 50) <= 1;

    let i0: number;
    let i1: number;
    if (isDriftingChannel && totalDurationS > 0) {
      i0 = Math.max(0, Math.floor((startS / totalDurationS) * sampleCount));
      i1 = Math.min(sampleCount, Math.ceil((clampedEndS / totalDurationS) * sampleCount));
    } else {
      i0 = Math.max(0, Math.floor(startS * freqHz));
      i1 = Math.min(sampleCount, Math.ceil(clampedEndS * freqHz));
    }

    const newSampleCount = Math.max(0, i1 - i0);
    slices.push({
      origPtr: ptr,
      newSampleCount,
      origDataOffset: dataOffset + i0 * datasize,
      datasize,
      byteLen: newSampleCount * datasize,
    });
    ptr = nextPtr;
  }

  const totalDataBytes = slices.reduce((sum, s) => sum + s.byteLen, 0);
  const out = new Uint8Array(origDataPtr + totalDataBytes);
  // Copy header + channel metadata tables verbatim
  out.set(ldBytes.subarray(0, origDataPtr), 0);
  const outDv = new DataView(out.buffer);

  let writeOffset = origDataPtr;
  for (const s of slices) {
    if (s.origPtr + CHANNEL_STRUCT_BYTES > origDataPtr) {
      throw new Error("Unexpected channel header location beyond dataPtr");
    }
    outDv.setUint32(s.origPtr + 0x08, writeOffset, true);
    outDv.setUint32(s.origPtr + 0x0c, s.newSampleCount, true);
    out.set(ldBytes.subarray(s.origDataOffset, s.origDataOffset + s.byteLen), writeOffset);
    writeOffset += s.byteLen;
  }

  // Shift beacons in .ldx to trimmed timeline
  const startUs = startS * 1e6;
  const endUs = clampedEndS * 1e6;
  const keptBeaconsUs = parsedLdx.beaconsUs
    .filter((b) => b >= startUs && b <= endUs)
    .map((b) => b - startUs);

  const lapTimesMs: number[] = [];
  for (let i = 1; i < keptBeaconsUs.length; i++) {
    const prev = keptBeaconsUs[i - 1] ?? 0;
    const curr = keptBeaconsUs[i] ?? 0;
    lapTimesMs.push(Math.round((curr - prev) / 1000));
  }

  let fastestTimeMs = lapTimesMs[0] ?? 0;
  let fastestLap = 1;
  for (let i = 1; i < lapTimesMs.length; i++) {
    const t = lapTimesMs[i] ?? Infinity;
    if (t < fastestTimeMs) {
      fastestTimeMs = t;
      fastestLap = i + 1;
    }
  }

  const markerLines = keptBeaconsUs
    .map(
      (us, idx) =>
        `     <Marker Version="100" ClassName="BCN" Name="${idx}, id=99" Flags="13" Time="${us.toExponential(17)}"/>`,
    )
    .join("\n");

  const totalLaps = Math.max(1, keptBeaconsUs.length + 1);
  const fastestStr = fastestTimeMs > 0 ? formatLapTime(fastestTimeMs) : "0:00.000";

  const trimmedLdx = `<?xml version="1.0"?>
<LDXFile Locale="English_India.1252" DefaultLocale="C" Version="1.6">
 <Layers>
  <Layer>
   <MarkerBlock>
    <MarkerGroup Name="Beacons" Index="0">
${markerLines}
    </MarkerGroup>
   </MarkerBlock>
   <RangeBlock/>
  </Layer>
  <Details>
   <String Id="Total Laps" Value="${totalLaps}"/>
   <String Id="Fastest Time" Value="${fastestStr}"/>
   <String Id="Fastest Lap" Value="${fastestLap}"/>
  </Details>
 </Layers>
</LDXFile>
`;

  return { ld: out, ldx: trimmedLdx };
}

function runCli(): void {
  const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const srcLd = resolve(rootDir, "fixtures-large/monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ld");
  const srcLdx = resolve(
    rootDir,
    "fixtures-large/monza-honda_nsx_gt3_evo-6-2026.12.08-14.07.16.ldx",
  );

  if (!existsSync(srcLd) || !existsSync(srcLdx)) {
    throw new Error("Source Monza logs not found in fixtures-large/");
  }

  const ldBytes = readFileSync(srcLd);
  const ldxText = readFileSync(srcLdx, "utf-8");

  // Keep 2 timed laps (laps 5 & 6 from full log: 564.925s -> 812.124s) with a 6s lead-in
  const trimmed = trimTelemetryPair(ldBytes, ldxText, { startS: 558.5, endS: 813.0 });

  const outDir = resolve(rootDir, "fixtures");
  mkdirSync(outDir, { recursive: true });
  const outLdGz = resolve(outDir, "monza-sample.ldz");
  const outLdx = resolve(outDir, "monza-sample.ldx");

  const gz = gzipSync(trimmed.ld, { level: 9 });
  writeFileSync(outLdGz, gz);
  writeFileSync(outLdx, trimmed.ldx, "utf-8");

  console.log(
    `Wrote ${outLdGz} (${(trimmed.ld.byteLength / 1024 / 1024).toFixed(2)} MB raw -> ${(gz.byteLength / 1024 / 1024).toFixed(2)} MB gz) and ${outLdx} (${trimmed.ldx.length} B)`,
  );
}

const isEntry =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  runCli();
}
