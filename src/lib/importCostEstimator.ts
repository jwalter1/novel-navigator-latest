export type ImportBookMode =
  | 'public_domain_prose'
  | 'early_modern_verse'
  | 'editorial_adaptation';

export type ImportTextModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-4-neon'
  | 'gemini-3.5-flash-lite'
  | 'gpt-6-luna'
  | 'gpt-6.1-terra'
  | 'gpt-6.2-sol'
  | 'muse-wonder-1.0'
  | 'muse-spark-1.3'
  | 'muse-spark-1.2'
  | 'muse-spark-1.1'
  | 'muse-ember-1.1'
  | 'muse-ember-1.0';

export interface ImportTextModelOption {
  id: ImportTextModelId;
  provider: 'Gemini' | 'OpenAI' | 'Meta';
  label: string;
  shortLabel: string;
  inputPer1M: number;
  outputPer1M: number;
}

export const IMPORT_TEXT_MODEL_OPTIONS: ImportTextModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    provider: 'Gemini',
    label: 'Gemini 4 Hydrogen ($1.50 / $7.50 per 1M)',
    shortLabel: 'Gemini 4 Hydrogen',
    inputPer1M: 1.5,
    outputPer1M: 7.5,
  },
  {
    id: 'gemini-4-neon',
    provider: 'Gemini',
    label: 'Gemini 4 Neon ($3.00 / $15.00 per 1M)',
    shortLabel: 'Gemini 4 Neon',
    inputPer1M: 3.0,
    outputPer1M: 15.0,
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'Gemini',
    label: 'Gemini 3.5 Flash-Lite ($0.30 / $2.50 per 1M)',
    shortLabel: 'Gemini 3.5 Flash-Lite',
    inputPer1M: 0.3,
    outputPer1M: 2.5,
  },
  {
    id: 'gpt-6-luna',
    provider: 'OpenAI',
    label: 'OpenAI GPT-6 Luna ($0.10 / $0.50 per 1M)',
    shortLabel: 'GPT-6 Luna',
    inputPer1M: 0.1,
    outputPer1M: 0.5,
  },
  {
    id: 'gpt-6.1-terra',
    provider: 'OpenAI',
    label: 'OpenAI GPT-6.1 Terra ($1.00 / $5.00 per 1M)',
    shortLabel: 'GPT-6.1 Terra',
    inputPer1M: 1.0,
    outputPer1M: 5.0,
  },
  {
    id: 'gpt-6.2-sol',
    provider: 'OpenAI',
    label: 'OpenAI GPT-6.2 Sol ($2.00 / $10.00 per 1M)',
    shortLabel: 'GPT-6.2 Sol',
    inputPer1M: 2.0,
    outputPer1M: 10.0,
  },
  ...([
    ['muse-wonder-1.0', 'Muse Wonder 1.0', 4, 20],
    ['muse-spark-1.3', 'Muse Spark 1.3', 1.25, 4.25],
    ['muse-spark-1.2', 'Muse Spark 1.2', 1.25, 4.25],
    ['muse-spark-1.1', 'Muse Spark 1.1', 1.25, 4.25],
    ['muse-ember-1.1', 'Muse Ember 1.1 Max', 0.07, 0.35],
    ['muse-ember-1.0', 'Muse Ember 1.0', 0.1, 0.5],
  ] as const).map(([id, shortLabel, inputPer1M, outputPer1M]): ImportTextModelOption => ({
    id, shortLabel, provider: 'Meta', inputPer1M, outputPer1M,
    label: `${shortLabel} ($${inputPer1M} / $${outputPer1M} per 1M)`,
  })),
];

export function resolveImportTextModelOption(
  modelId?: string | null,
): ImportTextModelOption {
  const normalized = String(modelId || '').trim();
  return (
    IMPORT_TEXT_MODEL_OPTIONS.find((opt) => opt.id === normalized) ||
    IMPORT_TEXT_MODEL_OPTIONS[0]
  );
}

/**
 * Shared bounds for Maximally Expanded Editorial Adaptations (post-1930 copyrighted works).
 * Balances full-arc dramatic depth (multi-scene chapters + rolling continuity) with strict
 * transformative originality (zero verbatim quoting, explicit Editorial Note disclosure).
 */
export const ADAPTATION_BOUNDS = {
  minChapters: 3,
  defaultChapters: 18,
  maxChapters: 36,
  chapterPresets: [4, 6, 8, 12, 16, 18, 20, 24, 30, 36] as const,
  targetRatioOfOriginal: 0.5,
  wordsPerBookPage: 250,
  avgWordsPerEntry: 50,
  minWordsPerEntry: 45,
  maxWordsPerEntry: 75,
  minScenesPerChapter: 5,
  targetScenesPerChapter: 6,
  maxScenesPerChapter: 7,
  minDialogsPerScene: 12,
  targetDialogsPerScene: 15,
  maxDialogsPerScene: 18,
  estimatedWordsPerChapter: 3_200,
  estimatedCharsPerChapter: 19_200,
  subCallsPerChapter: 4, // 1 scene-blueprint call + 3 scene-drafting batch calls (2 scenes each)
  maxSynopsisChars: 16_000,
} as const;

