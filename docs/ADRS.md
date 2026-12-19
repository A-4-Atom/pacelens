# Architecture Decision Records (ADRs)

Short records of key architectural choices in PaceLens and the trade-offs behind them.

---

## ADR-001 — Browser-First Parsing in a Web Worker (Upload on Share Only)

- **Context:** ACC `.ld` logs are commonly 15–30 MB per stint. Uploading every dropped file to a backend server before rendering would add latency, bandwidth cost, and privacy friction.
- **Decision:** Parse `.ld` and `.ldx` binaries locally in a dedicated browser Web Worker ([telemetry.worker.ts](../apps/web/src/worker/telemetry.worker.ts)) using zero-copy `Transferable` typed arrays. Raw files stay in browser memory (`SessionContext` clones buffers before transfer) until the driver explicitly clicks **Share**.
- **Consequences:** Local analysis takes under ~1.5 s on 20 MB logs with zero backend spend; refresh clears local-only sessions unless shared.

## ADR-002 — Runtime-Agnostic `@pacelens/core` and Binary `PLSB` v1 Codec

- **Context:** The same MoTeC parser and analysis math must run inside browser Web Workers (`v0.1`+) and inside Azure Functions (`v0.2`+) when processing shared blobs.
- **Decision:** Keep [packages/core/src](../packages/core/src) strictly free of `node:*` APIs (using only `DataView`, `Uint8Array`, `Float32Array`, and `TextDecoder`) and serialize processed distance-grid telemetry into a compact custom binary format (`PLSB` v1, [processedSession.ts](../packages/core/src/codec/processedSession.ts)) gzipped in Blob Storage.
- **Consequences:** Zero drift between client preview and `/s/:id` shared views; processed blobs are ~5–10× smaller than JSON and decode directly into typed arrays.

## ADR-003 — GPS-Free Track Reconstruction via `ROTY` + `SPEED` Integration

- **Context:** Assetto Corsa Competizione MoTeC `.ld` logs do not include GPS coordinates (`Lat`/`Lon`).
- **Decision:** Integrate yaw rate (`ROTY` in `rad/s`) and `SPEED` (`m/s`) over the best timed lap ([track/index.ts](../packages/core/src/track/index.ts)), then distribute residual `(endX, endY)` drift linearly across the lap so the circuit closes cleanly.
- **Consequences:** Produces an accurate schematic track map for cursor tracking, corner lookup, and `Gain / loss` overlays without external track databases. Not intended for racing-line centimeter precision.

## ADR-004 — Direct-to-Blob SAS Uploads + Event Grid + Cosmos DB Serverless

- **Context:** Proxying 20 MB raw uploads through an HTTP API container ties up API memory and doubles bandwidth.
- **Decision:** `POST /api/sessions` creates a Cosmos metadata record (`status: "uploading"`) and mints 15-minute write-only **user-delegation SAS URLs** via Managed Identity. The browser gzips `.ldx` then `.ld` directly to Blob Storage; BlobCreated triggers Event Grid → Azure Function (`processTelemetryBlob`), which verifies/parses `@pacelens/core`, writes `processed/<id>.plsb.gz`, and marks the session `ready` ([V02_SHARE_PLAN.md](V02_SHARE_PLAN.md)).
- **Consequences:** API stays lightweight and stateless; uploads bypass API throughput limits; Event Grid decouples processing retries and dead-letter handling.

## ADR-005 — Scale-to-Zero Compute and Path-Filtered OIDC CI/CD

- **Context:** Running PaceLens as an open-source portfolio project on a tight budget (\$5/mo alert on Azure for Students) requires minimal idle spend and fast deploys.
- **Decision:** Deploy `apps/api` on Azure Container Apps (`WorkloadProfiles` Consumption, `minReplicas: 0`), `apps/functions` on Linux Consumption (`Y1`), Cosmos DB in serverless mode with 30-day `ttl`, Blob Storage with a 30-day lifecycle policy, and deploy via GitHub Actions OIDC with path-based target filtering ([ci.yml](../.github/workflows/ci.yml)).
- **Consequences:** Near-zero idle cost and fast targeted deployments (e.g. web-only changes skip Bicep, Container Apps, and Functions). Trade-off: first cold share request takes ~10–12 s while Container Apps + Functions warm up.
