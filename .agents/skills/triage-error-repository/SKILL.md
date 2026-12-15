---
name: triage-error-repository
description: >
  End-to-end automated workflow for working through the Central Error Repository
  in novel-navigator-latest using all of its features: KPI & facet filtering,
  fingerprint-grouped prioritization, request-ID correlation across client and
  server logs, Markdown bugfix diagnostic extraction, status lifecycle management
  (open -> investigating -> resolved/ignored across all fingerprint occurrences
  with structured resolution notes), code fixes & verification, bundle export,
  safe pruning, and post-deploy Cloud Run verification. Use when the user asks
  to triage, clear, investigate, or work through the Central Error Repository or
  production error logs. Don't use for importing books (use import-book) or
  generating backgrounds (use generate-thematic-backgrounds).
---

# Antigravity Skill: Triage Central Error Repository (`novel-navigator-latest`)

Use this skill whenever the user asks to work through, triage, fix, or clear issues in the **Central Error Repository** (`server/centralErrorRepository.ts` / `CentralErrorRepositoryDashboard.tsx`).

All repository interactions are delegated to the deterministic bundled CLI:

```bash
npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts <command> [flags]
```

The CLI supports **two transport modes automatically**:
1. **Direct S3 / PostgreSQL / Local Hydration (Default in VM):** When `AWS_S3_BUCKET_NAME` + AWS credentials (and/or `DATABASE_URL`) are present in the environment, the CLI hydrates directly from `_system/central-error-repository.json` (S3), `central_error_events` (PostgreSQL), and `.runtime-data/central-error-repository.jsonl`, and flushes status changes synchronously back to S3 + SQL.
2. **Live Admin REST API Mode:** Pass `--url https://www.novelnavigator.app --token <firebase-id-token>` (or set `ERROR_REPO_URL` and `ERROR_REPO_TOKEN`) to talk directly to `/api/admin/error-logs*`.

--------------------------------------------------------------------------------

## 1. Preflight & Open Issue Snapshot

Pull the current KPI summary and prioritized open issue groups (default 7-day window; widen to `--range 30d` or `--range all` if the user asks for a full backlog sweep):

```bash
npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts list --status open --range 7d
```

Also check whether any issues are already mid-flight (`--status investigating`):

```bash
npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts list --status investigating --range 30d
```

Use the full set of filter flags when scoping a sweep:
- `--range 1h|24h|7d|30d|all`
- `--status open|investigating|resolved|ignored|all`
- `--severity fatal|error|warn|all`
- `--source server|client|api-provider|storyboard-harness|import-pipeline|process|all`
- `--category <category>` · `--novel <novelId>` · `--http-status <code>` · `--fingerprint <fp>` · `--search <query>`

**Prioritization order** (already applied by `list`):
1. `fatal` errors and `HTTP 5xx` server failures first
2. Highest `openCount` (most recurring user impact)
3. Most recent `lastSeen` timestamp
4. Remaining `error` issues, then `warn` issues

If zero open or investigating fingerprints exist, report the clean KPI summary and stop.

--------------------------------------------------------------------------------

## 2. Claim & Deep-Inspect Each Fingerprint

Process open fingerprints in priority order (group related root causes if multiple fingerprints stem from the same bug). For each fingerprint's `latestId`:

### 2a. Mark as `investigating` across the fingerprint
```bash
npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts status \
  --id <latestId> \
  --status investigating \
  --fingerprint \
  --note "Investigating root cause via automated triage"
```

### 2b. Pull the full Bugfix Diagnostic Report & correlated events
```bash
npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts detail --id <latestId>
```

Inspect **every** diagnostic section returned:
- **Error Message & Signature**: `errorName`, `errorCode`, `syscall`, `httpStatus`, `source`, `module`, `category`
- **Stack Trace & React Component Stack**: map minified frames, `module`, `route`, or `componentStack` back to source files under `src/` and `server/`
- **Underlying Cause Chain**: check nested `causeChain` entries for upstream provider/network/SQL failures
- **HTTP Request Snapshot (Sanitized)**: inspect `method`, `route`, `url`, `query`, `body`, `responseBody`, `durationMs`
- **Domain & Execution Context**: check `novelId`, `context`, and `environment` (`runtime`, `revision`, `viewport`, `online`)
- **Pre-Crash Breadcrumbs**: trace the last 30 `navigation`/`api`/`ui`/`harness` events leading up to the crash
- **Correlated Request Events**: if `relatedRequestRecords` is non-empty, inspect every paired client + server record sharing the same `requestId` so both sides of a failing request are understood together