export interface AdaptationLengthPlan {
  originalPageLength: number | null;
  targetRatio: number;
  targetPages: number;
  targetWords: number;
  chapters: number;
  targetWordsPerChapter: number;
  estimatedCharsPerChapter: number;
  minScenesPerChapter: number;
  targetScenesPerChapter: number;
  maxScenesPerChapter: number;
  minDialogsPerScene: number;
  targetDialogsPerScene: number;
  maxDialogsPerScene: number;
  minWordsPerEntry: number;
  maxWordsPerEntry: number;
  subCallsPerChapter: number;
}

/**
 * Computes deterministic chapter, scene, and dialogue-entry sizing for an Editorial Adaptation
 * targeting 50% of the original published book's print page count (at 250 words/book page).
 * Falls back cleanly to ADAPTATION_BOUNDS defaults when `originalPageLength` is unknown.
 */
export function computeAdaptationLengthPlan(
  originalPageLength?: number | null,
  overrideChapters?: number | null,
): AdaptationLengthPlan {
  const validOrig =
    typeof originalPageLength === 'number' &&
    Number.isFinite(originalPageLength) &&
    originalPageLength >= 15
      ? Math.round(originalPageLength)
      : null;

  const hasOverride =
    typeof overrideChapters === 'number' &&
    Number.isFinite(overrideChapters) &&
    overrideChapters > 0;

  if (validOrig === null) {
    const chapters = hasOverride
      ? Math.max(
          ADAPTATION_BOUNDS.minChapters,
          Math.min(ADAPTATION_BOUNDS.maxChapters, Math.round(overrideChapters!)),
        )
      : ADAPTATION_BOUNDS.defaultChapters;
    const targetWordsPerChapter = ADAPTATION_BOUNDS.estimatedWordsPerChapter;
    const targetWords = chapters * targetWordsPerChapter;
    const targetPages = Math.max(1, Math.round(targetWords / ADAPTATION_BOUNDS.wordsPerBookPage));
    return {
      originalPageLength: null,
      targetRatio: ADAPTATION_BOUNDS.targetRatioOfOriginal,
      targetPages,
      targetWords,
      chapters,
      targetWordsPerChapter,
      estimatedCharsPerChapter: targetWordsPerChapter * 6,
      minScenesPerChapter: ADAPTATION_BOUNDS.minScenesPerChapter,
      targetScenesPerChapter: ADAPTATION_BOUNDS.targetScenesPerChapter,
      maxScenesPerChapter: ADAPTATION_BOUNDS.maxScenesPerChapter,
      minDialogsPerScene: ADAPTATION_BOUNDS.minDialogsPerScene,
      targetDialogsPerScene: ADAPTATION_BOUNDS.targetDialogsPerScene,
      maxDialogsPerScene: ADAPTATION_BOUNDS.maxDialogsPerScene,
      minWordsPerEntry: ADAPTATION_BOUNDS.minWordsPerEntry,
      maxWordsPerEntry: ADAPTATION_BOUNDS.maxWordsPerEntry,
      subCallsPerChapter: 1 + Math.ceil(ADAPTATION_BOUNDS.targetScenesPerChapter / 2),
    };
  }

  const targetPages = Math.max(8, Math.round(validOrig * ADAPTATION_BOUNDS.targetRatioOfOriginal));
  const targetWords = targetPages * ADAPTATION_BOUNDS.wordsPerBookPage;

  // Pick a smooth chapter count (~14 adapted book pages / ~3,500 words per chapter baseline;
  // scales from 3 chapters for short stories up to 36 chapters for 1,100+ page epics)
  const autoChapters =
    targetPages <= 24
      ? Math.max(ADAPTATION_BOUNDS.minChapters, Math.round(targetPages / 6))
      : targetPages <= 70
        ? Math.max(5, Math.round(targetPages / 10))
        : Math.max(
            6,
            Math.min(ADAPTATION_BOUNDS.maxChapters, Math.round(targetPages / 14.5)),
          );

  const chapters = hasOverride
    ? Math.max(
        ADAPTATION_BOUNDS.minChapters,
        Math.min(ADAPTATION_BOUNDS.maxChapters, Math.round(overrideChapters!)),
      )
    : autoChapters;

  const targetWordsPerChapter = Math.max(
    900,
    Math.min(6_500, Math.round(targetWords / chapters)),
  );
  const targetDialogsPerChapter = Math.max(
    18,
    Math.min(140, Math.round(targetWordsPerChapter / ADAPTATION_BOUNDS.avgWordsPerEntry)),
  );

  let targetScenesPerChapter: number;
  if (targetDialogsPerChapter <= 30) {
    targetScenesPerChapter = 3;
  } else if (targetDialogsPerChapter <= 50) {
    targetScenesPerChapter = 4;
  } else if (targetDialogsPerChapter <= 76) {
    targetScenesPerChapter = 5;
  } else if (targetDialogsPerChapter <= 104) {
    targetScenesPerChapter = 6;
  } else {
    targetScenesPerChapter = 7;
  }

  const minScenesPerChapter = Math.max(3, targetScenesPerChapter - 1);
  const maxScenesPerChapter = Math.min(8, targetScenesPerChapter + 1);

  const targetDialogsPerScene = Math.max(
    7,
    Math.min(22, Math.round(targetDialogsPerChapter / targetScenesPerChapter)),
  );
  const minDialogsPerScene = Math.max(6, targetDialogsPerScene - 2);
  const maxDialogsPerScene = Math.min(26, targetDialogsPerScene + 3);

  return {
    originalPageLength: validOrig,
    targetRatio: ADAPTATION_BOUNDS.targetRatioOfOriginal,
    targetPages,
    targetWords,
    chapters,
    targetWordsPerChapter,
    estimatedCharsPerChapter: targetWordsPerChapter * 6,
    minScenesPerChapter,
    targetScenesPerChapter,
    maxScenesPerChapter,
    minDialogsPerScene,
    targetDialogsPerScene,
    maxDialogsPerScene,
    minWordsPerEntry: ADAPTATION_BOUNDS.minWordsPerEntry,
    maxWordsPerEntry: ADAPTATION_BOUNDS.maxWordsPerEntry,
    subCallsPerChapter: 1 + Math.ceil(targetScenesPerChapter / 2),
  };
}

