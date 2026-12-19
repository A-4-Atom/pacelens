# PaceLens

**Open-source, browser-based telemetry analyzer for _Assetto Corsa Competizione (ACC)_.**  
Drop in your MoTeC `.ld` and `.ldx` files and see **where you are losing time** in seconds — no MoTeC i2 workspace install required.

- **Live app:** https://ashy-forest-0d942c800.8.azurestaticapps.net
- **Privacy-first:** All binary parsing and lap analysis run locally inside a browser Web Worker. Files stay in memory until you explicitly click **Share**, which creates a 30-day unlisted `/s/:id` link with instant deletion.

![PaceLens session overview showing Monza GT3 telemetry, gain/loss track map, synced uPlot traces, corner breakdown, driving style, and consistency](docs/screenshots/session-overview.png)

---

## Current Status — `v0.5` (Live on Azure)

- **Zero-dependency TypeScript MoTeC parser (`@pacelens/core`):** Parses binary `.ld` files (`float32`, `float16`, `int16`, `int32`, `int8`, channel scaling, strict bounds/cycle/sample-cap checks) and `.ldx` beacon XML in a Web Worker using zero-copy `Transferable` typed arrays, plus a compact `PLSB` binary codec for shared sessions.
- **GPS-free track map (`Braking & throttle`, `Speed`, `Gain / loss`):** Reconstructs closed 2D track geometry by integrating yaw rate (`ROTY`) and `SPEED` over the best lap with linear drift closure, live playback (`1×`/`4×`/`10×`, Spacebar & Arrow keys), and green/red segment gain/loss coloring.
- **Deep lap analysis:**
  - 3 cursor-synced **[uPlot](https://github.com/leeoniya/uPlot)** distance traces: Speed, Throttle & Brake, and Time gap to best lap.
  - **Corner & braking breakdown:** Per-zone brake point delta, braking duration, entry/min speed deltas, and time lost/gained — click any row to jump the cursor and traces straight to that corner.
  - **Driving style & pace consistency:** Time-weighted full-throttle, braking, coasting, and trail-braking percentages, peak lateral/decel G, consistency σ, and approximate theoretical best lap.
  - Rule-based insights: biggest time-loss segment, ABS activity, coasting share, and 200 Hz front bump-stop engagement.
- **Two-session comparison (`/compare`):** Compare any two `.ld`/`.ldx` drops, sample logs, or shared `/s/:id` sessions side-by-side with automatic distance-grid alignment, overlaid Speed/Inputs/Time-delta traces, track gain/loss map, corner comparison, and driving-style diff.

![PaceLens compare view overlaying two laps with gain/loss map, driving style comparison, synced traces, and corner breakdown](docs/screenshots/compare-overlay.png)

- **Shareable `/s/:id` sessions (`v0.2`) & Accounts (`v0.3`):**
  - Click **Share** to gzip and upload telemetry straight to Azure Blob Storage via 15-minute write-only user-delegation SAS URLs → Event Grid triggers an Azure Function running `@pacelens/core` (with streaming decompression-bomb protection) → stores metadata in Cosmos DB serverless (30-day TTL) and a gzipped `PLSB` blob.
  - Sign in with a Microsoft account (`/login`) to view your shared links under `/sessions`, manage your account on `/profile`, and claim anonymous `/s/:id` sessions via their hashed `deleteToken`.
- **Built-in sample session:** Click **Try a sample session** to inspect a real trimmed 2-lap Monza NSX GT3 EVO log (`fixtures/monza-sample.ldz`) with zero local files.

---

## Architecture & Docs

![PaceLens architecture](docs/architecture.svg)

| Document                                               | Purpose                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| [docs/ADRS.md](docs/ADRS.md)                           | Architecture Decision Records (`PLSB` codec, yaw integration, Web Worker + SAS pipeline, scale-to-zero CI/CD) |
| [docs/OPERATIONS.md](docs/OPERATIONS.md)               | Runbook, security model, OpenTelemetry tracing, cost controls, and Docker self-hosting                        |
| [docs/ENGINEERING_NOTES.md](docs/ENGINEERING_NOTES.md) | ACC `.ld`/`.ldx` reverse-engineering notes, playback & cursor sync fixes, Azure packaging notes               |
| [docs/CONTEXT.md](docs/CONTEXT.md)                     | Current milestone, live Azure topology, locked decisions, and solved gotchas                                  |
| [docs/PACELENS_PLAN.md](docs/PACELENS_PLAN.md)         | Full design spec and roadmap toward `v1.0` (remaining: Setup / tyre & brake view)                             |
| [docs/V02_SHARE_PLAN.md](docs/V02_SHARE_PLAN.md)       | `v0.2` cloud share pipeline blueprint                                                                         |

---

## How It's Built

### Tech Stack

| Layer               | Choice                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Monorepo            | `pnpm` workspaces + TypeScript (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) |
| Core Engine         | `@pacelens/core` (`DataView`, typed arrays, `TextDecoder`, Zod, `PLSB` codec)                 |
| Frontend            | Vite + React 19 + React Router + TanStack Query + Tailwind CSS v4                             |
| Charts & Map        | `uPlot` for distance traces · HiDPI HTML `<canvas>` for track map                             |
| Off-thread Parsing  | Dedicated Web Worker (`Transferable` `Float32Array` buffers)                                  |
| Backend & Processor | Fastify (`apps/api` on Container Apps) + Azure Functions (`apps/functions`)                   |
| Auth                | Microsoft Entra / MSA (`@azure/msal-browser` + `jose` OIDC/JWKS verification)                 |
| Storage & Metadata  | Azure Blob Storage (SAS + Event Grid + 30d lifecycle) + Cosmos DB serverless                  |
| Observability       | OpenTelemetry (`@azure/monitor-opentelemetry`) → Application Insights                         |
| IaC & CI/CD         | Bicep (`infra/`) + GitHub Actions (OIDC, path-filtered deploys, cloud smoke test)             |
| Testing             | Vitest (unit, synthetic, fuzz, Monza/RBR golden, API, Functions) + Playwright E2E             |

### Repository Layout

```text
.
├─ packages/
│  ├─ core/         # @pacelens/core — .ld/.ldx parser, normalization, track builder, depth/compare analysis, PLSB codec
│  └─ ui/           # @pacelens/ui — TrackMap, uPlot TraceCharts, SessionAnalysis, tables, header
├─ apps/
│  ├─ web/          # @pacelens/web — Vite + React app, Web Worker, /session, /compare, /s/:id, /sessions, /profile, /login, /privacy
│  ├─ api/          # @pacelens/api — Fastify REST API (SAS URLs, status, summary, auth, claim, delete)
│  └─ functions/    # @pacelens/functions — Event Grid & hourly cleanup timer running @pacelens/core
├─ infra/           # Bicep modules & prod/dev parameter files
├─ tools/           # @pacelens/tools — telemetry fixture trimmer CLI & cloud share smoke test
├─ fixtures/        # Committed 2-lap 55-channel Monza & Red Bull Ring samples (.ldz + .ldx)
├─ fixtures-large/  # Gitignored local full-length ACC logs
├─ e2e/             # Playwright browser runtime & E2E tests
└─ docs/            # Architecture diagram, ADRs, runbook, engineering notes, plans, screenshots
```

---

## Running Locally & Self-Hosting

### Frontend only (no Docker needed)

**Prerequisites:** Node.js `>= 22` and `pnpm` (`9.5+`).

```bash
pnpm install
pnpm dev
```

### Full Share & Auth stack (`docker compose`)

**Prerequisites:** Docker Desktop.

```bash
docker compose up --build
# Web UI: http://127.0.0.1:4173 | API: http://127.0.0.1:3001/health
```

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for local dev auth (`/login`), `smoke-share`, and `SHARE_E2E=1` Playwright testing against Docker.

### Verification Scripts

```bash
pnpm format:check   # Check Prettier formatting
pnpm build          # Build core, ui, tools, api, functions, and web
pnpm lint           # Run ESLint across all packages
pnpm typecheck      # Run TypeScript typechecks across all workspaces + e2e
pnpm test           # Run Vitest unit, API, Functions, and golden tests
pnpm test:browser   # Run Playwright browser runtime & E2E tests (SHARE_E2E=1 for Docker stack)
```

> **Tip:** To test with your own ACC logs, enable **Telemetry Laps** in ACC under **Setup → Electronics**, drive a stint, and drop the `.ld` + `.ldx` files from `Documents\Assetto Corsa Competizione\MoTeC`.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

[MIT](LICENSE)
