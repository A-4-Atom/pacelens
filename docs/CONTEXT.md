# PaceLens — Project Context & Handoff

> Quick-start context for any new AI agent session or contributor. Keep this updated as milestones ship.

## Current Milestone

- **Active release:** `v0.1` (Local Browser Analyzer) — **Complete & Deployed**
- **GitHub repo:** `A-4-Atom/pacelens` (`main` branch)
- **Azure `v0.1` setup:**
  - Resource Group: `rg-pacelens-prod` (`centralindia`)
  - Static Web App: `pacelens` (`Free` SKU, `eastasia` control plane, global edge)
  - GitHub Secret configured: `AZURE_STATIC_WEB_APPS_API_TOKEN`
  - Subscription budget alert: \$5/month email alert configured on Azure for Students
- **Local workspace note:** Local directory is `c:\Users\Vikas\Desktop\lapscope`, using `@pacelens/*` package names (`"private": true`, never published to npm).

## Locked Decisions (`v0.1`)

- **Frontend:** Vite + React 19 + React Router + Tailwind CSS v4 + `uPlot` (charts) + HTML `<canvas>` (track map).
- **Sample fixture (Option A):** 2-lap, 55-channel trimmed Monza log (`fixtures/monza-sample.ldz` ~2.26 MB + `fixtures/monza-sample.ldx`), decompressed client-side with `DecompressionStream`. Full 20 MB log sits in gitignored `fixtures-large/`.
- **Share UI in `v0.1`:** Disabled `Share (v0.2)` placeholder button in `SessionHeader`.
- **CI/CD:** Single gated workflow in [.github/workflows/ci.yml](../.github/workflows/ci.yml) (`check` -> `deploy` on `main`).

## Solved Gotchas (Do Not Reintroduce)

1. **Tailwind v4 + `packages/ui`:** `apps/web/src/index.css` requires `@source "../../../packages/ui/src";` or UI package classes are omitted from the production CSS bundle.
2. **Playback stalling at `1×` and slow corners:** `SessionPage.tsx` uses a continuous `playTimeS` accumulator across `requestAnimationFrame` ticks rather than `Math.round(cursorIdx)`, which previously snapped back to the same 5 m sample whenever `dt * rate < 0.5 * stepDuration`.
3. **uPlot cursor sync vs. playback:** `TraceCharts.tsx` tracks `programmaticRef` and `pointerPressedRef` so programmatic updates and passive hover do not pause playback.
4. **`.ldz` extension:** Using `.ldz` instead of `.ld.gz` prevents `vite preview` (`sirv`) from auto-setting `Content-Encoding: gzip` inconsistently across environments.

## Next Up (`v0.2` / Phase 4 — Shareable Sessions)

Before generating `infra/`, `apps/api/`, and `apps/functions/`, confirm these 4 open choices:

1. **Metadata DB:** Cosmos DB serverless (partition key `/id`) vs. `summary.json` in Blob Storage.
2. **IaC tool:** Bicep (planned) vs. Terraform.
3. **Backend Azure region:** `centralindia` vs. `southeastasia` / `eastasia` (verify Student quota for Container Apps, Cosmos serverless, and Functions).
4. **Prod Container Apps `minReplicas`:** `0` (near-zero idle cost, 1–3s cold start) vs. `1` (instant response, uses Student credits).

_(Auth / user profiles / `My sessions` are intentionally deferred to `v0.3` / Phase 6; `v0.2` uses unguessable UUIDv4 share links + hashed `deleteToken`.)_
