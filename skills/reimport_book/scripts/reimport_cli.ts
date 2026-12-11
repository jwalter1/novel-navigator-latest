/**
 * Zero-LLM Deterministic Reimport Harness CLI (Antigravity Quota Workflow).
 *
 * Orchestrates every non-LLM harness stage so an Antigravity IDE/agent session
 * can spend ONLY its Antigravity subscription quota on authoring/adapting book
 * text & generating missing covers/principal sprites, with $0 Gemini API billing:
 *
 * Subcommands:
 *   queue    [--short-only] [--limit 20] [--json]
 *            Lists pending Reimport Queue items sorted by severity + Greatest Books
 *            score, including current adapted pages, original pages, %, and 50% target.
 *
 *   prepare  <book-id> [--save-snapshot /tmp/reimport-snapshot-<book-id>.json] [--json]
 *            Runs live prereq gate + preservation audit, computes the 50% adaptation
 *            length plan (`computeAdaptationLengthPlan`), and reports exact preserved
 *            IDs, bespoke S3 theme keys, cover status, and missing Principal Figure
 *            (`isMain: true`) sprites.
 *
 *   finalize <book-id> [options]
 *            Runs every deterministic harness stage for a locally authored draft in
 *            `data/novels/<book-id>/`:
 *              1. Live S3 + ElevenLabs prereq gate
 *              2. Shared harness `validateBookDraft` check (incl. 50% target ratio check)
 *              3. ElevenLabs voice assignment (preserves valid voices, fills missing only)
 *              4. Gzip compression (`*.json` -> `*.json.gz`, removes uncompressed `.json`)
 *              5. Optional cover optimization (`--cover-file <path>`)
 *              6. Principal-only sprite check + optional upload (`--sprites-dir <dir>`)
 *              7. Strict `validate_book.ts <book-id>` validation
 *              8. S3 upload (`sync_static_assets.ts --scope novels --force --clean`)
 *              9. S3 catalog update + selective stale asset cleanup (`finalize_reimport.ts`)
 *             10. Post-cleanup principal sprite promotion (`/internal/reimport/upload-sprites`)
 *             11. Unified search & embeddings re-indexing (`index_book_search.ts`)
 *             12. Live HTTP verification on `http://127.0.0.1:3000`
 *
 * Examples:
 *   npm run reimport:cli -- queue --short-only --limit 15
 *   npm run reimport:cli -- prepare 1984
 *   npm run reimport:cli -- finalize 1984
 *   npm run reimport:cli -- finalize 1984 --sprites-dir /tmp/sprites-1984 --cover-file /tmp/1984_cover.jpg
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  computeAdaptationLengthPlan,
  computeCharacterSpeakingCounts,
  optimizeCoverWithImageMagick,
  optimizeSpriteWithImageMagick,
  selectSpriteTargetCharacterIds,
  validateBookDraft,
} from '../../../server/reimportHarness.ts';
import type { ImportBookMode } from '../../../src/lib/importCostEstimator.ts';
import type { Chapter, Character } from '../../../src/types.ts';

const BASE = (process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const IPC_SOCKET_PATH = path.join(os.tmpdir(), 'novel-navigator-import-ipc.sock');
const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, standard: 2 };
const WORDS_PER_PAGE = 250;

function printUsage() {
  console.log(`Zero-LLM Reimport Harness CLI (Antigravity Quota Workflow)

Usage:
  npx tsx skills/reimport_book/scripts/reimport_cli.ts queue [--short-only] [--limit 20] [--json]
  npx tsx skills/reimport_book/scripts/reimport_cli.ts prepare <book-id> [--save-snapshot <path>] [--json]
  npx tsx skills/reimport_book/scripts/reimport_cli.ts finalize <book-id> [options]

Finalize options:
  --book-mode <mode>         editorial_adaptation | public_domain_prose | early_modern_verse (auto-detected)
  --cover-file <path>        Optional replacement cover artifact to optimize & publish to S3
  --sprites-dir <dir>        Optional dir containing <charId>.jpg/.png/.webp portraits for Principal Figures (isMain: true)
  --metadata-patch <file>    Optional JSON file of metadata fields to merge onto catalog record
  --short-overview "<text>"  Optional curated premise override
  --enforce-min-ratio        Fail if unabridged adapted pages are still < 20% of originalPageLength
  --keep-audio               Preserve cached TTS audio in S3
  --keep-scene-backgrounds   Preserve scene/page background overrides in S3
  --prune-orphan-sprites     Delete S3 sprites for characterIds removed from characters.json
  --skip-voices              Skip assign_voices.ts (only if all voices are already valid & synced)
  --skip-index               Skip index_book_search.ts
  --no-mark-done             Leave book pending in metadata/reimport_queue.json
`);
}

function getFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx < 0 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function getPositionalAfterSubcommand(args: string[], valueFlags: Set<string>): string | undefined {
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      if (valueFlags.has(a)) i += 1;
      continue;
    }
    return a;
  }
  return undefined;
}

function runSubprocess(label: string, cmd: string, cmdArgs: string[], allowFail = false): boolean {
  console.log(`\n▶ ${label}`);
  const result = spawnSync(cmd, cmdArgs, {
    cwd: process.cwd(),
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    if (allowFail) {
      console.warn(`⚠ ${label} exited with code ${result.status} (continuing).`);
      return false;
    }
    console.error(`✖ ${label} failed (exit code ${result.status ?? 1}).`);
    process.exit(result.status ?? 1);
  }
  return true;
}

async function fetchJson<T = any>(url: string): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(url);
    if (!res.ok) return { ok: false, status: res.status, data: null };
    return { ok: true, status: res.status, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

function postViaIpcSocket(
  endpointPath: string,
  payload: unknown,
): Promise<{ ok: boolean; status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const req = http.request(
      {
        socketPath: IPC_SOCKET_PATH,
        path: endpointPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(body.length),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function readNovelJson<T>(bookId: string, baseName: string): { data: T; path: string; wasGzipped: boolean } {
  const dir = path.resolve(process.cwd(), 'data', 'novels', bookId);
  const rawPath = path.join(dir, baseName);
  const gzPath = `${rawPath}.gz`;
  if (fs.existsSync(rawPath)) {
    return {
      data: JSON.parse(fs.readFileSync(rawPath, 'utf8')) as T,
      path: rawPath,
      wasGzipped: false,
    };
  }
  if (fs.existsSync(gzPath)) {
    return {
      data: JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8')) as T,
      path: gzPath,
      wasGzipped: true,
    };
  }
  throw new Error(`Missing ${rawPath} (or ${gzPath}). Stage your draft JSON files under data/novels/${bookId}/ first.`);
}

function countEditionWordsAndPages(chapters: Chapter[]): { words: number; bookPages: number; lines: number; scenes: number } {
  let words = 0;
  let lines = 0;
  let scenes = 0;
  for (const ch of chapters) {
    for (const sc of ch.scenes || []) {
      scenes += 1;
      for (const d of sc.dialogue || []) {
        lines += 1;
        const t = String(d.text || '').trim();
        if (t) words += t.split(/\s+/).length;
      }
    }
  }
  return {
    words,
    bookPages: Math.max(1, Math.round(words / WORDS_PER_PAGE)),
    lines,
    scenes,
  };
}

function detectBookMode(
  explicitMode: string | undefined,
  metadata: any,
  unabridged: Chapter[],
): ImportBookMode {
  if (
    explicitMode === 'editorial_adaptation' ||
    explicitMode === 'public_domain_prose' ||
    explicitMode === 'early_modern_verse'
  ) {
    return explicitMode;
  }
  const hasModernText = unabridged.some((ch) =>
    (ch.scenes || []).some((sc) => (sc.dialogue || []).some((d) => Boolean(d.modernText))),
  );
  if (hasModernText) return 'early_modern_verse';
  const firstText = unabridged[0]?.scenes?.[0]?.dialogue?.[0]?.text || '';
  if (/^\s*editorial note:/i.test(firstText) || (typeof metadata?.originalPageLength === 'number' && metadata.originalPageLength > 0)) {
    return 'editorial_adaptation';
  }
  return 'public_domain_prose';
}

async function cmdQueue(args: string[]) {
  const shortOnly = args.includes('--short-only');
  const asJson = args.includes('--json');
  const limitRaw = Number(getFlagValue(args, '--limit') || '20');
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(300, Math.round(limitRaw)) : 20;

  const [reimpRes, coreRes] = await Promise.all([
    fetchJson<any>(`${BASE}/api/import-queue/reimport?refresh=1`),
    fetchJson<any>(`${BASE}/api/catalog/core`),
  ]);
  if (!reimpRes.ok || !reimpRes.data || !coreRes.ok || !coreRes.data) {
    console.error(`Failed to reach ${BASE}. Start the dev server with live S3 credentials first.`);
    process.exit(1);
  }

  const metaById = new Map<string, any>((coreRes.data.novelsMetadata || []).map((n: any) => [n.id, n]));
  const pageCounts = coreRes.data.novelPageCounts || {};
  const scores = coreRes.data.greatestBooksScores || {};

  let pending = (reimpRes.data.items || [])
    .filter((i: any) => !i.reimportedAt)
    .filter((i: any) => !shortOnly || i.category === 'Short Adaptation')
    .map((i: any) => {
      const meta = metaById.get(i.novelId) || null;
      const pc = pageCounts[i.novelId] || null;
      const origPages = typeof meta?.originalPageLength === 'number' ? meta.originalPageLength : null;
      const unabridgedPages = typeof pc?.unabridgedBookPages === 'number' ? pc.unabridgedBookPages : null;
      const ratioPct =
        origPages && unabridgedPages ? Number(((unabridgedPages / origPages) * 100).toFixed(1)) : null;
      const targetPages = origPages ? Math.max(1, Math.round(origPages * 0.5)) : null;
      const score = typeof scores[i.novelId] === 'number' ? scores[i.novelId] : null;
      return {
        novelId: i.novelId,
        title: meta?.title || i.novelId,
        author: meta?.author || '',
        year: meta?.year || '',
        severity: i.severity,
        category: i.category,
        recommendedBookMode: i.recommendedBookMode || null,
        greatestBooksScore: score,
        unabridgedBookPages: unabridgedPages,
        originalPageLength: origPages,
        ratioPct,
        targetPages,
        reason: i.reason,
      };
    });

  pending.sort((a: any, b: any) => {
    const sevDiff = (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9);
    if (sevDiff !== 0) return sevDiff;
    const scoreDiff = (b.greatestBooksScore ?? -1) - (a.greatestBooksScore ?? -1);
    if (scoreDiff !== 0) return scoreDiff;
    return String(a.title).localeCompare(String(b.title));
  });

  const sliced = pending.slice(0, limit);
  if (asJson) {
    console.log(JSON.stringify({ totalMatching: pending.length, returned: sliced.length, items: sliced }, null, 2));
    return;
  }

  console.log(
    `\n=== Reimport Queue${shortOnly ? ' (Short Adaptations <20%)' : ''}: ${pending.length} pending (showing ${sliced.length}) ===`,
  );
  for (const [idx, item] of sliced.entries()) {
    const scoreTag = item.greatestBooksScore != null ? `GB:${item.greatestBooksScore}` : 'GB:--';
    const pageTag =
      item.originalPageLength && item.unabridgedBookPages
        ? `${item.unabridgedBookPages}/${item.originalPageLength}p (${item.ratioPct}%, 50% target ~${item.targetPages}p)`
        : item.unabridgedBookPages
          ? `${item.unabridgedBookPages}p`
          : 'n/a';
    console.log(
      `${String(idx + 1).padStart(2, ' ')}. [${item.severity.toUpperCase()}] ${item.novelId} | ${item.title} (${scoreTag}) | ${pageTag} | ${item.category}`,
    );
  }
}

async function cmdPrepare(args: string[]) {
  const valueFlags = new Set(['--save-snapshot']);
  const bookId = getPositionalAfterSubcommand(args, valueFlags);
  if (!bookId) {
    console.error('Usage: npx tsx skills/reimport_book/scripts/reimport_cli.ts prepare <book-id> [--save-snapshot <path>] [--json]');
    process.exit(1);
  }
  const asJson = args.includes('--json');
  const snapshotPath = getFlagValue(args, '--save-snapshot') || `/tmp/reimport-snapshot-${bookId}.json`;

  if (!asJson) {
    runSubprocess('Preflight Gate (Live S3 + ElevenLabs)', 'npx', ['tsx', 'skills/import_book/scripts/check_import_prereqs.ts']);
  } else {
    const pre = spawnSync('npx', ['tsx', 'skills/import_book/scripts/check_import_prereqs.ts'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    if (pre.status !== 0) {
      console.error(pre.stderr || pre.stdout || 'Preflight gate failed.');
      process.exit(pre.status ?? 1);
    }
  }

  const auditRun = spawnSync(
    'npx',
    ['tsx', 'skills/reimport_book/scripts/audit_existing_book.ts', bookId, '--save-snapshot', snapshotPath, '--json'],
    { cwd: process.cwd(), encoding: 'utf8' },
  );
  if (auditRun.status !== 0) {
    console.error(auditRun.stderr || auditRun.stdout || 'audit_existing_book.ts failed.');
    process.exit(auditRun.status ?? 1);
  }

  const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const characters: Record<string, Character> = snapshot.characters || {};
  const existingSpriteIds: string[] = snapshot.images?.sprites?.characterIdsWithSprites || [];
  const spritePlan = selectSpriteTargetCharacterIds(characters, {
    existingSpriteIds,
    preserveExistingSprites: true,
    principalOnly: true,
  });

  const origPages =
    typeof snapshot.metadata?.originalPageLength === 'number' && snapshot.metadata.originalPageLength > 0
      ? Math.round(snapshot.metadata.originalPageLength)
      : null;
  const adaptationPlan = origPages ? computeAdaptationLengthPlan(origPages) : null;
  const currentUnabridgedPages = snapshot.pageCounts?.unabridgedBookPages ?? null;
  const currentRatioPct =
    origPages && currentUnabridgedPages ? Number(((currentUnabridgedPages / origPages) * 100).toFixed(1)) : null;

  const brief = {
    bookId,
    snapshotPath,
    title: snapshot.metadata?.title || bookId,
    author: snapshot.metadata?.author || '',
    year: snapshot.metadata?.year || '',
    genre: snapshot.metadata?.genre || [],
    stylePrompt: snapshot.metadata?.stylePrompt || '',
    reimportQueueEntry: snapshot.reimportQueueEntry || null,
    originalPageLength: origPages,
    currentUnabridgedPages,
    currentRatioPct,
    adaptationLengthPlan: adaptationPlan,
    coverNeedsRegeneration: !(snapshot.images?.cover?.exists && snapshot.images?.thumbnail?.exists),
    preservedBespokeThemeKeys: snapshot.images?.bespokeThemeKeys || [],
    preservedCharacterIds: Object.keys(characters),
    principalSpritePlan: {
      principalOnly: true,
      existingPreservedSpriteIds: spritePlan.skippedExistingIds,
      missingPrincipalSpriteIds: spritePlan.targetIds,
      principalCount: spritePlan.principalCount,
      maxSprites: spritePlan.maxSprites,
    },
    invalidOrMissingVoiceIds: snapshot.characterAudit?.invalidOrMissingVoiceIds || [],
    stagingDir: path.resolve(process.cwd(), 'data', 'novels', bookId),
  };

  if (asJson) {
    console.log(JSON.stringify(brief, null, 2));
    return;
  }

  console.log(`\n=== Antigravity Reimport Work Brief: ${bookId} ===`);
  console.log(`Title:            ${brief.title} — ${brief.author} (${brief.year})`);
  console.log(`Snapshot saved:   ${snapshotPath}`);
  console.log(`Stage drafts in:  data/novels/${bookId}/{characters,unabridged,abridged}.json`);
  if (brief.reimportQueueEntry) {
    console.log(`Queue reason:     [${brief.reimportQueueEntry.category}] ${brief.reimportQueueEntry.reason}`);
  }
  if (adaptationPlan && origPages) {
    console.log(`\n--- 50% Adaptation Sizing Target ---`);
    console.log(`Original book:    ${origPages} pp. (currently ${currentUnabridgedPages ?? '?'} pp. = ${currentRatioPct ?? '?'}%)`);
    console.log(
      `50% Target:       ~${adaptationPlan.targetPages} pp. (~${adaptationPlan.targetWords.toLocaleString()} words) -> ${adaptationPlan.chapters} chapters, ${adaptationPlan.minScenesPerChapter}–${adaptationPlan.maxScenesPerChapter} scenes/ch, ${adaptationPlan.minDialogsPerScene}–${adaptationPlan.maxDialogsPerScene} lines/scene, ${adaptationPlan.minWordsPerEntry}–${adaptationPlan.maxWordsPerEntry} words/entry`,
    );
  }
  console.log(`\n--- Asset Preservation Plan ($0 Reuse) ---`);
  console.log(`Cover art:        ${brief.coverNeedsRegeneration ? 'MISSING -> generate 1 cover (3:4)' : 'PRESENT -> KEEP (0 image calls)'}`);
  console.log(`Bespoke themes:   ${brief.preservedBespokeThemeKeys.length > 0 ? brief.preservedBespokeThemeKeys.join(', ') : '(none — map new keys to cover fallback)'}`);
  console.log(`Preserved IDs:    ${brief.preservedCharacterIds.join(', ') || '(none)'}`);
  console.log(`Existing sprites: ${brief.principalSpritePlan.existingPreservedSpriteIds.join(', ') || '(none)'}`);
  console.log(
    `Missing Principal Sprites (isMain: true only): ${brief.principalSpritePlan.missingPrincipalSpriteIds.join(', ') || '(none — 0 sprite image calls needed)'}`,
  );
  console.log(`\nWhen your draft JSON is staged, run ONE command to validate, cast voices, publish to S3 & re-index:`);
  console.log(`  npx tsx skills/reimport_book/scripts/reimport_cli.ts finalize ${bookId}`);
}

async function cmdFinalize(args: string[]) {
  const valueFlags = new Set([
    '--book-mode',
    '--cover-file',
    '--sprites-dir',
    '--metadata-patch',
    '--short-overview',
  ]);
  const bookId = getPositionalAfterSubcommand(args, valueFlags);
  if (!bookId) {
    console.error('Usage: npx tsx skills/reimport_book/scripts/reimport_cli.ts finalize <book-id> [options]');
    process.exit(1);
  }

  const explicitBookMode = getFlagValue(args, '--book-mode');
  const coverFile = getFlagValue(args, '--cover-file');
  const spritesDir = getFlagValue(args, '--sprites-dir');
  const metadataPatchPath = getFlagValue(args, '--metadata-patch');
  const shortOverviewArg = getFlagValue(args, '--short-overview');
  const enforceMinRatio = args.includes('--enforce-min-ratio');
  const keepAudio = args.includes('--keep-audio');
  const keepSceneBackgrounds = args.includes('--keep-scene-backgrounds');
  const pruneOrphanSprites = args.includes('--prune-orphan-sprites');
  const skipVoices = args.includes('--skip-voices');
  const skipIndex = args.includes('--skip-index');
  const noMarkDone = args.includes('--no-mark-done');

  console.log(`\n=== Zero-LLM Deterministic Reimport Harness Finalize: ${bookId} ===`);

  // 1. Live S3 + ElevenLabs prereq gate
  runSubprocess('Step 1/9: Live Prereq Gate (S3 + ElevenLabs)', 'npx', [
    'tsx',
    'skills/import_book/scripts/check_import_prereqs.ts',
  ]);

  // 2. Load staged local drafts & run shared harness validateBookDraft
  console.log('\n▶ Step 2/9: Shared Harness Draft Validation (server/reimportHarness.ts)');
  const coreRes = await fetchJson<any>(`${BASE}/api/catalog/core`);
  if (!coreRes.ok || !coreRes.data) {
    console.error(`Failed to fetch ${BASE}/api/catalog/core.`);
    process.exit(1);
  }
  const existingMeta = (coreRes.data.novelsMetadata || []).find((n: any) => n.id === bookId) || null;
  const existingShortOverview = shortOverviewArg || coreRes.data.novelShortOverviews?.[bookId] || undefined;
  const existingScore = coreRes.data.greatestBooksScores?.[bookId] ?? null;

  const charsLoaded = readNovelJson<Record<string, Character>>(bookId, 'characters.json');
  const unabrLoaded = readNovelJson<Chapter[]>(bookId, 'unabridged.json');
  const abrLoaded = readNovelJson<Chapter[]>(bookId, 'abridged.json');

  const characters = charsLoaded.data;
  const unabridged = unabrLoaded.data;
  const abridged = abrLoaded.data;

  const bookMode = detectBookMode(explicitBookMode, existingMeta, unabridged);
  const origPages =
    typeof existingMeta?.originalPageLength === 'number' && existingMeta.originalPageLength > 0
      ? Math.round(existingMeta.originalPageLength)
      : null;

  const report = validateBookDraft({
    bookMode,
    characters,
    chapters: unabridged,
    abridgedChapters: abridged,
    shortOverview: existingShortOverview,
    genre: Array.isArray(existingMeta?.genre)
      ? existingMeta.genre
      : existingMeta?.genre
        ? [existingMeta.genre]
        : undefined,
    greatestBooksScore: existingScore,
    originalPageLength: origPages,
    requireAssignedVoices: false,
  });

  const unabrStats = countEditionWordsAndPages(unabridged);
  const abrStats = countEditionWordsAndPages(abridged);
  console.log(
    `  Detected mode=${bookMode} | Unabridged: ${unabridged.length} ch, ${unabrStats.scenes} scenes, ${unabrStats.lines} lines, ~${unabrStats.bookPages} pp. | Abridged: ${abridged.length} ch, ${abrStats.lines} lines, ~${abrStats.bookPages} pp.`,
  );

  if (origPages && bookMode === 'editorial_adaptation') {
    const ratioPct = Number(((unabrStats.bookPages / origPages) * 100).toFixed(1));
    const targetPages = Math.max(1, Math.round(origPages * 0.5));
    console.log(
      `  Adaptation scale: ${unabrStats.bookPages} pp. vs. ${origPages} original pp. (${ratioPct}%; 50% target ~${targetPages} pp.)`,
    );
    if (unabrStats.bookPages / origPages < 0.2) {
      const msg = `Adapted unabridged length (${unabrStats.bookPages} pp., ${ratioPct}%) is still below 20% of originalPageLength (${origPages} pp.).`;
      if (enforceMinRatio) {
        console.error(`✖ ${msg}`);
        process.exit(1);
      } else {
        console.warn(`⚠ ${msg}`);
      }
    }
  }

  const errors = report.issues.filter((i) => i.severity === 'error');
  const warnings = report.issues.filter((i) => i.severity === 'warning');
  for (const w of warnings.slice(0, 15)) {
    console.warn(`  [WARN] ${w.code}: ${w.message}`);
  }
  if (errors.length > 0) {
    for (const e of errors.slice(0, 25)) {
      console.error(`  [ERROR] ${e.code}: ${e.message}`);
    }
    console.error(`✖ Harness draft validation failed with ${errors.length} error(s). Fix draft JSON before finalizing.`);
    process.exit(1);
  }
  console.log(`  ✓ Harness draft validation passed (${warnings.length} warning(s)).`);

  // Ensure uncompressed .json is present if assign_voices.ts will run, or gzip cleanly after voices
  const novelDir = path.resolve(process.cwd(), 'data', 'novels', bookId);

  // 3. Compress draft JSON to .json.gz before assign_voices (assign_voices.ts reads/writes .json.gz)
  console.log('\n▶ Step 3/9: Compress Draft JSON to .json.gz (level 9)');
  for (const baseName of ['characters.json', 'unabridged.json', 'abridged.json']) {
    const rawPath = path.join(novelDir, baseName);
    const gzPath = `${rawPath}.gz`;
    if (fs.existsSync(rawPath)) {
      const gz = zlib.gzipSync(fs.readFileSync(rawPath), { level: 9 });
      fs.writeFileSync(gzPath, gz);
      fs.unlinkSync(rawPath);
      console.log(`  Compressed ${baseName} -> ${baseName}.gz (${(gz.length / 1024).toFixed(1)} KB)`);
    } else if (fs.existsSync(gzPath)) {
      console.log(`  Using existing ${baseName}.gz`);
    }
  }

  // 4. ElevenLabs Voice Assignment (preserves valid voices, fills missing only, syncs S3 registry)
  if (!skipVoices) {
    runSubprocess('Step 4/9: ElevenLabs Voice Casting & S3 Registry Sync (Zero LLM)', 'npx', [
      'tsx',
      'skills/import_book/scripts/assign_voices.ts',
      bookId,
    ]);
  } else {
    console.log('\n▶ Step 4/9: Skipping assign_voices.ts (--skip-voices)');
  }

  // 5. Optional Cover Optimization (if Antigravity generated a replacement cover)
  let coverUpdated = false;
  if (coverFile) {
    console.log(`\n▶ Step 5/9: Optimize Replacement Cover Art (${coverFile})`);
    const rawBuf = fs.readFileSync(path.resolve(coverFile));
    const opt = await optimizeCoverWithImageMagick(rawBuf);
    const coversDir = path.resolve(process.cwd(), 'static-media', 'images', 'covers');
    const thumbsDir = path.join(coversDir, 'thumbs');
    fs.mkdirSync(thumbsDir, { recursive: true });
    fs.writeFileSync(path.join(coversDir, `${bookId}.jpg`), opt.fullBuffer);
    fs.writeFileSync(path.join(thumbsDir, `${bookId}.jpg`), opt.thumbBuffer);
    coverUpdated = true;
    console.log(
      `  ✓ Optimized cover (${(opt.fullBuffer.length / 1024).toFixed(1)} KB) & thumb (${(opt.thumbBuffer.length / 1024).toFixed(1)} KB) [ImageMagick=${opt.optimizedByImageMagick}]`,
    );
  } else {
    console.log('\n▶ Step 5/9: Cover Art Preserved (no --cover-file supplied)');
  }

  // 6. Strict CLI validation (`validate_book.ts`)
  runSubprocess('Step 6/9: Strict CLI Book Validator (validate_book.ts)', 'npx', [
    'tsx',
    'skills/import_book/scripts/validate_book.ts',
    bookId,
  ]);

  // 7. Upload rebuilt novel JSON (and cover if updated) to S3 with --force --clean
  runSubprocess('Step 7/9: Upload Rebuilt Datasets to S3 (--scope novels --force --clean)', 'npx', [
    'tsx',
    'skills/import_book/scripts/sync_static_assets.ts',
    '--scope',
    'novels',
    '--force',
    '--clean',
  ]);
  if (coverUpdated) {
    runSubprocess('Step 7b/9: Upload Updated Cover & Thumbnail to S3 (--scope covers --force --clean)', 'npx', [
      'tsx',
      'skills/import_book/scripts/sync_static_assets.ts',
      '--scope',
      'covers',
      '--force',
      '--clean',
    ]);
  }

  // 8. Finalize catalog counts/hashes + selective stale asset cleanup + mark reimport done
  const finalizeArgs = ['tsx', 'skills/reimport_book/scripts/finalize_reimport.ts', bookId];
  if (keepAudio) finalizeArgs.push('--keep-audio');
  if (keepSceneBackgrounds) finalizeArgs.push('--keep-scene-backgrounds');
  if (pruneOrphanSprites) finalizeArgs.push('--prune-orphan-sprites');
  if (coverUpdated) finalizeArgs.push('--cover-updated');
  if (noMarkDone) finalizeArgs.push('--no-mark-done');
  if (metadataPatchPath) finalizeArgs.push('--metadata-patch', metadataPatchPath);
  if (shortOverviewArg) finalizeArgs.push('--short-overview', shortOverviewArg);

  runSubprocess(
    'Step 8/9: Update S3 Catalog & Selectively Clean Stale Assets (finalize_reimport.ts)',
    'npx',
    finalizeArgs,
  );

  // 8b. Principal-only sprite check & optional upload (runs AFTER selective cleanup so bindings persist)
  const speakingCounts = computeCharacterSpeakingCounts(unabridged);
  const existingS3List = await fetchJson<any>(
    `${BASE}/api/s3/list?prefix=${encodeURIComponent(`novels/${bookId}/sprites/`)}`,
  );
  const existingSpriteIds = Array.from(
    new Set<string>(
      (existingS3List.data?.items || existingS3List.data?.files || [])
        .map((it: any) => String(it?.key || '').match(/\/sprites\/([^/]+)\.jpg$/i)?.[1])
        .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0),
    ),
  );
  const spriteSelection = selectSpriteTargetCharacterIds(characters, {
    existingSpriteIds,
    preserveExistingSprites: true,
    speakingCounts,
    principalOnly: true,
  });

  if (spritesDir) {
    console.log(`\n▶ Step 8b/9: Optimize & Upload Principal Figure Sprites (${spritesDir})`);
    const allowedPrincipals = new Set(
      Object.values(characters)
        .filter((c) => c && c.id && c.id !== 'narrator' && Boolean(c.isMain))
        .map((c) => c.id),
    );
    const resolvedDir = path.resolve(spritesDir);
    const files = fs.existsSync(resolvedDir) ? fs.readdirSync(resolvedDir) : [];
    const uploadPayload: Array<{ characterId: string; base64Jpeg: string; prompt: string }> = [];

    for (const file of files) {
      const m = file.match(/^([a-z0-9_-]+)\.(jpg|jpeg|png|webp)$/i);
      if (!m) continue;
      const charId = m[1];
      if (!allowedPrincipals.has(charId)) {
        console.log(`  Skipping "${file}" (not a Principal Figure with isMain: true).`);
        continue;
      }
      const rawBuf = fs.readFileSync(path.join(resolvedDir, file));
      const opt = await optimizeSpriteWithImageMagick(rawBuf);
      uploadPayload.push({
        characterId: charId,
        base64Jpeg: opt.buffer.toString('base64'),
        prompt: `Antigravity principal-figure portrait for ${characters[charId]?.name || charId}`,
      });
      console.log(`  Prepared principal sprite "${charId}" (${(opt.buffer.length / 1024).toFixed(1)} KB)`);
    }

    if (uploadPayload.length > 0) {
      const uploadRes = await postViaIpcSocket('/internal/reimport/upload-sprites', {
        novelId: bookId,
        sprites: uploadPayload,
      });
      if (!uploadRes.ok) {
        console.error(`✖ Sprite upload failed (${uploadRes.status}): ${uploadRes.text}`);
        process.exit(1);
      }
      console.log(`  ✓ Uploaded & merged ${uploadPayload.length} principal sprite(s): ${uploadRes.text}`);
    } else {
      console.log('  No matching Principal Figure sprite image files found in --sprites-dir.');
    }
  } else if (spriteSelection.targetIds.length > 0) {
    console.log(
      `\nℹ Principal Figure sprite audit: ${spriteSelection.skippedExistingIds.length} existing preserved; ${spriteSelection.targetIds.length} Principal Figure(s) still have no sprite (${spriteSelection.targetIds.join(', ')}).`,
    );
  } else {
    console.log(
      `\nℹ Principal Figure sprite audit: all ${spriteSelection.principalCount} Principal Figure(s) already have sprites in S3 ($0 preserved).`,
    );
  }

  // 9. Re-index Neon PostgreSQL / Cloud SQL unified search & embeddings
  if (!skipIndex) {
    runSubprocess(
      'Step 9/9: Re-Index Unified Search & Embeddings (index_book_search.ts)',
      'npx',
      ['tsx', 'skills/import_book/scripts/index_book_search.ts', bookId],
      true,
    );
  } else {
    console.log('\n▶ Step 9/9: Skipping index_book_search.ts (--skip-index)');
  }

  // Live smoke check
  console.log('\n▶ Live HTTP Verification');
  for (const fileName of ['characters.json', 'unabridged.json', 'abridged.json']) {
    const check = await fetch(`${BASE}/data/novels/${encodeURIComponent(bookId)}/${fileName}`);
    if (!check.ok) {
      console.error(`✖ Live verification failed: GET /data/novels/${bookId}/${fileName} -> HTTP ${check.status}`);
      process.exit(1);
    }
    console.log(`  ✓ GET /data/novels/${bookId}/${fileName} -> 200 OK`);
  }
  console.log(`\n✓ Zero-LLM Reimport Finalization Complete for "${bookId}"!`);
}

async function main() {
  const args = process.argv.slice(2);
  const subcommand = args[0];
  if (!subcommand || subcommand === '--help' || subcommand === '-h') {
    printUsage();
    return;
  }
  if (subcommand === 'queue') {
    await cmdQueue(args);
    return;
  }
  if (subcommand === 'prepare') {
    await cmdPrepare(args);
    return;
  }
  if (subcommand === 'finalize') {
    await cmdFinalize(args);
    return;
  }
  console.error(`Unknown subcommand "${subcommand}".`);
  printUsage();
  process.exit(1);
}

main().catch((err) => {
  console.error('reimport_cli failed:', err);
  process.exit(1);
});
