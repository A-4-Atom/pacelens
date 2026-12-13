# PaceLens `v0.2` (Phase 4) — Shareable Sessions Implementation Plan

> Self-contained execution plan for building and deploying `v0.2` shareable `/s/:id` sessions (**Status: Complete & Live**).  
> Read [CONTEXT.md](CONTEXT.md), [architecture.svg](architecture.svg), and `.agents/skills/pacelens-azure-pipeline/SKILL.md`.

---

## Locked Architectural Decisions

| Decision                   | Choice                                            | Notes                                                                                                                                   |
| -------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **Metadata database**      | Azure Cosmos DB for NoSQL (**serverless**)        | DB `pacelens`, container `sessions`, partition key `/id`, 30-day `ttl` enabled                                                          |
| **IaC tool**               | **Bicep**                                         | `infra/main.bicep` + `infra/modules/*` (`dev` & `prod` parameter files)                                                                 |
| **Backend Azure region**   | **`eastasia`** (+ **`indiasouthcentral`** Cosmos) | Student subscription policy disallowed `centralindia`; `eastasia` hosts compute/storage and `indiasouthcentral` hosts Cosmos serverless |
| **Prod API `minReplicas`** | **`0`**                                           | Scale-to-zero to preserve Student credits (~1–3 s cold start; tunable later)                                                            |
| **Dev & deploy order**     | **Local stack first, Azure deploy at the end**    | Build & E2E test with `docker-compose.yml` + Azurite before provisioning Azure resources                                                |
| **Auth scope**             | **None in `v0.2`**                                | Unguessable UUIDv4 IDs + hashed `deleteToken` (`v0.3` adds login & `My sessions`)                                                       |

---

## Security & Reliability Rules (Must Preserve)

1. **Two-file upload race prevention:** Client gzips and `PUT`s `.ldx` **first** (if present), awaits completion, then `PUT`s `.ld` to canonical names `raw/<sessionId>/telemetry.ldx.gz` and `raw/<sessionId>/telemetry.ld.gz`. Event Grid `BlobCreated` filters strictly to `.ld.gz`. Function handles missing `.ldx` (`404`) as approximate fallback.
2. **Decompression bomb protection:** Function checks `blobProperties.contentLength` before downloading, then streams through gunzip with a hard byte counter aborting above limits (`.ld` <= 80 MB, `.ldx` <= 64 KB).
3. **Parser memory amplification budget:** Reuse `parseLd` with `DEFAULT_MAX_TOTAL_SAMPLES` (`25_000_000`) and `maxChannels` / `maxSamplesPerChannel`.
4. **Storage CORS & RBAC:**
   - Blob service CORS allows `PUT`, `GET`, `OPTIONS` from the SWA origin and `localhost`, allowing `x-ms-blob-type`, `content-type`, `content-encoding`.
   - API Managed Identity gets `Storage Blob Delegator` (to mint user-delegation SAS) + `Storage Blob Data Contributor` (for immediate `DELETE /api/sessions/:id` blob cleanup) + `Cosmos DB Built-in Data Contributor`.
   - Function Managed Identity gets `Storage Blob Data Contributor` + `Cosmos DB Built-in Data Contributor`.
5. **Processed blob encoding:** Function uploads `processed/<sessionId>/session.bin` with `Content-Type: application/octet-stream` and `Content-Encoding: gzip` so browser `fetch()` decompresses transparently.
6. **SWA Free tier + CORS:** Static Web Apps Free tier cannot link Container Apps as a BYO backend; browser calls Container Apps API origin directly with Fastify CORS enabled.
7. **Local dev parity:** Azurite does **not** emulate Event Grid. Keep the processor a pure `processSession(sessionId)` handler; in `PACELENS_STORAGE=local`, trigger it via a local HTTP/Queue endpoint.

---

## Step-by-Step Build Plan

### Step 1 — Shared Contracts & Processed Blob Serialization (`packages/core`)

