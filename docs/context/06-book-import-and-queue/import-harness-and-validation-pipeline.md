# 06.1 — Import Harness, Deterministic Pre-Repair & Validation Pipeline

> **Parent Card**: [`docs/context/06-book-import-and-queue.md`](../06-book-import-and-queue.md)

## 1. Abstract

Documents the design of the book-import validation harness (`server/importHarness.ts`) and its integration into Stage 5 (`validate`), Stage 6b (`sprites`), and Gemini call execution in `server/bookImportPipeline.ts`. Focuses on eliminating >10-minute quality-control stalls through $0 deterministic pre-repair, bounded parallel S3 reads, and hard per-call LLM timeouts.

## 2. Design Patterns, Algorithms & Mechanisms

- **Deterministic Pre-Repair Before LLM Regeneration (`server/importHarness.ts`)**:
  - `sanitizeChapterTitleDeterministic()`, `sanitizeSceneTitleDeterministic()`, and `sanitizeStagedChapterDeterministic()` run as pure, non-mutating transforms over staged chapters before `validateBookDraft()` evaluates LLM repair triggers.
  - Fixes mechanical defects at $0 without invoking Gemini:
    1. Re-indexes non-sequential chapter IDs to match `chapterIndex + 1`.
    2. Replaces empty or bare numeral/Roman chapter titles (`"1"`, `"IV"`, `"Chapter III"`) with clean fallback labels derived from prose/title context.
    3. Replaces empty, bare numeral, or generic scene titles (`"Scene 1"`, `"Part 2"`) with descriptive scene titles.
    4. Strips empty/whitespace-only dialogue lines.
    5. Remaps unknown `characterId` references (missing from `characters` roster) to `"narrator"`.
    6. Splits oversized scenes exceeding `maxDialogsPerScene` into balanced consecutive scenes with unique sequential scene IDs, and deduplicates colliding scene IDs.
- **Substantive Defect Validation (`validateBookDraft`)**:
  - Reserves expensive LLM auto-repair strictly for substantive quality issues that cannot be fixed deterministically: `MISSING_MODERN_TEXT`, `LOW_PROSE_RETENTION`, `UNAUDITED_GENRE`, `MISSING_EDITORIAL_NOTE`, and structurally empty chapters.
  - Converts unresolved blocking defects into structured triage records via `buildValidationErrorQueueEntries()` for `GET /api/import/error-queue`.
- **Stage State Machine (`resolveNextHarnessStage`)**:
  - Deterministically maps completed stage flags to the next resumable pipeline step so interrupted background/headless runs resume cleanly from checkpoints.
- **Bounded Parallel S3 I/O & Hard Gemini Timeouts (`server/bookImportPipeline.ts`)**:
  - Stage 5 (`validate`) loads staged chapter JSONs in parallel batches (`S3_CHAPTER_READ_BATCH = 10`) and persists deterministically sanitized chapters back to S3 in parallel before running validation.
  - Stage 6b (`sprites`) loads staged chapters in parallel batches (`SPRITE_READ_BATCH = 10`) instead of serial `for` loops.
  - `callGeminiWithRetry()` races every Gemini SDK call against `DEFAULT_IMPORT_GEMINI_TIMEOUT_MS = 120_000` using a `.unref?.()`-guarded `setTimeout` cleared in `finally`, preventing a hung upstream HTTP stream from wedging headless import jobs indefinitely.

## 3. End-to-End Data Path & Control Sequence

1. **Stage 5 Entry (`validate`)**: `bookImportPipeline.ts` loads all staged chapters from S3 in batches of 10.
2. **Zero-Cost Sanitization**: Each chapter runs through `sanitizeStagedChapterDeterministic()` with the job's character roster; only modified chapters are written back to S3 in parallel.
3. **Draft Audit**: `validateBookDraft()` inspects the sanitized chapters, metadata, editorial note, and prose retention metrics.
4. **Targeted Repair / Error Queue**: Only chapters with remaining substantive errors trigger bounded LLM repair passes; unresolved errors emit `buildValidationErrorQueueEntries()` records.
5. **Offline Regression Guard**: `tests/importHarness.test.ts` exercises `resolveNextHarnessStage`, title/chapter sanitizers (proving mechanically broken chapters pass `validateBookDraft` with 0 errors), substantive defect detection, and error-queue builders with zero network or S3 calls.

## 4. Pitfalls & Gotchas

- **Never Mutate Input Chapter Objects**: `sanitizeStagedChapterDeterministic()` must clone scenes/dialogue arrays before modifying them so callers can diff `changed` reliably and avoid corrupting in-memory job caches.
- **Always `.unref?.()` and `clearTimeout()`**: Any timeout timer added around Gemini calls inside `bookImportPipeline.ts` must call `timer.unref?.()` and clear in `finally` to prevent timer leaks or Node shutdown hangs.
- **Preserve Character Roster Integrity**: Falling back unknown speakers to `"narrator"` is safe because `"narrator"` is always rendered without requiring a character portrait; never invent synthetic character IDs during deterministic sanitization.
- **Batch Size Ceiling**: Keep S3 parallel batch sizes bounded (`10`) so large 80–150 chapter unabridged books saturate latency without triggering AWS socket/rate exhaustion.
