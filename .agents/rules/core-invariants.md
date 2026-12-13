---
description: Core engineering and safety invariants for PaceLens across core, UI, web, API, Functions, and tools packages.
---

# PaceLens Core Invariants

- **Runtime portability (`packages/core/src`):** Do not use `node:*` imports, `Buffer`, or `DOMParser` in `packages/core/src/`. Only `node:*` inside `packages/core/tests/` or `tools/` is allowed.
- **Untrusted binary bounds:** Every `.ld` pointer, linked-list traversal (`nextPtr`), channel count, sample count, and `.ldx` byte size must stay bounds-checked and cycle-checked (`LdParseError` / `LdxParseError`).
- **Upload on Share only:** Raw `.ld` and `.ldx` files remain in browser memory until the user explicitly clicks **Share**; never auto-upload on file drop.
- **Verification before finishing:** Run `pnpm format:check`, `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and (when touching UI/Worker/core runtime) `pnpm test:browser`.