- [ ] Add Zod schemas in `packages/core/src/schema/` for:
  - `CreateSessionRequest` (`{ hasLdx: boolean }`) & `CreateSessionResponse` (`sessionId`, `uploadUrls: { ld: string; ldx?: string }`, `deleteToken`)
  - `SessionStatusResponse` (`uploading` | `processing` | `ready` | `failed`, `error?: string`)
  - `SessionSummary` (Cosmos document shape: `id`, `schemaVersion`, `status`, `createdAt`, `ttl`, `ownerId`, `deleteTokenHash`, `meta`, `stats`, `laps`, `insights`, `dataBlob`)
  - `SessionDataUrlResponse` (`{ url: string; expiresAt: string }`)
- [ ] Implement compact binary/JSON encoder & decoder (`encodeProcessedSession` / `decodeProcessedSession`) for `processed/<id>/session.bin` (header manifest + typed arrays for track `x`/`y` and per-lap `timeS`, `speedKmh`, `throttlePct`, `brakePct`, `steerDeg`, `gear`, `latG`, `lonG`, `brakingZones`).
- [ ] Round-trip unit tests in `packages/core/tests/` verifying `Session` -> `encodeProcessedSession` -> `decodeProcessedSession` matches identically (tested with Monza & Red Bull Ring fixtures).

**Done when:** `pnpm --filter @pacelens/core test` passes round-trip serialization & schema tests with zero `node:*` imports in `src/`.

---

### Step 2 — Fastify API (`apps/api`)

- [ ] Scaffold `apps/api` (`@pacelens/api`) with Fastify + Zod + TypeScript (`Dockerfile` multi-stage build for Container Apps).
- [ ] Storage & DB abstraction layer (`PACELENS_STORAGE=azure | local`):
  - Azure mode: `DefaultAzureCredential` -> Blob user-delegation SAS (`15 min` write-only for raw uploads, short-lived read SAS for processed blob) + Cosmos DB serverless (`/id`).
  - Local mode: Azurite Blob connection + local in-memory/file-backed Cosmos store (or Cosmos emulator) + local processor trigger hook.
- [ ] Endpoints:
  - `GET /health`
  - `POST /api/sessions` — rate-limited, creates `status: "uploading"` record (`ttl: 2592000`), stores SHA-256 `deleteTokenHash`, returns UUIDv4 `sessionId`, write-only SAS URLs, and one-time `deleteToken`.
  - `GET /api/sessions/:id/status` — point read (`id`, `/id`), rate-limited.
  - `GET /api/sessions/:id` — returns public summary (strip `deleteTokenHash` and internal fields).
  - `GET /api/sessions/:id/data` — returns short-lived read SAS URL when `status === "ready"`.
  - `DELETE /api/sessions/:id` — checks `deleteToken` header/body against `deleteTokenHash`, deletes Cosmos item + `raw/<id>/*` and `processed/<id>/*` blobs.
- [ ] Strict Fastify CORS (`CORS_ORIGIN`), helmet/security headers, and API unit/integration tests (Vitest + `fastify.inject`).

**Done when:** API endpoints pass all unit/integration tests locally with Zod validation and `PACELENS_STORAGE=local`.

---

### Step 3 — Azure Functions Processor (`apps/functions`)

- [ ] Scaffold `apps/functions` (`@pacelens/functions`, Azure Functions v4 Node/TypeScript programming model).
- [ ] Implement pure `processSession(sessionId, deps)`:
  - Reads `raw/<id>/telemetry.ld.gz` (and `telemetry.ldx.gz` if present).
  - Enforces pre-download `contentLength` check and byte-limited streaming gunzip (`80 MB` `.ld`, `64 KB` `.ldx`).
  - Runs `analyzeSession(ldBytes, ldxBytes)` -> `encodeProcessedSession(session)`.
  - Uploads `processed/<id>/session.bin` with `Content-Type: application/octet-stream` and `Content-Encoding: gzip`.
  - Idempotently upserts Cosmos item (`status: "ready"`, summary fields) or sets `status: "failed"` + sanitized error reason on invalid/corrupt uploads (and deletes invalid raw blobs).
