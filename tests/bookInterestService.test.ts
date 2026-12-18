import { describe, it, expect, beforeEach } from 'vitest';
import type { NovelMetadata } from '../src/types';
import {
  aggregateInterestSeeds,
  clearBookInterestEvents,
  clearDismissedWantToReadRecommendations,
  computeWantToReadRecommendations,
  dismissWantToReadRecommendation,
  getBookInterestEvents,
  getDismissedWantToReadRecommendations,
  recordBookInterest,
  setActiveBookInterestUser,
} from '../src/services/bookInterestService';

function makeNovel(overrides: Partial<NovelMetadata> & { id: string; title: string; author: string }): NovelMetadata {
  return {
    description: 'A classic literary work exploring fate and society.',
    year: '1850',
    genre: 'Classic Literature',
    accentColor: '#443322',
    available: true,
    ...overrides,
  };
}

const SAMPLE_CATALOG: NovelMetadata[] = [
  makeNovel({
    id: 'frankenstein',
    title: 'Frankenstein',
    author: 'Mary Shelley',
    year: '1818',
    genre: 'Gothic Fiction, Science Fiction',
    mood: 'Dark, Atmospheric',
    description: 'A scientist creates a sentient creature in an eerie gothic experiment.',
  }),
  makeNovel({
    id: 'dracula',
    title: 'Dracula',
    author: 'Bram Stoker',
    year: '1897',
    genre: 'Gothic Fiction, Horror',
    mood: 'Dark, Atmospheric',
    description: 'A vampire count terrorizes Victorian England in an eerie gothic tale.',
  }),
  makeNovel({
    id: 'jekyll-hyde',
    title: 'Strange Case of Dr Jekyll and Mr Hyde',
    author: 'Robert Louis Stevenson',
    year: '1886',
    genre: 'Gothic Fiction, Science Fiction',
    mood: 'Dark, Mysterious',
    description: 'A London doctor conducts a dangerous scientific experiment into human duality.',
  }),
  makeNovel({
    id: 'pride-and-prejudice',
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    year: '1813',
    genre: 'Romance, Satire',
    mood: 'Witty, Romantic',
    description: 'Elizabeth Bennet navigates Regency society, marriage, and wit.',
  }),
  makeNovel({
    id: 'emma',
    title: 'Emma',
    author: 'Jane Austen',
    year: '1815',
    genre: 'Romance, Satire',
    mood: 'Witty, Lighthearted',
    description: 'A clever matchmaker misreads Regency romance and friendship.',
  }),
  makeNovel({
    id: 'sense-and-sensibility',
    title: 'Sense and Sensibility',
    author: 'Jane Austen',
    year: '1811',
    genre: 'Romance, Drama',
    mood: 'Romantic, Reflective',
    description: 'Two sisters balance reason and passion in Regency England.',
  }),
  makeNovel({
    id: 'jane-eyre',
    title: 'Jane Eyre',
    author: 'Charlotte Brontë',
    year: '1847',
    genre: 'Gothic Fiction, Romance',
    mood: 'Romantic, Atmospheric',
    description: 'An independent governess uncovers dark secrets at Thornfield Hall.',
  }),
];

