---
description: Repository guardrails for CI deploy monitoring, deterministic Docker builds, and push workflow in novel-navigator-latest.
---

# Novel Navigator — Workspace Rules

## 1. Always Verify GitHub Actions After Pushing to `main`
- After every `git push` to `main`, wait a few seconds and check the newly triggered **Deploy to Google Cloud Run** workflow using `gh`:
  1. Find the latest run ID: `gh run list -R jwalter1/novel-navigator-latest --limit 1 --json databaseId,workflowName,status,conclusion`
  2. Watch it to completion in the background: `gh run watch <run-id> -R jwalter1/novel-navigator-latest --exit-status`
- If the workflow fails, immediately fetch the failing logs (`gh run view <run-id> -R jwalter1/novel-navigator-latest --log-failed | tail -200`), diagnose the root cause, and report the exact failure along with a proposed fix.

## 2. Keep `package-lock.json` Synced for Deterministic Docker Builds
- `Dockerfile` uses `COPY package.json package-lock.json ./` and `npm ci` in both the builder and runner stages.
- Whenever `package.json` dependencies change, update `package-lock.json` (`npm install --package-lock-only --no-audit --no-fund`) and verify both `npm ci --dry-run` and `npm ci --omit=dev --dry-run` pass before committing.

## 3. Pre-Push Verification & Branch Workflow
- Run `npm run lint` (`tsc --noEmit`) and relevant Vitest tests before committing code changes.
- Ask for confirmation before committing/pushing unless the user explicitly requested a push; when approved, push directly to `main` (unless a PR is specifically requested).
