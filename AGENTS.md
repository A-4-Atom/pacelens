# PaceLens — Agent Instructions

PaceLens is an open-source, browser-based telemetry analyzer for _Assetto Corsa Competizione (ACC)_. Drivers drop MoTeC `.ld` and `.ldx` logs to inspect laps, GPS-free track maps, `uPlot` traces, braking zones, and rule-based insights.

## Current Status

- **`v0.1` (Complete & Live):** Browser-only analyzer deployed on Azure Static Web Apps (`rg-pacelens-prod`, Free tier) via gated `.github/workflows/ci.yml` (`check` → `deploy`).
- **`v0.2` (Next):** Shareable `/s/:id` sessions via Azure Blob Storage, Event Grid, Azure Functions, Fastify Container Apps API, and Cosmos DB (see [docs/PACELENS_PLAN.md](docs/PACELENS_PLAN.md) and [docs/CONTEXT.md](docs/CONTEXT.md)).

## Repository Layout

- `packages/core` (`@pacelens/core`) — Binary `.ld` / `.ldx` parser, channel normalizer, lap segmenter, yaw+speed track builder, braking zones, insights, Zod schemas.
- `packages/ui` (`@pacelens/ui`) — Shared React components (`TrackMap`, `uPlot` `TraceCharts`, `SessionHeader`, `SessionTables`).
- `apps/web` (`@pacelens/web`) — Vite + React 19 + React Router + Tailwind CSS v4 frontend + dedicated Web Worker (`src/worker/telemetry.worker.ts`).
- `tools` (`@pacelens/tools`) — Fixture trimmer CLI (`trim-monza`).
- `fixtures/` — Committed 2-lap 55-channel Monza sample (`monza-sample.ldz` + `monza-sample.ldx`).
- `fixtures-large/` — Gitignored local full-length `.ld` / `.ldx` logs.
- `e2e/` — Playwright browser runtime & E2E tests (runs against headless Edge locally, Chromium in CI).
- `docs/` — Architecture ([docs/architecture.svg](docs/architecture.svg)), full plan ([docs/PACELENS_PLAN.md](docs/PACELENS_PLAN.md)), handoff status ([docs/CONTEXT.md](docs/CONTEXT.md)).

## Critical Invariants & Gotchas

1. **`@pacelens/core` must stay runtime-agnostic:** Never import `node:*` APIs inside `packages/core/src/`. Use `DataView`, `Uint8Array`, and `TextDecoder` only so the same bundle runs in Web Workers and Azure Functions.
2. **Tailwind CSS v4 monorepo scanning:** [apps/web/src/index.css](apps/web/src/index.css) uses `@source "../../../packages/ui/src";`. Keep `@source` intact whenever adding UI packages, and rebuild `@pacelens/core` / `@pacelens/ui` (`pnpm build`) before running `pnpm lint` (ESLint `projectService` reads built `.d.ts` files).
3. **Sample fixture extension (`.ldz`):** The bundled gzipped Monza fixture uses `.ldz` (not `.gz`) so static servers like `vite preview` don't auto-inject `Content-Encoding: gzip` inconsistently. Never commit raw multi-MB `.ld` logs outside `fixtures-large/`.
4. **Playback & uPlot cursor sync:** [SessionPage.tsx](apps/web/src/pages/SessionPage.tsx) advances playback via continuous elapsed time (`playTimeS`), not rounded sample indices (which stall at `1×` and in slow corners). [TraceCharts.tsx](packages/ui/src/TraceCharts.tsx) uses `programmaticRef` + `pointerPressedRef` so passive mouse hover does not pause playback.
5. **Strict TypeScript:** `tsconfig.base.json` enables `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `verbatimModuleSyntax`. Keep ESLint + Prettier clean.

## Commands

```bash
pnpm install        # Install workspace dependencies
pnpm build          # Build core, ui, tools, and web (run before lint)
pnpm format:check   # Check Prettier formatting
pnpm lint           # Run ESLint across workspace
pnpm typecheck      # Run tsc --noEmit across all packages + e2e
pnpm test           # Run Vitest unit & Monza golden tests
pnpm test:browser   # Run Playwright browser & E2E tests
pnpm dev            # Start local Vite dev server
```

## On-Demand Context

- Read [docs/CONTEXT.md](docs/CONTEXT.md) for current deployment state, solved bugs, and open `v0.2` decisions.
- Use `.agents/skills/pacelens-telemetry` when editing `.ld`/`.ldx` parsing, analysis math, or fixtures.
- Use `.agents/skills/pacelens-azure-pipeline` when working on CI/CD, Azure infra, `apps/api`, or `apps/functions`.
