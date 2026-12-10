/**
 * Pre-reimport preservation audit & snapshot tool for an existing book in the library.
 *
 * Usage:
 *   npx tsx skills/reimport_book/scripts/audit_existing_book.ts --queue
 *   npx tsx skills/reimport_book/scripts/audit_existing_book.ts <book-id> [--save-snapshot /tmp/reimport-snapshot-<book-id>.json] [--json]
 *
 * Inspects live S3-backed catalog metadata, curated premise, dialog counts/hashes,
 * cover/thumbnail, bespoke S3 thematic background plates, per-book S3 sprites/backgrounds/audio,
 * and existing characters.json + ElevenLabs voice assignments so a reimport preserves
 * everything worth keeping and only rebuilds/cleans what is stale.
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = (process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

const VALID_GENRES = new Set([
  'Literary Fiction',
  'Philosophical Fiction',
  'Drama',
  'Philosophy',
  'Satire',
  'Modernist',
  'Tragedy',
  'Romance',
  'Coming-of-Age',
  'Russian Literature',
  'Adventure',
  'Nonfiction',
  'Epic',
  'Psychological Fiction',
  'Religious',
  'Dystopian',
  'Mystery',
  'Fantasy',
  'Historical Fiction',
  'Science Fiction',
  'Expressionist',
  'Folklore',
  'Political Science',
  'Mythology',
  'Gothic Fiction',
]);

const LEGACY_VOICE_PLACEHOLDERS = new Set([
  'alloy',
  'echo',
  'onyx',
  'nova',
  'shimmer',
  'fable',
  'pro',
  'puck',
  'charon',
  'kore',
  'fenrir',
  'zephyr',
  'algieba',
  'algenib',
  'dipper',
]);

function isValidElevenLabsVoiceId(voiceId: unknown): boolean {
  if (typeof voiceId !== 'string') return false;
  const trimmed = voiceId.trim();
  if (trimmed.length < 15) return false;
  if (LEGACY_VOICE_PLACEHOLDERS.has(trimmed.toLowerCase())) return false;
  return /^[a-zA-Z0-9_-]{15,}$/.test(trimmed);
}

async function fetchJson<T = any>(url: string): Promise<{ ok: boolean; status: number; data: T | null }> {
  try {
    const res = await fetch(url);
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

async function checkHeadOrGetOk(url: string): Promise<{ ok: boolean; status: number; bytes: number }> {
  try {
    const res = await fetch(url, { method: 'GET' });
    const buf = res.ok ? await res.arrayBuffer() : new ArrayBuffer(0);
    return { ok: res.ok, status: res.status, bytes: buf.byteLength };
  } catch {
    return { ok: false, status: 0, bytes: 0 };
  }
}

async function listS3Prefix(prefix: string): Promise<Array<{ key: string; url?: string; size?: number }>> {
  const res = await fetchJson<{ items?: Array<{ key: string; url?: string; size?: number }>; files?: Array<{ key: string; url?: string; size?: number }> }>(
    `${BASE}/api/s3/list?prefix=${encodeURIComponent(prefix)}`,
  );
  if (!res.ok || !res.data) return [];
  if (Array.isArray(res.data.items)) return res.data.items;
  if (Array.isArray(res.data.files)) return res.data.files;
  if (Array.isArray(res.data)) return res.data as any;
  return [];
}

async function showReimportQueue(asJson: boolean) {
  const res = await fetchJson<{
    items?: Array<{
      novelId: string;
      severity: string;
      category: string;
      reason: string;
      reimportedAt?: string | null;
      title?: string;
    }>;
  }>(`${BASE}/api/import-queue/reimport`);

  if (!res.ok || !res.data) {
    console.error(`Failed to load ${BASE}/api/import-queue/reimport (status=${res.status}). Is the dev server running?`);
    process.exit(1);
  }

  const pending = (res.data.items || []).filter((item) => !item.reimportedAt);
  const completed = (res.data.items || []).filter((item) => Boolean(item.reimportedAt));

  if (asJson) {
    console.log(JSON.stringify({ pendingCount: pending.length, completedCount: completed.length, pending }, null, 2));
    return;
  }

  console.log(`=== Reimport Queue (${pending.length} pending, ${completed.length} completed) ===`);
  if (pending.length === 0) {
    console.log('No pending reimport items.');
    return;
  }
  for (const [idx, item] of pending.slice(0, 30).entries()) {
    console.log(
      `${String(idx + 1).padStart(2, ' ')}. [${item.severity.toUpperCase()}] ${item.novelId} (${item.category}) — ${item.reason}`,
    );
  }
  if (pending.length > 30) {
    console.log(`... and ${pending.length - 30} more.`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  if (args.includes('--queue')) {
    await showReimportQueue(asJson);
    return;
  }

  let saveSnapshotPath = '';
  const saveIdx = args.indexOf('--save-snapshot');
  if (saveIdx >= 0 && args[saveIdx + 1]) {
    saveSnapshotPath = args[saveIdx + 1];
  }

  const bookId = args.find((a, idx) => !a.startsWith('--') && (saveIdx < 0 || idx !== saveIdx + 1));
  if (!bookId) {
    console.error(
      'Usage:\n' +
        '  npx tsx skills/reimport_book/scripts/audit_existing_book.ts --queue\n' +
        '  npx tsx skills/reimport_book/scripts/audit_existing_book.ts <book-id> [--save-snapshot /tmp/reimport-snapshot-<book-id>.json] [--json]',
    );
    process.exit(1);
  }

  const [
    coreRes,
    themesRes,
    charsRes,
    unabridgedRes,
    abridgedRes,
    coverCheck,
    thumbCheck,
    fallbackPlates,
    novelS3Assets,
    reimportQueueRes,
  ] = await Promise.all([
    fetchJson<any>(`${BASE}/api/catalog/core`),
    fetchJson<any>(`${BASE}/api/catalog/themes`),
    fetchJson<Record<string, any>>(`${BASE}/data/novels/${encodeURIComponent(bookId)}/characters.json`),
    fetchJson<any[]>(`${BASE}/data/novels/${encodeURIComponent(bookId)}/unabridged.json`),
    fetchJson<any[]>(`${BASE}/data/novels/${encodeURIComponent(bookId)}/abridged.json`),
    checkHeadOrGetOk(`${BASE}/images/covers/${encodeURIComponent(bookId)}.jpg`),
    checkHeadOrGetOk(`${BASE}/images/covers/thumbs/${encodeURIComponent(bookId)}.jpg`),
    listS3Prefix(`backgrounds/fallbacks/${bookId}/`),
    listS3Prefix(`novels/${bookId}/`),
    fetchJson<any>(`${BASE}/api/import-queue/reimport`),
  ]);

  if (!coreRes.ok || !coreRes.data) {
    console.error(`Failed to fetch ${BASE}/api/catalog/core (status=${coreRes.status}). Is the dev server running?`);
    process.exit(1);
  }

  const metadata = (coreRes.data.novelsMetadata || []).find((n: any) => n.id === bookId) || null;
  const pageCounts = coreRes.data.novelPageCounts?.[bookId] || null;
  const shortOverview = coreRes.data.novelShortOverviews?.[bookId] || null;
  const greatestBookScore = coreRes.data.greatestBooksScores?.[bookId] ?? null;
  const themeMap: Record<string, string> = themesRes.data?.novelThemes?.[bookId] || {};
  const queueEntry = (reimportQueueRes.data?.items || []).find((i: any) => i.novelId === bookId) || null;

  // Categorize theme keys: bespoke S3 plates vs cover fallbacks
  const bespokeThemeKeys: string[] = [];
  const coverFallbackThemeKeys: string[] = [];
  for (const [key, url] of Object.entries(themeMap)) {
    if (key === 'default') continue;
    if (typeof url === 'string' && url.includes(`backgrounds%2Ffallbacks%2F${encodeURIComponent(bookId)}`) || (typeof url === 'string' && url.includes(`backgrounds/fallbacks/${bookId}/`))) {
      bespokeThemeKeys.push(key);
    } else {
      coverFallbackThemeKeys.push(key);
    }
  }
  const s3FallbackPlateKeys = fallbackPlates
    .map((item) => item.key)
    .filter((k) => /\.(?:jpg|jpeg|png|webp)$/i.test(k));

  // Categorize per-novel S3 assets
  const spriteKeys: string[] = [];
  const spriteCharIds = new Set<string>();
  const sceneBackgroundKeys: string[] = [];
  const audioKeys: string[] = [];
  const assignmentKeys: string[] = [];
  const otherKeys: string[] = [];

  for (const item of novelS3Assets) {
    const k = item.key || '';
    if (k.includes('/sprites/')) {
      spriteKeys.push(k);
      const match = k.match(/\/sprites\/([^/]+)\.jpg$/i);
      if (match) spriteCharIds.add(match[1]);
    } else if (k.includes('/backgrounds/')) {
      sceneBackgroundKeys.push(k);
    } else if (k.includes('/audio/')) {
      audioKeys.push(k);
    } else if (k.endsWith('/assignments.json')) {
      assignmentKeys.push(k);
    } else {
      otherKeys.push(k);
    }
  }

  // Audit characters & voices
  const characters: Record<string, any> = charsRes.ok && charsRes.data && !Array.isArray(charsRes.data) ? charsRes.data : {};
  const charIds = Object.keys(characters);
  const validVoiceIds: string[] = [];
  const invalidOrMissingVoiceIds: string[] = [];
  const sparseProfileIds: string[] = [];
  const spritesMatchedToChars: string[] = [];
  const orphanSpriteIds: string[] = [];

  for (const cid of charIds) {
    const c = characters[cid] || {};
    if (isValidElevenLabsVoiceId(c.voiceId) && c.voiceProvider === 'ElevenLabs') {
      validVoiceIds.push(cid);
    } else {
      invalidOrMissingVoiceIds.push(cid);
    }
    if (
      cid !== 'narrator' &&
      (!c.personality || !c.relationships || !c.significance || !c.visualDescription)
    ) {
      sparseProfileIds.push(cid);
    }
  }

  for (const scid of spriteCharIds) {
    if (characters[scid]) {
      spritesMatchedToChars.push(scid);
    } else {
      orphanSpriteIds.push(scid);
    }
  }

  // Audit metadata quality
  const metadataGenres: string[] = metadata
    ? Array.isArray(metadata.genre)
      ? metadata.genre
      : metadata.genre
        ? [metadata.genre]
        : []
    : [];
  const invalidGenres = metadataGenres.filter((g) => !VALID_GENRES.has(g));

  // Audit existing chapter/scene stats
  const summarizeEdition = (chapters: any[] | null) => {
    if (!Array.isArray(chapters)) return null;
    let scenes = 0;
    let lines = 0;
    let maxSceneLines = 0;
    let modernTextLines = 0;
    const bgKeys = new Set<string>();
    for (const ch of chapters) {
      for (const sc of ch.scenes || []) {
        scenes += 1;
        if (sc.background) bgKeys.add(sc.background);
        const dl = Array.isArray(sc.dialogue) ? sc.dialogue : [];
        lines += dl.length;
        if (dl.length > maxSceneLines) maxSceneLines = dl.length;
        for (const d of dl) {
          if (d.modernText) modernTextLines += 1;
        }
      }
    }
    return {
      chapters: chapters.length,
      scenes,
      dialogueLines: lines,
      canonicalDialogs: lines + chapters.length,
      maxSceneLines,
      modernTextLines,
      distinctBackgroundKeys: Array.from(bgKeys),
    };
  };

  const snapshot = {
    auditedAt: new Date().toISOString(),
    bookId,
    existsInCatalog: Boolean(metadata),
    reimportQueueEntry: queueEntry,
    metadata,
    shortOverview,
    greatestBookScore,
    pageCounts,
    metadataAudit: {
      invalidGenres,
      hasHideChapterNumbering: Boolean(metadata?.hideChapterNumbering),
      hasStylePrompt: Boolean(metadata?.stylePrompt),
      hasShortOverview: Boolean(shortOverview),
    },
    images: {
      cover: { exists: coverCheck.ok, status: coverCheck.status, bytes: coverCheck.bytes },
      thumbnail: { exists: thumbCheck.ok, status: thumbCheck.status, bytes: thumbCheck.bytes },
      themeMap,
      bespokeThemeKeys,
      coverFallbackThemeKeys,
      s3FallbackPlateKeys,
      sprites: {
        totalFiles: spriteKeys.length,
        characterIdsWithSprites: Array.from(spriteCharIds),
        matchedToCurrentCast: spritesMatchedToChars,
        orphanSpriteIds,
      },
      staleCandidates: {
        sceneBackgroundCount: sceneBackgroundKeys.length,
        audioCount: audioKeys.length,
        assignmentFiles: assignmentKeys,
      },
    },
    characters,
    characterAudit: {
      totalCharacters: charIds.length,
      validElevenLabsVoices: validVoiceIds.length,
      invalidOrMissingVoiceIds,
      sparseProfileIds,
    },
    currentEditions: {
      unabridged: summarizeEdition(unabridgedRes.data),
      abridged: summarizeEdition(abridgedRes.data),
    },
  };

  if (saveSnapshotPath) {
    fs.mkdirSync(path.dirname(path.resolve(saveSnapshotPath)), { recursive: true });
    fs.writeFileSync(saveSnapshotPath, JSON.stringify(snapshot, null, 2), 'utf8');
  }

  if (asJson) {
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  console.log(`\n=== Reimport Preservation Audit: ${bookId} ===`);
  if (!metadata) {
    console.log('! Book NOT found in S3 core-catalog.json.gz (use import-book skill for new titles).');
  } else {
    console.log(`Title:   ${metadata.title} — ${metadata.author} (${metadata.year || 'N/A'})`);
    console.log(`Genres:  ${metadataGenres.join(', ') || '(none)'}${invalidGenres.length ? ` [REPAIR invalid: ${invalidGenres.join(', ')}]` : ' [OK]'}`);
    console.log(`Premise: ${shortOverview ? `"${shortOverview}" [KEEP]` : '(missing — author clean 10-15w premise)'}`);
    console.log(`Flags:   hideChapterNumbering=${Boolean(metadata.hideChapterNumbering)}, stylePrompt=${metadata.stylePrompt ? 'present [KEEP]' : 'missing'}, greatestBookScore=${greatestBookScore ?? 'none'}`);
  }
  if (queueEntry) {
    console.log(`Queue:   [${queueEntry.severity.toUpperCase()}] ${queueEntry.category} — ${queueEntry.reason}`);
  }

  console.log('\n--- Images & Visual Assets ---');
  console.log(`Cover:              ${coverCheck.ok ? `PRESENT (${(coverCheck.bytes / 1024).toFixed(1)} KB) -> KEEP` : 'MISSING -> GENERATE'}`);
  console.log(`Thumbnail:          ${thumbCheck.ok ? `PRESENT (${(thumbCheck.bytes / 1024).toFixed(1)} KB) -> KEEP` : 'MISSING -> GENERATE'}`);
  console.log(`Bespoke S3 Plates:  ${s3FallbackPlateKeys.length} file(s) in S3; ${bespokeThemeKeys.length} wired theme key(s) -> KEEP & REUSE KEYS`);
  if (bespokeThemeKeys.length > 0) {
    console.log(`  Reuse these scene.background keys: ${bespokeThemeKeys.join(', ')}`);
  }
  if (coverFallbackThemeKeys.length > 0) {
    console.log(`  Existing cover-fallback keys (${coverFallbackThemeKeys.length}): ${coverFallbackThemeKeys.join(', ')}`);
  }
  console.log(`Character Sprites:  ${spriteCharIds.size} character portrait(s) in S3 -> KEEP by preserving characterIds`);
  if (spritesMatchedToChars.length > 0) {
    console.log(`  Preserved sprite IDs: ${spritesMatchedToChars.join(', ')}`);
  }
  if (orphanSpriteIds.length > 0) {
    console.log(`  Already-orphaned sprite IDs: ${orphanSpriteIds.join(', ')}`);
  }
  console.log(`Stale Cleanup:      ${sceneBackgroundKeys.length} scene/page bg file(s), ${audioKeys.length} cached audio file(s), ${assignmentKeys.length} assignments.json file(s)`);

  console.log('\n--- Characters & ElevenLabs Voices ---');
  console.log(`Cast size:          ${charIds.length} character(s) (${validVoiceIds.length} valid ElevenLabs voices -> KEEP)`);
  if (invalidOrMissingVoiceIds.length > 0) {
    console.log(`  Needs voice repair (${invalidOrMissingVoiceIds.length}): ${invalidOrMissingVoiceIds.join(', ')}`);
  }
  if (sparseProfileIds.length > 0) {
    console.log(`  Needs profile enrichment (${sparseProfileIds.length}): ${sparseProfileIds.join(', ')}`);
  }

  console.log('\n--- Current Editions ---');
  const u = snapshot.currentEditions.unabridged;
  const a = snapshot.currentEditions.abridged;
  console.log(
    `Unabridged:         ${u ? `${u.chapters} ch, ${u.scenes} scenes, ${u.canonicalDialogs} dialogs (maxScene=${u.maxSceneLines}, modernText=${u.modernTextLines})` : 'missing'}`,
  );
  console.log(
    `Abridged:           ${a ? `${a.chapters} ch, ${a.scenes} scenes, ${a.canonicalDialogs} dialogs (maxScene=${a.maxSceneLines}, modernText=${a.modernTextLines})` : 'missing'}`,
  );
  if (pageCounts) {
    console.log(
      `Catalog Counts:     unabridged=${pageCounts.unabridged ?? 'n/a'} (${pageCounts.unabridgedBookPages ?? '?'}p, hash=${pageCounts.unabridgedHash || 'none'}), abridged=${pageCounts.abridged ?? 'n/a'} (${pageCounts.abridgedBookPages ?? '?'}p, hash=${pageCounts.abridgedHash || 'none'})`,
    );
  }

  if (saveSnapshotPath) {
    console.log(`\nSaved preservation snapshot -> ${saveSnapshotPath}`);
  }
}

main().catch((err) => {
  console.error('audit_existing_book failed:', err);
  process.exit(1);
});
