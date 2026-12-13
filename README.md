# PaceLens

**Open-source, browser-based telemetry analyzer for _Assetto Corsa Competizione (ACC)_.**  
Drop in your MoTeC `.ld` and `.ldx` files and see **where you are losing time** in seconds — no MoTeC i2 workspace install required.

> **Privacy-first:** All parsing and analysis run locally inside a browser Web Worker. Files stay in your browser until you explicitly click **Share**, which creates a 30-day unlisted `/s/:id` link with one-click deletion.

![PaceLens session overview showing Monza GT3 telemetry, track map, and synced uPlot traces](docs/screenshots/session-overview.png)

---

## Current Status — `v0.2` (Live)

Both local analysis (`v0.1`) and shareable `/s/:id` sessions (`v0.2`) are deployed on Azure:

- **Zero-dependency TypeScript MoTeC parser (`@pacelens/core`):** Parses binary `.ld` files (`float32`, `float16`, `int16`, `int32`, `int8`, channel scaling, strict bounds/cycle checks) and `.ldx` beacon XML in a Web Worker using zero-copy `Transferable` `Float32Array`s, plus a compact `PLSB` binary codec for shared sessions.
- **GPS-free track map:** Reconstructs closed 2D track geometry by integrating yaw rate (`ROTY`) and `SPEED` over the best timed lap with loop-closure correction and turn-direction detection.
- **Interactive session dashboard:**
  - Stat cards (Best lap, Top speed, Average speed, Spread across timed laps).
  - HiDPI `<canvas>` track map with **Braking & throttle** and **Speed** modes plus a live best-lap ghost dot.
  - Smooth `1×` / `4×` / `10×` playback (`requestAnimationFrame` + Spacebar / Arrow keys).
  - 3 cursor-synced **[uPlot](https://github.com/leeoniya/uPlot)** distance traces: Speed, Throttle & Brake, and Time gap to best lap.
  - Braking zones table & rule-based insights (biggest time-loss segment, ABS activity, coasting share, 200 Hz front bump-stop engagement).
- **Shareable `/s/:id` sessions (`v0.2`):** Click **Share** to gzip and upload raw telemetry straight to Azure Blob Storage via 15-minute write-only user-delegation SAS URLs → Event Grid triggers an Azure Function running `@pacelens/core` (with decompression-bomb protection) → stores metadata in Cosmos DB serverless (30-day TTL) and a gzipped `PLSB` binary blob → anyone with `/s/:id` views the full analysis, and the uploader can delete it immediately via a hashed `deleteToken`.
- **Built-in sample session:** Click **Try a sample session** to inspect a real trimmed 2-lap Monza NSX GT3 EVO log (`fixtures/monza-sample.ldz`) without needing local ACC files.

---

## Architecture & Roadmap

![PaceLens architecture](docs/architecture.svg)

- **`v0.3` — Accounts & My Sessions (Next):** Sign-in via Microsoft Entra External ID, `/sessions` (`My sessions`), `/profile`, and claiming anonymous shared sessions.
- **`v1.0` — Analyzer Depth:** Corner-by-corner time loss table, gain/loss map color mode, per-corner braking comparison, driving-style card, theoretical best lap, two-file comparison (`/compare`), and Setup view (brake temps, tyre pressures, bump-stop histograms).

See [docs/PACELENS_PLAN.md](docs/PACELENS_PLAN.md) for the full design document, [docs/V02_SHARE_PLAN.md](docs/V02_SHARE_PLAN.md) for `v0.2` implementation details, and [docs/CONTEXT.md](docs/CONTEXT.md) for live Azure deployment context.

---

## How It's Built

### Tech Stack

| Layer               | Choice                                                                        |
| ------------------- | ----------------------------------------------------------------------------- |
| Monorepo            | `pnpm` workspaces + TypeScript (`strict`)                                     |
| Core Engine         | `@pacelens/core` (`DataView`, typed arrays, `TextDecoder`, Zod, `PLSB`)       |
| Frontend            | Vite + React 19 + React Router + TanStack Query + Tailwind CSS v4             |
| Charts & Map        | `uPlot` for distance traces · HTML `<canvas>` for track map                   |
| Off-thread Parsing  | Dedicated Web Worker (`Transferable` `Float32Array` buffers)                  |
| Backend & Processor | Fastify (`apps/api` on Container Apps) + Azure Functions (`apps/functions`)   |
| Storage & Metadata  | Azure Blob Storage (SAS + Event Grid + 30d lifecycle) + Cosmos DB serverless  |
| Observability       | OpenTelemetry (`@azure/monitor-opentelemetry`) → Application Insights         |
| IaC & CI/CD         | Bicep (`infra/`) + GitHub Actions (OIDC + cloud smoke test)                   |
| Testing             | Vitest (unit, synthetic, fuzz, Monza/RBR golden, API, Functions) + Playwright |

### Repository Layout

```text
.
├─ packages/
│  ├─ core/         # @pacelens/core — .ld/.ldx parser, normalization, track builder, PLSB codec, schemas
│  └─ ui/           # @pacelens/ui — TrackMap, uPlot TraceCharts, tables, header
├─ apps/
│  ├─ web/          # @pacelens/web — Vite + React app, Web Worker, /session, /s/:id, /privacy
│  ├─ api/          # @pacelens/api — Fastify REST API (SAS URLs, status, summary, delete)
│  └─ functions/    # @pacelens/functions — Event Grid & timer processor running @pacelens/core
├─ infra/           # Bicep modules & prod/dev parameter files
├─ tools/           # @pacelens/tools — telemetry fixture trimmer CLI & cloud share smoke test
├─ fixtures/        # Committed 2-lap 55-channel Monza & Red Bull Ring samples (.ldz + .ldx)
├─ fixtures-large/  # Gitignored local full-length ACC logs
├─ e2e/             # Playwright browser runtime & E2E tests
└─ docs/            # Architecture diagram, project plans, context, screenshots
```

---

## Running Locally

### Frontend only (no Docker needed)

**Prerequisites:** Node.js `>= 22` and `pnpm` (`9.5+`).

```bash
pnpm install
pnpm dev
```

### Full Share stack (Azurite + API + Functions + Web)

**Prerequisites:** Docker Desktop.

```bash
docker compose up --build
# Web UI: http://127.0.0.1:4173 | API: http://127.0.0.1:3001/health
```

### Useful Scripts

```bash
pnpm build          # Build core, ui, tools, api, functions, and web
pnpm test           # Run Vitest unit, API, Functions, and golden tests
pnpm test:browser   # Run Playwright browser runtime & E2E tests (SHARE_E2E=1 for Docker stack)
pnpm lint           # Run ESLint across all packages
pnpm typecheck      # Run TypeScript typechecks across all workspaces + e2e
pnpm format:check   # Check Prettier formatting
```

> **Tip:** To test with your own ACC logs, enable **Telemetry Laps** in ACC under **Setup → Electronics**, drive a stint, and drop the `.ld` + `.ldx` files from `Documents\Assetto Corsa Competizione\MoTeC`.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

[MIT](LICENSE)
