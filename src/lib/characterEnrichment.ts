import type { Chapter, Character, NovelMetadata } from '../types.ts';

const FEMALE_NAME_HINTS = [
  'queen', 'princess', 'witch', 'fairy', 'mother', 'stepmother', 'stepsister',
  'sister', 'daughter', 'wife', 'maiden', 'maid', 'woman', 'lady', 'girl',
  'bride', 'widow', 'nurse', 'catherine', 'elsie', 'marleen', 'jorinda',
  'rapunzel', 'gretel', 'ashputtel', 'catskin', 'lily', 'partlet', 'mrs',
  'miss', 'sanna', 'lina', 'dove', 'alice', 'mary', 'anna', 'elizabeth',
  'jane', 'emma', 'sarah', 'rebekah', 'rachel', 'leah', 'eve',
];

const ARCHIVAL_PALETTE = [
  '#8b5e3c', '#2563eb', '#0f766e', '#b45309', '#7c2d12',
  '#4338ca', '#be185d', '#15803d', '#9333ea', '#b91c1c',
];

function inferGender(id: string, name: string): 'male' | 'female' {
  const hay = `${id} ${name}`.toLowerCase();
  for (const hint of FEMALE_NAME_HINTS) {
    const regex = new RegExp(`(^|[^a-z])${hint}(s|1|2|3)?($|[^a-z])`, 'i');
    if (regex.test(hay) || hay.endsWith(hint)) {
      if (hay.includes('bridegroom')) return 'male';
      return 'female';
    }
  }
  return 'male';
}

function humanizeCharacterName(id: string, existingName?: string): string {
  if (existingName && existingName.trim() && existingName.toLowerCase() !== id.toLowerCase()) {
    return existingName.trim();
  }
  return (existingName || id)
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function isPlaceholderDescription(desc?: string): boolean {
  if (!desc || !desc.trim()) return true;
  const normalized = desc.trim().toLowerCase();
  return (
    normalized === 'the storyteller.' ||
    normalized.startsWith('a character in ') ||
    normalized.startsWith('a character from ')
  );
}

function colorForId(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return ARCHIVAL_PALETTE[Math.abs(hash) % ARCHIVAL_PALETTE.length];
}

function synthesizeCharacterProfile(
  metadata: NovelMetadata | undefined,
  id: string,
  existing: Partial<Character>,
  chapters?: Chapter[],
): Required<Pick<Character, 'description' | 'personality' | 'relationships' | 'significance'>> {
  const chapterTitles: string[] = [];
  const coSpeakers = new Set<string>();

  if (chapters && chapters.length > 0) {
    for (const ch of chapters) {
      let appearsInChapter = false;
      for (const sc of ch.scenes || []) {
        const sceneSpeakers = new Set<string>();
        for (const d of sc.dialogue || []) {
          if (d.characterId) sceneSpeakers.add(d.characterId);
        }
        if (sceneSpeakers.has(id)) {
          appearsInChapter = true;
          for (const sp of sceneSpeakers) {
            if (sp !== id && sp !== 'narrator') coSpeakers.add(sp);
          }
        }
      }
      if (appearsInChapter && ch.title && chapterTitles.length < 3) {
        const cleaned = ch.title.replace(/^Chapter\s+[\w-]+:\s*/i, '').trim();
        const normalizedTitle =
          cleaned.length > 3 && cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned)
            ? cleaned.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
            : cleaned;
        chapterTitles.push(normalizedTitle);
      }
    }
  }

  const bookTitle = metadata?.title || 'this work';
  const authorName = metadata?.author || 'the author';
  const sectionList =
    chapterTitles.length > 0
      ? chapterTitles.map((t) => `“${t}”`).join(', ')
      : bookTitle;

  const coSpeakerNames = Array.from(coSpeakers)
    .slice(0, 4)
    .map((spId) => humanizeCharacterName(spId));

  const description = !isPlaceholderDescription(existing.description)
    ? existing.description!
    : chapterTitles.length > 0
      ? `Dramatic figure in ${bookTitle} by ${authorName}, appearing notably in ${sectionList}.`
      : `Dramatic figure in ${bookTitle} by ${authorName}.`;

  const personality =
    existing.personality?.trim() ||
    `Defined through direct dialogue and dramatic interaction within ${bookTitle}, reflecting the social and moral tensions of ${authorName}’s world.`;

  const relationships =
    existing.relationships?.trim() ||
    (coSpeakerNames.length > 0
      ? `Interacts directly in dialogue with ${coSpeakerNames.join(', ')} across ${sectionList}.`
      : `Connected to the principal cast and unfolding dramatic action of ${bookTitle}.`);

  const significance =
    existing.significance?.trim() ||
    (chapterTitles.length > 0
      ? `Contributes voice, social perspective, and narrative momentum to ${sectionList} in ${bookTitle}.`
      : `Contributes voice, social perspective, and narrative momentum to ${bookTitle}.`);

  return { description, personality, relationships, significance };
}

