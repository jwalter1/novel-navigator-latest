# 09.1 — Build, Lint & Offline Test Verification Harness

> **Parent Card**: [`docs/context/09-macro-architecture-horizon.md`](../09-macro-architecture-horizon.md)

## 1. Abstract

Documents the verification toolchain (`npm run check` = `tsc --noEmit` + `vitest run` + `scripts/generate_code_index.ts`) and the anti-hang, fast-feedback design decisions across `tsconfig.json`, `vitest.config.ts`, `tests/helpers/httpTestServer.ts`, `scripts/routeScanner.ts`, and `tests/architectureInvariants.test.ts`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Incremental TypeScript Type-Checking (`tsconfig.json`)**:
  - Enables `"incremental": true` with `"tsBuildInfoFile": "./node_modules/.cache/tsc/tsconfig.tsbuildinfo"`. On constrained 2-vCPU / 4 GB RAM containers scanning ~222k lines of TS/TSX, this cuts repeat `npm run lint` (`tsc --noEmit`) from ~37s cold to ~7s warm while keeping build caches out of git and workspace root.
- **Bounded Vitest Worker Lifecycle (`vitest.config.ts`)**:
  - Configures `environment: "node"`, `isolate: false`, `restoreMocks: true`, `testTimeout: 15_000`, `hookTimeout: 10_000`, and `teardownTimeout: 5_000` so stray promises or handles fail fast instead of stalling CI/verification for >10 minutes.
- **Keep-Alive-Free HTTP Test Server (`tests/helpers/httpTestServer.ts`)**:
  - Node 22's built-in `fetch()` (undici) keeps HTTP/1.1 sockets alive by default, which causes `server.close()` to wait for idle socket timeouts.
  - `withTestServer(app, fn)` binds an ephemeral `127.0.0.1:0` port with `server.keepAliveTimeout = 0` and invokes `server.closeIdleConnections?.()` + `server.closeAllConnections?.()` in `finally`. Shared across `tests/routeContracts.test.ts`, `tests/authAndQuota.test.ts`, `tests/importSearchAndMetadata.test.ts`, and `tests/catalogStoreAndTts.test.ts`.
- **Single-Source Express Route Scanner (`scripts/routeScanner.ts`)**:
  - Shared AST-lite parser used by both `scripts/generate_code_index.ts` and `tests/architectureInvariants.test.ts` to extract `METHOD + path`, expand dynamic route templates, detect inline `requireAdminMiddleware`, and filter middleware-only mounts.
- **Automated Architectural & Anti-Hang Invariants (`tests/architectureInvariants.test.ts`)**:
  - Enforces: (1) security middleware ordering in `server.ts`, (2) inline admin guards on pre-guard `/api/admin/*` routes, (3) Express route uniqueness, (4) serialized write-lock enforcement, shared `server/s3JsonStore.ts` reuse, and S3 key isolation across `server/importedCatalogManifest.ts`, `server/reimportAndArchiveStore.ts`, `server/importErrorQueueStore.ts`, and `server/catalogStore.ts`, (5) Three-Tier JIT doc line budgets (≤ 180 lines), 4-part format, parent→child links, and live route/file reference checks, and (6) `tsconfig.json` incremental cache, `vitest.config.ts` timeouts, and banning raw `http.createServer(` inside `tests/*.test.ts`.

## 3. End-to-End Data Path & Control Sequence

1. **`npm run lint`**: Executes incremental `tsc --noEmit` using `node_modules/.cache/tsc/tsconfig.tsbuildinfo`.
2. **`npm test`**: Runs all 19 offline Vitest suites (`tests/**/*.test.ts`, 125 tests in ~4s), covering route contracts, auth/quotas, import harness/publishing (`tests/importPublishing.test.ts`), manifest/reimport/archive/error-queue stores (`tests/reimportAndArchiveStore.test.ts`, `tests/importErrorQueueStore.test.ts`), catalog/theme invariants (`tests/catalogAndThemeInvariants.test.ts`), sync outbox (`tests/syncOutboxService.test.ts`), catalog/TTS (`tests/catalogStoreAndTts.test.ts`), Gemini helpers, and architecture invariants.
3. **`npm run index:code`**: Runs `scripts/generate_code_index.ts` to scan `server.ts`, `server/`, `src/`, and `docs/context/` (Tier-1 + Tier-2 tree) and deterministically rewrite `CODE_INDEX.md`.

## 4. Pitfalls & Gotchas

- **Never Call Raw `http.createServer(` in `tests/*.test.ts`**: Always use `withTestServer` from `tests/helpers/httpTestServer.ts` (enforced by `tests/architectureInvariants.test.ts`) to avoid undici keep-alive teardown hangs.
- **Resolve Pending Mock Promises Before Test Exit**: In async outbox/retry tests (e.g. `tests/syncOutboxService.test.ts`), never leave an unresolved `new Promise(() => {})` attached to an in-flight mock `fetch` when switching timers or ending a test—resolve/abort it explicitly in `finally`.
- **Do Not Delete `node_modules/.cache/tsc/` Between Local Checks**: Preserving the `.tsbuildinfo` file keeps repeat `tsc --noEmit` checks ~5× faster.
- **Keep `tests/` 100% Offline**: Tests must mock Gemini, ElevenLabs, S3, and PostgreSQL so `npm test` stays under ~5s with zero external network flakiness.
