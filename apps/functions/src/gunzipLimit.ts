import type { Readable } from "node:stream";
import { createGunzip } from "node:zlib";

export class SizeLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SizeLimitError";
  }
}

/**
 * Decompresses a gzip stream while enforcing a strict maximum output byte budget.
 * Aborts and destroys both streams immediately if the limit is exceeded (gzip bomb protection).
 */
export async function gunzipWithLimit(input: Readable, maxBytes: number): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    const gunzip = createGunzip();
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      input.destroy();
      gunzip.destroy();
      reject(err);
    };

    input.on("error", (err) => fail(err instanceof Error ? err : new Error(String(err))));
    gunzip.on("error", (err) => fail(err instanceof Error ? err : new Error(String(err))));

    gunzip.on("data", (chunk: Buffer) => {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        fail(
          new SizeLimitError(
            `Decompressed payload exceeds ${maxBytes} byte limit (${totalBytes} bytes)`,
          ),
        );
        return;
      }
      chunks.push(chunk);
    });

    gunzip.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(new Uint8Array(Buffer.concat(chunks, totalBytes)));
    });

    input.pipe(gunzip);
  });
}