--------------------------------------------------------------------------------

## 3. Diagnose, Fix, and Verify Locally

Classify each fingerprint into one of three buckets:

1. **Actionable Code Bug (Fix Now):**
   - Locate the root cause in `src/` or `server/`.
   - Implement a clean, minimal, permanent fix (preserve existing comments/docstrings).
   - Add or update a targeted Vitest unit test in `tests/` when practical to prevent regressions.
   - Verify before resolving:
     ```bash
     npm run lint
     npx vitest run <relevant-test-file>
     ```
   - If chunking, lazy loading, or build configuration changed, also run `npm run build`.

2. **Already Fixed on `main` (Stale Revision / Old Tab):**
   - Confirm the stack/symptom was already fixed in a recent commit (check `git log -n 15 --oneline` and `environment.revision` / bundle hash).
   - Mark as **`resolved`** with `--fingerprint` and a `resolutionNote` citing the existing commit SHA.

3. **Non-Actionable External / Benign Noise:**
   - Examples: third-party browser extension errors, bot probe 404s, user-aborted navigation requests, transient upstream 503 rate spikes already handled with retries/fallbacks.
   - Mark as **`ignored`** with `--fingerprint` and a concise, factual rationale in `--note`.

--------------------------------------------------------------------------------

## 4. Update Status & Resolution Notes (Audit Trail)

Always update **all occurrences of the fingerprint** (`--fingerprint`) with a clear, structured `--note` containing:
- Root cause summary
- Files modified (or existing commit SHA / ignore rationale)
- Verification performed (`npm run lint`, Vitest tests)

```bash
# For fixed or already-fixed issues:
npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts status \
  --id <latestId> \
  --status resolved \
  --fingerprint \
  --note "Fixed <root cause> in <file>. Verified with npm run lint + vitest."

# For benign/non-actionable noise:
npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts status \
  --id <latestId> \
  --status ignored \
  --fingerprint \
  --note "Ignored: <factual reason why benign/external>."
```

--------------------------------------------------------------------------------

## 5. Export Triage Bundle (Optional) & Safe Pruning

- **Export a Markdown or JSON bundle** when the user wants a shareable audit report or before pruning:
  ```bash
  npx tsx .agents/skills/triage-error-repository/scripts/error_repo_cli.ts export \
    --format md \
    --status all \
    --range 7d \
    --out /tmp/error-triage-report.md
  ```
- **Pruning rules (safety guardrails):**
  - Only run `prune` when the user asks to clean/prune resolved or ignored logs:
    - `--scope resolved` — deletes only `resolved` records
    - `--scope ignored` — deletes both `resolved` and `ignored` records
  - **NEVER** run `--scope all` without explicit user confirmation (the CLI enforces `--confirm-all`).

--------------------------------------------------------------------------------

## 6. Commit, Push & Post-Deploy Verification (`AGENTS.md`)

1. Run `npm run lint` and relevant Vitest tests across all code fixes made during the triage pass.
2. Present a concise summary table of every fingerprint processed (`fingerprint`, `severity`, `count`, `action taken`, `files/note`).
3. Ask for confirmation before committing/pushing to `main` (use clickable confirmation buttons via `ask_question`).
4. Once approved and pushed to `main`:
   - Check the triggered **Deploy to Google Cloud Run** workflow:
     ```bash
     gh run list -R jwalter1/novel-navigator-latest --limit 1 --json databaseId,workflowName,status,conclusion
     gh run watch <run-id> -R jwalter1/novel-navigator-latest --exit-status
     ```
   - Confirm both **Build and Deploy to Cloud Run** and **Post-Deploy Browser & CDN Audit** pass.
   - Re-run `list --status open --range 1h` after deploy to verify zero new regressions were logged.
