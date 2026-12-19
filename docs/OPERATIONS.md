# PaceLens Operations, Security & Self-Hosting Runbook

## 1. Self-Hosting with Docker Compose

Run the full local stack (Azurite + CORS initializer + Azure Functions processor + Fastify API + Nginx web UI):

```bash
docker compose up --build
```

- **Web UI:** `http://127.0.0.1:4173`
- **API health check:** `http://127.0.0.1:3001/health`
- **Local auth mode (`/login`):** When Entra env vars are unset in Docker Compose (`PACELENS_AUTH_MODE=local`), `/login` enables instant local development sign-in (`POST /api/auth/dev-login`) so `/sessions`, `/profile`, and session claiming can be tested end to end without an Entra tenant.

Run the end-to-end verification suite against the running Docker stack:

```bash
$env:API_BASE_URL="http://127.0.0.1:3001"; pnpm --filter @pacelens/tools smoke-share
$env:SHARE_E2E="1"; pnpm test:browser
```

Shut down and wipe Azurite volumes:

```bash
docker compose down -v
```

---

## 2. Security Controls

- **Untrusted `.ld` / `.ldx` parsing:** `parseLd` checks header magic (`0x40`), bounds, channel linked-list cycle detection, and caps total decoded samples (`maxTotalSamples = 25_000_000`) to prevent memory exhaustion.
- **Gzip-bomb protection:** `apps/functions` enforces raw blob size limits and tracks cumulative decompressed byte counts in a streaming transform (`maxRawLdBytes`, `maxRawLdxBytes`) before passing buffers to `analyzeSession`.
- **Upload-only SAS tokens:** `POST /api/sessions` issues 15-minute write-only (`cw`) user-delegation SAS URLs scoped to `raw/<id>/telemetry.ld.gz` and `telemetry.ldx.gz`. Processed blobs (`processed/<id>.plsb.gz`) stay private and are read via short-lived read-only SAS URLs or API proxy.
- **Delete token hashing:** `deleteToken` is stored only as a SHA-256 hash (`deleteTokenHash`) and verified in constant time (`crypto.timingSafeEqual`).
- **Delete-while-processing protection:** Functions use conditional Cosmos updates (`replaceSessionIfExists`) and roll back `processed/<id>.plsb.gz` if a session was deleted mid-processing so deleted sessions cannot resurrect.
- **API rate limiting & proxy headers:** Fastify enables `trustProxy: true` behind Container Apps ingress so per-IP rate limits (`@fastify/rate-limit`) do not collapse all users into one bucket.
- **Auth & RBAC:** API validates Microsoft Entra / MSA JWTs via OIDC discovery + JWKS (`jose`, including `{tenantid}` template verification for `/common/v2.0`). Azure compute uses System-Assigned Managed Identity for Storage, Cosmos (`disableLocalAuth: true`), and Key Vault.
- **Static Web App headers:** [staticwebapp.config.json](../apps/web/public/staticwebapp.config.json) enforces CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `X-Robots-Tag: noindex, nofollow` on `/s/*` share routes.

---

## 3. Observability & Diagnostics

- **OpenTelemetry:** Both `apps/api` and `apps/functions` initialize `@azure/monitor-opentelemetry` when `APPLICATIONINSIGHTS_CONNECTION_STRING` is present, attaching `pacelens.session_id` to active trace spans.
- **Health endpoint:** `GET /health` on `apps/api` checks process readiness.
- **Stuck uploads cleanup:** `cleanupStuckSessions` runs hourly in `apps/functions` to mark stale `uploading`/`processing` records older than the timeout threshold as `failed` and purge orphaned raw blobs.

---

## 4. Cost Profile (Production Azure)

| Service                                     | Tier / Mode                  | Retention / Scaling                                              |
| ------------------------------------------- | ---------------------------- | ---------------------------------------------------------------- |
| Azure Static Web Apps (`pacelens`)          | Free                         | Global static hosting                                            |
| Azure Container Apps (`ca-pl-prod-api`)     | Consumption Workload Profile | `minReplicas: 0`, `maxReplicas: 2`                               |
| Azure Functions (`func-pl-prod-3avzvnue`)   | Linux Consumption (`Y1`)     | Event Grid + hourly timer                                        |
| Azure Cosmos DB (`cosmos-pl-prod-3avzvnue`) | Serverless                   | 30-day automatic container `ttl`                                 |
| Azure Blob Storage (`stplprod3avzvnue`)     | Standard LRS Hot             | 30-day lifecycle deletion on `raw/`, `processed/`, `deadletter/` |

A **\$5/month** Azure budget alert is configured on the subscription.
