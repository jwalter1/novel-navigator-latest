import { describe, expect, it } from 'vitest';
import {
  SUPPORTED_LANGUAGES,
  TRANSLATIONS,
} from '../src/i18n/translations';
import { PHASE2_EN } from '../src/i18n/phase2Translations';
import {
  buildValidatedVocabAiCacheKey,
  sanitizeNormalizedWordKey,
} from '../server/s3AssetCache';
import {
  buildReaderVocabLookup,
  buildUnicodeWordRegex,
  extractBookVocabularyCandidates,
  extractSingleVocabWord,
  findVocabIntervalsInText,
  findWordContextsInNovel,
  sanitizeVocabWordId,
  type VocabEntry,
} from '../src/lib/vocabularyExtractor';
import type { Novel } from '../src/types';

const SAFE_ID_RE = /^[a-zA-Z0-9:._-]{1,160}$/;

function makeSpanishSampleNovel(): Novel {
  return {
    metadata: {
      id: 'sample-es',
      title: 'Sample Novel',
      author: 'Author',
      year: '1850',
      description: 'Test novel',
      accentColor: '#b45309',
    },
    characters: {},
    chapters: [
      {
        title: 'Chapter 1',
        scenes: [
          {
            title: 'Scene 1',
            background: '',
            dialogue: [
              {
                characterId: 'narrator',
                text: 'Although it rained, the melancholy dawn lingered over the quiet street.',
              },
              {
                characterId: 'narrator',
                text: 'Meanwhile the ephemeral shadow vanished into inexorable darkness.',
              },
              {
                characterId: 'narrator',
                text: 'Always the ebony tower stood beyond the horizon.',
              },
              {
                characterId: 'narrator',
                text: 'Because memory persists, the labyrinthine corridor echoed softly.',
              },
            ],
          },
        ],
      },
    ],
  };
}

const SPANISH_LINE_MAP: Record<string, string> = {
  'Although it rained, the melancholy dawn lingered over the quiet street.':
    'Aunque llovía, el amanecer melancólico permaneció sobre la calle silenciosa.',
  'Meanwhile the ephemeral shadow vanished into inexorable darkness.':
    'Mientras tanto, la sombra efímera desapareció en la oscuridad inexorable.',
  'Always the ebony tower stood beyond the horizon.':
    'Siempre la torre de ébano se alzaba más allá del horizonte.',
  'Because memory persists, the labyrinthine corridor echoed softly.':
    'Porque la memoria persiste, el pasillo laberíntico resonaba suavemente.',
};

describe('Phase 2 i18n dictionary parity', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);

  it('has 100% key parity and non-empty strings across all 16 supported languages', () => {
    expect(SUPPORTED_LANGUAGES).toHaveLength(16);
    for (const meta of SUPPORTED_LANGUAGES) {
      const dict = TRANSLATIONS[meta.code];
      expect(dict, `Missing dict for ${meta.code}`).toBeDefined();
      const missing = enKeys.filter((k) => !(k in dict));
      expect(missing, `Missing keys for ${meta.code}: ${missing.join(', ')}`).toEqual([]);
      const empty = enKeys.filter((k) => {
        const val = dict[k as keyof typeof dict];
        return typeof val !== 'string' || val.trim().length === 0;
      });
      expect(empty, `Empty values for ${meta.code}: ${empty.join(', ')}`).toEqual([]);
    }
  });

  it('translates representative Phase 2 vocabulary keys into Spanish', () => {
    const keys: Array<keyof typeof PHASE2_EN> = [
      'vocabBuilderTitle',
      'vocabWordCatalog',
      'vocabFlashcardPractice',
      'vocabOriginEtymology',
      'vocabMarkMastered',
      'vocabSynonyms',
    ];
    for (const key of keys) {
      expect(TRANSLATIONS.es[key]).not.toBe(TRANSLATIONS.en[key]);
      expect(TRANSLATIONS.es[key].trim().length).toBeGreaterThan(0);
    }
  });
});

describe('buildValidatedVocabAiCacheKey', () => {
  it('accepts unabridged, abridged, and full (normalizing full -> unabridged) and namespaces non-English languages', () => {
    expect(buildValidatedVocabAiCacheKey('moby-dick', 'unabridged', 'en')).toEqual({
      key: 'metadata/vocabulary/moby-dick_unabridged_ai_cache_v3.json',
      novelId: 'moby-dick',
      bookVersion: 'unabridged',
      language: 'en',
    });
    expect(buildValidatedVocabAiCacheKey('moby-dick', 'full', 'en')).toEqual({
      key: 'metadata/vocabulary/moby-dick_unabridged_ai_cache_v3.json',
      novelId: 'moby-dick',
      bookVersion: 'unabridged',
      language: 'en',
    });
    expect(buildValidatedVocabAiCacheKey('moby-dick', 'abridged', 'es')).toEqual({
      key: 'metadata/vocabulary/moby-dick_abridged_es_ai_cache_v3.json',
      novelId: 'moby-dick',
      bookVersion: 'abridged',
      language: 'es',
    });
    expect(buildValidatedVocabAiCacheKey('moby-dick', 'unabridged', 'ja')?.key).toBe(
      'metadata/vocabulary/moby-dick_unabridged_ja_ai_cache_v3.json',
    );
    expect(buildValidatedVocabAiCacheKey('moby-dick', 'invalid', 'es')).toBeNull();
  });
});

