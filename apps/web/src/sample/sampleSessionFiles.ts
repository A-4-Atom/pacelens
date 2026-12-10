import sampleLdZUrl from "../../../../fixtures/monza-sample.ldz?url";
import sampleLdxXml from "../../../../fixtures/monza-sample.ldx?raw";

async function gunzipBuffer(gzBuffer: ArrayBuffer): Promise<ArrayBuffer> {
  const header = new Uint8Array(gzBuffer, 0, Math.min(2, gzBuffer.byteLength));
  // If already decompressed by an intermediary, return as-is
  if (header[0] !== 0x1f || header[1] !== 0x8b) {
    return gzBuffer;
  }
  const ds = new DecompressionStream("gzip");
  const decompressedStream = new Response(gzBuffer).body?.pipeThrough(ds);
  if (!decompressedStream) {
    throw new Error("Browser failed to decompress sample telemetry stream");
  }
  return new Response(decompressedStream).arrayBuffer();
}

/**
 * Fetches and decompresses the bundled trimmed Monza ACC `.ld` + `.ldx` sample session.
 */
export async function loadSampleTelemetryFiles(): Promise<{
  ldName: string;
  ldxName: string;
  ldBuffer: ArrayBuffer;
  ldxBuffer: ArrayBuffer;
}> {
  const ldRes = await fetch(sampleLdZUrl);
  if (!ldRes.ok) {
    throw new Error(`Failed to fetch bundled Monza sample telemetry (${ldRes.status})`);
  }
  const ldGzBuffer = await ldRes.arrayBuffer();
  const ldBuffer = await gunzipBuffer(ldGzBuffer);
  const ldxBuffer = new TextEncoder().encode(sampleLdxXml).buffer;

  return {
    ldName: "monza-sample-nsx_gt3_evo.ld",
    ldxName: "monza-sample-nsx_gt3_evo.ldx",
    ldBuffer,
    ldxBuffer,
  };
}