- [ ] Triggers:
  - Event Grid `BlobCreated` trigger (production, filtered to `.ld.gz`).
  - Local HTTP trigger (`POST /api/local/process/:id`, enabled only when `PACELENS_STORAGE=local`).
  - Timer trigger (hourly): marks sessions stuck in `uploading` for `> 1h` as `failed` and deletes orphaned `raw/` blobs.
- [ ] Unit tests for idempotency, missing `.ldx` fallback, oversized/gzip-bomb rejection, and corrupt `.ld` handling.

**Done when:** Processor tests pass locally, including gzip-bomb rejection and Monza/Red Bull Ring end-to-end processing.

---

### Step 4 — Frontend Share & `/s/:id` Viewer (`apps/web`, `packages/ui`, `docker-compose.yml`)

- [ ] Add `@tanstack/react-query` to `apps/web` for status polling and shared session caching.
- [ ] Update `SessionHeader` (`packages/ui`) and `SessionPage`:
  - Enable **Share** button (keep raw files in browser until clicked).
  - Gzip `.ldx` (if loaded) and `.ld` with `CompressionStream`, `PUT` `.ldx` first then `.ld` to Blob SAS URLs.
  - Poll `GET /api/sessions/:id/status` with sync status chip (`Uploading…` -> `Processing…` -> `Ready`), copyable `/s/:id` link, and store `deleteToken` in `localStorage`.
- [ ] Add `/s/:id` (`SharedSessionPage`) and `/privacy` (`PrivacyPage`):
  - Fetches `GET /api/sessions/:id` + `GET /api/sessions/:id/data`, downloads & decodes `session.bin` (auto-gunzipped by browser), renders the shared `TrackMap`, `uPlot` `TraceCharts`, `LapTable`, `ZonesTable`, `InsightsList`.
  - Shows unlisted-link notice and **Delete** button (when `deleteToken` is present in `localStorage` for that `sessionId`).
- [ ] Add `docker-compose.yml` (Azurite + `apps/api` + `apps/functions` + Azurite CORS init + `apps/web`) and Playwright E2E test verifying local **Drop -> Share -> Open `/s/:id` -> Delete**.

**Done when:** Full local Share flow works end-to-end in the browser via `docker compose` / Azurite and passes Playwright E2E.

---

### Step 5 — Bicep Infrastructure & Azure Deployment (`infra/`, `.github/workflows/ci.yml`)

- [ ] Pre-flight: check Student subscription quota & resource availability in `centralindia` (`az provider show` / test deploy).
- [ ] Author Bicep (`infra/main.bicep` + modules + `dev`/`prod` `.bicepparam` files):
  - Storage Account (`raw/`, `processed/`, `deadletter/`, CORS rules, 30-day lifecycle delete)
  - Cosmos DB Account (serverless, DB `pacelens`, container `sessions`, `/id`, TTL enabled)
  - Log Analytics Workspace + Application Insights (OpenTelemetry `sessionId` tracing)
  - Key Vault (RBAC mode)
  - Container Registry (`Basic` SKU)
  - Container Apps Environment + API Container App (`minReplicas: 0`, Managed Identity + `AcrPull`, `Storage Blob Delegator`, `Storage Blob Data Contributor`, `Cosmos DB Built-in Data Contributor`)
  - Azure Functions App (`Consumption` or `Flex Consumption` in `centralindia`, Managed Identity + `Storage Blob Data Contributor`, `Cosmos DB Built-in Data Contributor`)
  - Event Grid System Topic + Subscription (`BlobCreated` on `raw/`, `subjectEndsWith: "/telemetry.ld.gz"`, dead-letter to `deadletter/`)
- [ ] Configure GitHub OIDC federated credentials (`Contributor` on RG + `AcrPush` on ACR).
- [ ] Extend `.github/workflows/ci.yml` with `deploy-infra`, `deploy-api`, `deploy-functions`, `deploy-web` (`VITE_API_BASE_URL`), and a post-deploy cloud smoke test (upload trimmed Monza fixture -> poll until `ready` -> verify `/s/:id` -> delete).

**Done when:** You can share a session from the live SWA URL, open `/s/<id>` in an incognito window, see the exact analysis, and delete it—with idle cost near \$0.
