# 08 — Auth, Security, Admin & Cost Tracking

## 1. Abstract

Documents Novel Navigator's zero-IAM Firebase RS256 authentication, admin RBAC, S3 storage namespace isolation, per-user/guest daily API quotas, multi-layer API cost ledger & dashboard, and Facebook Data Deletion compliance endpoints. Implemented in `server/authAndQuota.ts`, `server/apiCostTracker.ts`, `server/searchAndCostRoutes.ts`, `server/facebookDataDeletion.ts`, and `server.ts`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Stateless RS256 Firebase JWT Verification (`server/authAndQuota.ts`)**:
  - `verifyFirebaseIdToken()` fetches and caches Google's official X.509 certs (`securetoken@system.gserviceaccount.com`) with `Cache-Control` `max-age` honoring, single-flight coalescing (`inFlightCertFetch`), and forced refresh on unknown `kid`.
  - Validates `alg === "RS256"`, `aud`, `iss`, `sub`, `exp`, `iat`, `auth_time`, and RSA-SHA256 signature via Node `crypto.verify` without needing GCP IAM service account keys.
  - Admin privilege requires `email === ADMIN_EMAIL` (`jwalter1@gmail.com`) AND `email_verified === true`.
- **Middleware-First Defense in Depth (`server.ts`)**:
  1. `attachAuthUserMiddleware` attaches `req.authUser` (`null` for guests).
  2. `apiCostContextMiddleware` initializes `AsyncLocalStorage` context (`module`, `purpose`, `callType`, `novelId`, `route`, `userEmail`).
  3. Route-level guards mount `requireAdminMiddleware`, `guardS3AccessMiddleware`, and `enforceApiQuota("ai" | "tts")` strictly BEFORE any domain `register*Routes(...)`.
- **S3 Namespace & Path Traversal Containment (`guardS3AccessMiddleware`, `server/localS3Emulator.ts`)**: Blocks `..` and null bytes across `key`, `prefix`, `sourceKey`, `destinationKey`, and `novelId`; restricts non-admin `/api/s3/put-object-post` (and emulator `/upload-json-post` alias), `/api/s3/delete`, and `users/...` reads strictly to `users/<req.authUser.uid>/`; blocks non-admin root/user listings on `/api/s3/list`; local S3 fallback routes all disk access through `resolveSafeLocalS3Path()`.
- **Daily Quota Buckets (`enforceApiQuota`)**: Tracks UTC-day usage per `uid:<uid>` (default 300 AI / 600 TTS) or `ip:<ip>` (default 50 AI / 150 TTS) in memory + atomic `.tmp` rename to `.runtime-data/api-usage-quota.json`. Admin is exempt (`X-API-Quota-Limit: unlimited`).
- **4-Layer Durable Cost Ledger (`server/apiCostTracker.ts`)**: `instrumentGenAI` Proxy + manual `recordApiCostEvent` write to RAM ring (50k cap) → local JSONL (`.runtime-data/api-cost-ledger.jsonl`) → Neon PostgreSQL (`api_cost_events`, parameterized SQL) → fallback S3 snapshot (`_system/api-cost-ledger.json`), redacting any API key patterns from error messages.

## 3. End-to-End Data Path & Control Sequence

1. **Authenticated Request**: Client `apiFetch` (`src/lib/apiAuthFetch.ts`) attaches `Authorization: Bearer <firebaseIdToken>`.
2. **Auth & Quota Gate**: `attachAuthUserMiddleware` verifies JWT → `apiCostContextMiddleware` seeds `AsyncLocalStorage` → `requireAdminMiddleware` / `guardS3AccessMiddleware` / `enforceApiQuota` enforces access and emits `X-API-Quota-*` headers (`GET /api/quota/status` exposes current bucket state).
3. **Instrumented AI/TTS Call**: Route invokes `instrumentGenAI(ai)` or `recordApiCostEvent()` → computes exact token + thinking + cached + media + grounding USD cost via `MODEL_PRICING_CATALOG` → persists to RAM, JSONL, and PostgreSQL.
4. **Admin Cost & User Management**: Admin panel queries `GET /api/admin/cost-dashboard/summary`, exports `GET /api/admin/cost-dashboard/export.csv`, clears via `POST /api/admin/cost-dashboard/clear`, inspects users via `GET /api/admin/users`, and monitors compliance via `GET /api/admin/facebook-data-deletions`.
5. **Account & Facebook Deletion**: Users delete their own account via `DELETE /api/user/account`; Meta webhook hits `POST /api/facebook/data-deletion` and returns a signed confirmation status URL (`/data-deletion/facebook/:code`, `/api/facebook/data-deletion/status/:code`).

### Tier-2 Submodule Design Cards
- [`docs/context/08-auth-admin-and-costs/persistence-timers-and-test-isolation.md`](./08-auth-admin-and-costs/persistence-timers-and-test-isolation.md) — `.unref?.()` debounced quota/S3 timers and `VITEST === "true"` isolation guards in `authAndQuota.ts` & `apiCostTracker.ts`.
- [`docs/context/08-auth-admin-and-costs/s3-access-guard-and-local-emulator.md`](./08-auth-admin-and-costs/s3-access-guard-and-local-emulator.md) — Multi-param `guardS3AccessMiddleware` enforcement and path-confined `server/localS3Emulator.ts`.

## 4. Pitfalls & Gotchas

- **NEVER Reorder Middleware Above Route Registration**: Mounting any post-guard route registrar before `requireAdminMiddleware`, `guardS3AccessMiddleware`, or `enforceApiQuota` in `server.ts` creates an immediate auth/quota bypass. Any `/api/admin/*` route inside pre-global-guard modules (`server/userAndBookDataRoutes.ts`, `server/facebookDataDeletion.ts`) MUST mount `requireAdminMiddleware` inline—both rules and Express route uniqueness are enforced automatically by `tests/architectureInvariants.test.ts` via `scripts/routeScanner.ts`.
- **Never Expose Secrets to Client**: `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `DATABASE_URL`, and AWS credentials stay strictly server-side; `sanitizeErrorMessage()` redacts `AIza...` and `sk_...` from logged error strings.
- **Quota Store Persistence in Serverless/Ephemeral FS**: `.runtime-data/api-usage-quota.json` falls back to `os.tmpdir()` if workspace isn't writable—remember quotas reset on cold container recycle unless moved to PostgreSQL/Redis (see Card 09).
- **Email Verification Required for Admin**: `isAdmin` is `false` unless `email_verified === true` on the Firebase JWT; never relax this check.
