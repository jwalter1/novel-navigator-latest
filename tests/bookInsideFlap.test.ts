import { describe, expect, it } from 'vitest';
import {
  extractPrimaryAuthorName,
  parseBookExtractForInsideFlap,
} from '../server/bookInsideFlapRoutes';
import {
  buildLocalInsideFlapData,
  getAuthorInitials,
} from '../src/data/bookInsideFlapCurated';
import type { NovelMetadata } from '../src/types';

describe('bookInsideFlapRoutes helpers', () => {
  it('extracts primary author cleanly from parentheticals and co-author lists', () => {
    expect(extractPrimaryAuthorName('Jane Austen')).toBe('Jane Austen');
    expect(extractPrimaryAuthorName('Karl Marx & Friedrich Engels')).toBe('Karl Marx');
    expect(extractPrimaryAuthorName('Plato (c. 428–348 BCE)')).toBe('Plato');
    expect(extractPrimaryAuthorName('Anonymous')).toBe('');
    expect(extractPrimaryAuthorName('Various Authors')).toBe('');
  });

  it('extracts review quotes, accolades, and interesting facts from Wikipedia text', () => {
    const lead =
      'Pride and Prejudice is an 1813 novel of manners by Jane Austen. It was originally drafted in 1796 under the title First Impressions and became one of the most popular novels in English literature.';
    const full = `${lead}

== Reception ==
The novel won enduring acclaim and was included in the Modern Library list and hailed as a masterpiece. Virginia Woolf praised the work as "a miracle of crisp irony and effortless human observation" in her essays on Austen.`;

    const parsed = parseBookExtractForInsideFlap(full, lead);
    expect(parsed.accolades).toContain('Modern Library 100');
    expect(parsed.accolades).toContain('Widely hailed masterpiece');
    expect(parsed.reviewQuote?.text).toContain('miracle of crisp irony');
    expect(parsed.reviewQuote?.attribution).toBe('Virginia Woolf');
    expect(parsed.interestingFact).toContain('First Impressions');
  });

  it('returns empty accolades and no quote cleanly for sparse extracts', () => {
    const parsed = parseBookExtractForInsideFlap('A brief archival note.', 'A brief archival note.');
    expect(parsed.accolades).toEqual([]);
    expect(parsed.reviewQuote).toBeUndefined();
  });
});

describe('bookInsideFlapCurated helpers', () => {
  it('builds monogram initials cleanly', () => {
    expect(getAuthorInitials('Jane Austen')).toBe('JA');
    expect(getAuthorInitials('Homer')).toBe('HO');
    expect(getAuthorInitials('Fyodor Mikhailovich Dostoevsky')).toBe('FD');
  });

  it('builds rich instant inside-flap metadata for curated and non-curated books', () => {
    const pride: NovelMetadata = {
      id: 'pride-prejudice',
      title: 'Pride and Prejudice',
      author: 'Jane Austen',
      year: '1813',
      description: 'A witty Regency romance of pride, misunderstanding, and marriage.',
      coverImage: '/covers/pride.jpg',
      accentColor: '#3a2d24',
      goodreadsRating: 4.29,
      originalPageLength: 432,
      genre: ['Romance', 'Classic'],
    };

    const data = buildLocalInsideFlapData({
      novel: pride,
      greatestBooksScore: 96,
      primaryGenre: 'Romance',
    });

    expect(data.primaryAuthor).toBe('Jane Austen');
    expect(data.authorInitials).toBe('JA');
    expect(data.fallbackAuthorBioUrl).toBe('https://en.wikipedia.org/wiki/Jane_Austen');
    expect(data.reviewQuote?.attribution).toBe('W. Somerset Maugham');
    expect(data.accolades).toContain('Canon 96/100');
    expect(data.accolades).toContain('4.29★ Goodreads');
    expect(data.accolades).toContain('BBC Big Read #2');
    expect(data.editionFacts).toEqual(['1813', 'Romance', '432 pp.']);
    expect(data.interestingFact).toContain('First Impressions');
  });

  it('omits author biography link for anonymous works', () => {
    const anon: NovelMetadata = {
      id: 'beowulf-anon',
      title: 'Beowulf',
      author: 'Anonymous',
      year: 'c. 1000',
      description: 'An Old English epic poem of a Geatish hero.',
      coverImage: '/covers/beowulf.jpg',
      accentColor: '#1f2937',
    };

    const data = buildLocalInsideFlapData({
      novel: anon,
      greatestBooksScore: null,
    });

    expect(data.fallbackAuthorBioUrl).toBeNull();
    expect(data.premise.length).toBeGreaterThan(10);
  });
});