describe('Unicode vocabulary key & extraction support', () => {
  it('preserves accented Spanish and non-Latin characters in sanitizeNormalizedWordKey', () => {
    expect(sanitizeNormalizedWordKey('Corazón')).toBe('corazón');
    expect(sanitizeNormalizedWordKey('  Melancólico! ')).toBe('melancólico');
    expect(sanitizeNormalizedWordKey('Σοφία')).toBe('σοφία');
    expect(sanitizeNormalizedWordKey('Тоска')).toBe('тоска');
    expect(sanitizeNormalizedWordKey('القدر')).toBe('القدر');
    expect(sanitizeNormalizedWordKey('幽玄')).toBe('幽玄');
  });

  it('namespaces non-English IDs with <lang>__ while keeping English IDs unprefixed and SAFE_ID_RE compliant', () => {
    const enId = sanitizeVocabWordId('Melancholy');
    const esId = sanitizeVocabWordId('Melancólico', 'es');
    expect(enId).toBe('melancholy');
    expect(esId).toBe('es__melancolico');
    expect(SAFE_ID_RE.test(enId)).toBe(true);
    expect(SAFE_ID_RE.test(esId)).toBe(true);
    expect(sanitizeVocabWordId('es__melancolico', 'es')).toBe('es__melancolico');
  });

  it('extractSingleVocabWord handles Spanish accents, punctuation, non-Latin scripts, and rejects multi-word strings', () => {
    expect(extractSingleVocabWord('¿melancólico?')).toBe('melancólico');
    expect(extractSingleVocabWord('corazón,')).toBe('corazón');
    expect(extractSingleVocabWord('efímero')).toBe('efímero');
    expect(extractSingleVocabWord('bien-estar')).toBe('bien-estar');
    expect(extractSingleVocabWord('幽')).toBe('幽');
    expect(extractSingleVocabWord('dos palabras')).toBeNull();
  });

  it('matches Spanish accented words accurately with buildUnicodeWordRegex, findWordContextsInNovel, and findVocabIntervalsInText', () => {
    const novel = makeSpanishSampleNovel();
    const resolveEs = (line: string) => SPANISH_LINE_MAP[line] || null;

    const rx = buildUnicodeWordRegex('ébano', 'giu');
    expect('torre de ébano y ÉBANO.'.match(rx)).toEqual(['ébano', 'ÉBANO']);

    const found = findWordContextsInNovel(novel, 'melancólico', 10, resolveEs);
    expect(found.frequency).toBe(1);
    expect(found.matchedInResolvedText).toBe(true);
    expect(found.occurrences[0].lineText).toContain('melancólico');

    const entry: VocabEntry = {
      id: 'es__efimero',
      word: 'efímero',
      language: 'es',
      definition: 'Que dura muy poco tiempo.',
      status: 'unreviewed',
      isSaved: true,
      enrichedByAi: true,
      frequency: 1,
      occurrences: [
        {
          chapterIndex: 0,
          chapterTitle: 'Chapter 1',
          sceneIndex: 0,
          sceneTitle: 'Scene 1',
          dialogueIndex: 1,
          speakerId: 'narrator',
          speakerName: 'Narrator',
          lineText: 'la sombra efímera',
          matchedForm: 'efímera',
          matchStart: 10,
          matchEnd: 17,
          prevLines: [],
          nextLines: [],
        },
      ],
      createdAt: 1,
      updatedAt: 1,
    };
    const lookup = buildReaderVocabLookup([entry]);
    const intervals = findVocabIntervalsInText('La sombra efímera desapareció.', lookup);
    expect(intervals).toHaveLength(1);
    expect(intervals[0]).toMatchObject({ start: 10, end: 17, vocabId: 'es__efimero' });
  });

  it('extractBookVocabularyCandidates filters Spanish stopwords and extracts literary Spanish words with es__ IDs', () => {
    const novel = makeSpanishSampleNovel();
    const resolveEs = (line: string) => SPANISH_LINE_MAP[line] || null;

    const result = extractBookVocabularyCandidates(novel, {
      language: 'es',
      resolveLineText: resolveEs,
      maxCandidates: 50,
    });

    expect(result.extractedLanguage).toBe('es');
    const words = result.candidates.map((c) => c.word);
    expect(words).not.toContain('aunque');
    expect(words).not.toContain('mientras');
    expect(words).not.toContain('siempre');
    expect(words).not.toContain('porque');
    expect(words).toContain('melancólico');
    expect(words).toContain('inexorable');
    expect(words).toContain('laberíntico');
    for (const c of result.candidates) {
      expect(c.id.startsWith('es__')).toBe(true);
      expect(SAFE_ID_RE.test(c.id)).toBe(true);
    }
  });
});