export const MAX_SPRITES_PER_BOOK = 15;

export interface ImportPipelineOptions {
  bookMode: ImportBookMode;
  includeAbridged: boolean;
  importOriginalLanguageText?: boolean;
  castOriginalLanguageVoices?: boolean;
  originalLanguageCode?: string;
  originalLanguageName?: string;
  originalLanguageSourceUrl?: string;
  originalLanguageSourceLabel?: string;
  generateCover: boolean;
  runCoverCritic: boolean;
  generateSprites?: boolean;
  autoAssignVoices: boolean;
  runValidationHarness: boolean;
  pauseForReview: boolean;
  indexForSearch: boolean;
  generateEmbeddings: boolean;
  maxChapters?: number | null;
  parallelChapters?: boolean;
  chapterConcurrency?: number;
  maxInstances?: number | null;
  textModel?: ImportTextModelId | null;
}

export interface ImportCostEstimateContext {
  existingSpriteCount?: number;
  preserveExistingSprites?: boolean;
  estimatedCastSize?: number;
  originalPageLength?: number | null;
  nativeLanguageOnly?: boolean;
  defaultTextModel?: ImportTextModelId | null;
}

export interface AnalyzedBookMetrics {
  title: string;
  author: string;
  year?: string;
  suggestedId: string;
  sourceKind: 'url' | 'file' | 'paste' | 'adaptation';
  sourceUrl?: string;
  sourceUrls?: string[];
  volumeCount?: number;
  detectedBookMode: ImportBookMode;
  detectedModeReason?: string;
  suggestedGreatestBooksScore?: number | null;
  suggestedGreatestAuthorScore?: number | null;
  charCount: number;
  wordCount: number;
  chapterCount: number;
  estimatedDialogs: number;
  estimatedBookPages: number;
  estimatedUnabridgedMinutes: number;
  estimatedAbridgedMinutes: number;
  chaptersPreview: Array<{
    index: number;
    title: string;
    wordCount: number;
    charCount: number;
  }>;
}

export interface CostLineItem {
  id: string;
  label: string;
  provider: 'Gemini' | 'OpenAI' | 'Meta' | 'AWS S3' | 'Firebase' | 'ElevenLabs';
  modelOrResource: string;
  enabled: boolean;
  inputTokens?: number;
  outputTokens?: number;
  unitsLabel: string;
  estimatedUsd: number;
  notes?: string;
}

export interface ImportCostEstimate {
  currency: 'USD';
  lowUsd: number;
  expectedUsd: number;
  highUsd: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedDurationSeconds: number;
  estimatedS3StorageKb: number;
  effectiveChapterCount: number;
  effectiveWordCount: number;
  lineItems: CostLineItem[];
  pricingDisclaimer: string;
}

export interface ActualUsageTracker {
  textInputTokens: number;
  textOutputTokens: number;
  textThinkingTokens: number;
  imageCount: number;
  embeddingTokens: number;
  s3PutCount: number;
  s3BytesUploaded: number;
  firestoreWrites: number;
}

/**
 * Transparent reference rates (USD) used for pre-import estimation and live spend tracking.
 * Text rates reflect Flash-tier Gemini pricing (including structured JSON / thinking overhead).
 */
export const IMPORT_PRICING_RATES = {
  // gemini-4-hydrogen (Flash-tier)
  textInputPerMillionUsd: 0.30,
  textOutputPerMillionUsd: 2.50,
  // gemini-3.1-flash-lite-image (1 generated 3:4 cover illustration)
  coverImagePerImageUsd: 0.039,
  // gemini-3.1-flash-lite-image (1 generated 3:4 character portrait sprite)
  spriteImagePerImageUsd: 0.039,
  // gemini-embedding-2
  embeddingPerMillionUsd: 0.15,
  // AWS S3 Standard (PUT requests + 1 month storage)
  s3PutPerThousandUsd: 0.005,
  s3StoragePerGbMonthUsd: 0.023,
  // Firebase Firestore document write (paid rate beyond free tier)
  firestoreWritePerHundredThousandUsd: 0.18,
} as const;

const CHARS_PER_TOKEN = 4;
const MAX_CHAPTER_CHUNK_CHARS = 18_000;

