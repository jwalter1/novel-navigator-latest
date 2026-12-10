import type { Chapter } from '../types.ts';
import { paginateChapters } from '../services/paginationService.ts';

const NUMBER_WORDS = [
  'Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty',
  'Twenty-One', 'Twenty-Two', 'Twenty-Three', 'Twenty-Four', 'Twenty-Five', 'Twenty-Six', 'Twenty-Seven', 'Twenty-Eight', 'Twenty-Nine', 'Thirty',
  'Thirty-One', 'Thirty-Two', 'Thirty-Three', 'Thirty-Four', 'Thirty-Five', 'Thirty-Six', 'Thirty-Seven', 'Thirty-Eight', 'Thirty-Nine', 'Forty',
  'Forty-One', 'Forty-Two', 'Forty-Three', 'Forty-Four', 'Forty-Five', 'Forty-Six', 'Forty-Seven', 'Forty-Eight', 'Forty-Nine', 'Fifty',
];

function numberToWords(n: number): string {
  if (n === undefined || n === null) return 'Unknown';
  return NUMBER_WORDS[n] || n.toString();
}

export function injectChapterIntros(chaps: Chapter[], hideChapterNumbering?: boolean): Chapter[] {
  if (!chaps || !Array.isArray(chaps)) return [];
  return chaps.map((chapter) => {
    if (!chapter || !chapter.scenes || !Array.isArray(chapter.scenes)) return chapter;
    const introId = `chapter-${chapter.id}-intro`;
    if (chapter.scenes.length > 0 && chapter.scenes[0].id === introId) {
      return chapter;
    }

    const firstScene = chapter.scenes[0];
    const chapterWord = numberToWords(chapter.id);
    const introScene = {
      id: introId,
      title: hideChapterNumbering ? chapter.title : `Chapter ${chapterWord}: ${chapter.title}`,
      background: firstScene?.background || 'library',
      backgroundDescription: firstScene?.backgroundDescription,
      precedence: firstScene?.precedence || `Opening of ${chapter.title}.`,
      dialogue: [
        {
          text: hideChapterNumbering ? chapter.title : `Chapter ${chapterWord}\n\n${chapter.title}`,
        },
      ],
    };

    return {
      ...chapter,
      scenes: [introScene, ...chapter.scenes],
    };
  });
}

export function prepareRuntimeChapters(chapters: Chapter[], hideChapterNumbering?: boolean): Chapter[] {
  return paginateChapters(injectChapterIntros(chapters, hideChapterNumbering));
}

/**
 * Deterministic 64-bit dual-seed FNV-1a checksum (16 lowercase hex chars).
 * Fast, synchronous, zero external dependencies, identical in browser and Node.
 */
export function fnv1a64Hex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function computeProgressCoreHash(
  sceneProgress: Record<string, number> | undefined,
  lastPosition?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  },
): string {
  const posPart = lastPosition
    ? `${lastPosition.chapterIndex}:${lastPosition.sceneIndex}:${lastPosition.dialogueIndex}`
    : 'none';
  const entries = Object.entries(sceneProgress || {}).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const progressPart = entries.map(([k, v]) => `${k}=${v}`).join(';');
  return fnv1a64Hex(`p1|${posPart}|${progressPart}`);
}

/**
 * Deterministic checksum of the runtime chapter/scene layout that affects
 * reading progress totals, completion percentages, and chapter/scene titles.
 */
export function computeNovelStructureHash(chapters: any[]): string {
  if (!Array.isArray(chapters) || chapters.length === 0) {
    return fnv1a64Hex('s1|empty');
  }

  const parts: string[] = [`s1|${chapters.length}`];
  for (let chIdx = 0; chIdx < chapters.length; chIdx++) {
    const ch = chapters[chIdx];
    const scenes = Array.isArray(ch?.scenes) ? ch.scenes : [];
    const chTitle = typeof ch?.title === 'string' ? ch.title : '';
    const sceneParts: string[] = [];
    for (let scIdx = 0; scIdx < scenes.length; scIdx++) {
      const sc = scenes[scIdx];
      const scLen = Array.isArray(sc?.dialogue) ? sc.dialogue.length : 0;
      const scTitle = typeof sc?.title === 'string' ? sc.title : '';
      sceneParts.push(`${scLen}:${scTitle}`);
    }
    parts.push(`${chTitle}#${scenes.length}[${sceneParts.join('|')}]`);
  }

  return fnv1a64Hex(parts.join('\n'));
}
