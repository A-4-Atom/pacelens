---
name: pacelens-azure-pipeline
description: >-
  Deployment architecture, CI/CD workflow, and Phase 4 (v0.2) Azure Share pipeline
  constraints. Use when working on .github/workflows, infra/, apps/api, apps/functions,
  or Share/viewer flows in apps/web.
---

# PaceLens Azure & CI/CD Guide

Use this skill when modifying GitHub Actions, Azure infrastructure, or building `v0.2` (`apps/api`, `apps/functions`, `infra/`, `/s/:id`).

## Current `v0.1` Deployment (Live)

- **Hosting:** Azure Static Web Apps (`pacelens`, Free tier, `rg-pacelens-prod`, `centralindia` RG / `eastasia` SWA control plane).
- **SPA Routing:** [apps/web/public/staticwebapp.config.json](../../../apps/web/public/staticwebapp.config.json) rewrites 404/routes to `/index.html`.
- **CI/CD:** [.github/workflows/ci.yml](../../../.github/workflows/ci.yml) runs `check` (`format:check`, `build`, `lint`, `typecheck`, `test`) on PRs and pushes, then gates `deploy` (`needs: check`) on `main` using `AZURE_STATIC_WEB_APPS_API_TOKEN` and `skip_app_build: true`.

## `v0.2` (Phase 4) Agreed Design Constraints

Follow [docs/architecture.svg](../../../docs/architecture.svg) and [docs/PACELENS_PLAN.md](../../../docs/PACELENS_PLAN.md):

1. **Two-file upload race prevention:** Client gzips and `PUT`s `.ldx` **first** (if present), waits for completion, then `PUT`s `.ld` (canonical blob names `raw/<sessionId>/telemetry.ldx.gz` and `telemetry.ld.gz`). Filter Event Grid `BlobCreated` strictly to `.ld.gz`. Function treats missing `.ldx` (`404`) as approximate fallback.
2. **Decompression bomb protection:** Function checks `blobProperties.contentLength` before downloading and streams through gunzip with a hard byte counter aborting above limits (`.ld` <= 80 MB, `.ldx` <= 64 KB).
3. **Storage CORS & RBAC:**
   - Bicep must configure Blob service CORS (`PUT`, `GET`, `OPTIONS`, `x-ms-blob-type`, `content-type`, `content-encoding`) for browser direct uploads and share reads.
   - API managed identity needs `Storage Blob Delegator` (to mint user-delegation SAS) + `Storage Blob Data Contributor` (for immediate `DELETE /api/sessions/:id` cleanup).
   - Timer-triggered Azure Function handles 1-hour stuck-upload cleanup.
4. **Processed blob headers:** Upload `processed/<id>/session.bin` with `Content-Encoding: gzip` so browser `fetch()` decompresses transparently.
5. **Cosmos DB:** Partition key `/id` (single-RU point reads for `/api/sessions/:id` and `/status`).
6. **SWA Free tier + API:** Free tier cannot link Container Apps as a BYO backend; browser calls Container Apps directly with Fastify CORS enabled.
7. **Local dev parity:** Azurite does **not** emulate Event Grid—keep the processor a pure `processSession(sessionId)` handler triggered locally by HTTP or queue when `PACELENS_STORAGE=local`.

## Open Choices to Confirm Before Writing Bicep

Check [docs/CONTEXT.md](../../../docs/CONTEXT.md) for any user confirmations still pending before Phase 4 scaffolding (`Cosmos DB` vs Blob JSON, `Bicep` vs Terraform, Azure backend region, prod `minReplicas` `0` vs `1`).
