# PaceLens — Project Context & Handoff

> Quick-start context for any new AI agent session or contributor. Keep this updated as milestones ship.

## Current Milestone

- **Active release:** `v0.1` (Local Browser Analyzer) — **Complete & Deployed**
- **Next release:** `v0.2` (Shareable Sessions on Azure) — **Plan locked** in [docs/V02_SHARE_PLAN.md](V02_SHARE_PLAN.md)
- **GitHub repo:** `A-4-Atom/pacelens` (`main` branch)
- **Azure `v0.1` setup:**
  - Resource Group: `rg-pacelens-prod` (`centralindia`)
  - Static Web App: `pacelens` (`Free` SKU, `eastasia` control plane, global edge)
  - GitHub Secret configured: `AZURE_STATIC_WEB_APPS_API_TOKEN`
  - Subscription budget alert: \$5/month email alert configured on Azure for Students
- **Local workspace note:** Local directory is `c:\Users\Vikas\Desktop\lapscope`, using `@pacelens/*` package names (`"private": true`, never published to npm).

## Locked Decisions

### `v0.1`

- **Frontend:** Vite + React 19 + React Router + Tailwind CSS v4 + `uPlot` (charts) + HTML `<canvas>` (track map).
- **Sample fixtures (Option A):** 2-lap, 55-channel trimmed Monza log (`fixtures/monza-sample.ldz` ~2.26 MB + `.ldx`) and 2-lap Red Bull Ring log (`fixtures/red-bull-ring-sample.ldz` + `.ldx`). Full 20 MB logs sit in gitignored `fixtures-large/`.
- **Parser & lap rules:** `parseLd` enforces `maxTotalSamples` (`25_000_000`) to prevent aliasing amplification; `segmentLaps` recovers flying-start Lap 1 when distance matches median within `3%` (`> 20 km/h`); `SessionContext` warns on mismatched `.ld`/`.ldx` stems.
- **Share UI in `v0.1`:** Disabled `Share (v0.2)` placeholder button in `SessionHeader`.
- **CI/CD:** Single gated workflow in [.github/workflows/ci.yml](../.github/workflows/ci.yml) (`check` incl. Playwright E2E -> `deploy` on `main`).

### `v0.2` (Phase 4)

- **Metadata DB:** Azure Cosmos DB serverless (DB `pacelens`, container `sessions`, partition key `/id`, 30-day `ttl`).
- **IaC:** Bicep (`infra/`).
- **Backend Azure region:** `eastasia` (Azure for Students allowed region with Container Apps + Consumption Functions support, matching SWA control plane; `rg-pacelens-prod` resource group is in `centralindia`).
- **Prod Container Apps `minReplicas`:** `0` (scale-to-zero; tunable later).
- **Execution order:** Build and test full `v0.2` stack locally (`docker-compose.yml` + Azurite) first, then deploy Bicep + API + Functions to Azure at the end.

## Solved Gotchas (Do Not Reintroduce)

1. **Tailwind v4 + `packages/ui`:** `apps/web/src/index.css` requires `@source "../../../packages/ui/src";` or UI package classes are omitted from the production CSS bundle.
2. **Playback stalling at `1×` and slow corners:** `SessionPage.tsx` uses a continuous `playTimeS` accumulator across `requestAnimationFrame` ticks rather than `Math.round(cursorIdx)`, which previously snapped back to the same 5 m sample whenever `dt * rate < 0.5 * stepDuration`.
3. **uPlot cursor sync vs. playback:** `TraceCharts.tsx` tracks `programmaticRef` and `pointerPressedRef` so programmatic updates and passive hover do not pause playback.
4. **`.ldz` extension:** Using `.ldz` instead of `.ld.gz` prevents `vite preview` (`sirv`) from auto-setting `Content-Encoding: gzip` inconsistently across environments.

## Deferred (`v0.3` / `v1.0`)

- Sign-in (Entra External ID / OAuth) and `My sessions` (`/sessions`) arrive in `v0.3` (Phase 6), after `v0.2` is live.
- Corner-by-corner time loss, `Gain/loss` map mode, `/compare`, and Setup view arrive in `v1.0` (Phase 7).
