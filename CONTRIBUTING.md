# Contributing to PaceLens

Thanks for your interest in contributing to PaceLens!

## Getting Started

1. Ensure you have **Node.js >= 22** and **pnpm 9.5+**.
2. Clone the repository and install dependencies:
   ```bash
   pnpm install
   ```
3. Run the full verification suite before and after making changes:
   ```bash
   pnpm format:check
   pnpm build
   pnpm lint
   pnpm typecheck
   pnpm test
   ```
4. If you change UI or Web Worker behavior, also run the Playwright browser tests:
   ```bash
   pnpm test:browser
   ```

## Guidelines

- **Keep `@pacelens/core` runtime-agnostic:** Do not import `node:*` APIs inside `packages/core/src/`. Only use standard Web/ECMAScript APIs (`DataView`, typed arrays, `TextDecoder`) so the exact same code runs in browser Web Workers and serverless functions.
- **No large binary logs in Git:** Keep full `.ld` telemetry recordings in `fixtures-large/` (gitignored). Small trimmed test fixtures belong in `fixtures/`.
- **Pull requests:** Keep PRs focused, include unit or E2E tests for new behavior, and ensure the `CI & Deploy` check job passes cleanly.