export function estimateImportCost(
  metrics: AnalyzedBookMetrics,
  options: ImportPipelineOptions,
  context?: ImportCostEstimateContext,
): ImportCostEstimate {
  const effectiveChapterCount =
    options.maxChapters && options.maxChapters > 0
      ? Math.min(metrics.chapterCount, options.maxChapters)
      : metrics.chapterCount;

  const selectedChapters =
    metrics.chaptersPreview.length > 0
      ? metrics.chaptersPreview.slice(0, effectiveChapterCount)
      : [];

  const effectiveWordCount =
    selectedChapters.length > 0 && effectiveChapterCount < metrics.chapterCount
      ? selectedChapters.reduce((sum, ch) => sum + ch.wordCount, 0)
      : metrics.wordCount;

  const effectiveCharCount =
    selectedChapters.length > 0 && effectiveChapterCount < metrics.chapterCount
      ? selectedChapters.reduce((sum, ch) => sum + ch.charCount, 0)
      : metrics.charCount;

  const adaptationPlan =
    options.bookMode === 'editorial_adaptation'
      ? computeAdaptationLengthPlan(context?.originalPageLength ?? null, effectiveChapterCount)
      : null;

  const estimatedChunkCalls =
    options.bookMode === 'editorial_adaptation' && adaptationPlan
      ? Math.max(1, effectiveChapterCount) * adaptationPlan.subCallsPerChapter
      : selectedChapters.length > 0
        ? selectedChapters.reduce(
            (sum, ch) => sum + Math.max(1, Math.ceil(ch.charCount / MAX_CHAPTER_CHUNK_CHARS)),
            0,
          )
        : Math.max(1, effectiveChapterCount, Math.ceil(effectiveCharCount / MAX_CHAPTER_CHUNK_CHARS));

  const nativeOnly = Boolean(context?.nativeLanguageOnly);
  const activeTextModel = resolveImportTextModelOption(
    options.textModel || context?.defaultTextModel || 'gemini-4-hydrogen',
  );
  const textInputRatePer1M = activeTextModel.inputPer1M;
  const textOutputRatePer1M = activeTextModel.outputPer1M;
  const lineItems: CostLineItem[] = [];

  // 1. Metadata + Short Overview + Genres
  const metaInputTokens = nativeOnly
    ? 0
    : Math.min(2_800, Math.ceil(Math.min(metrics.charCount, 8_000) / CHARS_PER_TOKEN) + 600);
  const metaOutputTokens = nativeOnly ? 0 : 850;
  const metaUsd = nativeOnly
    ? 0
    : (metaInputTokens / 1_000_000) * textInputRatePer1M +
      (metaOutputTokens / 1_000_000) * textOutputRatePer1M;
  lineItems.push({
    id: 'metadata',
    label: 'Metadata, Genres & Overview',
    provider: activeTextModel.provider,
    modelOrResource: activeTextModel.id,
    enabled: !nativeOnly,
    inputTokens: metaInputTokens,
    outputTokens: metaOutputTokens,
    unitsLabel: nativeOnly ? 'Preserved (untouched)' : '1 call',
    estimatedUsd: metaUsd,
    notes: nativeOnly
      ? 'Existing published metadata is preserved untouched.'
      : 'Extracts title, author, year, mood, style prompt & 10–15 word overview.',
  });

  // 2. Character Dramatis Personae extraction
  const charSampleChars = Math.min(Math.max(effectiveCharCount, 4_000), 36_000);
  const charInputTokens = nativeOnly ? 0 : Math.ceil(charSampleChars / CHARS_PER_TOKEN) + 750;
  const charOutputTokens = nativeOnly ? 0 : 2_400;
  const charUsd = nativeOnly
    ? 0
    : (charInputTokens / 1_000_000) * textInputRatePer1M +
      (charOutputTokens / 1_000_000) * textOutputRatePer1M;
  lineItems.push({
    id: 'characters',
    label: 'Dramatis Personae Extraction',
    provider: activeTextModel.provider,
    modelOrResource: activeTextModel.id,
    enabled: !nativeOnly,
    inputTokens: charInputTokens,
    outputTokens: charOutputTokens,
    unitsLabel: nativeOnly ? 'Preserved (untouched)' : '1 call',
    estimatedUsd: charUsd,
    notes: nativeOnly
      ? 'Existing cast profiles and English voices are preserved untouched.'
      : 'Builds full character profiles, relationships & voice-matching age/tone cues.',
  });

  // 3. Main Edition Structuring (Prose / Early-Modern Verse + Modern English / Editorial Adaptation)
  const rawBodyTokens = Math.ceil(effectiveCharCount / CHARS_PER_TOKEN);
  const isVerse = options.bookMode === 'early_modern_verse';
  const isAdaptation = options.bookMode === 'editorial_adaptation';

  const unabridgedInputTokens = nativeOnly
    ? 0
    : isAdaptation && adaptationPlan
      ? effectiveChapterCount * Math.round(adaptationPlan.subCallsPerChapter * 1_600)
      : rawBodyTokens + estimatedChunkCalls * (isVerse ? 950 : 750);
  const unabridgedOutputTokens = nativeOnly
    ? 0
    : isAdaptation && adaptationPlan
      ? effectiveChapterCount * Math.round(adaptationPlan.targetWordsPerChapter * 2.15)
      : Math.ceil(rawBodyTokens * (isVerse ? 2.25 : 1.42)) + estimatedChunkCalls * 350;

  const unabridgedUsd = nativeOnly
    ? 0
    : (unabridgedInputTokens / 1_000_000) * textInputRatePer1M +
      (unabridgedOutputTokens / 1_000_000) * textOutputRatePer1M;

  lineItems.push({
    id: 'unabridged',
    label: isAdaptation
      ? 'Expanded Two-Stage Editorial Adaptation Chapters'
      : isVerse
        ? 'Verse Structuring + Parallel Modern English'
        : 'Unabridged Scene & Dialogue Structuring',
    provider: activeTextModel.provider,
    modelOrResource: activeTextModel.id,
    enabled: !nativeOnly,
    inputTokens: unabridgedInputTokens,
    outputTokens: unabridgedOutputTokens,
    unitsLabel: nativeOnly
      ? 'Preserved (untouched)'
      : isAdaptation && adaptationPlan
        ? `${effectiveChapterCount} ch (${effectiveChapterCount * adaptationPlan.targetScenesPerChapter} scenes · ${estimatedChunkCalls} calls)`
        : `${effectiveChapterCount} ch (${estimatedChunkCalls} ${estimatedChunkCalls === 1 ? 'chunk' : 'chunks'})`,
    estimatedUsd: unabridgedUsd,
    notes: nativeOnly
      ? 'Existing published chapters, scenes, and English text remain untouched.'
      : isAdaptation && adaptationPlan
        ? adaptationPlan.originalPageLength
          ? `Targets ~${adaptationPlan.targetPages} pp. (50% of ${adaptationPlan.originalPageLength} pp. original): ${adaptationPlan.minScenesPerChapter}–${adaptationPlan.maxScenesPerChapter} scenes/ch, ${adaptationPlan.minDialogsPerScene}–${adaptationPlan.maxDialogsPerScene} lines/scene.`
          : 'Two-stage scene blueprints + 5–7 rich scenes/chapter with rolling continuity & Editorial Note disclosure.'
        : isVerse
          ? 'Preserves 100% of original verse plus line-by-line Modern English translation.'
          : 'Preserves 100% of verbatim text split into scenes, speakers & ~100-word dialogs.',
  });

  // 4. Optional Abridged Edition condensation
  const runAbridgedGen = !nativeOnly && options.includeAbridged;
  const abridgedCalls = runAbridgedGen ? Math.max(1, effectiveChapterCount) : 0;
  const abridgedInputTokens = runAbridgedGen
    ? Math.ceil(Math.max(rawBodyTokens * 0.45, effectiveChapterCount * 1_100)) + abridgedCalls * 450
    : 0;
  const abridgedOutputTokens = runAbridgedGen
    ? Math.ceil(Math.max(rawBodyTokens * (isVerse ? 0.30 : 0.18), effectiveChapterCount * 950)) + abridgedCalls * 250
    : 0;
  const abridgedUsd = runAbridgedGen
    ? (abridgedInputTokens / 1_000_000) * textInputRatePer1M +
      (abridgedOutputTokens / 1_000_000) * textOutputRatePer1M
    : 0;
  lineItems.push({
    id: 'abridged',
    label: 'Abridged Edition Generation',
    provider: activeTextModel.provider,
    modelOrResource: activeTextModel.id,
    enabled: runAbridgedGen,
    inputTokens: abridgedInputTokens,
    outputTokens: abridgedOutputTokens,
    unitsLabel: nativeOnly
      ? 'Preserved (propagated)'
      : runAbridgedGen
        ? `${effectiveChapterCount} ch condensed`
        : 'Skipped',
    estimatedUsd: abridgedUsd,
    notes: nativeOnly
      ? 'Propagates aligned verbatim native text onto existing abridged chapters at $0.'
      : runAbridgedGen
        ? 'Creates a concise ~15–20% highlights edition alongside Unabridged.'
        : 'Unabridged edition only (can generate abridged later).',
  });

  // 4b. Optional Original Authored Language Verbatim Text Import & Alignment
  const origLangEnabled = nativeOnly || Boolean(options.importOriginalLanguageText);
  const origLangInputTokens = origLangEnabled
    ? Math.ceil(rawBodyTokens * 1.9) + Math.max(1, effectiveChapterCount) * 700 + 1_200
    : 0;
  const origLangOutputTokens = origLangEnabled
    ? Math.ceil(rawBodyTokens * 1.15) + Math.max(1, effectiveChapterCount) * 300
    : 0;
  const origLangUsd = origLangEnabled
    ? (origLangInputTokens / 1_000_000) * textInputRatePer1M +
      (origLangOutputTokens / 1_000_000) * textOutputRatePer1M
    : 0;
  lineItems.push({
    id: 'original_language',
    label: 'Original Authored Language (Verbatim Source Alignment)',
    provider: activeTextModel.provider,
    modelOrResource: `authoritative archive + ${activeTextModel.id}`,
    enabled: origLangEnabled,
    inputTokens: origLangInputTokens,
    outputTokens: origLangOutputTokens,
    unitsLabel: origLangEnabled
      ? `${effectiveChapterCount} ch aligned${options.originalLanguageName ? ` · ${options.originalLanguageName}` : ''}`
      : 'Optional (off)',
    estimatedUsd: origLangUsd,
    notes: origLangEnabled
      ? 'Fetches verbatim text from an authoritative public-domain archive (Wikisource, Project Gutenberg, Perseus, Sefaria, etc.) and aligns passages line-by-line (auto-skipped if originally English).'
      : 'Enable to import verbatim originally authored language text from an authoritative source.',
  });

  // 5. Validation & Auto-Repair Harness (estimated ~10% of chapters need targeted repair)
  const expectedRepairs = options.runValidationHarness
    ? Math.max(1, Math.ceil(effectiveChapterCount * 0.12))
    : 0;
  const repairInputTokens = options.runValidationHarness
    ? Math.ceil((unabridgedInputTokens / Math.max(1, effectiveChapterCount)) * expectedRepairs) + expectedRepairs * 500
    : 0;
  const repairOutputTokens = options.runValidationHarness
    ? Math.ceil((unabridgedOutputTokens / Math.max(1, effectiveChapterCount)) * expectedRepairs * 0.65)
    : 0;
  const repairUsd = options.runValidationHarness
    ? (repairInputTokens / 1_000_000) * textInputRatePer1M +
      (repairOutputTokens / 1_000_000) * textOutputRatePer1M
    : 0;
  lineItems.push({
    id: 'harness',
    label: 'Validation & Targeted Auto-Repair Harness',
    provider: activeTextModel.provider,
    modelOrResource: `validate + ${activeTextModel.id}`,
    enabled: options.runValidationHarness,
    inputTokens: repairInputTokens,
    outputTokens: repairOutputTokens,
    unitsLabel: options.runValidationHarness ? `~${expectedRepairs} ch repair budget` : 'Skipped',
    estimatedUsd: repairUsd,
    notes: 'Audits numeral-free titles, scene caps, speaker IDs & prose retention; auto-repairs failures.',
  });

  // 6. Optional Cover Illustration + Multimodal Vision Critic + ImageMagick Resize
  const coverImageCount = options.generateCover ? (options.runCoverCritic ? 1.15 : 1) : 0;
  const criticInputTokens = options.generateCover && options.runCoverCritic ? 1_200 : 0;
  const criticOutputTokens = options.generateCover && options.runCoverCritic ? 300 : 0;
  const coverUsd = options.generateCover
    ? coverImageCount * IMPORT_PRICING_RATES.coverImagePerImageUsd +
      (criticInputTokens / 1_000_000) * IMPORT_PRICING_RATES.textInputPerMillionUsd +
      (criticOutputTokens / 1_000_000) * IMPORT_PRICING_RATES.textOutputPerMillionUsd
    : 0;
  lineItems.push({
    id: 'cover',
    label: options.runCoverCritic
      ? 'Cover Art + Vision Critic + Thumbnail Optimization'
      : 'Cover Illustration & Thumbnail Optimization',
    provider: 'Gemini',
    modelOrResource: options.runCoverCritic
      ? 'gemini-3.1-flash-lite-image + vision QA'
      : 'gemini-3.1-flash-lite-image',
    enabled: options.generateCover,
    inputTokens: criticInputTokens || undefined,
    outputTokens: criticOutputTokens || undefined,
    unitsLabel: options.generateCover ? '600×900 + 200×300 JPEG' : 'Skipped',
    estimatedUsd: coverUsd,
    notes: options.generateCover
      ? options.runCoverCritic
        ? 'Generates 3:4 cover, checks title spelling/borders via vision QA, shaves/resizes full + thumb.'
        : 'Generates 3:4 cover and optimizes progressive JPEG full + thumbnail on S3.'
      : 'Uses clean typographic cover fallback until you generate one.',
  });

  // 7. Optional Character Portrait Sprites (Principal Figures only, capped at MAX_SPRITES_PER_BOOK = 15; reimport-aware preserves existing S3 sprites at $0)
  const spritesEnabled = options.generateSprites === true;
  const estimatedPrincipalCount =
    typeof context?.estimatedCastSize === 'number' && context.estimatedCastSize > 0
      ? Math.round(context.estimatedCastSize)
      : Math.min(6, Math.max(4, Math.round(effectiveChapterCount * 0.35)));
  const cappedPrincipalCount = Math.min(MAX_SPRITES_PER_BOOK, estimatedPrincipalCount);
  const existingSpriteCount =
    context?.preserveExistingSprites && typeof context.existingSpriteCount === 'number'
      ? Math.max(0, Math.round(context.existingSpriteCount))
      : 0;
  const estimatedSpritesToGenerate = spritesEnabled
    ? Math.max(0, cappedPrincipalCount - existingSpriteCount)
    : 0;
  const spritesUsd =
    estimatedSpritesToGenerate * IMPORT_PRICING_RATES.spriteImagePerImageUsd;

  lineItems.push({
    id: 'sprites',
    label: 'Character Portrait Sprites (Principal Figures)',
    provider: 'Gemini',
    modelOrResource: 'gemini-3.1-flash-lite-image',
    enabled: spritesEnabled,
    unitsLabel: !spritesEnabled
      ? 'Skipped'
      : existingSpriteCount > 0 && estimatedSpritesToGenerate === 0
        ? `0 new (${existingSpriteCount} preserved, max ${MAX_SPRITES_PER_BOOK})`
        : existingSpriteCount > 0
          ? `~${estimatedSpritesToGenerate} new (${existingSpriteCount} preserved, max ${MAX_SPRITES_PER_BOOK})`
          : `~${estimatedSpritesToGenerate} principal portraits (max ${MAX_SPRITES_PER_BOOK})`,
    estimatedUsd: spritesUsd,
    notes: !spritesEnabled
      ? 'Skip sprite generation during import (can generate anytime from Character Sprites tab).'
      : existingSpriteCount > 0
        ? `Preserves existing S3 sprites ($0) and generates 3:4 portraits only for missing Principal Figures (isMain, up to ${MAX_SPRITES_PER_BOOK} max per book).`
        : `Generates 3:4 literary portraits only for Principal Figures (isMain, up to ${MAX_SPRITES_PER_BOOK} max), optimizes to 600×800 JPEG, and binds them in S3 assignments.`,
  });

  // 8. ElevenLabs Voice Library matching + LLM Quality Audit + Global Registry Sync
  const castOrigLangVoices = Boolean(
    options.importOriginalLanguageText && options.castOriginalLanguageVoices !== false,
  );
  const voicesEnabled = Boolean(options.autoAssignVoices || castOrigLangVoices);
  const voicePasses = (options.autoAssignVoices ? 1 : 0) + (castOrigLangVoices ? 1 : 0);
  const voiceAuditInputTokens = voicePasses * 1_800;
  const voiceAuditOutputTokens = voicePasses * 450;
  const voiceAuditUsd = voicesEnabled
    ? (voiceAuditInputTokens / 1_000_000) * textInputRatePer1M +
      (voiceAuditOutputTokens / 1_000_000) * textOutputRatePer1M
    : 0;
  const origLangVoiceLabel = options.originalLanguageName?.trim() || 'Original Language';
  lineItems.push({
    id: 'voices',
    label:
      options.autoAssignVoices && castOrigLangVoices
        ? `ElevenLabs Voice Casting (English + ${origLangVoiceLabel}) & Registry Sync`
        : castOrigLangVoices
          ? `ElevenLabs Voice Casting (${origLangVoiceLabel}) & Registry Sync`
          : 'ElevenLabs Voice Match, Quality Audit & Registry Sync',
    provider: 'ElevenLabs',
    modelOrResource: 'Voice Library ($0) + LLM QA',
    enabled: voicesEnabled,
    inputTokens: voiceAuditInputTokens || undefined,
    outputTokens: voiceAuditOutputTokens || undefined,
    unitsLabel: !voicesEnabled
      ? 'Skipped'
      : options.autoAssignVoices && castOrigLangVoices
        ? `2 language casts + LLM QA`
        : 'Catalog lookup + audit',
    estimatedUsd: voiceAuditUsd,
    notes: castOrigLangVoices
      ? `Casts dedicated ${origLangVoiceLabel} native voices alongside English voices ($0 TTS credits), audits quality, and syncs global S3 voice registry.`
      : 'Matches voices ($0 TTS credits), filters novelty/mismatched picks & syncs global S3 voice registry.',
  });

  // 9. Optional Search & Semantic Embeddings
  const embeddingTokens =
    options.indexForSearch && options.generateEmbeddings
      ? Math.ceil(
          Math.max(
            rawBodyTokens,
            effectiveChapterCount * (isAdaptation ? 4_800 : 2_000),
          ) * 1.08,
        )
      : 0;
  const embeddingUsd =
    (embeddingTokens / 1_000_000) * IMPORT_PRICING_RATES.embeddingPerMillionUsd;
  lineItems.push({
    id: 'embeddings',
    label: 'Unified Search & Semantic Embeddings',
    provider: 'Gemini',
    modelOrResource: options.generateEmbeddings ? 'gemini-embedding-2' : 'Cloud SQL FTS',
    enabled: options.indexForSearch,
    inputTokens: embeddingTokens,
    unitsLabel: !options.indexForSearch
      ? 'Skipped'
      : options.generateEmbeddings
        ? `${formatCompactNumber(embeddingTokens)} tokens`
        : 'Keyword index only ($0)',
    estimatedUsd: embeddingUsd,
    notes: options.indexForSearch
      ? options.generateEmbeddings
        ? 'Indexes passages & characters into Cloud SQL + semantic vectors.'
        : 'Indexes full text & characters into Cloud SQL keyword search.'
      : 'Skip automatic indexing (can re-index anytime).',
  });

  // 10. AWS S3 Scratch Staging + Production Assets & Firebase Catalog Metadata
  const estimatedJsonGzKb = Math.max(
    12,
    Math.ceil(
      (Math.max(
        effectiveCharCount,
        effectiveChapterCount * (isAdaptation ? ADAPTATION_BOUNDS.estimatedCharsPerChapter : 8_000),
      ) *
        (options.includeAbridged ? 0.44 : 0.34)) /
        1024,
    ),
  );
  const estimatedCoverKb = options.generateCover ? 95 : 0; // Optimized 600x900 q78 + 200x300 q72 JPEGs
  const estimatedSpritesKb = estimatedSpritesToGenerate * 80; // ~80 KB per optimized 600x800 progressive JPEG
  const estimatedS3StorageKb = estimatedJsonGzKb + estimatedCoverKb + estimatedSpritesKb;
  const scratchPuts =
    4 +
    effectiveChapterCount * (options.includeAbridged ? 2 : 1) +
    estimatedSpritesToGenerate * 2;
  const prodPuts =
    4 +
    (options.includeAbridged ? 1 : 0) +
    (options.generateCover ? 2 : 0) +
    (estimatedSpritesToGenerate > 0 ? estimatedSpritesToGenerate * 2 + 1 : 0) +
    (options.autoAssignVoices ? 1 : 0);
  const totalS3Puts = scratchPuts + prodPuts;
  const s3MonthlyUsd = (estimatedS3StorageKb / (1024 * 1024)) * IMPORT_PRICING_RATES.s3StoragePerGbMonthUsd;
  const s3PutUsd = (totalS3Puts / 1000) * IMPORT_PRICING_RATES.s3PutPerThousandUsd;
  const firestoreWriteUsd = (2 / 100_000) * IMPORT_PRICING_RATES.firestoreWritePerHundredThousandUsd;
  const infraUsd = s3PutUsd + s3MonthlyUsd + firestoreWriteUsd;
  lineItems.push({
    id: 'storage',
    label: 'AWS S3 Scratch, Final Assets & Firebase Catalog',
    provider: 'AWS S3',
    modelOrResource: 'S3 Scratch + LRU + Firestore',
    enabled: true,
    unitsLabel: `~${estimatedS3StorageKb >= 1024 ? `${(estimatedS3StorageKb / 1024).toFixed(2)} MB` : `${estimatedS3StorageKb} KB`} · ${totalS3Puts} PUTs`,
    estimatedUsd: infraUsd,
    notes: 'Resumable S3 scratch checkpoints cleaned on publish + pre-warmed LRU + 1 Firestore doc.',
  });

  const expectedUsd = lineItems.reduce((sum, item) => sum + (item.enabled ? item.estimatedUsd : 0), 0);
  const lowUsd = expectedUsd * 0.78;
  const highUsd = expectedUsd * 1.45;

  const totalInputTokens = lineItems.reduce((sum, item) => sum + (item.enabled ? item.inputTokens || 0 : 0), 0);
  const totalOutputTokens = lineItems.reduce((sum, item) => sum + (item.enabled ? item.outputTokens || 0 : 0), 0);

  const effectiveParallelFactor =
    !isAdaptation && options.parallelChapters
      ? Math.max(
          2,
          Math.min(
            8,
            Math.floor(options.chapterConcurrency || 4),
          ),
        ) *
        (typeof options.maxInstances === 'number' && options.maxInstances === 1
          ? 0.85
          : 1)
      : 2;

  const estimatedDurationSeconds = nativeOnly
    ? Math.max(
        10,
        Math.round(
          6 +
            Math.max(1, effectiveChapterCount) * 4.5 +
            (castOrigLangVoices ? 5 : 0),
        ),
      )
    : Math.max(
        15,
        Math.round(
          7 +
            (isAdaptation
              ? effectiveChapterCount * 16
              : (estimatedChunkCalls / effectiveParallelFactor) * 10) +
            (options.includeAbridged ? Math.max(4, effectiveChapterCount * 2.2) : 0) +
            (origLangEnabled ? Math.max(4, effectiveChapterCount * 4) : 0) +
            (options.runValidationHarness ? expectedRepairs * 6 : 0) +
            (options.generateCover ? (options.runCoverCritic ? 14 : 9) : 0) +
            estimatedSpritesToGenerate * 6 +
            (options.autoAssignVoices ? 5 : 0) +
            (castOrigLangVoices ? 5 : 0) +
            (options.indexForSearch ? 5 + (options.generateEmbeddings ? Math.ceil(effectiveWordCount / 15_000) * 3 : 0) : 0),
        ),
      );

  return {
    currency: 'USD',
    lowUsd,
    expectedUsd,
    highUsd,
    totalInputTokens,
    totalOutputTokens,
    estimatedDurationSeconds,
    estimatedS3StorageKb,
    effectiveChapterCount,
    effectiveWordCount,
    lineItems,
    pricingDisclaimer: `Estimates use ${activeTextModel.shortLabel} ($${activeTextModel.inputPer1M.toFixed(2)} in / $${activeTextModel.outputPer1M.toFixed(2)} out per 1M tokens) plus Gemini Image, Embedding, AWS S3, and Firestore reference rates.${activeTextModel.id === 'muse-ember-1.0' ? ' Ember 1.0 requests over 200K input tokens cost more.' : ''} Actual spend is tracked live from API token telemetry.`,
  };
}

