# 08.2 — S3 Access Guard & Local Filesystem S3 Emulator

> **Parent Card**: [`docs/context/08-auth-admin-and-costs.md`](../08-auth-admin-and-costs.md)

## 1. Abstract

Documents the defense-in-depth boundary protecting `/api/s3/*` across both real AWS S3 (`server/s3StorageRoutes.ts`) and the local filesystem emulator (`server/localS3Emulator.ts`), guarded upstream by `guardS3AccessMiddleware` in `server/authAndQuota.ts` and verified offline in `tests/authAndQuota.test.ts` and `tests/architectureInvariants.test.ts`.

## 2. Design Patterns, Algorithms & Mechanisms

- **Multi-Parameter Traversal & Namespace Guard (`server/authAndQuota.ts`)**:
  - `guardS3AccessMiddleware` inspects `key`, `prefix`, `sourceKey`, `destinationKey`, and `novelId` across both `req.body` and `req.query`, rejecting any `..` segment, null byte (`\0`), or slash inside `novelId` with `400 INVALID_KEY`.
  - Enforces authentication (`401`) and owner-scoped `users/<req.authUser.uid>/` prefix checks (`403` for non-admin cross-namespace writes) on `/api/s3/put-object-post` (including the local emulator `/upload-json-post` alias) and `/api/s3/delete`.
  - Blocks non-admin root/user listings on `GET /api/s3/list` and enforces owner-scoped access on any `users/...` read, prefix, or copy target.
- **Path-Confined Local S3 Emulator (`server/localS3Emulator.ts`)**:
  - Extracted from `server.ts` into `createLocalS3EmulatorMiddleware(deps)` so local fallback storage is independently testable and cannot bypass security middleware.
  - When real AWS S3 credentials + bucket are configured, passes straight through (`next()`) to `registerS3StorageRoutes`.
  - Every local filesystem operation (`exists`, `get`, `upload`, `upload-json`, `put-object-post`, `upload-json-post`, `get-object-post`, `get-base64`, `delete`, `copy`, `clear-novel`, `reindex`) resolves targets strictly through `resolveSafeLocalS3Path(s3LocalDir, ...segments)` using `path.resolve` + a trailing `path.sep` boundary check (`resolved.startsWith(baseDir + path.sep)`), plus `isValidEmulatorNovelId()` for `novelId` operations.

## 3. End-to-End Data Path & Control Sequence

1. **Auth & Admin Gates (`server.ts`)**: `attachAuthUserMiddleware` populates `req.authUser` → route-level `requireAdminMiddleware` protects `/api/s3/upload`, `/api/s3/upload-json`, `/api/s3/reindex`, `/api/s3/copy`, `/api/s3/clear-novel`, and `/api/s3/clear-all`.
2. **S3 Access Guard**: `app.use("/api/s3", guardS3AccessMiddleware)` validates all key/prefix/copy/novelId parameters and enforces `users/<uid>/` isolation on mutations and reads.
3. **Local Emulator vs. Real S3**: `createLocalS3EmulatorMiddleware` handles `/api/s3/*` locally inside `s3_local/` when AWS credentials are unset (re-verifying `resolveSafeLocalS3Path`), or calls `next()` to hand off to `registerS3StorageRoutes`.

## 4. Pitfalls & Gotchas

- **Never Mount `createLocalS3EmulatorMiddleware` Above Guards**: Mounting the emulator before `requireAdminMiddleware` or `guardS3AccessMiddleware` in `server.ts` would expose unauthenticated local disk writes (blocked by `tests/architectureInvariants.test.ts`).
- **Never Call Raw `path.join(s3LocalDir, ...)` in `server/localS3Emulator.ts`**: Always use `resolveSafeLocalS3Path()` (enforced by `tests/architectureInvariants.test.ts`).
- **Keep Emulator Aliases Synced with `guardS3AccessMiddleware`**: Any alias handled by `localS3Emulator.ts` (such as `/upload-json-post`) MUST also be listed in `guardS3AccessMiddleware`'s mutation rules so local mode never drifts weaker than production S3.