/**
 * Uniform, book-agnostic character enrichment.
 * All curated static novels store their complete Dramatis Personae fields directly
 * in `public/data/novels/<novel-id>/characters.json`. This helper preserves all explicit
 * fields and fills in sensible defaults for dynamically imported books or newly discovered speakers.
 */
export function enrichNovelCharacters(
  metadata: NovelMetadata | undefined,
  rawCharacters: Record<string, Character> | undefined,
  chapters?: Chapter[],
): Record<string, Character> {
  const baseChars: Record<string, Character> = { ...(rawCharacters || {}) };

  const speakerDialogueCounts: Record<string, number> = {};
  if (chapters && chapters.length > 0) {
    for (const ch of chapters) {
      for (const sc of ch.scenes || []) {
        for (const d of sc.dialogue || []) {
          if (d.characterId) {
            speakerDialogueCounts[d.characterId] =
              (speakerDialogueCounts[d.characterId] || 0) + 1;
          }
        }
      }
    }
  }

  for (const speakerId of Object.keys(speakerDialogueCounts)) {
    if (!baseChars[speakerId]) {
      const prettyName = humanizeCharacterName(speakerId);
      baseChars[speakerId] = {
        id: speakerId,
        name: prettyName,
        gender: inferGender(speakerId, prettyName),
        color: colorForId(speakerId),
      };
    }
  }

  const allCharIds = Object.keys(baseChars);
  const nonNarratorIds = allCharIds.filter((k) => k !== 'narrator');
  const hasExplicitMain = nonNarratorIds.some((cid) => baseChars[cid]?.isMain === true);

  let inferredMainSet = new Set<string>();
  if (!hasExplicitMain) {
    if (nonNarratorIds.length <= 12) {
      inferredMainSet = new Set(nonNarratorIds);
    } else {
      const sortedByLines = [...nonNarratorIds].sort(
        (a, b) => (speakerDialogueCounts[b] || 0) - (speakerDialogueCounts[a] || 0),
      );
      inferredMainSet = new Set(sortedByLines.slice(0, 10));
    }
  }

  const enriched: Record<string, Character> = {};

  for (const [charId, rawChar] of Object.entries(baseChars)) {
    const resolvedName = humanizeCharacterName(charId, rawChar.name);
    const resolvedGender: 'male' | 'female' =
      rawChar.gender === 'female' || rawChar.gender === 'male'
        ? rawChar.gender
        : inferGender(charId, resolvedName);
    const resolvedColor = rawChar.color || colorForId(charId);

    const needsSynthesis =
      isPlaceholderDescription(rawChar.description) ||
      !rawChar.personality?.trim() ||
      !rawChar.relationships?.trim() ||
      !rawChar.significance?.trim();

    const profile = needsSynthesis
      ? synthesizeCharacterProfile(metadata, charId, rawChar, chapters)
      : {
          description: rawChar.description!,
          personality: rawChar.personality!,
          relationships: rawChar.relationships!,
          significance: rawChar.significance!,
        };

    const isMain =
      charId === 'narrator'
        ? false
        : typeof rawChar.isMain === 'boolean'
          ? rawChar.isMain
          : inferredMainSet.has(charId);

    enriched[charId] = {
      ...rawChar,
      id: rawChar.id || charId,
      name: resolvedName,
      gender: resolvedGender,
      color: resolvedColor,
      description: profile.description,
      personality: profile.personality,
      relationships: profile.relationships,
      significance: profile.significance,
      isMain,
    };
  }

  return enriched;
}
