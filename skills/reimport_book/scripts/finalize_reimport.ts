/**
 * Finalizes an asset-preserving book reimport after novel JSON files are synced to S3.
 *
 * What it does:
 *  1. Reads the reimported characters/abridged/unabridged editions (from local data/novels/<book-id>/
 *     or live S3-backed server http://127.0.0.1:3000/data/novels/<book-id>/).
 *  2. Computes exact canonical dialog counts, book page counts, reading time estimates,
 *     and structure checksums (abridgedHash, unabridgedHash) using src/lib/progressChecksums.ts.
 *  3. Collects all scene.background keys used in the reimported editions and merges them with
 *     existing S3 novelThemes[<book-id>]—strictly preserving every existing bespoke S3 plate URL
 *     and mapping only newly introduced keys to the book's cover image ("/images/covers/<book-id>.jpg").
 *  4. Calls POST /internal/reimport/update-catalog over the local IPC Unix socket to update
 *     S3 catalog-data/core-catalog.json.gz and catalog-data/thematic-backgrounds.json.gz,
 *     bust server LRU caches, and mark <book-id> completed in metadata/reimport_queue.json.
 *  5. Calls POST /internal/reimport/clean-stale-assets over the local IPC Unix socket to clear
 *     stale cached TTS audio and stale scene/page background overrides while strictly preserving
 *     covers, thumbnails, bespoke S3 thematic fallback plates, character sprites, and voice assignments.
 *
 * Usage:
 *   npx tsx skills/reimport_book/scripts/finalize_reimport.ts <book-id> [options]
 *
 * Options:
 *   --keep-audio               Do not delete novels/<book-id>/audio/*
 *   --keep-scene-backgrounds   Do not delete novels/<book-id>/backgrounds/* or clear scene keys in assignments.json
 *   --prune-orphan-sprites     Delete S3 sprites ONLY for characterIds no longer present in characters.json
 *   --cover-updated            Also invalidate S3 cover LRU cache
 *   --no-mark-done             Do not mark <book-id> completed in S3 metadata/reimport_queue.json
 *   --metadata-patch <file>    Path to JSON object of metadata fields to merge onto existing record
 *   --short-overview "<text>"  Optional replacement curated premise
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  computeNovelStructureHash,
  prepareRuntimeChapters,
} from '../../../src/lib/progressChecksums.ts';
import type { Chapter } from '../../../src/types.ts';

const BASE = (process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const IPC_SOCKET_PATH = path.join(os.tmpdir(), 'novel-navigator-import-ipc.sock');
const WORDS_PER_PAGE = 250;
const WORDS_PER_MINUTE = 220;

function postViaIpcSocket(
  endpointPath: string,
  payload: unknown,
): Promise<{ ok: boolean; status: number; json: () => Promise<any>; text: () => Promise<string> }> {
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
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: status >= 200 && status < 300,
            status,
            json: async () => JSON.parse(raw),
            text: async () => raw,
          });
        });
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function readLocalJsonIfExists<T>(bookId: string, fileName: string): T | null {
  const dir = path.resolve(process.cwd(), 'data', 'novels', bookId);
  const rawPath = path.join(dir, fileName);
  const gzPath = `${rawPath}.gz`;
  if (fs.existsSync(rawPath)) {
    return JSON.parse(fs.readFileSync(rawPath, 'utf8')) as T;
  }
  if (fs.existsSync(gzPath)) {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8')) as T;
  }
  return null;
}

async function fetchJsonOrNull<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function loadEdition(bookId: string, fileName: string): Promise<Chapter[] | null> {
  const local = readLocalJsonIfExists<Chapter[]>(bookId, fileName);
  if (Array.isArray(local)) return local;
  const remote = await fetchJsonOrNull<Chapter[]>(`${BASE}/data/novels/${encodeURIComponent(bookId)}/${fileName}`);
  return Array.isArray(remote) ? remote : null;
}

async function loadCharacters(bookId: string): Promise<Record<string, any> | null> {
  const local = readLocalJsonIfExists<Record<string, any>>(bookId, 'characters.json');
  if (local && typeof local === 'object' && !Array.isArray(local)) return local;
  const remote = await fetchJsonOrNull<Record<string, any>>(
    `${BASE}/data/novels/${encodeURIComponent(bookId)}/characters.json`,
  );
  return remote && typeof remote === 'object' && !Array.isArray(remote) ? remote : null;
}

function computeStats(chapters: Chapter[]) {
  let dialogueLines = 0;
  let words = 0;
  const bgKeys = new Set<string>();
  for (const ch of chapters) {
    for (const sc of ch.scenes || []) {
      if (sc.background && typeof sc.background === 'string') {
        bgKeys.add(sc.background.trim());
      }
      for (const line of sc.dialogue || []) {
        dialogueLines += 1;
        const t = (line.text || '').trim();
        if (t) words += t.split(/\s+/).length;
      }
    }
  }
  const canonicalDialogs = dialogueLines + chapters.length;
  const bookPages = Math.max(1, Math.round(words / WORDS_PER_PAGE));
  const totalMinutes = Math.max(5, Math.round(words / WORDS_PER_MINUTE));
  const estimate =
    totalMinutes < 60
      ? `~${Math.max(5, Math.round(totalMinutes / 5) * 5)} mins`
      : `~${(totalMinutes / 60).toFixed(1).replace(/\.0$/, '')} hrs`;
  return { canonicalDialogs, bookPages, words, estimate, bgKeys };
}

async function main() {
  const args = process.argv.slice(2);
  const keepAudio = args.includes('--keep-audio');
  const keepSceneBackgrounds = args.includes('--keep-scene-backgrounds');
  const pruneOrphanSprites = args.includes('--prune-orphan-sprites');
  const coverUpdated = args.includes('--cover-updated');
  const noMarkDone = args.includes('--no-mark-done');

  const metaPatchIdx = args.indexOf('--metadata-patch');
  const metaPatchPath = metaPatchIdx >= 0 ? args[metaPatchIdx + 1] : '';
  const overviewIdx = args.indexOf('--short-overview');
  const shortOverviewArg = overviewIdx >= 0 ? args[overviewIdx + 1] : '';

  const skipIndices = new Set<number>();
  if (metaPatchIdx >= 0) skipIndices.add(metaPatchIdx + 1);
  if (overviewIdx >= 0) skipIndices.add(overviewIdx + 1);

  const bookId = args.find((a, idx) => !a.startsWith('--') && !skipIndices.has(idx));
  if (!bookId) {
    console.error(
      'Usage: npx tsx skills/reimport_book/scripts/finalize_reimport.ts <book-id> [--keep-audio] [--keep-scene-backgrounds] [--prune-orphan-sprites] [--cover-updated] [--no-mark-done] [--metadata-patch <file>] [--short-overview "<text>"]',
    );
    process.exit(1);
  }

  const [coreBundle, themesBundle, characters, unabridged, abridged] = await Promise.all([
    fetchJsonOrNull<any>(`${BASE}/api/catalog/core`),
    fetchJsonOrNull<any>(`${BASE}/api/catalog/themes`),
    loadCharacters(bookId),
    loadEdition(bookId, 'unabridged.json'),
    loadEdition(bookId, 'abridged.json'),
  ]);

  if (!unabridged || unabridged.length === 0) {
    console.error(`Unable to load unabridged.json for "${bookId}" (locally or from ${BASE}).`);
    process.exit(1);
  }
  if (!characters) {
    console.error(`Unable to load characters.json for "${bookId}" (locally or from ${BASE}).`);
    process.exit(1);
  }

  const existingMeta = (coreBundle?.novelsMetadata || []).find((n: any) => n.id === bookId) || null;
  const hideChapterNumbering = existingMeta?.hideChapterNumbering ?? true;

  const unabrStats = computeStats(unabridged);
  const abrEdition = abridged && abridged.length > 0 ? abridged : unabridged;
  const abrStats = computeStats(abrEdition);

  const unabridgedHash = computeNovelStructureHash(
    prepareRuntimeChapters(unabridged, hideChapterNumbering),
  );
  const abridgedHash = computeNovelStructureHash(
    prepareRuntimeChapters(abrEdition, hideChapterNumbering),
  );

  const pageCounts = {
    abridged: abrStats.canonicalDialogs,
    unabridged: unabrStats.canonicalDialogs,
    total: unabrStats.canonicalDialogs,
    abridgedHash,
    unabridgedHash,
    abridgedBookPages: abrStats.bookPages,
    unabridgedBookPages: unabrStats.bookPages,
  };

  // Merge user-supplied metadata patch (if any) + recalculated reading estimates
  let metadataPatch: Record<string, unknown> = {
    unabridgedEstimate: unabrStats.estimate,
    abridgedEstimate: abrStats.estimate,
  };
  if (metaPatchPath) {
    const parsedPatch = JSON.parse(fs.readFileSync(path.resolve(metaPatchPath), 'utf8'));
    if (parsedPatch && typeof parsedPatch === 'object' && !Array.isArray(parsedPatch)) {
      metadataPatch = { ...metadataPatch, ...parsedPatch };
    }
  }

  // Merge existing thematic backgrounds: preserve ALL existing bespoke S3 URLs, wire new keys to cover fallback
  const existingThemes: Record<string, string> = themesBundle?.novelThemes?.[bookId] || {};
  const coverFallbackUrl = existingMeta?.coverImage || `/images/covers/${bookId}.jpg`;
  const usedBgKeys = new Set<string>([...unabrStats.bgKeys, ...abrStats.bgKeys]);
  const themePatch: Record<string, string> = {};
  let preservedBespokeCount = 0;
  let newlyMappedCoverFallbackCount = 0;

  for (const key of usedBgKeys) {
    if (!key) continue;
    if (existingThemes[key]) {
      preservedBespokeCount += 1;
    } else {
      themePatch[key] = coverFallbackUrl;
      newlyMappedCoverFallbackCount += 1;
    }
  }
  if (!existingThemes.default) {
    themePatch.default = coverFallbackUrl;
  }

  // Optional orphan sprite detection
  let orphanSpriteIds: string[] = [];
  if (pruneOrphanSprites) {
    const s3List = await fetchJsonOrNull<any>(
      `${BASE}/api/s3/list?prefix=${encodeURIComponent(`novels/${bookId}/sprites/`)}`,
    );
    const items: Array<{ key?: string }> = Array.isArray(s3List?.items)
      ? s3List.items
      : Array.isArray(s3List?.files)
        ? s3List.files
        : [];
    const seen = new Set<string>();
    for (const item of items) {
      const match = (item.key || '').match(/\/sprites\/([^/]+)\.jpg$/i);
      if (match && !characters[match[1]]) {
        seen.add(match[1]);
      }
    }
    orphanSpriteIds = Array.from(seen);
  }

  console.log(`\n=== Finalizing Asset-Preserving Reimport: ${bookId} ===`);
  console.log(
    `Dialogs:  unabridged=${pageCounts.unabridged} (${pageCounts.unabridgedBookPages}p, ${unabrStats.estimate}, hash=${unabridgedHash}), abridged=${pageCounts.abridged} (${pageCounts.abridgedBookPages}p, ${abrStats.estimate}, hash=${abridgedHash})`,
  );
  console.log(
    `Themes:   ${preservedBespokeCount} existing key(s) preserved, ${newlyMappedCoverFallbackCount} new key(s) mapped to ${coverFallbackUrl}`,
  );

  // 1. Update S3 catalog bundles + invalidate caches + mark reimport done
  const catalogRes = await postViaIpcSocket('/internal/reimport/update-catalog', {
    novelId: bookId,
    pageCounts,
    metadataPatch,
    ...(shortOverviewArg ? { shortOverview: shortOverviewArg } : {}),
    ...(Object.keys(themePatch).length > 0 ? { themePatch } : {}),
    coverUpdated,
    markReimportDone: !noMarkDone,
  });
  if (!catalogRes.ok) {
    console.error(`Catalog update failed (${catalogRes.status}): ${await catalogRes.text()}`);
    process.exit(1);
  }
  const catalogJson = await catalogRes.json();
  console.log(
    `Catalog:  coreUpdated=${catalogJson.coreUpdated}, themesUpdated=${catalogJson.themesUpdated}, markedReimportDone=${catalogJson.markedReimportDone}`,
  );

  // 2. Selectively clean stale audio & scene backgrounds while preserving covers, plates, sprites & voices
  const cleanRes = await postViaIpcSocket('/internal/reimport/clean-stale-assets', {
    novelId: bookId,
    cleanAudio: !keepAudio,
    cleanSceneBackgrounds: !keepSceneBackgrounds,
    pruneOrphanSpriteIds: orphanSpriteIds,
  });
  if (!cleanRes.ok) {
    console.error(`Selective cleanup failed (${cleanRes.status}): ${await cleanRes.text()}`);
    process.exit(1);
  }
  const cleanJson = await cleanRes.json();
  console.log(
    `Cleanup:  deletedAudio=${cleanJson.deletedAudioCount}, deletedSceneBgs=${cleanJson.deletedSceneBackgroundCount}, deletedOrphanSprites=${cleanJson.deletedOrphanSpriteCount}, assignmentsSanitized=${cleanJson.assignmentsSanitized} (preserved ${cleanJson.preservedSpriteAssignmentCount} sprite & ${cleanJson.preservedVoiceAssignmentCount} voice entries)`,
  );
  console.log('Done! Next step: npx tsx skills/import_book/scripts/index_book_search.ts ' + bookId);
}

main().catch((err) => {
  console.error('finalize_reimport failed:', err);
  process.exit(1);
});
