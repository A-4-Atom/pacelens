# PaceLens

Open-source, browser-based telemetry analyzer for **Assetto Corsa Competizione (ACC)**.  
Drop in your MoTeC `.ld` and `.ldx` files and see **where you are losing time** in seconds — no MoTeC i2 setup required.

> Files stay in your browser in `v0.1`. Nothing is uploaded anywhere.

## Workspace structure

- `packages/core` (`@pacelens/core`) — Zero-dependency TypeScript `.ld`/`.ldx` parser, track builder, and lap analysis.
- `packages/ui` (`@pacelens/ui`) — Shared React components (track map, uPlot traces, lap & braking tables).
- `apps/web` (`@pacelens/web`) — Vite + React + Tailwind frontend with Web Worker parsing.
- `tools` (`@pacelens/tools`) — Fixture generator and local telemetry utilities.
- `fixtures` — Small trimmed telemetry logs for automated tests.
- `fixtures-large` — Gitignored local full telemetry logs.

## Quick start

```bash
pnpm install
pnpm test
pnpm dev
```
