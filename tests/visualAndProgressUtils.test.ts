import { describe, expect, it } from 'vitest';
import { sanitizeVisualPrompt } from '../src/lib/visualPromptSanitizer.ts';
import {
  computeNovelStructureHash,
  computeProgressCoreHash,
  fnv1a64Hex,
  injectChapterIntros,
} from '../src/lib/progressChecksums.ts';
import type { Chapter } from '../src/types.ts';

describe('visualPromptSanitizer', () => {
  it('replaces trademarked proper nouns with descriptive visual equivalents and cleans duplicate articles', () => {
    const out = sanitizeVisualPrompt(
      'A dramatic oil painting of Gandalf and Frodo Baggins riding toward Minas Tirith in Middle-earth.',
    );
    expect(out.toLowerCase()).not.toContain('gandalf');
    expect(out.toLowerCase()).not.toContain('frodo');
    expect(out.toLowerCase()).not.toContain('minas tirith');
    expect(out.toLowerCase()).not.toContain('middle-earth');
    expect(out).not.toMatch(/\ba\s+a\b/i);
    expect(out).toContain('wandering wizard');
  });

  it('returns empty string for empty input', () => {
    expect(sanitizeVisualPrompt('')).toBe('');
  });
});

describe('progressChecksums', () => {
  it('computes deterministic 16-char FNV-1a hashes', () => {
    const h1 = fnv1a64Hex('novel-navigator');
    const h2 = fnv1a64Hex('novel-navigator');
    const h3 = fnv1a64Hex('novel-navigator-2');
    expect(h1).toHaveLength(16);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('produces order-independent progress hashes for identical sceneProgress maps', () => {
    const a = computeProgressCoreHash(
      { '0-1': 5, '0-0': 2 },
      { chapterIndex: 0, sceneIndex: 1, dialogueIndex: 5 },
    );
    const b = computeProgressCoreHash(
      { '0-0': 2, '0-1': 5 },
      { chapterIndex: 0, sceneIndex: 1, dialogueIndex: 5 },
    );
    expect(a).toBe(b);
  });

  it('injects chapter intro scenes idempotently and changes structure hash when scene lengths change', () => {
    const chapters: Chapter[] = [
      {
        id: 1,
        title: 'The Departure',
        scenes: [
          {
            id: 'scene-1',
            title: 'Harbor',
            background: 'harbor',
            dialogue: [{ text: 'The ship leaves at dawn.' }],
          },
        ],
      },
    ];

    const once = injectChapterIntros(chapters);
    const twice = injectChapterIntros(once);
    expect(once[0].scenes).toHaveLength(2);
    expect(once[0].scenes[0].id).toBe('chapter-1-intro');
    expect(twice[0].scenes).toHaveLength(2);

    const hashA = computeNovelStructureHash(once);
    const mutated = [
      {
        ...once[0],
        scenes: [
          ...once[0].scenes,
          { id: 'scene-2', title: 'Open Sea', background: 'sea', dialogue: [{ text: 'Waves rose.' }] },
        ],
      },
    ];
    expect(computeNovelStructureHash(mutated)).not.toBe(hashA);
  });
});
