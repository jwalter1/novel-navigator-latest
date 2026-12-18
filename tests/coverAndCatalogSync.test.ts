import { describe, expect, it } from 'vitest';
import { applyCoverCacheVersion, resolveCoverThumbnail, sanitizeS3Url } from '../src/lib/resolutionUtils.ts';
import {
  applyCoverUpdateToMetadataList,
  applyCoverUpdateToNovel,
  mergeCatalogMetadata,
} from '../src/lib/catalogMergeHelpers.ts';
import { detectImageMimeFromBuffer } from '../server/coverAnimationRoutes.ts';
import { parseCostFiltersFromQuery } from '../server/searchAndCostRoutes.ts';
import {
  buildVoiceDesignDescription,
  extractElevenLabsErrorMessage,
  isElevenLabsConcurrencyError,
} from '../server/elevenLabsTtsRoutes.ts';
import type { Novel, NovelMetadata } from '../src/types.ts';

function makeMeta(overrides: Partial<NovelMetadata>): NovelMetadata {
  return {
    id: 'test-book',
    title: 'Test Book',
    author: 'Test Author',
    year: '1850',
    description: 'A classic work.',
    coverImage: '/images/covers/test-book.jpg',
    accentColor: '#443322',
    ...overrides,
  };
}

describe('cover cache versioning & S3 URL utilities', () => {
  it('appends or upgrades ?v= on managed cover URLs without downgrading newer timestamps', () => {
    expect(applyCoverCacheVersion('/images/covers/hamlet.jpg', 1000)).toBe(
      '/images/covers/hamlet.jpg?v=1000',
    );
    expect(applyCoverCacheVersion('/api/s3/get?key=covers%2Fhamlet.jpg', 2000)).toBe(
      '/api/s3/get?key=covers%2Fhamlet.jpg&v=2000',
    );
    expect(applyCoverCacheVersion('/api/s3/get?key=covers%2Fhamlet.jpg&v=3000', 2000)).toBe(
      '/api/s3/get?key=covers%2Fhamlet.jpg&v=3000',
    );
    expect(applyCoverCacheVersion('/api/s3/get?key=covers%2Fhamlet.jpg&v=1000', 5000)).toBe(
      '/api/s3/get?key=covers%2Fhamlet.jpg&v=5000',
    );
    expect(applyCoverCacheVersion('data:image/jpeg;base64,abc', 5000)).toBe(
      'data:image/jpeg;base64,abc',
    );
    expect(applyCoverCacheVersion('https://example.com/other.jpg', 5000)).toBe(
      'https://example.com/other.jpg',
    );
  });

  it('maps local cover paths to thumbnail paths while preserving query strings', () => {
    expect(resolveCoverThumbnail('/images/covers/iliad.jpg?v=42')).toBe(
      '/images/covers/thumbs/iliad.jpg?v=42',
    );
    expect(resolveCoverThumbnail('/api/s3/get?key=covers%2Filiad.jpg')).toBe(
      '/api/s3/get?key=covers%2Filiad.jpg',
    );
  });

  it('rewrites raw amazonaws URLs into internal S3 proxy URLs', () => {
    expect(sanitizeS3Url('https://my-bucket.s3.us-east-1.amazonaws.com/covers/hamlet.jpg')).toBe(
      '/api/s3/get?key=covers%2Fhamlet.jpg',
    );
  });
});

