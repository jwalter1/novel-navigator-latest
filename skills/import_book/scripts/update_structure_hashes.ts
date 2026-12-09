import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { NOVELS_METADATA } from '../../../src/data/novels/metadata';
import { NOVEL_PAGE_COUNTS, NovelPageCountInfo } from '../../../src/data/novelPageCounts';
import { computeNovelStructureHash, prepareRuntimeChapters } from '../../../src/lib/progressChecksums';
import { Chapter } from '../../../src/types';

function readNovelJsonIfExists(novelDir: string, fileName: string): Chapter[] | null {
  const rawPath = path.join(novelDir, fileName);
  const gzPath = `${rawPath}.gz`;
  if (fs.existsSync(rawPath)) {
    return JSON.parse(fs.readFileSync(rawPath, 'utf-8'));
  }
  if (fs.existsSync(gzPath)) {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf-8'));
  }
  return null;
}

function resolveNovelDir(bookId: string): string {
  const dataDir = path.resolve(process.cwd(), `data/novels/${bookId}`);
  if (fs.existsSync(dataDir)) return dataDir;
  return path.resolve(process.cwd(), `public/data/novels/${bookId}`);
}

const WORDS_PER_PAGE = 250;

function computeBookPages(chapters: Chapter[]): number {
  let words = 0;
  for (const ch of chapters) {
    for (const sc of ch.scenes || []) {
      for (const line of sc.dialogue || []) {
        const text = (line.text || '').trim();
        if (text) words += text.split(/\s+/).length;
      }
    }
  }
  return Math.max(1, Math.round(words / WORDS_PER_PAGE));
}

