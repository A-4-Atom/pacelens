# PaceLens

**Open-source, browser-based telemetry analyzer for _Assetto Corsa Competizione (ACC)_.**  
Drop in your MoTeC `.ld` and `.ldx` files and see **where you are losing time** in seconds — no MoTeC i2 workspace install required.

> **Privacy-first:** In `v0.1`, all parsing and analysis run locally inside a browser Web Worker. Nothing is uploaded anywhere.

![PaceLens session overview showing Monza GT3 telemetry, track map, and synced uPlot traces](docs/screenshots/session-overview.png)

---

## Current Status — `v0.1` (Live)

`v0.1` is complete and deployed to **Azure Static Web Apps**:

- **Zero-dependency TypeScript MoTeC parser (`@pacelens/core`):** Parses binary `.ld` files (`float32`, `float16`, `int16`, `int32`, `int8`, channel scaling, strict bounds/cycle checks) and `.ldx` beacon XML in a Web Worker using zero-copy `Transferable` `Float32Array`s.
- **GPS-free track map:** Reconstructs closed 2D track geometry by integrating yaw rate (`ROTY`) and `SPEED` over the best timed lap with loop-closure correction and turn-direction detection.
- **Interactive session dashboard:**
  - Stat cards (Best lap, Top speed, Average speed, Spread across timed laps).
  - HiDPI `<canvas>` track map with **Braking & throttle** and **Speed** modes plus a live best-lap ghost dot.
  - Smooth `1×` / `4×` / `10×` playback (`requestAnimationFrame` + Spacebar / Arrow keys).
  - 3 cursor-synced **[uPlot](https://github.com/leeoniya/uPlot)** distance traces: Speed, Throttle & Brake, and Time gap to best lap.
  - Braking zones table & rule-based insights (biggest time-loss segment, ABS activity, coasting share, 200 Hz front bump-stop engagement).
- **Built-in sample session:** Click **Try a sample session** to inspect a real trimmed 2-lap Monza NSX GT3 EVO log (`fixtures/monza-sample.ldz`) without needing local ACC files.

---

## Future Scope & Roadmap

- **`v0.2` — Shareable Sessions (Next):** Enable the **Share** button → gzip & upload raw files straight to Azure Blob Storage via write-only user-delegation SAS → Event Grid triggers an Azure Function running `@pacelens/core` → read-only `/s/:id` share links backed by Cosmos DB.
- **`v0.3` — Accounts:** Sign-in via Entra External ID, `My sessions` list, and claiming anonymous shared sessions.
- **`v1.0` — Analyzer Depth:** Corner-by-corner time loss table, gain/loss map color mode, per-corner braking comparison, driving-style card, theoretical best lap, two-file comparison (`/compare`), and Setup view (brake temps, tyre pressures, bump-stop histograms).

### Target `v0.2` Architecture

![PaceLens target architecture](docs/architecture.svg)

See [docs/PACELENS_PLAN.md](docs/PACELENS_PLAN.md) for the full design document, binary format notes, and performance budgets.

---

## How It's Built

### Tech Stack

| Layer              | Choice                                                             |
| ------------------ | ------------------------------------------------------------------ |
| Monorepo           | `pnpm` workspaces + TypeScript (`strict`)                          |
| Core Engine        | `@pacelens/core` (`DataView`, typed arrays, `TextDecoder`, Zod)    |
| Frontend           | Vite + React + React Router + Tailwind CSS v4                      |
| Charts & Map       | `uPlot` for distance traces · HTML `<canvas>` for track map        |
| Off-thread Parsing | Dedicated Web Worker (`Transferable` `Float32Array` buffers)       |
| Testing            | Vitest (unit, synthetic, fuzz, Monza golden) + Playwright E2E      |
| CI / CD            | GitHub Actions (`check` → gated `deploy` to Azure Static Web Apps) |

### Repository Layout

```text
.
├─ packages/
│  ├─ core/         # @pacelens/core — .ld/.ldx parser, normalization, track builder, insights
│  └─ ui/           # @pacelens/ui — TrackMap, uPlot TraceCharts, tables, header
├─ apps/
│  └─ web/          # @pacelens/web — Vite + React app, Web Worker, routes
├─ tools/           # @pacelens/tools — telemetry fixture trimmer CLI
├─ fixtures/        # Committed 2-lap 55-channel Monza sample (.ldz + .ldx)
├─ fixtures-large/  # Gitignored local full-length ACC logs
├─ e2e/             # Playwright browser runtime & E2E tests
└─ docs/            # Architecture diagram, project plan, screenshots
```

---

## Running Locally

**Prerequisites:** Node.js `>= 22` and `pnpm` (`9.5+`).

```bash
# 1. Install dependencies
pnpm install

# 2. Start the local dev server (http://localhost:5173)
pnpm dev
```

### Useful Scripts

```bash
pnpm build          # Build core, ui, tools, and web production bundle
pnpm test           # Run Vitest unit & Monza golden tests
pnpm test:browser   # Run Playwright browser runtime & E2E tests
pnpm lint           # Run ESLint across all packages
pnpm typecheck      # Run TypeScript typechecks across all workspaces
pnpm format:check   # Check Prettier formatting
```

> **Tip:** To test with your own ACC logs, enable **Telemetry Laps** in ACC under **Setup → Electronics**, drive a stint, and drop the `.ld` + `.ldx` files from `Documents\Assetto Corsa Competizione\MoTeC`.

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

[MIT](LICENSE)
