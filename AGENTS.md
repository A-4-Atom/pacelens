# PaceLens — Agent Instructions

PaceLens is an open-source, browser-based telemetry analyzer for _Assetto Corsa Competizione (ACC)_. Drivers drop MoTeC `.ld` and `.ldx` logs to inspect laps, GPS-free track maps, `uPlot` traces, braking zones, and rule-based insights, and can optionally share 30-day unlisted `/s/:id` links.

## Current Status

- **`v0.1` (Complete & Live):** Browser-only analyzer deployed on Azure Static Web Apps (`rg-pacelens-prod`, Free tier).
- **`v0.2` (Complete & Live):** Shareable `/s/:id` sessions via Azure Blob Storage, Event Grid, Azure Functions, Fastify Container Apps API (`eastasia`), and Cosmos DB serverless (`indiasouthcentral`) deployed via `.github/workflows/ci.yml`.
- **`v0.3` (Next):** Microsoft Entra External ID sign-in, `/sessions` (`My sessions`), `/profile`, and claiming anonymous shared sessions.

## Repository Layout

- `packages/core` (`@pacelens/core`) — Binary `.ld` / `.ldx` parser, channel normalizer, lap segmenter, yaw+speed track builder, braking zones, insights, Zod schemas, `PLSB` processed blob codec.
- `packages/ui` (`@pacelens/ui`) — Shared React components (`TrackMap`, `uPlot` `TraceCharts`, `SessionHeader`, `SessionTables`).
- `apps/web` (`@pacelens/web`) — Vite + React 19 + React Router + TanStack Query + Tailwind CSS v4 frontend + dedicated Web Worker (`src/worker/telemetry.worker.ts`) + `/s/:id` & `/privacy` routes.
- `apps/api` (`@pacelens/api`) — Fastify REST API (`POST /api/sessions`, status/summary/data/delete, CORS, rate-limiting, SAS minting, OpenTelemetry).
- `apps/functions` (`@pacelens/functions`) — Azure Functions v4 processor (`processSession`, Event Grid trigger, local HTTP trigger, hourly cleanup timer, gzip-bomb protection, OpenTelemetry).
- `infra/` — Bicep infrastructure modules (`main.bicep`, `modules/*`, `params/dev.bicepparam`, `params/prod.bicepparam`).
- `tools` (`@pacelens/tools`) — Fixture trimmer CLI (`trim-monza`) and cloud share smoke test (`smoke-share`).
- `fixtures/` — Committed 2-lap 55-channel Monza & Red Bull Ring samples (`*.ldz` + `*.ldx`).
- `fixtures-large/` — Gitignored local full-length `.ld` / `.ldx` logs.
- `e2e/` — Playwright browser runtime & E2E tests (runs against headless Edge locally, Chromium in CI).
- `docs/` — Architecture ([docs/architecture.svg](docs/architecture.svg)), full plan ([docs/PACELENS_PLAN.md](docs/PACELENS_PLAN.md)), `v0.2` plan ([docs/V02_SHARE_PLAN.md](docs/V02_SHARE_PLAN.md)), handoff status ([docs/CONTEXT.md](docs/CONTEXT.md)).

## Critical Invariants & Gotchas

1. **`@pacelens/core` must stay runtime-agnostic:** Never import `node:*` APIs inside `packages/core/src/`. Use `DataView`, `Uint8Array`, and `TextDecoder` only so the same bundle runs in Web Workers and Azure Functions.
2. **Tailwind CSS v4 monorepo scanning:** [apps/web/src/index.css](apps/web/src/index.css) uses `@source "../../../packages/ui/src";`. Keep `@source` intact whenever adding UI packages, and rebuild `@pacelens/core` / `@pacelens/ui` (`pnpm build`) before running `pnpm lint` (ESLint `projectService` reads built `.d.ts` files).
3. **Sample fixture extension (`.ldz`):** The bundled gzipped sample fixtures use `.ldz` (not `.gz`) so static servers like `vite preview` don't auto-inject `Content-Encoding: gzip` inconsistently. Never commit raw multi-MB `.ld` logs outside `fixtures-large/`.
4. **Playback & uPlot cursor sync:** [SessionViewer.tsx](apps/web/src/components/SessionViewer.tsx) advances playback via continuous elapsed time (`playTimeS`), not rounded sample indices (which stall at `1×` and in slow corners). [TraceCharts.tsx](packages/ui/src/TraceCharts.tsx) uses `programmaticRef` + `pointerPressedRef` so passive mouse hover does not pause playback.
5. **Upload on Share only:** Raw `.ld`/`.ldx` files remain in browser memory until the user clicks **Share**; `SessionContext` clones buffers before transferring to the Web Worker so raw bytes remain available for Share.
6. **Strict TypeScript:** `tsconfig.base.json` enables `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `verbatimModuleSyntax`. Keep ESLint + Prettier clean.

## Commands

```bash
pnpm install        # Install workspace dependencies
pnpm build          # Build all workspace packages (run before lint)
pnpm format:check   # Check Prettier formatting
pnpm lint           # Run ESLint across workspace
pnpm typecheck      # Run tsc --noEmit across all packages + e2e
pnpm test           # Run Vitest unit, API, Functions, and Monza golden tests
pnpm test:browser   # Run Playwright browser & E2E tests (SHARE_E2E=1 for Docker stack)
pnpm dev            # Start local Vite dev server
```

## On-Demand Context

- Read [docs/CONTEXT.md](docs/CONTEXT.md) for current deployment state, solved bugs, and active roadmap decisions.
- Use `.agents/skills/pacelens-telemetry` when editing `.ld`/`.ldx` parsing, analysis math, or fixtures.
- Use `.agents/skills/pacelens-azure-pipeline` when working on CI/CD, Azure infra, `apps/api`, or `apps/functions`.
