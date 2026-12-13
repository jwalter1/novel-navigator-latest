# 09 — Macro Architecture Horizon & Cost-Benefit Register

## 1. Abstract

Evaluates high-impact, whole-architecture upgrade candidates beyond incremental modularization. Rather than executing risky rewrites blindly, this register weighs **Migration Cost**, **Regression Risk**, **Long-Term Maintenance Payoff**, and **Explicit Trigger Criteria** so engineering decisions remain economically disciplined across future passes.

## 2. Design Patterns, Algorithms & Mechanisms

- **Strangler-Fig Incremental Decomposition**: Extract pure domain helpers, state slices, and route modules behind stable contracts (`tests/routeContracts.test.ts`, `tests/architectureInvariants.test.ts`) before replacing container shells.
- **Option-Value Economics**: Defer high-cost structural rewrites until concrete pain thresholds (build time, edit defect rate, multi-instance deployment) cross their documented trigger criteria.
- **Observability-Driven Prioritization**: Use `CODE_INDEX.md` file-size rankings and `tests/architectureInvariants.test.ts` feedback to target only the files that actually cause maintenance drag.

## 3. Macro Cost-Benefit & Long-Term Horizon Matrix

| Candidate Architectural Upgrade | Current Hotspot(s) | Migration Cost | Regression Risk | Long-Term Payoff | Recommendation Now | Trigger Criteria to Execute |
| --- | --- | --- | --- | --- | --- | --- |
| **1. Decompose `src/App.tsx` via Domain Contexts/Zustand + URL Router** | `src/App.tsx` (~15.5k lines; down ~2.3k lines after extracting `src/components/CharacterPortraitModals.tsx`, `src/components/ReaderUtilityModals.tsx`, and `src/components/SettingsModal.tsx`) | High (3–5 days) | Medium–High (deeply coupled reader, audio, modal & sync state) | **Very High** (cuts frontend edit cost & re-render bugs by 50%+) | **Phase incrementally**: extract domain hooks (`useCatalogState`, `useReaderNavigation`, `useAudioNarration`) next | Execute full router/store split when adding multi-route deep linking or when `App.tsx` causes repeated cross-feature regressions |
| **2. Split `server/bookImportPipeline.ts` into Stage Modules + Durable DB Job Queue** | `server/bookImportPipeline.ts` (~13.5k lines, in-process background jobs); `server.ts` already cut 62% to ~3.3k lines across 9 extracted route modules | Medium–High (2–4 days) | Medium (resumable job state & S3/PG checkpoints) | **High** (isolated testing per stage, safer retries, horizontal scaling) | **Defer full queue rewrite**; split pure stages (importDiscovery, importAdaptation, importPublishing) next | Execute durable DB/worker queue if moving to multi-instance deployment or running >1 concurrent headless import worker |
| **3. Unify Catalog Source-of-Truth (PostgreSQL Primary vs. S3 Gzipped JSON + Overlay)** | `server/catalogStore.ts`, `core-catalog.json.gz`, `/api/catalog/imported`, `/api/catalog/archived` | High (3–4 days + data migration) | Medium–High (bootstrap latency, offline/CDN cache invalidation) | **Medium–High** (eliminates 3-way merge & write-lock choreography) | **Keep S3 gzipped bundles now** (fast CDN/ETag reads, low DB load); keep `mergeCatalogMetadata` well-tested | Migrate to PG-backed catalog + generated CDN snapshot if concurrent multi-admin catalog edits or complex server-side filtering/sorting grow |
| **4. Modularize Giant Admin & Modal Shells (`AdminPanel`, `NovelLanding`, `ImportQueueModal`, `LibrarySearchModal`)** | 4 TSX files totaling ~26.4k lines (`6k–7.6k` each) | Medium (2–3 days total, low per-file) | Low–Medium (mostly UI composition & prop wiring) | **High** (fast localized edits, lower JIT context size, cleaner dark/light parity) | **Continue opportunistically** (following `src/components/CatalogNovelCards.tsx` + `src/lib/novelLandingHelpers.ts` + `src/components/ReaderUtilityModals.tsx`) | Extract sub-tabs/sub-modals whenever touching any of those 4 files for >100 lines of change |
| **5. Add Headless Playwright E2E Smoke + Dual-Theme Visual Regression Suite** | No automated browser UI verification in CI yet | Medium (1–2 days) | Very Low (additive) | **High** (guards dark + warm parchment light mode, mobile menu & search UX automatically) | **High-ROI next milestone** now that Vitest offline suite covers 12 test files (including `tests/importHarness.test.ts`, shared `tests/helpers/httpTestServer.ts`, and incremental `tsc` / anti-hang invariants) | Trigger immediately before any major `App.tsx` state refactor or reader layout rewrite |
| **6. Move Daily Quota Buckets from Local File to PostgreSQL/Redis** | `.runtime-data/api-usage-quota.json` in `server/authAndQuota.ts` | Low (0.5 day) | Low | **Medium** (survives container restarts & multi-replica scaling) | **Defer for single-instance deployment** | Execute immediately when deploying >1 Node server replica or seeing quota resets during frequent redeploys |

## 4. Pitfalls & Gotchas

- **Big-Bang Rewrite Trap**: Rewriting `src/App.tsx` or `server/bookImportPipeline.ts` in one unverified pass carries severe regression risk (audio sync, outbox durability, dark/light themes). Always strangle incrementally behind Vitest contracts.
- **Premature Microservices / Distributed Queues**: Adding Redis/BullMQ for a single-node Express deployment adds operational failure modes without payoff until multi-replica scaling is actually needed.
- **Hidden Coupling in `App.tsx`**: `App.tsx` holds refs shared across reader navigation, audio prefetching, sync outbox, and modals—map every shared ref before lifting a slice into a custom hook or store.
- **Forgetting Dual-Theme Verification**: Any frontend architecture split MUST be verified in BOTH dark mode and warm parchment light mode on desktop and mobile viewports.