export function computeActualUsageUsd(usage: ActualUsageTracker): number {
  const inputUsd = (usage.textInputTokens / 1_000_000) * IMPORT_PRICING_RATES.textInputPerMillionUsd;
  const outputUsd =
    ((usage.textOutputTokens + usage.textThinkingTokens) / 1_000_000) *
    IMPORT_PRICING_RATES.textOutputPerMillionUsd;
  const imageUsd = usage.imageCount * IMPORT_PRICING_RATES.coverImagePerImageUsd;
  const embedUsd = (usage.embeddingTokens / 1_000_000) * IMPORT_PRICING_RATES.embeddingPerMillionUsd;
  const s3Usd =
    (usage.s3PutCount / 1000) * IMPORT_PRICING_RATES.s3PutPerThousandUsd +
    (usage.s3BytesUploaded / (1024 * 1024 * 1024)) * IMPORT_PRICING_RATES.s3StoragePerGbMonthUsd;
  const fsUsd =
    (usage.firestoreWrites / 100_000) * IMPORT_PRICING_RATES.firestoreWritePerHundredThousandUsd;
  return inputUsd + outputUsd + imageUsd + embedUsd + s3Usd + fsUsd;
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '$0.00';
  if (amount < 0.0001) return '<$0.0001';
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  if (amount < 1) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}

export function formatCompactNumber(num: number): string {
  if (!Number.isFinite(num)) return '0';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(Math.round(num));
}

export function formatEstimatedDuration(seconds: number): string {
  if (seconds < 60) return `~${Math.max(5, Math.round(seconds))}s`;
  const mins = Math.floor(seconds / 60);
  const remSec = Math.round(seconds % 60);
  if (mins < 60) {
    return remSec >= 10 ? `~${mins}m ${remSec}s` : `~${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hrs}h ${remMins}m` : `~${hrs}h`;
}