const LOCAL_APP_URL = (process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

async function fetchNovelJsonFromServer(bookId: string, fileName: string): Promise<Chapter[] | null> {
  try {
    const res = await fetch(`${LOCAL_APP_URL}/data/novels/${encodeURIComponent(bookId)}/${fileName}`);
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

export function computeEditionStructureHashesFromChapters(
  bookId: string,
  unabridgedRaw: Chapter[] | null,
  abridgedRaw: Chapter[] | null,
): {
  abridgedHash?: string;
  unabridgedHash?: string;
  abridgedBookPages?: number;
  unabridgedBookPages?: number;
} {
  const meta = NOVELS_METADATA.find((m) => m.id === bookId);
  const hideChapterNumbering = meta?.hideChapterNumbering;

  const unabridgedChapters = unabridgedRaw && unabridgedRaw.length > 0 ? unabridgedRaw : null;
  const abridgedChapters =
    abridgedRaw && abridgedRaw.length > 0 ? abridgedRaw : unabridgedChapters;

  return {
    ...(abridgedChapters
      ? {
          abridgedHash: computeNovelStructureHash(
            prepareRuntimeChapters(abridgedChapters, hideChapterNumbering),
          ),
          abridgedBookPages: computeBookPages(abridgedChapters),
        }
      : {}),
    ...(unabridgedChapters
      ? {
          unabridgedHash: computeNovelStructureHash(
            prepareRuntimeChapters(unabridgedChapters, hideChapterNumbering),
          ),
          unabridgedBookPages: computeBookPages(unabridgedChapters),
        }
      : {}),
  };
}

export function computeEditionStructureHashes(bookId: string): {
  abridgedHash?: string;
  unabridgedHash?: string;
  abridgedBookPages?: number;
  unabridgedBookPages?: number;
} {
  const novelDir = resolveNovelDir(bookId);
  const unabridgedRaw = readNovelJsonIfExists(novelDir, 'unabridged.json');
  const abridgedRaw = readNovelJsonIfExists(novelDir, 'abridged.json');
  return computeEditionStructureHashesFromChapters(bookId, unabridgedRaw, abridgedRaw);
}

export async function computeEditionStructureHashesAsync(bookId: string): Promise<{
  abridgedHash?: string;
  unabridgedHash?: string;
  abridgedBookPages?: number;
  unabridgedBookPages?: number;
}> {
  const novelDir = resolveNovelDir(bookId);
  const unabridgedRaw =
    readNovelJsonIfExists(novelDir, 'unabridged.json') ??
    (await fetchNovelJsonFromServer(bookId, 'unabridged.json'));
  const abridgedRaw =
    readNovelJsonIfExists(novelDir, 'abridged.json') ??
    (await fetchNovelJsonFromServer(bookId, 'abridged.json'));
  return computeEditionStructureHashesFromChapters(bookId, unabridgedRaw, abridgedRaw);
}

async function main() {
  const targetArgs = process.argv.slice(2).filter(Boolean);
  const updateAll = targetArgs.length === 0 || targetArgs.includes('--all');
  const targetSet = new Set(targetArgs);
  const entries = Object.entries(NOVEL_PAGE_COUNTS);
  let updatedCount = 0;

  const updatedMap: Record<string, NovelPageCountInfo> = {};
  for (const [bookId, info] of entries) {
    if (!updateAll && !targetSet.has(bookId)) {
      updatedMap[bookId] = info;
      continue;
    }

    const hashes = await computeEditionStructureHashesAsync(bookId);
    const nextInfo: NovelPageCountInfo = {
      ...(info.abridged !== undefined ? { abridged: info.abridged } : {}),
      ...(info.unabridged !== undefined ? { unabridged: info.unabridged } : {}),
      total: info.total,
      ...(hashes.abridgedHash ? { abridgedHash: hashes.abridgedHash } : info.abridgedHash ? { abridgedHash: info.abridgedHash } : {}),
      ...(hashes.unabridgedHash ? { unabridgedHash: hashes.unabridgedHash } : info.unabridgedHash ? { unabridgedHash: info.unabridgedHash } : {}),
      ...(hashes.abridgedBookPages !== undefined ? { abridgedBookPages: hashes.abridgedBookPages } : info.abridgedBookPages !== undefined ? { abridgedBookPages: info.abridgedBookPages } : {}),
      ...(hashes.unabridgedBookPages !== undefined ? { unabridgedBookPages: hashes.unabridgedBookPages } : info.unabridgedBookPages !== undefined ? { unabridgedBookPages: info.unabridgedBookPages } : {}),
    };
    updatedMap[bookId] = nextInfo;
    updatedCount++;
  }

  const lines: string[] = [
    'export interface NovelPageCountInfo {',
    '  abridged?: number;',
    '  unabridged?: number;',
    '  total: number;',
    '  abridgedHash?: string;',
    '  unabridgedHash?: string;',
    '  abridgedBookPages?: number;',
    '  unabridgedBookPages?: number;',
    '}',
    '',
    'export const NOVEL_PAGE_COUNTS: Record<string, NovelPageCountInfo> = {',
  ];

  const allEntries = Object.entries(updatedMap);
  allEntries.forEach(([bookId, info], idx) => {
    const props: string[] = [];
    if (info.abridged !== undefined) props.push(`abridged: ${info.abridged}`);
    if (info.unabridged !== undefined) props.push(`unabridged: ${info.unabridged}`);
    props.push(`total: ${info.total}`);
    if (info.abridgedHash) props.push(`abridgedHash: '${info.abridgedHash}'`);
    if (info.unabridgedHash) props.push(`unabridgedHash: '${info.unabridgedHash}'`);
    if (info.abridgedBookPages !== undefined) props.push(`abridgedBookPages: ${info.abridgedBookPages}`);
    if (info.unabridgedBookPages !== undefined) props.push(`unabridgedBookPages: ${info.unabridgedBookPages}`);
    const comma = idx < allEntries.length - 1 ? ',' : '';
    lines.push(`  '${bookId}': { ${props.join(', ')} }${comma}`);
  });

  lines.push(
    '};',
    '',
    "export function getNovelDefaultTotalPages(novelId: string, version: string = 'unabridged'): number {",
    '  const item = NOVEL_PAGE_COUNTS[novelId];',
    '  if (!item) return 0;',
    "  if (version && item[version as 'abridged' | 'unabridged']) {",
    "    return item[version as 'abridged' | 'unabridged']!;",
    '  }',
    '  return item.unabridged || item.total;',
    '}',
    '',
    "export function getNovelExpectedStructureHash(novelId: string, version: string = 'unabridged'): string | undefined {",
    '  const item = NOVEL_PAGE_COUNTS[novelId];',
    '  if (!item) return undefined;',
    "  if (version === 'abridged') {",
    '    return item.abridgedHash || item.unabridgedHash;',
    '  }',
    '  return item.unabridgedHash || item.abridgedHash;',
    '}',
    '',
    "export function getNovelBookPageCount(novelId: string, version: string = 'unabridged'): number {",
    '  const item = NOVEL_PAGE_COUNTS[novelId];',
    '  if (!item) return 0;',
    "  if (version === 'abridged') {",
    '    return item.abridgedBookPages ?? item.unabridgedBookPages ?? 0;',
    '  }',
    '  return item.unabridgedBookPages ?? item.abridgedBookPages ?? 0;',
    '}',
    '',
  );

  const outPath = path.resolve(process.cwd(), 'src/data/novelPageCounts.ts');
  fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');
  console.log(`Updated structure hashes for ${updatedCount} books in src/data/novelPageCounts.ts`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Failed to update structure hashes:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