describe('catalogMergeHelpers', () => {
  it('merges imported records over static entries by ID while preserving fallback fields', () => {
    const base = [
      makeMeta({
        id: 'iliad',
        title: 'The Iliad',
        coverImage: '/images/covers/iliad.jpg',
        translatedBy: 'Samuel Butler',
        originalPageLength: 560,
        wikidataId: 'Q8275',
      }),
    ];
    const merged = mergeCatalogMetadata(base, [
      {
        metadata: makeMeta({
          id: 'iliad',
          title: 'The Iliad (Updated)',
          coverImage: '',
          translatedBy: undefined,
          originalPageLength: undefined,
        }),
      },
      {
        metadata: makeMeta({
          id: 'odyssey',
          title: 'The Odyssey',
        }),
      },
      {
        // Duplicate title (case-insensitive) should be ignored when ID is new
        metadata: makeMeta({
          id: 'odyssey-dup',
          title: 'the odyssey',
        }),
      },
    ]);

    expect(merged).toHaveLength(2);
    expect(merged[0].title).toBe('The Iliad (Updated)');
    expect(merged[0].coverImage).toBe('/images/covers/iliad.jpg');
    expect(merged[0].translatedBy).toBe('Samuel Butler');
    expect(merged[0].originalPageLength).toBe(560);
    expect(merged[0].wikidataId).toBe('Q8275');
    expect(merged[1].id).toBe('odyssey');
  });

  it('lets a newer imported book supersede a legacy base entry with the same title & author under a different slug ID', () => {
    const base = [
      makeMeta({
        id: 'lost-time',
        title: 'In Search of Lost Time',
        author: 'Marcel Proust',
        coverImage: '/images/covers/lost-time.jpg',
        goodreadsRating: 4.35,
      }),
    ];
    const merged = mergeCatalogMetadata(base, [
      {
        metadata: makeMeta({
          id: 'in-search-of-lost-time',
          title: 'In Search of Lost Time',
          author: 'Marcel Proust',
          coverImage: '/images/covers/in-search-of-lost-time.jpg?v=1797572363958',
          importedAt: '2026-12-18T05:39:26.192Z',
        }),
      },
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('in-search-of-lost-time');
    expect(merged[0].coverImage).toBe('/images/covers/in-search-of-lost-time.jpg?v=1797572363958');
    expect(merged[0].goodreadsRating).toBe(4.35);
  });

  it('updates coverImage immutably on matching metadata and active novel only', () => {
    const list = [makeMeta({ id: 'a' }), makeMeta({ id: 'b' })];
    const updatedList = applyCoverUpdateToMetadataList(list, 'b', '/api/s3/get?key=covers%2Fb.jpg&v=9');
    expect(updatedList[0].coverImage).toBe('/images/covers/test-book.jpg');
    expect(updatedList[1].coverImage).toBe('/api/s3/get?key=covers%2Fb.jpg&v=9');

    const novel = { metadata: makeMeta({ id: 'b' }), chapters: [], characters: {} } as unknown as Novel;
    const updatedNovel = applyCoverUpdateToNovel(novel, 'b', '/api/s3/get?key=covers%2Fb.jpg&v=9');
    expect(updatedNovel?.metadata.coverImage).toBe('/api/s3/get?key=covers%2Fb.jpg&v=9');
    expect(applyCoverUpdateToNovel(novel, 'other', '/api/s3/get?key=covers%2Fb.jpg&v=9')).toBe(novel);
  });
});

describe('backend pure route helpers', () => {
  it('detects PNG, JPEG, and WebP magic bytes accurately', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const webp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(detectImageMimeFromBuffer(png)).toBe('image/png');
    expect(detectImageMimeFromBuffer(jpg)).toBe('image/jpeg');
    expect(detectImageMimeFromBuffer(webp)).toBe('image/webp');
    expect(detectImageMimeFromBuffer(Buffer.from('too-short'))).toBeNull();
  });

  it('normalizes cost dashboard query filters safely', () => {
    const parsed = parseCostFiltersFromQuery({
      query: { range: '7d', provider: 'gemini', limit: '50', offset: '10' },
    } as any);
    expect(parsed.range).toBe('7d');
    expect(parsed.provider).toBe('gemini');
    expect(parsed.limit).toBe(50);
    expect(parsed.offset).toBe(10);

    const fallback = parseCostFiltersFromQuery({ query: { range: 'invalid', limit: 'nan' } } as any);
    expect(fallback.range).toBe('30d');
    expect(fallback.limit).toBe(25);
    expect(fallback.offset).toBe(0);
  });

  it('enriches ElevenLabs voice design descriptions and parses concurrency errors', () => {
    expect(
      buildVoiceDesignDescription('Warm aristocratic narrator.', {
        age: 'old',
        gender: 'male',
        accent: 'British',
        accentStrength: 1.8,
      }),
    ).toBe('Warm aristocratic narrator (older, male, strong british accent)');

    expect(
      isElevenLabsConcurrencyError(429, { detail: { status: 'too_many_concurrent_requests' } }),
    ).toBe(true);
    expect(isElevenLabsConcurrencyError(500, { detail: { status: 'too_many_concurrent' } })).toBe(
      false,
    );
    expect(
      extractElevenLabsErrorMessage({ detail: [{ msg: 'Invalid param' }] }, 'fallback'),
    ).toBe('Invalid param');
  });
});
