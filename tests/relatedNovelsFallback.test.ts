import { describe, expect, it } from 'vitest';
import { buildFallbackRelatedBooks } from '../server/geminiRelatedBooks';
import type { NovelMetadata } from '../src/types';

const SAMPLE_CATALOG: NovelMetadata[] = [
  {
    id: 'adventures-of-tom-sawyer',
    title: 'The Adventures of Tom Sawyer',
    author: 'Mark Twain',
    year: '1876',
    description: 'A mischievous boy grows up along the Mississippi River.',
    coverImage: '/images/covers/adventures-of-tom-sawyer.jpg',
    accentColor: '#8b5e34',
    genre: ['Adventure', 'Coming-of-Age'],
    mood: ['playful', 'nostalgic'],
    available: true,
  },
  {
    id: 'adventures-of-huckleberry-finn',
    title: 'Adventures of Huckleberry Finn',
    author: 'Mark Twain',
    year: '1884',
    description: 'Huck and Jim raft down the Mississippi River.',
    coverImage: '/images/covers/adventures-of-huckleberry-finn.jpg',
    accentColor: '#7a5230',
    genre: ['Adventure', 'Coming-of-Age'],
    mood: ['adventurous', 'nostalgic'],
    available: true,
  },
  {
    id: 'treasure-island',
    title: 'Treasure Island',
    author: 'Robert Louis Stevenson',
    year: '1883',
    description: 'Jim Hawkins sails in search of buried pirate treasure.',
    coverImage: '/images/covers/treasure-island.jpg',
    accentColor: '#6b4423',
    genre: ['Adventure'],
    mood: ['exciting'],
    available: true,
  },
  {
    id: 'crime-punishment',
    title: 'Crime and Punishment',
    author: 'Fyodor Dostoevsky',
    year: '1866',
    description: 'Raskolnikov struggles with guilt in St. Petersburg.',
    coverImage: '/images/covers/crime-punishment.jpg',
    accentColor: '#4a3525',
    genre: ['Psychological', 'Philosophy'],
    mood: ['brooding'],
    available: true,
  },
];

describe('buildFallbackRelatedBooks', () => {
  it('returns deterministic related imported books without calling Gemini', () => {
    const result = buildFallbackRelatedBooks('adventures-of-tom-sawyer', SAMPLE_CATALOG);
    expect(result.novelId).toBe('adventures-of-tom-sawyer');
    expect(result.model).toBe('catalog-fallback');
    expect(result.imported.length).toBe(3);
    // Same author + shared genres ranks first
    expect(result.imported[0].novelId).toBe('adventures-of-huckleberry-finn');
    expect(result.imported[0].reason).toBe('Same Author');
    // Shared Adventure genre ranks second
    expect(result.imported[1].novelId).toBe('treasure-island');
    expect(result.imported.some((item) => item.novelId === 'adventures-of-tom-sawyer')).toBe(false);
  });

  it('throws not found when novelId does not exist in catalog', () => {
    expect(() =>
      buildFallbackRelatedBooks('nonexistent-novel-id', SAMPLE_CATALOG),
    ).toThrow(/not found/i);
  });
});
