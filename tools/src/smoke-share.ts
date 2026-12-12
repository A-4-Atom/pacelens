import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import {
  CreateSessionResponseSchema,
  PublicSessionSummarySchema,
  SessionDataUrlResponseSchema,
  SessionStatusResponseSchema,
  decodeProcessedSession,
} from "@pacelens/core";

const apiBaseUrl = (process.env.API_BASE_URL ?? "").trim().replace(/\/+$/, "");
if (!apiBaseUrl) {
  console.error("API_BASE_URL is required");
  process.exit(1);
}

const fixturesDir = resolve(import.meta.dirname, "../../fixtures");
const ldGz = readFileSync(resolve(fixturesDir, "monza-sample.ldz"));
const ldxGz = gzipSync(readFileSync(resolve(fixturesDir, "monza-sample.ldx")));

async function main(): Promise<void> {
  console.log(`Running share pipeline smoke test against ${apiBaseUrl}...`);

  const createRes = await fetch(`${apiBaseUrl}/api/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hasLdx: true }),
  });
  if (!createRes.ok) {
    throw new Error(`POST /api/sessions failed (${createRes.status}): ${await createRes.text()}`);
  }
  const { sessionId, uploadUrls, deleteToken } = CreateSessionResponseSchema.parse(
    await createRes.json(),
  );
  console.log(`Created session ${sessionId}`);

  if (!uploadUrls.ldx) {
    throw new Error("Expected ldx upload URL when hasLdx=true");
  }

  const ldxPut = await fetch(uploadUrls.ldx, {
    method: "PUT",
    headers: {
      "x-ms-blob-type": "BlockBlob",
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "gzip",
    },
    body: ldxGz,
  });
  if (!ldxPut.ok) throw new Error(`PUT .ldx failed (${ldxPut.status})`);

  const ldPut = await fetch(uploadUrls.ld, {
    method: "PUT",
    headers: {
      "x-ms-blob-type": "BlockBlob",
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "gzip",
    },
    body: ldGz,
  });
  if (!ldPut.ok) throw new Error(`PUT .ld failed (${ldPut.status})`);

  await fetch(`${apiBaseUrl}/api/sessions/${sessionId}/process`, { method: "POST" });

  let status = "uploading";
  for (let i = 0; i < 60; i++) {
    const statusRes = await fetch(`${apiBaseUrl}/api/sessions/${sessionId}/status`);
    if (!statusRes.ok) throw new Error(`GET status failed (${statusRes.status})`);
    const body = SessionStatusResponseSchema.parse(await statusRes.json());
    status = body.status;
    if (status === "ready") break;
    if (status === "failed") throw new Error(`Processing failed: ${body.error ?? "unknown error"}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (status !== "ready") throw new Error(`Timed out waiting for ready (last status=${status})`);

  const summaryRes = await fetch(`${apiBaseUrl}/api/sessions/${sessionId}`);
  if (!summaryRes.ok) throw new Error(`GET summary failed (${summaryRes.status})`);
  const summary = PublicSessionSummarySchema.parse(await summaryRes.json());
  if (summary.meta?.venue !== "monza") {
    throw new Error(`Unexpected venue: ${summary.meta?.venue ?? "null"}`);
  }

  const dataUrlRes = await fetch(`${apiBaseUrl}/api/sessions/${sessionId}/data`);
  if (!dataUrlRes.ok) throw new Error(`GET data URL failed (${dataUrlRes.status})`);
  const { url } = SessionDataUrlResponseSchema.parse(await dataUrlRes.json());

  const binRes = await fetch(url);
  if (!binRes.ok) throw new Error(`GET processed blob failed (${binRes.status})`);
  const rawBuf = Buffer.from(await binRes.arrayBuffer());
  const buf = rawBuf[0] === 0x1f && rawBuf[1] === 0x8b ? gunzipSync(rawBuf) : rawBuf;
  const decoded = decodeProcessedSession(buf);
  if (decoded.laps.length !== 2) {
    throw new Error(`Expected 2 Monza laps, got ${decoded.laps.length}`);
  }

  const delRes = await fetch(`${apiBaseUrl}/api/sessions/${sessionId}`, {
    method: "DELETE",
    headers: { "x-delete-token": deleteToken },
  });
  if (delRes.status !== 204) throw new Error(`DELETE failed (${delRes.status})`);

  const afterDel = await fetch(`${apiBaseUrl}/api/sessions/${sessionId}`);
  if (afterDel.status !== 404) throw new Error(`Expected 404 after delete, got ${afterDel.status}`);

  console.log("Smoke test passed: upload -> process -> verify -> delete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
