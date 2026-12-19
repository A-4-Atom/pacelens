# PaceLens — Project Context & Handoff

> Quick-start context for any new AI agent session or contributor. Keep this updated as milestones ship.

## Current Milestone

- **Active release:** `v0.2` + `v0.3` + `v0.4` (Live on Azure: browser analyzer, `/s/:id` sharing, Microsoft Entra/MSA sign-in with `/sessions`, `/profile`, claiming, Gain/loss map, corner breakdown, driving style, consistency, and `/compare`)
- **Next release:** `v1.0` (Setup view: brake temps, tyre pressures, bump-stop details; Phase 8 portfolio polish)
- **GitHub repo:** `A-4-Atom/pacelens` (`main` branch)
- **Azure `v0.2` setup:**
  - Resource Group: `rg-pacelens-prod` (`centralindia`)
  - Static Web App: `pacelens` (`Free` SKU, `https://ashy-forest-0d942c800.8.azurestaticapps.net`, `eastasia` control plane)
  - Compute, Storage, ACR, Key Vault, Monitoring (`eastasia`): Container Apps Environment `cae-pl-prod` + API `ca-pl-prod-api` (`minReplicas: 0`), Linux Consumption `Y1` Function App `func-pl-prod-3avzvnue`, Storage `stplprod3avzvnue`, ACR `acrplprod3avzvnue`
  - Metadata DB (`indiasouthcentral`): Azure Cosmos DB serverless `cosmos-pl-prod-3avzvnue` (DB `pacelens`, container `sessions`, partition key `/id`, 30-day `ttl`)
  - CI/CD: [.github/workflows/ci.yml](../.github/workflows/ci.yml) (`check` with path-change detection → conditional `deploy-infra` / `deploy-api` / `deploy-functions` / `deploy-web` → `smoke-test`) via Entra OIDC (`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `WEB_ORIGIN`, `ENTRA_AUTHORITY`, `ENTRA_CLIENT_ID` vars + `AZURE_STATIC_WEB_APPS_API_TOKEN` secret)
  - Subscription budget alert: \$5/month email alert configured on Azure for Students
- **Local workspace note:** Local directory is `c:\Users\Vikas\Desktop\lapscope`, using `@pacelens/*` package names (`"private": true`, never published to npm).

## Locked Decisions

### `v0.1`

- **Frontend:** Vite + React 19 + React Router + TanStack Query + Tailwind CSS v4 + `uPlot` (charts) + HTML `<canvas>` (track map).
- **Sample fixtures (Option A):** 2-lap, 55-channel trimmed Monza log (`fixtures/monza-sample.ldz` ~2.26 MB + `.ldx`) and 2-lap Red Bull Ring log (`fixtures/red-bull-ring-sample.ldz` + `.ldx`). Full 20 MB logs sit in gitignored `fixtures-large/`.
- **Parser & lap rules:** `parseLd` enforces `maxTotalSamples` (`25_000_000`) to prevent aliasing amplification; `segmentLaps` recovers flying-start Lap 1 when distance matches median within `3%` (`> 20 km/h`); `SessionContext` warns on mismatched `.ld`/`.ldx` stems.

### `v0.2` (Phase 4)

- **Metadata DB:** Azure Cosmos DB serverless (`indiasouthcentral`, DB `pacelens`, container `sessions`, partition key `/id`, 30-day `ttl`).
- **IaC:** Bicep (`infra/main.bicep` + `infra/modules/*` + `infra/params/{dev,prod}.bicepparam`).
- **Backend Azure regions:** `eastasia` for compute/storage/ACR/KV/App Insights + `indiasouthcentral` for Cosmos DB serverless (both in the Student subscription's 5 allowed regions; `eastasia` had Cosmos capacity throttling).
- **Prod Container Apps `minReplicas`:** `0` (scale-to-zero; ~10–12s cold share time, near \$0 idle).
- **Observability:** `@azure/monitor-opentelemetry` in `apps/api` and `apps/functions` exporting spans tagged with `pacelens.session_id` to Application Insights when `APPLICATIONINSIGHTS_CONNECTION_STRING` is set.
- **Local dev parity:** `docker-compose.yml` runs Azurite + CORS init + `apps/functions` + `apps/api` + `apps/web` (`nginx`), with `AzuriteBlobSessionStore` emulating Cosmos DB in Azurite.

## Solved Gotchas (Do Not Reintroduce)

1. **Tailwind v4 + `packages/ui`:** `apps/web/src/index.css` requires `@source "../../../packages/ui/src";` or UI package classes are omitted from the production CSS bundle.
2. **Playback stalling at `1×` and slow corners:** `SessionViewer.tsx` uses a continuous `playTimeS` accumulator across `requestAnimationFrame` ticks rather than `Math.round(cursorIdx)`, which previously snapped back to the same 5 m sample whenever `dt * rate < 0.5 * stepDuration`.
3. **uPlot cursor sync vs. playback:** `TraceCharts.tsx` tracks `programmaticRef` and `pointerPressedRef` so programmatic updates and passive hover do not pause playback.
4. **`.ldz` extension:** Using `.ldz` instead of `.ld.gz` prevents `vite preview` (`sirv`) from auto-setting `Content-Encoding: gzip` inconsistently across environments.
5. **Worker buffer transfer vs. Share:** `SessionContext.tsx` clones `ldBuffer` / `ldxBuffer` (`slice(0)`) before transferring to the Web Worker so raw bytes stay intact on the main thread if the user clicks **Share**.
6. **ACA Express & Functions packaging:** `ca-pl-prod-api` uses ACR credentials via Bicep (`api.bicep`) rather than `az containerapp registry set` (rejected on Express environments), and `deploy-functions` builds a flat `npm install --omit=dev` bundle (`npm pack ./packages/core`) without symlinks + waits for `syncfunctiontriggers` before activating Event Grid.

## Upcoming (`v1.0`)

- **Setup view:** Brake temperatures, tyre pressures, and bump-stop distribution details.
- **Portfolio polish (Phase 8):** README screenshots/GIFs, ADRs, runbook, self-host guide.
