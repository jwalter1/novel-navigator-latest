import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { appendCacheBuster, cleanS3AssetUrl } from '../src/components/admin/adminAssetUtils';
import {
  formatShortBatchId,
  formatShortDateTime,
  PRIORITY_LABELS,
} from '../src/components/import-queue/importQueueTypes';
import {
  buildPhraseCandidates,
  buildSearchKey,
  deduplicateSearchItems,
  findPhraseRanges,
  foldAccents,
  getServerScopeForTab,
  isWithinEditDistanceOne,
  mergeHighlightRanges,
  normalizeDedupeText,
  parseHighlightMarkers,
  scoreBookMatch,
  shouldRunSemanticStage,
} from '../src/lib/librarySearchHelpers';
import type { NovelMetadata } from '../src/types';

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf-8');
}

describe('adminAssetUtils pure helpers', () => {
  it('appends and replaces cache-buster query params while preserving data/blob URLs', () => {
    expect(appendCacheBuster('', 123)).toBe('');
    expect(appendCacheBuster('data:image/png;base64,abc', 123)).toBe('data:image/png;base64,abc');
    expect(appendCacheBuster('blob:https://example.com/1', 123)).toBe('blob:https://example.com/1');
    expect(appendCacheBuster('/api/s3/get?key=test.jpg', 42)).toBe('/api/s3/get?key=test.jpg&t=42');
    expect(appendCacheBuster('/api/s3/get?key=test.jpg&t=10', 99)).toBe(
      '/api/s3/get?key=test.jpg&t=99',
    );
    expect(appendCacheBuster('/img/cover.jpg?t=10', 55)).toBe('/img/cover.jpg?t=55');
  });

  it('strips cache-busting query params in cleanS3AssetUrl', () => {
    expect(cleanS3AssetUrl('data:image/jpeg;base64,xyz')).toBe('data:image/jpeg;base64,xyz');
    expect(cleanS3AssetUrl('/api/s3/get?key=a.jpg&t=123&v=2&assetVersion=9')).toBe(
      '/api/s3/get?key=a.jpg',
    );
    expect(cleanS3AssetUrl('/img/bg.jpg?t=456')).toBe('/img/bg.jpg');
  });
});

describe('importQueueTypes pure formatters and labels', () => {
  it('formats short batch IDs and timestamps deterministically', () => {
    expect(PRIORITY_LABELS.high).toBe('High priority');
    expect(formatShortBatchId('')).toBe('batch');
    expect(formatShortBatchId('batch-123')).toBe('batch-123');
    expect(formatShortBatchId('batch-12345678901234567890')).toBe('batch-12345678…');
    expect(formatShortDateTime(0)).toBe('');
    expect(formatShortDateTime(Number.NaN)).toBe('');
    expect(formatShortDateTime(Date.UTC(2026, 0, 15, 12, 30)).length).toBeGreaterThan(0);
  });
});

describe('librarySearchHelpers pure search logic', () => {
  it('maps server scopes and builds deterministic search keys', () => {
    expect(getServerScopeForTab('all')).toBe('all');
    expect(getServerScopeForTab('characters')).toBe('characters');
    expect(getServerScopeForTab('books')).toBeNull();
    expect(getServerScopeForTab('saved')).toBeNull();
    expect(buildSearchKey('whale', 'Melville', 'moby-dick', true)).toBe(
      'whale\x00Melville\x00moby-dick\x001',
    );
    expect(buildSearchKey('whale', '', '', false)).toBe('whale\x00\x00\x000');
  });

  it('gates semantic stage for exact quotes, boolean operators, and short queries', () => {
    expect(shouldRunSemanticStage('white whale', false)).toBe(true);
    expect(shouldRunSemanticStage('white whale', true)).toBe(false);
    expect(shouldRunSemanticStage('hi', false)).toBe(false);
    expect(shouldRunSemanticStage('"white whale"', false)).toBe(false);
    expect(shouldRunSemanticStage('whale OR ship', false)).toBe(false);
    expect(shouldRunSemanticStage('whale -ahab', false)).toBe(false);
  });

  it('folds accents and checks edit distance <= 1 including transpositions', () => {
    expect(foldAccents('Les Misérables')).toBe('Les Miserables');
    expect(isWithinEditDistanceOne('melville', 'melville')).toBe(true);
    expect(isWithinEditDistanceOne('melville', 'melvile')).toBe(true);
    expect(isWithinEditDistanceOne('melville', 'melvlile')).toBe(true);
    expect(isWithinEditDistanceOne('melville', 'melvilla')).toBe(true);
    expect(isWithinEditDistanceOne('melville', 'shakespeare')).toBe(false);
  });

  it('parses highlight markers, merges overlapping ranges, and finds phrase ranges', () => {
    expect(parseHighlightMarkers('Call me [[H]]Ishmael[[/H]].')).toEqual([
      { text: 'Call me ', hit: false },
      { text: 'Ishmael', hit: true },
      { text: '.', hit: false },
    ]);
    expect(
      mergeHighlightRanges([
        [5, 10],
        [0, 3],
        [2, 6],
        [12, 15],
      ]),
    ).toEqual([
      [0, 10],
      [12, 15],
    ]);
    const candidates = buildPhraseCandidates('"call me Ishmael"');
    expect(candidates[0]).toBe('call me Ishmael');
    const ranges = findPhraseRanges('Years ago—Call me Ishmael. Some years ago.', '"call me Ishmael"');
    expect(ranges).toEqual([[10, 25]]);
  });

  it('scores book matches accurately with fuzzy typo support', () => {
    const book = {
      id: 'moby-dick',
      title: 'Moby-Dick',
      author: 'Herman Melville',
      year: '1851',
      genre: 'Adventure',
      description: 'A whaling voyage in pursuit of the great white whale.',
    } as unknown as NovelMetadata;

    expect(scoreBookMatch(book, 'moby-dick', ['moby-dick'])).toBeGreaterThan(100);
    expect(scoreBookMatch(book, 'melvile', ['melvile'])).toBeGreaterThan(0);
    expect(scoreBookMatch(book, 'gatsby', ['gatsby'])).toBe(0);
  });

  it('normalizes dedupe text and preserves highest-priority item during deduplication', () => {
    expect(normalizeDedupeText('  [[H]]White[[/H]]   Whale  ')).toBe('white whale');
    const items = [
      { id: 'a', key: 'k1', score: 1 },
      { id: 'b', key: 'k1', score: 5 },
      { id: 'c', key: 'k2', score: 2 },
    ];
    const deduped = deduplicateSearchItems(
      items,
      (x) => [x.key],
      (x) => x.score,
    );
    expect(deduped.map((x) => x.id)).toEqual(['b', 'c']);
  });
});