describe('bookInterestService', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
        },
      },
      configurable: true,
    });
    setActiveBookInterestUser(null);
    clearBookInterestEvents();
    clearDismissedWantToReadRecommendations();
  });

  it('records and deduplicates rapid card-flip and open signals per user scope', () => {
    const baseTime = 1_700_000_000_000;
    recordBookInterest('frankenstein', 'card-flip', baseTime);
    // Duplicate flip within 30s dedupe window should be ignored
    recordBookInterest('frankenstein', 'card-flip', baseTime + 5_000);
    // Different signal type for same book should be recorded
    recordBookInterest('frankenstein', 'title-open', baseTime + 6_000);

    expect(getBookInterestEvents()).toHaveLength(2);

    // Switching user scopes isolates interest signals
    setActiveBookInterestUser('user-abc');
    expect(getBookInterestEvents()).toHaveLength(0);
    recordBookInterest('pride-and-prejudice', 'reading-open', baseTime + 7_000);
    expect(getBookInterestEvents()).toHaveLength(1);

    // Switching back to guest restores guest events
    setActiveBookInterestUser(null);
    expect(getBookInterestEvents()).toHaveLength(2);
  });

  it('ranks reading-open above title-open and card-flip seeds', () => {
    const now = 1_700_000_000_000;
    const seeds = aggregateInterestSeeds(
      [
        { novelId: 'frankenstein', type: 'card-flip', timestamp: now },
        { novelId: 'dracula', type: 'title-open', timestamp: now },
        { novelId: 'pride-and-prejudice', type: 'reading-open', timestamp: now },
      ],
      now,
    );

    expect(seeds.map((s) => s.novelId)).toEqual([
      'pride-and-prejudice',
      'dracula',
      'frankenstein',
    ]);
    expect(seeds[0].dominantSignal).toBe('reading-open');
    expect(seeds[1].dominantSignal).toBe('title-open');
    expect(seeds[2].dominantSignal).toBe('card-flip');
  });

  it('generates recommendations from card flips and labels the source signal', () => {
    const now = 1_700_000_000_000;
    const recs = computeWantToReadRecommendations({
      events: [{ novelId: 'frankenstein', type: 'card-flip', timestamp: now }],
      allNovels: SAMPLE_CATALOG,
      limit: 4,
      now,
    });

    expect(recs.length).toBeGreaterThan(0);
    // Seed book itself is not recommended back
    expect(recs.some((r) => r.novel.id === 'frankenstein')).toBe(false);
    // Gothic/Sci-Fi matches should rise to the top
    const topIds = recs.slice(0, 2).map((r) => r.novel.id);
    expect(topIds).toContain('jekyll-hyde');
    expect(recs[0].signalType).toBe('card-flip');
    expect(recs[0].sourceLabel).toBe('Because you flipped Frankenstein');
  });

  it('respects excluded novels, dismissed recommendations, and semantic boosts', () => {
    const now = 1_700_000_000_000;
    dismissWantToReadRecommendation('jekyll-hyde');
    expect(getDismissedWantToReadRecommendations()).toEqual(['jekyll-hyde']);

    const excludeNovelIds = new Set<string>([
      ...getDismissedWantToReadRecommendations(),
      'dracula',
    ]);

    const recs = computeWantToReadRecommendations({
      events: [{ novelId: 'frankenstein', type: 'title-open', timestamp: now }],
      allNovels: SAMPLE_CATALOG,
      excludeNovelIds,
      semanticBySeed: {
        frankenstein: [{ novelId: 'jane-eyre', reason: 'Gothic Outsiders' }],
      },
      limit: 4,
      now,
    });

    expect(recs.some((r) => r.novel.id === 'jekyll-hyde')).toBe(false);
    expect(recs.some((r) => r.novel.id === 'dracula')).toBe(false);
    expect(recs[0].novel.id).toBe('jane-eyre');
    expect(recs[0].reason).toBe('Gothic Outsiders');
    expect(recs[0].sourceLabel).toBe('Because you viewed Frankenstein');
  });

  it('enforces author diversity across top recommendations', () => {
    const now = 1_700_000_000_000;
    const recs = computeWantToReadRecommendations({
      events: [{ novelId: 'pride-and-prejudice', type: 'reading-open', timestamp: now }],
      allNovels: SAMPLE_CATALOG,
      limit: 3,
      now,
    });

    // At most 1 Jane Austen book among the top 3 picks (emma OR sense-and-sensibility, not both ahead of other authors)
    const austenCount = recs.filter((r) => r.novel.author === 'Jane Austen').length;
    expect(austenCount).toBe(1);
    expect(recs[0].sourceLabel).toBe('Because you opened Pride and Prejudice');
  });
});
