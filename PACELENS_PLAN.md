# PaceLens — Project Plan

> An open-source, browser-based telemetry analyzer for Assetto Corsa Competizione (ACC).
> Drop in your MoTeC `.ld` + `.ldx` files and see **where you are losing time** in seconds — no MoTeC i2 setup.

---

## 1. Summary

| | |
|---|---|
| **Problem** | MoTeC i2 is powerful but needs workspace installs, manual folder copying and expertise. Most drivers just want to know where they lose time. |
| **Solution** | A web app that parses ACC logs in the browser, shows laps, a track map with playback, traces and braking zones instantly, and lets users share a session by link. |
| **Language** | TypeScript everywhere (browser, API, Azure Functions). |
| **Key idea** | One shared `@pacelens/core` package runs in the browser (instant preview) **and** in an Azure Function (authoritative processing for shared sessions). |
| **Upload policy** | Nothing leaves the browser until the user clicks **Share**. |
| **Goals** | (1) fast for users, (2) learn Azure properly, (3) a strong resume project. |

### Non-goals (for now)
- Other sims (iRacing, AC, rFactor) — design the core so adding an importer is easy, but ship ACC first.
- Real-time live telemetry.
- Setup/engineering tools like FFTs and damper histograms (maybe later).
- Anything that needs GPS (ACC logs have none).

---

## 2. What the ACC data looks like (verified on a real Monza log)

ACC's built-in telemetry recording (Setup → Electronics → telemetry laps) writes a MoTeC `.ld` plus a `.ldx` into `Documents\Assetto Corsa Competizione\MoTeC`.

