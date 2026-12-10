---
description: Core engineering and safety invariants for PaceLens across core, UI, web, and tools packages.
---

# PaceLens Core Invariants

- **Runtime portability (`packages/core/src`):** Do not use `node:*` imports, `Buffer`, or `DOMParser` in `packages/core/src/`. Only `node:*` inside `packages/core/tests/` or `tools/` is allowed.
- **Untrusted binary bounds:** Every `.ld` pointer, linked-list traversal (`nextPtr`), channel count, sample count, and `.ldx` byte size must stay bounds-checked and cycle-checked (`LdParseError` / `LdxParseError`).
- **Privacy policy (`v0.1`):** Nothing leaves the browser in `v0.1`; keep the `Share (v0.2)` button disabled until Phase 4 backend endpoints and consent flow are implemented.
- **Verification before finishing:** Run `pnpm format:check`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and (when touching UI/Worker/core runtime) `pnpm test:browser`.
