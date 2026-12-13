import { describe, expect, it } from 'vitest';
import {
  extractPassageContextFromNovel,
  formatLastReadLabel,
  getGreatestBooksScoreBucket,
  getNovelGenres,
  getPrimaryGenre,
  getPublicationEraBucket,
  parsePublicationYear,
  wrapTooltipTwoLines,
} from '../src/lib/novelLandingHelpers.ts';
import type { Novel, NovelMetadata } from '../src/types.ts';

function sampleNovelMeta(overrides: Partial<NovelMetadata> = {}): NovelMetadata {
  return {
    id: 'sample',
    title: 'Sample Work',
    author: 'Jane Doe',
    year: '1850',
    description: 'A sweeping classic.',
    coverImage: '/images/covers/sample.jpg',
    accentColor: '#333333',
    ...overrides,
  };
}

describe('novelLandingHelpers', () => {
  it('parses CE, BCE, and century publication years accurately', () => {
    expect(parsePublicationYear('1866')).toBe(1866);
    expect(parsePublicationYear('c. 800 BCE')).toBe(-800);
    expect(parsePublicationYear('431 BC')).toBe(-431);
    expect(parsePublicationYear('5th century BCE')).toBe(-450);
    expect(parsePublicationYear('14th century')).toBe(1350);
    expect(parsePublicationYear('')).toBe(0);
  });

  it('assigns publication years to expected era buckets', () => {
    expect(getPublicationEraBucket(-750).id).toBe('antiquity');
    expect(getPublicationEraBucket(1320).id).toBe('medieval-renaissance');
    expect(getPublicationEraBucket(1759).id).toBe('17th-18th');
    expect(getPublicationEraBucket(1869).id).toBe('19th-century');
    expect(getPublicationEraBucket(1925).id).toBe('early-20th');
    expect(getPublicationEraBucket(1984).id).toBe('late-20th');
    expect(getPublicationEraBucket(2005).id).toBe('21st-century');
  });

  it('deduplicates novel genres and resolves primary genre', () => {
    expect(getNovelGenres(sampleNovelMeta({ genre: ['Tragedy', 'Drama', 'Tragedy'] }))).toEqual([
      'Tragedy',
      'Drama',
    ]);
    expect(getPrimaryGenre(sampleNovelMeta({ genre: 'Philosophy' }))).toBe('Philosophy');
    expect(getPrimaryGenre(sampleNovelMeta({ genre: undefined }))).toBe('Uncategorized');
  });

  it('buckets Greatest Books scores cleanly', () => {
    expect(getGreatestBooksScoreBucket(98).id).toBe('gb-95-100');
    expect(getGreatestBooksScoreBucket(91).id).toBe('gb-90-94');
    expect(getGreatestBooksScoreBucket(85).id).toBe('gb-85-89');
    expect(getGreatestBooksScoreBucket(74).id).toBe('gb-70-79');
    expect(getGreatestBooksScoreBucket(45).id).toBe('gb-under-70');
    expect(getGreatestBooksScoreBucket(null).id).toBe('gb-unranked');
  });

  it('wraps long cover tooltip text onto two balanced lines', () => {
    expect(wrapTooltipTwoLines('Short title')).toBe('Short title');
    const wrapped = wrapTooltipTwoLines(
      'An exiled prince returns home to confront treason and uncover a family tragedy.',
    );
    const lines = wrapped.split('\n');
    expect(lines).toHaveLength(2);
    expect(Math.abs(lines[0].length - lines[1].length)).toBeLessThan(18);
  });

  it('formats relative last-read labels cleanly', () => {
    const fixedNow = new Date(2026, 5, 15, 14, 0, 0);
    expect(formatLastReadLabel(0, fixedNow)).toBe('Not started');
    expect(formatLastReadLabel(new Date(2026, 5, 15, 9, 0, 0).getTime(), fixedNow)).toBe(
      'Read today',
    );
    expect(formatLastReadLabel(new Date(2026, 5, 14, 22, 0, 0).getTime(), fixedNow)).toBe(
      'Yesterday',
    );
    expect(formatLastReadLabel(new Date(2026, 5, 12, 10, 0, 0).getTime(), fixedNow)).toBe(
      '3d ago',
    );
  });

  it('extracts before/current/after passage context and omits narrator speaker label', () => {
    const novel = {
      metadata: sampleNovelMeta(),
      characters: {
        hamlet: { id: 'hamlet', name: 'Hamlet' },
      },
      chapters: [
        {
          id: 1,
          title: 'Act I',
          scenes: [
            {
              id: 's1',
              title: 'Ramparts',
              background: 'castle',
              dialogue: [
                { characterId: 'narrator', text: 'Midnight on the battlements.' },
                { characterId: 'hamlet', text: 'To be, or not to be.' },
                { characterId: 'narrator', text: 'A cold wind rises.' },
              ],
            },
          ],
        },
      ],
    } as unknown as Novel;

    const ctx = extractPassageContextFromNovel(novel, 0, 0, 1);
    expect(ctx).toEqual({
      before: { speaker: undefined, text: 'Midnight on the battlements.' },
      current: { speaker: 'Hamlet', text: 'To be, or not to be.' },
      after: { speaker: undefined, text: 'A cold wind rises.' },
    });
  });
});