| Fact | What the parser must do |
|---|---|
| `.ld` is binary, fixed layout, ~20 MB for 7 laps | Read with `DataView`/typed arrays only (no Node `Buffer`) so it runs in browsers too. |
| 55 channels at mixed rates: 200 Hz (suspension, wheel speed, bump stops), 100 Hz (lap beacon), 60 Hz (speed, throttle, brake, steering, RPM, clutch), 20 Hz (G, yaw rate, gear, TC, ABS, tyre and brake temps), 50 Hz (`EN_*`, `TIME`) | Resample onto a common timeline. |
| 50 Hz `EN_*` and `TIME` channels run on a drifting timebase (989 s vs 934 s for everything else) | **Ignore them.** |
| `LAP_BEACON` inside the `.ld` is all zeros | Lap boundaries come from the **`.ldx`** `<Beacons>` (microseconds). Fall back to detection only if no `.ldx`, and flag laps as approximate. |
| `.ldx` also holds total laps, fastest lap and fastest time | Use for cross-checks. |
| Header contains venue and vehicle (e.g. `monza`, `NSX GT3 EVO`) and date/time; driver is blank | Read car and track from the header, not the filename. |
| `G_LAT` / `G_LON` are labelled m/s² but the values are already in g | Treat as g (matches i2's 2.32 g peak). |
| `SPEED` and wheel speeds are m/s | Convert to km/h for display. |
| Steering angle is steering-wheel degrees | Divide by 11 for road-wheel angle (MoTeC workspace convention). |
| `GEAR` is 0–6, no offset | Use as is. |
| Some channels are float16 | Implement a half-float decoder (JS has no universal `Float16Array`). |
| No GPS | Build the track outline by integrating yaw rate (`ROTY`) and speed over a lap, force the loop closed, and detect direction from the sign of total turn. Tested: total turn per lap ≈ −360°, laps overlay within tens of metres. |
| Distance channel missing | Integrate speed; normalise each lap to the track length (Monza ≈ 5793 m). Expect ≈0.5% error. |

Validation: my reference parser matched MoTeC i2 on top speed, per-corner minimum speeds and peak lateral g, and the `.ldx` lap times matched i2 exactly.

---

## 3. Scope by release

| Release | Contents |
|---|---|
| **v0.1 — Local analyzer** | Browser-only. Home with drop zone and sample session, session page (summary, map with playback, laps, traces, braking zones, rule-based insights), help page. Deployed as a static site. |
| **v0.2 — Share** | "Share" button → upload to Azure → processed in a Function → `/s/<id>` link anyone can open. Status chip, delete option, expiry. |
| **v0.3 — Accounts** | Sign-in, "My sessions" list. |
| **v1.0 — Analyzer depth** | Corner-by-corner time loss, gain/loss map mode, braking comparison per corner, driving-style card, consistency view, theoretical best lap, compare with a second file. |
| **Later** | Setup view (brake temps, tyre pressures, bump-stop usage), more sims, optional AI-worded tips on top of rule-based numbers. |

---

## 4. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Monorepo | pnpm workspaces | Shared TypeScript packages, one lockfile. |
| Language | TypeScript (strict) | One language across browser, API and Functions. |
| Core library | `@pacelens/core`, plain TS, zero runtime dependencies | Runs in Web Worker, Node and Functions. Tested with Vitest. |
| Frontend | Vite + React + React Router + Tailwind CSS | Simple static build, easy Web Worker support, client-side routes like `/s/:id`. If share-link preview cards are wanted later, add one small server route. |
| Charts | uPlot for time-series traces; HTML canvas for the track map | Fast with large arrays; no heavy chart library. |
| Data fetching | TanStack Query | Polling status, caching summaries. |
| Parsing off the main thread | Web Worker, typed arrays via transferables | UI stays responsive. |
| API | Fastify + Zod on Azure Container Apps | Typed request/response validation, small container. |
| Processing | Azure Functions (Node, TypeScript) | Event-driven, scales to zero. |
| Storage | Azure Blob Storage | Raw uploads and compact processed data. |
| Database | Azure Cosmos DB for NoSQL (serverless) | Session summaries, status, TTL. (Simpler alternative: JSON in Blob.) |
| Events | Azure Event Grid | BlobCreated → Function. |
| Identity | Managed Identity everywhere; Entra External ID for end users (v0.3) | No passwords or keys in code. Check current docs: Azure AD B2C is being replaced by Entra External ID. |
| Secrets | Azure Key Vault | Anything that can't be identity-based. |
| Observability | OpenTelemetry → Application Insights / Azure Monitor | One `sessionId` traced end to end. |
| IaC | Bicep | Azure-native; pick one tool and stick to it. |
| CI/CD | GitHub Actions with OIDC to Azure | No stored cloud credentials. |
| Tests | Vitest (unit/golden), Playwright (end-to-end) | |
| Local dev | Azurite (storage emulator), Cosmos emulator or in-memory fake, `docker compose` | Run everything offline; also the self-host path. |

---

## 5. Repository layout

```text
pacelens/
├─ packages/
│  ├─ core/            # parser, analysis, schemas — no runtime deps
│  │  ├─ src/ld/       # .ld header + channel decoding (DataView, float16)
│  │  ├─ src/ldx/      # .ldx XML beacons
│  │  ├─ src/normalize/# unit fixes, resampling, channel aliases
│  │  ├─ src/laps/     # lap segmentation (+ fallback detection)
│  │  ├─ src/track/    # yaw-based track builder
│  │  ├─ src/analysis/ # braking zones, corners, delta, stats, insights
│  │  └─ src/schema/   # Zod schemas + schemaVersion
│  └─ ui/              # shared React components (map, charts, tables)
├─ apps/
│  ├─ web/             # Vite + React app
│  ├─ api/             # Fastify API (Container Apps)
│  └─ functions/       # Azure Functions processor
├─ infra/              # Bicep modules + parameter files
├─ fixtures/           # small trimmed logs for tests (see note below)
├─ tools/              # fixture generator (trims .ld/.ldx), scripts
├─ docs/               # ADRs, architecture diagram, runbook
├─ .github/workflows/  # CI, deploy
└─ docker-compose.yml  # local/self-host stack
```

> **Fixtures:** a full 20 MB log shouldn't live in plain git. A script in `tools/` trims a log to 1–2 laps and drops the 200 Hz suspension channels (about 1–2 MB), and only those trimmed files are committed. Keep full logs in a gitignored `fixtures-large/` folder for local-only tests.

---

## 6. System design

### 6.1 Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React UI (Vite)"]
    W["Web Worker<br/>@pacelens/core"]
  end
  SWA["Static Web Apps<br/>hosts the UI"]
  API["Container Apps<br/>Fastify API"]
  BLOB[("Blob Storage<br/>raw and processed")]
  EG["Event Grid"]
  FN["Azure Functions<br/>processor"]
  COSMOS[("Cosmos DB<br/>session summaries")]
  KV["Key Vault"]
  MON["Azure Monitor<br/>App Insights"]
  ACR["Container Registry<br/>API image"]
  GH["GitHub Actions<br/>OIDC"]

  UI --> SWA
  UI <--> W
  UI -->|"create session, status, summary, read URL"| API
  UI -->|"PUT raw files via SAS"| BLOB
  UI -->|"GET processed data"| BLOB
  BLOB -->|"BlobCreated"| EG
  EG --> FN
  FN -->|"write processed"| BLOB
  FN -->|"upsert summary"| COSMOS
  API --> COSMOS
  API -.-> KV
  API -.-> MON
  FN -.-> MON
  GH -->|"push image (AcrPush)"| ACR
  ACR -->|"pull (AcrPull)"| API
  GH -.->|"deploy UI, Bicep, Function"| SWA
```

A standalone diagram is also provided as `architecture.svg`.

**Build and deploy path:** GitHub Actions builds the API image and pushes it to Azure Container Registry (identity needs `AcrPush`). The Container App pulls it using its managed identity (`AcrPull`). The web UI and the Function deploy directly, with no registry involved.

### 6.2 Flows

**A. Local preview (no network)**
1. User drops `.ld` and `.ldx` on the home page.
2. The files go to a Web Worker running `@pacelens/core`.
3. The worker returns lap list, distance-resampled traces, track outline, braking zones and insights.
4. UI renders the session at `/session`. Nothing is uploaded.

**B. Share (after the user clicks Share)**

```mermaid
sequenceDiagram
  actor U as Driver
  participant B as Browser (UI + Worker)
  participant A as API
  participant S as Blob Storage
  participant E as Event Grid
  participant F as Function
  participant C as Cosmos DB
  U->>B: Drop .ld and .ldx
  B->>B: Parse in Web Worker
  B-->>U: Instant analysis (local)
  U->>B: Click Share
  B->>A: POST /api/sessions
  A-->>B: sessionId, write-only SAS URLs, deleteToken
  B->>S: PUT .ldx first (direct, gzipped)
  B->>S: PUT .ld (direct, gzipped)
  S->>E: BlobCreated (.ld only)
  E->>F: trigger
  F->>S: read raw files
  F->>F: parse and analyze (same core)
  F->>S: write processed data
  F->>C: upsert summary, status = ready
  B->>A: GET status (poll)
  A->>C: read
  A-->>B: ready and share link
```

**C. Open a share link**
1. Browser opens `/s/<id>`.
2. UI calls `GET /api/sessions/:id` (summary from Cosmos) and fetches the processed data blob via a short-lived read URL.
3. The same analysis components render it. No parsing needed.

### 6.3 `@pacelens/core` pipeline

```text
bytes (.ld, .ldx)
  → parseLd      header, channel table, decoded arrays
  → parseLdx     beacons → lap boundaries
  → normalize    unit fixes, drop EN_*/TIME, common timeline
  → segmentLaps  from beacons (fallback: detection, flagged)
  → distanceAxis integrate speed, normalise to lap length
  → resample     every lap onto the same distance grid (e.g. every 5 m)
  → buildTrack   yaw + speed → x/y, close loop, detect direction
  → analyze      braking zones, corner min speeds, delta vs best, stats
  → insights     rule-based tips
  → Session      validated by Zod, stamped with schemaVersion
```

Rules for the core:
- No Node-only APIs. Use `DataView`, `Uint8Array`, `TextDecoder`.
- Pure functions in, plain data out. Easy to test and to run in a Worker or a Function.
- Return typed arrays (not huge JSON) for traces.
- Build the track outline from one clean, complete timed lap (not an out-lap, in-lap or a lap with an off).

### 6.4 Data models

**Cosmos DB item (summary)**

```json
{
  "id": "b7c1…random-uuid",
  "schemaVersion": 1,
  "status": "ready",
  "createdAt": "2026-12-09T10:00:00Z",
  "ttl": 2592000,
  "ownerId": null,
  "deleteTokenHash": "…",
  "car": "NSX GT3 EVO",
  "track": "monza",
  "recordedAt": "2026-12-08T14:07:16Z",
  "laps": [{ "n": 2, "timeMs": 128562, "approx": false }],
  "bestLap": 5,
  "stats": { "topSpeedKmh": 269, "avgSpeedKmh": 169 },
  "zones": [{ "distM": 730, "entryKmh": 268, "minKmh": 78 }],
  "dataBlob": "processed/b7c1…/session.bin.gz"
}
```

**Partition key:** `/id`. Session reads are cheap point reads. "My sessions" (v0.3) becomes a small cross-partition query, which is fine at this scale. Decide before deploying, because the key can't be changed later.

**Processed blob** (what share-link viewers download)
- A small manifest (JSON) plus typed arrays, gzipped. Upload it with `Content-Encoding: gzip` so browsers decompress it automatically on `fetch()`.
- Per lap, on a 5 m distance grid: time, speed, throttle, brake, steering, gear, lateral g, longitudinal g.
- Plus the track x/y arrays.
- Rough size: ~100–200 KB for a 7-lap session (vs ~20 MB raw). Measure it, it depends on resolution.

### 6.5 API (Container Apps)

| Method & path | Purpose |
|---|---|
| `POST /api/sessions` | Create a session record (`status: uploading`), return `sessionId`, two write-only SAS URLs (15 min; the client uploads the `.ldx` first, then the `.ld`), and a one-time `deleteToken`. |
| `GET /api/sessions/:id/status` | `uploading`, `processing`, `ready` or `failed` (+ reason). |
| `GET /api/sessions/:id` | Summary from Cosmos. |
| `GET /api/sessions/:id/data` | Short-lived read URL for the processed blob. |
| `DELETE /api/sessions/:id` | Delete with `deleteToken` (or owner, once auth exists). |
| `GET /api/me/sessions` | (v0.3) list for a signed-in user. |

All inputs validated with Zod. IDs are random UUIDv4 (unguessable). Rate-limit create and status.

### 6.6 Status lifecycle

`uploading` → `processing` → `ready` or `failed`. A timer-triggered Function marks sessions stuck in `uploading` for over 1 hour as `failed` and deletes their blobs (it needs Blob Data Contributor and Cosmos data access).

### 6.7 Performance budgets (measure these, don't assume)

| Step | Budget |
|---|---|
| Parse a 20 MB `.ld` in a Worker | < 500 ms |
| Whole local analysis incl. track | < 1.5 s |
| First chart paint after parse | < 300 ms |
| Open a share link (summary + data) | < 1 s on broadband |
| Share pipeline end to end | < 10 s for a 7-lap file |

Reading the file itself is cheap (a reference implementation with zero-copy array views took ~30 ms). The unknowns are lap splitting, track building and corner detection in JS, so benchmark those early.

### 6.8 Security and privacy
- **SAS design:** user-delegation SAS (via Managed Identity, no account keys), scoped to one blob name, write-only, 15 min expiry. SAS cannot cap file size, so the Function checks size and structure first and deletes anything invalid. Enforce limits (e.g. `.ld` ≤ 80 MB, `.ldx` ≤ 64 KB). Because files are gzipped, also guard against **decompression bombs**: check the blob's `contentLength` first, then decompress through a stream that counts bytes and aborts the moment the limit is exceeded.
- **Untrusted binary parsing:** bounds-check every offset and length, cap channel count and sample counts, time-box processing, fail closed.
- **Share links:** "unlisted" means anyone with the link can view. Use 128-bit random IDs, show a notice in the UI, offer Delete, expire after 30 days by default (Cosmos TTL + Blob lifecycle policy).
- **Web:** strict CORS, security headers (CSP, `X-Content-Type-Options`), no secrets in the browser.
- **Privacy:** collect only what's needed; no analytics beyond basic metrics; publish a short privacy page.

### 6.9 Reliability
- Event Grid delivers **at least once** → the Function must be **idempotent** (keyed by `sessionId`; re-processing overwrites the same output).
- **Two files, one event:** only the `.ld` upload triggers processing (the client uploads the `.ldx` first). The Function checks that the `.ldx` exists; if not, it retries briefly, then marks the session `failed` with a clear reason.
- Dead-letter destination for failed events.
- `schemaVersion` on every stored session so old links keep working after changes.
- Graceful UI states for corrupt files, missing `.ldx`, unsupported car/track data.

### 6.10 Observability
- OpenTelemetry in API and Functions; `sessionId` as a trace attribute.
- Dashboards: upload success rate, processing time, failures by reason, cost.
- Alerts: failure rate, Function errors, budget threshold.

### 6.11 Cost control
- Scale-to-zero on Container Apps and Functions (decide: min replicas 0 saves money but adds cold starts; 1 is faster).
- Cosmos serverless, 30-day TTL, Blob lifecycle deletion.
- Upload only on Share. Rate limits and size limits.
- Azure budget with email alert from day one. **Check current pricing and free-tier limits** before choosing SKUs.

---

## 7. Azure infrastructure

| Resource | Purpose | Notes |
|---|---|---|
| Resource group (per env) | Container for everything | `rg-pacelens-dev`, `rg-pacelens-prod` |
| Static Web Apps | Hosts the web UI | Free tier is likely enough; check limits. On the Free tier the browser calls the API origin directly (linked backends need a paid plan, verify), so enable CORS on the Fastify API and keep the API base URL in config |
| Container Apps environment + app | API | Consumption plan, scale-to-zero |
| Container Registry | API image | Basic SKU (or GitHub Container Registry) |
| Storage account | Blob: `raw/`, `processed/` | Lifecycle rule deletes after N days; no public access; **CORS rules** for the web origin (PUT, GET, OPTIONS; headers `x-ms-blob-type`, `content-type`, `content-encoding`) |
| Event Grid system topic + subscription | BlobCreated on `raw/`, filtered to `.ld.gz` → Function | Dead-letter to a storage container |
| Function App (+ its storage) | Processor | Consumption or Flex Consumption (check current) |
| Cosmos DB account (serverless) | Session summaries | DB `pacelens`, container `sessions`, TTL on |
| Key Vault | Secrets, if any | RBAC mode |
| Log Analytics + Application Insights | Logs, traces, metrics | Workspace-based |
| Budget + action group | Cost alerts | |
| Entra External ID tenant | End-user sign-in (v0.3) | Separate customer tenant |

**Identity and roles (no passwords):**

| Principal | Role | On |
|---|---|---|
| API (managed identity) | Storage Blob Delegator + Storage Blob Data Contributor | Storage account (mint user-delegation SAS, read, delete) |
| API | Cosmos DB Built-in Data Contributor | Cosmos account |
| Function (managed identity) | Storage Blob Data Contributor | Storage account |
| Function | Cosmos DB Built-in Data Contributor | Cosmos account |
| API (Container App's managed identity) | AcrPull | Container Registry (to pull the API image) |
| GitHub Actions (OIDC federated credential) | Contributor (scoped to the RG) | Resource group |
| GitHub Actions (OIDC federated credential) | AcrPush | Container Registry (to push the API image) |

**Environments:** `dev` (cheap, auto-deployed from `main` or PRs) and `prod` (manual approval). Same Bicep, different parameter files.

**CI/CD (GitHub Actions):** lint → unit tests → build → Playwright E2E → deploy Bicep → deploy web → build/push API image → deploy Function.

**Local dev:** `docker compose up` runs Azurite, the API, a Function host and the web app. Azurite emulates Blob, Queue and Table storage but **not Event Grid**, so keep the processor a pure `processSession(sessionId)` handler. In Azure, Event Grid invokes it; locally the API calls a small HTTP endpoint (or drops a queue message) when `PACELENS_STORAGE=local`.

---

## 8. Frontend

### 8.1 Pages and routes

| Route | Page | Needs login? | Phase |
|---|---|---|---|
| `/` | **Home**: hero, drop zone, "Try a sample session", 3-step "how it works", link to the recording guide | No | v0.1 |
| `/session` | **Local analysis**: the full session view for files just dropped in (data lives in memory/IndexedDB) | No | v0.1 |
| `/s/[id]` | **Shared analysis**: read-only session view loaded from Azure | No | v0.2 |
| `/help/record-acc-telemetry` | **Guide**: how to enable telemetry in ACC and where the files are saved | No | v0.1 |
| `/privacy` | Privacy and data retention | No | v0.2 |
| `/sessions` | **My sessions**: list, open, delete, copy link | Yes | v0.3 |
| `/login`, `/signup` | Thin pages that start the Entra External ID flow and return to the app | — | v0.3 |
| `/compare` | Compare two laps or two sessions | Optional | v1.0 |
| `*` | 404 and error pages | No | v0.1 |

**Routing note:** React Router handles routes in the browser. Add a `staticwebapp.config.json` with a `navigationFallback` to `index.html` so direct links like `/s/<id>` work.

**Do you need login/signup?** Not for v0.1 or v0.2. Anonymous sharing with a delete token is enough and keeps friction at zero. Add accounts in v0.3 for "My sessions" and ownership.

### 8.2 Home page (wireframe)

```text
┌──────────────────────────────────────────────────────┐
│ PaceLens                       Guide   GitHub        │
├──────────────────────────────────────────────────────┤
│        See where you lose time. In seconds.          │
│                                                      │
│   ┌──────────────────────────────────────────────┐   │
│   │   Drop your .ld and .ldx files here          │   │
│   │   or  [Choose files]                         │   │
│   └──────────────────────────────────────────────┘   │
│   Files stay in your browser until you click Share.  │
│                  [ Try a sample session ]            │
│                                                      │
│   1 Record in ACC   2 Drop files   3 See your laps   │
│   Not sure how to record telemetry?  → Guide         │
└──────────────────────────────────────────────────────┘
```

**Sample sessions:** the app bundles a real, trimmed `.ld` + `.ldx` (about 1–2 laps). "Try a sample session" feeds it through the same Web Worker pipeline as a user upload, so it doubles as a live smoke test.

### 8.3 Session analysis page (local and shared)

```text
┌──────────────────────────────────────────────────────────────┐
│ PaceLens  [✓ .ld] [✓ .ldx]       [Share ▾]  ⟳ Syncing… / ✓   │
├──────────────────────────────────────────────────────────────┤
│ Monza · Honda NSX GT3 Evo · 8 Dec 2026 · 5 timed laps        │
│ [Best 2:03.157] [Top 269 km/h] [Avg 169 km/h] [Spread 5.4 s] │
├───────────────────────────────┬──────────────────────────────┤
│ Track map  [Inputs | Speed |  │ Laps table                   │
│            Gain/loss]         │  Lap  Time     Gap           │
│ (map + moving dots)           │  ...                         │
│ ▶ Play  4×  ───●─────         │ What stands out (tips)       │
├───────────────────────────────┴──────────────────────────────┤
│ Traces by distance: speed · throttle/brake · gap to best     │
├──────────────────────────────────────────────────────────────┤
│ Corners / braking zones  (time loss per corner — v1.0)       │
└──────────────────────────────────────────────────────────────┘
```

Tabs (later): **Overview**, **Corners**, **Traces**, **Setup**.

### 8.4 Components
- `DropZone`, `FileChips`, `ShareButton` + `SyncStatusChip`
- `SessionHeader`, `StatCards`
- `TrackMap` (canvas, colour modes, playback dots), `PlaybackControls`
- `LapTable`, `LapSelector`
- `TraceChart` (uPlot, synced cursor), `GapChart`
- `ZonesTable`, `CornerTable`, `InsightsList`
- `EmptyState`, `ErrorState`, `Skeletons`

### 8.5 State and behaviour
- One shared "cursor" (time/distance) drives the map dots and all chart cursors.
- Selected lap and map colour mode live in the URL query (so links restore the view).
- Local sessions are memory-only in v0.1 (a refresh clears them). Add IndexedDB later only if that proves annoying.
- Playback uses `requestAnimationFrame`; heavy arrays are typed arrays, not JSON.
- Responsive (phone first), dark/light via system setting, keyboard-accessible controls, colour choices that don't rely on red/green alone.

### 8.6 Rule-based insights (v0.1 examples)
- Coasting share of the lap above a threshold.
- Brake point varies by more than N metres across laps at the same zone.
- Largest time loss segment versus best lap.
- ABS/TC active more than N% of the lap.
- Front bump stops engaged more than N% of the time (setup flag).

Keep all numbers in code; add AI wording later only as presentation on top.

---

## 9. Authentication plan (v0.3)
- Provider: Microsoft Entra External ID (check current docs) with email + Google/GitHub sign-in.
- Frontend uses OIDC (MSAL or a light OIDC library); API validates JWTs and reads the user ID.
- Anonymous sessions can be **claimed** by a signed-in user using the delete token.
- Keep anonymous sharing working; login only adds ownership and history.

---

## 10. Testing strategy

| Level | What | Tools |
|---|---|---|
| Unit / golden | Parser against fixtures: 55 channels, SPEED max 74.93 m/s, lap times from `.ldx` (e.g. 123.157 s), unit fixes, track-loop closure within tolerance | Vitest |
| Property / fuzz | Truncated and corrupted files never crash or hang the parser | Vitest + simple fuzzers |
| Cross-runtime | Same tests in Node and a real browser | Vitest browser mode or Playwright |
| Component | Charts and map render with sample data | Testing Library |
| End to end | Drop sample file → see laps; Share → link opens | Playwright |
| Cloud smoke | After deploy: upload fixture → status becomes `ready` | Playwright/script in CI |
| Load | Many simultaneous uploads stay within cost and time budgets | k6 or similar |

---

## 11. Step-by-step implementation plan

Effort guide (very rough, part-time): **S** ≈ 1–3 evenings, **M** ≈ 1–2 weekends, **L** ≈ 2–4 weekends.

### Phase 0 — Setup (S)
- [ ] Confirm the `pacelens` GitHub name, `@pacelens` npm scope and a domain are free. Create the public repo, MIT license, README stub.
- [ ] pnpm workspace, strict TS config, ESLint + Prettier, Vitest.
- [ ] GitHub Actions: lint + test on every PR.
- [ ] Write the fixture generator in `tools/` (trims `.ld` + `.ldx` to 1–2 laps, drops 200 Hz channels). Commit the trimmed Monza fixture and the app's sample session. Find the Zolder `.ldx` (same folder and name as its `.ld`) to test file pairing. Keep full logs in a gitignored `fixtures-large/`.

**Done when:** CI is green on an empty `core` package with one passing test.

### Phase 1 — `core`: read the files (M)
- [ ] `parseLd`: header (venue, vehicle, date), channel table, decode int16/int32/float16/float32, scaling.
- [ ] `parseLdx`: beacons → lap boundaries; fastest lap cross-check.
- [ ] Bounds checks and size limits on every read.
- [ ] Golden tests against the Monza fixture; fuzz tests on truncated files.
- [ ] Run tests in Node **and** a browser environment.

**Done when:** the Monza file yields 55 channels, correct lap times and correct max speed in both runtimes.

### Phase 2 — `core`: analysis (L)
- [ ] Normalise channels (unit fixes, ignore `EN_*`/`TIME`, common timeline).
- [ ] Lap segmentation from beacons; fallback detection flagged as approximate.
- [ ] Distance axis and resampling to a fixed grid.
- [ ] Yaw-based track builder from one clean, complete timed lap (direction detection, loop closure).
- [ ] Braking zones, corner minimum speeds, delta vs best lap, stats.
- [ ] Rule-based insights v1.
- [ ] `Session` schema (Zod) + `schemaVersion`; compact serialisation.
- [ ] Benchmark in Node and in a Worker against the budgets in 6.7.

**Done when:** one function turns two files into a validated `Session` within budget, with tests covering both Monza and Zolder.

### Phase 3 — Frontend v0.1: local analyzer (L)
- [ ] Scaffold Vite + React + React Router + Tailwind in `apps/web`; set up shared `ui` package.
- [ ] Web Worker wrapper around `core` (transfer typed arrays).
- [ ] Home page: drop zone, sample session, how-it-works, help link.
- [ ] Session page: header + stat cards, track map with colour modes and playback, lap table/selector, synced traces (speed, throttle/brake, gap), braking zones, insights.
- [ ] Empty, loading and error states; responsive layout; accessibility pass.
- [ ] Recording guide page.
- [ ] Playwright E2E (drop sample → see laps).
- [ ] Deploy to Azure Static Web Apps via GitHub Actions (with `navigationFallback` for client-side routes).

**Done when:** a stranger can open the public URL, drop their files and see the analysis. **Release v0.1** (first resume-worthy milestone).

### Phase 4 — Azure sharing pipeline: v0.2 (L)
- [ ] Bicep modules: storage (with CORS), Cosmos (partition key `/id`), Key Vault, monitoring, Container Apps environment, registry, Function app, Event Grid (filtered to `.ld.gz`).
- [ ] OIDC from GitHub Actions to Azure; `dev` environment deploys automatically.
- [ ] API: `POST /api/sessions` (user-delegation SAS), status, get summary, data URL, delete. Enable CORS on the API.
- [ ] Function: triggered by the `.ld` BlobCreated event, checks the `.ldx` exists, validates size/structure with a byte-limited streaming decompress, runs `core`, writes the processed blob (`Content-Encoding: gzip`) and the Cosmos item, idempotent.
- [ ] Frontend: **Share** button, gzip upload with `CompressionStream` (`.ldx` first, then `.ld`), sync status chip with polling, copyable link, delete.
- [ ] `/s/[id]` page reusing the session components.
- [ ] Blob lifecycle rule + Cosmos TTL.
- [ ] Cloud smoke test in CI.

**Done when:** share a session from the browser, open the link in a private window and see the same analysis. **Release v0.2.**

### Phase 5 — Hardening and operations (M)
- [ ] Size limits, request validation, rate limits, CORS, security headers.
- [ ] Dead-letter handling and a timer-triggered cleanup Function for stuck uploads.
- [ ] OpenTelemetry traces with `sessionId`; dashboards and alerts.
- [ ] Budget alerts; test cold-start impact and decide min replicas.
- [ ] Load test; fix what it finds.
- [ ] Keep the full raw file (about 8 MB gzipped) so old sessions can be reprocessed when the analysis improves. Don't trim channels.
- [ ] Write the runbook and ADRs (decisions and why).

**Done when:** malformed and oversized files are rejected safely, failures are visible in dashboards, and cost stays near zero idle.

### Phase 6 — Accounts and My sessions: v0.3 (M)
- [ ] Set up Entra External ID; add sign-in/sign-up flow.
- [ ] API validates JWTs; add `ownerId`, claim-by-delete-token, `GET /me/sessions`.
- [ ] `/sessions` page: list, open, delete, copy link.
- [ ] E2E tests for sign-in and ownership rules.

**Done when:** a signed-in user sees only their own sessions; anonymous sharing still works. **Release v0.3.**

### Phase 7 — Analyzer depth: v1.0 (L, ship in slices)
- [ ] Corner-by-corner time loss table (split at braking zones).
- [ ] Gain/loss colour mode on the map.
- [ ] Braking comparison per corner (brake point, duration, peak pressure, entry/min speed vs best).
- [ ] Driving-style card (full-throttle, braking, coasting, ABS/TC, throttle smoothness).
- [ ] Consistency view across laps.
- [ ] Theoretical best lap (labelled approximate).
- [ ] Compare with a second file (`/compare`).
- [ ] Setup view: brake temps, tyre pressures, bump-stop usage.

**Done when:** each slice has tests, a screenshot in the README, and a release note.

### Phase 8 — Portfolio polish (S–M)
- [ ] README: pitch, demo GIF, live link, architecture diagram, "how it works".
- [ ] `docs/`: ADRs, runbook, security notes, cost notes.
- [ ] `docker compose` self-host guide; CONTRIBUTING and issue templates.
- [ ] A short write-up of what you learned (reverse engineering the format, GPS-free track map, Azure event pipeline).
- [ ] Resume bullets (section 13).

---

## 12. Risks and open decisions

| Risk | Mitigation |
|---|---|
| Scope too big for one person | Ship v0.1 first; each phase is independently valuable. |
| Format surprises (other cars, tracks, ACC versions) | Collect more logs early; golden tests per file; clear error messages. |
| Track map drift | Loop-closure correction; never promise racing-line precision. |
| Parsing untrusted files | Bounds checks, limits, time-boxing, fuzz tests. |
| Azure cost surprises | Budget alerts, TTL, scale-to-zero, upload on Share only. |
| Legal/IP around the MoTeC format | It is a proprietary format; document it as reverse engineered, don't copy others' code without checking licences. (Not legal advice.) |
| Market claims | Verify before saying "first" or comparing tools in the README. |

**Decided:**
- Frontend: Vite + React + React Router + Tailwind CSS.
- Name: PaceLens (LapScope, TelemetryX, ApexDelta and Trackside all clashed with existing products).
- Sample session: a real trimmed `.ld` + `.ldx`, run through the same Web Worker pipeline.
- Fixtures: trimmed files committed, full logs kept out of git.
- v0.1 persistence: memory-only.
- Licence and visibility: MIT, public repo.

**Still open:**
1. Cosmos DB (learning value) vs summaries as JSON in Blob (simpler).
2. Bicep (recommended) vs Terraform.
3. Container Apps min replicas: 0 in dev; 1 (or good loading states) in prod.
4. Auth provider and when to add it.
5. Confirm the `pacelens` GitHub name, `@pacelens` npm scope and a domain are free.

---

## 13. Resume angles

- Designed and built an event-driven Azure pipeline (Blob Storage → Event Grid → Functions → Cosmos DB) with managed identity, user-delegation SAS and OpenTelemetry tracing.
- Reverse-engineered a binary telemetry format and wrote a zero-dependency TypeScript parser shared between browser Web Workers and Azure Functions.
- Reconstructed track geometry without GPS by integrating yaw rate and speed, validated against MoTeC i2.
- Delivered sub-second client-side analysis of 20 MB logs with an optimistic-preview, authoritative-backend design.
- Infrastructure as code (Bicep), GitHub Actions with OIDC, Playwright E2E, cost controls and security hardening for untrusted file uploads.