describe('Four modularized frontend shells delegation and dual-theme invariants', () => {
  it('AdminPanel delegates to extracted sub-tab and modal modules', () => {
    const src = readRepoFile('src/components/AdminPanel.tsx');
    expect(src).toMatch(/from ['"]\.\/admin\/AdminVoicesTab['"]/);
    expect(src).toMatch(/from ['"]\.\/admin\/AdminSpritesTab['"]/);
    expect(src).toMatch(/from ['"]\.\/admin\/AdminExportTab['"]/);
    expect(src).toMatch(/from ['"]\.\/admin\/AdminPromptsTab['"]/);
    expect(src).toMatch(/from ['"]\.\/admin\/AdminOverlayModals['"]/);
    expect(src).toMatch(/from ['"]\.\/admin\/adminAssetUtils['"]/);
    expect(src).toContain('<AdminVoicesTab');
    expect(src).toContain('<AdminSpritesTab');
    expect(src).toContain('<AdminExportTab');
    expect(src).toContain('<AdminPromptsTab');
    expect(src).toContain('<AdminOverlayModals');
  });

  it('NovelLanding delegates to extracted shelf, popover, and context menu modules', () => {
    const src = readRepoFile('src/components/NovelLanding.tsx');
    expect(src).toContain("from './landing/CurrentlyReadingShelf'");
    expect(src).toContain("from './landing/LandingActivityPopovers'");
    expect(src).toContain("from './landing/BookContextMenu'");
    expect(src).toContain('<CurrentlyReadingShelf');
    expect(src).toContain('<LandingActivityPopovers');
    expect(src).toContain('<BookContextMenu');
  });

  it('ImportQueueModal delegates to extracted drawer, reimport tab, status list, and types modules', () => {
    const src = readRepoFile('src/components/ImportQueueModal.tsx');
    expect(src).toContain("from './import-queue/importQueueTypes'");
    expect(src).toContain("from './import-queue/QueueAddBookDrawer'");
    expect(src).toContain("from './import-queue/QueueReimportTab'");
    expect(src).toContain("from './import-queue/QueueStatusListSection'");
    expect(src).toContain('<QueueAddBookDrawer');
    expect(src).toContain('<QueueReimportTab');
    expect(src).toContain('<QueueStatusListSection');
  });

  it('LibrarySearchModal delegates to extracted helpers, empty recent view, and results sections', () => {
    const src = readRepoFile('src/components/LibrarySearchModal.tsx');
    expect(src).toContain("from '../lib/librarySearchHelpers'");
    expect(src).toContain("from './search/SearchEmptyRecentView'");
    expect(src).toContain("from './search/SearchResultsSections'");
    expect(src).toContain('<SearchEmptyRecentView');
    expect(src).toContain('<SearchResultsSections');
  });

  it('preserves dual-theme support across extracted light/dark UI components', () => {
    const dualThemeComponents = [
      'src/components/landing/CurrentlyReadingShelf.tsx',
      'src/components/landing/LandingActivityPopovers.tsx',
      'src/components/landing/BookContextMenu.tsx',
      'src/components/import-queue/QueueAddBookDrawer.tsx',
      'src/components/import-queue/QueueReimportTab.tsx',
      'src/components/import-queue/QueueStatusListSection.tsx',
      'src/components/search/SearchEmptyRecentView.tsx',
      'src/components/search/SearchResultsSections.tsx',
    ];
    for (const file of dualThemeComponents) {
      const content = readRepoFile(file);
      expect(content, `${file} must keep dark/light theme branching`).toMatch(/isDarkMode|dark:/);
    }
  });
});
