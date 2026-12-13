import crypto from "crypto";
import type { Chapter, Character } from "../src/types.ts";
import {
  computeAdaptationLengthPlan,
  type ImportBookMode,
} from "../src/lib/importCostEstimator.ts";

export const VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE = 100;
export const VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE = 30;
export const VALIDATOR_MAX_DIALOGS_PER_SCENE = VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE;

export const NUMERAL_PATTERN =
  /\d|\b(Chapter\s+(One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve)|I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)\b/;

export const FORBIDDEN_GENERIC_SCENE_TITLES = new Set([
  "Opening Passage",
  "Closing Passages",
  "Further Discourse on the Way",
  "The Adventure Deepens",
  "Parley & Rejoinder",
  "Fresh Misfortune & Jest",
  "Quiet Reflection",
  "Turning of the Tide",
  "Evening Counsel",
  "The Whole Adventure",
  "Continuation",
]);

export const AUDITED_GENRES_SET = new Set([
  "Literary Fiction",
  "Philosophical Fiction",
  "Drama",
  "Philosophy",
  "Satire",
  "Modernist",
  "Tragedy",
  "Romance",
  "Coming-of-Age",
  "Russian Literature",
  "Adventure",
  "Nonfiction",
  "Epic",
  "Psychological Fiction",
  "Religious",
  "Dystopian",
  "Mystery",
  "Fantasy",
  "Historical Fiction",
  "Science Fiction",
  "Expressionist",
  "Folklore",
  "Political Science",
  "Mythology",
  "Gothic Fiction",
]);

export const GENERIC_SCENE_PREFIX_RE = /^(Scene|Passage|Section|Part)\b/i;
export const OVERVIEW_BOILERPLATE_RE =
  /\b(pulitzer|nobel|hugo|nebula|adaptation|gutenberg|verbatim|unabridged)\b/i;
export const VALID_ELEVENLABS_VOICE_ID_RE = /^[A-Za-z0-9]{15,}$/;

export type ImportErrorParamValue =
  | string
  | number
  | boolean
  | null
  | string[]
  | number[];

export type ImportErrorParams = Record<string, ImportErrorParamValue>;

export type ImportValidationModuleName =
  | "characters"
  | "metadata"
  | "chapters"
  | "abridged"
  | "cross_chapter";

export interface ValidationIssue {
  severity: "error" | "warning";
  chapterId?: number;
  sceneId?: string;
  code: string;
  message: string;
  params?: ImportErrorParams;
}

export interface ImportValidationModuleStats {
  modulesRun: ImportValidationModuleName[];
  modulesReused: ImportValidationModuleName[];
  chaptersValidated: number[];
  chaptersReused: number[];
  abridgedChaptersValidated: number[];
  abridgedChaptersReused: number[];
}

export interface ImportValidationReport {
  passed: boolean;
  checkedAt: string;
  totalErrors: number;
  totalWarnings: number;
  failingChapterIds: number[];
  repairedChapterIds: number[];
  repairRoundsUsed: number;
  issues: ValidationIssue[];
  moduleStats?: ImportValidationModuleStats;
}

export interface CachedModuleValidationResult {
  contentHash: string;
  validatedAt: string;
  issues: ValidationIssue[];
}

export interface CachedChapterValidationResult {
  chapterId: number;
  contentHash: string;
  contextHash: string;
  validatedAt: string;
  issues: ValidationIssue[];
  failing: boolean;
  sceneIds: string[];
  speakerCounts: Record<string, number>;
  lineCount: number;
  wordCount: number;
}

export interface CachedAbridgedChapterValidationResult {
  chapterId: number;
  contentHash: string;
  contextHash: string;
  validatedAt: string;
  issues: ValidationIssue[];
  sceneIds: string[];
  lineCount: number;
}

export interface ImportValidationCache {
  version: 1;
  updatedAt: string;
  characters?: CachedModuleValidationResult;
  metadata?: CachedModuleValidationResult;
  chaptersById: Record<number, CachedChapterValidationResult>;
  abridgedById: Record<number, CachedAbridgedChapterValidationResult>;
}

function countWordsSimple(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function hashValidationPayload(payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(payload ?? null))
    .digest("hex")
    .slice(0, 24);
}

export function computeValidCharacterIdsHash(characters: Record<string, Character>): string {
  const sortedIds = Object.keys(characters || {}).sort();
  return hashValidationPayload(sortedIds);
}

export function computeUnabridgedChapterContextHash(input: {
  expectedChapterId: number;
  bookMode: ImportBookMode;
  validCharIdsHash: string;
  totalChapters: number;
  originalPageLength?: number | null;
  rawChapterWordCount?: number | null;
}): string {
  return hashValidationPayload({
    expectedChapterId: input.expectedChapterId,
    bookMode: input.bookMode,
    validCharIdsHash: input.validCharIdsHash,
    totalChapters: input.totalChapters,
    originalPageLength: input.originalPageLength ?? null,
    rawChapterWordCount: input.rawChapterWordCount ?? null,
  });
}

export function computeAbridgedChapterContextHash(input: {
  expectedChapterId: number;
  bookMode: ImportBookMode;
  validCharIdsHash: string;
}): string {
  return hashValidationPayload({
    expectedChapterId: input.expectedChapterId,
    bookMode: input.bookMode,
    validCharIdsHash: input.validCharIdsHash,
  });
}

// ============================================================================
// Module 1: Characters & Voice Assignment Validator
// ============================================================================

export function validateCharactersModule(input: {
  characters: Record<string, Character>;
  requireAssignedVoices?: boolean;
}): CachedModuleValidationResult {
  const issues: ValidationIssue[] = [];
  const sortedEntries = Object.entries(input.characters || {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const contentHash = hashValidationPayload({
    requireAssignedVoices: Boolean(input.requireAssignedVoices),
    characters: sortedEntries.map(([key, ch]) => ({
      key,
      name: ch?.name || "",
      gender: ch?.gender ?? null,
      description: ch?.description || "",
      voiceId: ch?.voiceId ?? null,
      voiceName: ch?.voiceName ?? null,
    })),
  });

  for (const [key, ch] of Object.entries(input.characters || {})) {
    if (ch.gender && ch.gender !== "male" && ch.gender !== "female") {
      issues.push({
        severity: "error",
        code: "INVALID_CHARACTER_GENDER",
        message: `Character "${key}" has invalid gender "${String(ch.gender)}" (must be "male" or "female").`,
        params: {
          characterId: key,
          characterName: ch.name || key,
          actualGender: String(ch.gender),
          allowedGenders: ["male", "female"],
        },
      });
    }
    const leadDesc = ((ch.description || "").split(/(?<=[.!?])\s+/)[0] || "");
    if (/\b(?:\w+|\d+)-years?-old\b/i.test(leadDesc)) {
      issues.push({
        severity: "warning",
        code: "HYPHENATED_AGE_DESCRIPTOR",
        message: `Character "${key}" uses a hyphenated age phrase in description ("${leadDesc.slice(0, 80)}"); prefer "young", "teenage", or "elderly" for exact voice matching.`,
        params: {
          characterId: key,
          characterName: ch.name || key,
          leadDescription: leadDesc.slice(0, 120),
        },
      });
    }
    if (input.requireAssignedVoices) {
      if (!ch.voiceId || !VALID_ELEVENLABS_VOICE_ID_RE.test(ch.voiceId)) {
        issues.push({
          severity: "error",
          code: "MISSING_VOICE_ID",
          message: `Character "${key}" is missing a valid ElevenLabs voiceId.`,
          params: {
            characterId: key,
            characterName: ch.name || key,
            actualVoiceId: ch.voiceId || null,
          },
        });
      }
      if (!ch.voiceName || !ch.voiceName.trim()) {
        issues.push({
          severity: "error",
          code: "MISSING_VOICE_NAME",
          message: `Character "${key}" is missing human-readable voiceName.`,
          params: {
            characterId: key,
            characterName: ch.name || key,
            voiceId: ch.voiceId || null,
          },
        });
      }
    }
  }

  return {
    contentHash,
    validatedAt: new Date().toISOString(),
    issues,
  };
}

// ============================================================================
// Module 2: Metadata / Short Overview / Audited Genre Validator
// ============================================================================

export function validateMetadataModule(input: {
  shortOverview?: string;
  genre?: string[];
}): CachedModuleValidationResult {
  const issues: ValidationIssue[] = [];
  const contentHash = hashValidationPayload({
    shortOverview: input.shortOverview ?? null,
    genre: Array.isArray(input.genre) ? input.genre : null,
  });

  if (typeof input.shortOverview === "string" && input.shortOverview.trim()) {
    const trimmedOverview = input.shortOverview.trim();
    const overviewWords = countWordsSimple(trimmedOverview);
    if (overviewWords < 7 || overviewWords > 22) {
      issues.push({
        severity: "warning",
        code: "OVERVIEW_WORD_COUNT",
        message: `Short overview has ${overviewWords} words (recommended 7–22 words): "${trimmedOverview}".`,
        params: {
          wordCount: overviewWords,
          minWords: 7,
          maxWords: 22,
          shortOverview: trimmedOverview.slice(0, 140),
        },
      });
    }
    if (OVERVIEW_BOILERPLATE_RE.test(trimmedOverview)) {
      issues.push({
        severity: "warning",
        code: "OVERVIEW_BOILERPLATE",
        message: `Short overview contains award/edition boilerplate — write a pure high-concept premise.`,
        params: {
          shortOverview: trimmedOverview.slice(0, 140),
        },
      });
    }
  }

  if (Array.isArray(input.genre) && input.genre.length > 0) {
    for (const g of input.genre) {
      if (!AUDITED_GENRES_SET.has(g)) {
        issues.push({
          severity: "error",
          code: "UNAUDITED_GENRE",
          message: `Genre "${g}" is not in the audited 25-genre taxonomy.`,
          params: {
            genre: g,
            providedGenres: input.genre,
          },
        });
      }
    }
  }

  return {
    contentHash,
    validatedAt: new Date().toISOString(),
    issues,
  };
}

// ============================================================================
// Module 3: Single Unabridged Chapter Validator (independently cacheable)
// ============================================================================

export function validateUnabridgedChapterModule(input: {
  chapter: Chapter;
  expectedChapterId: number;
  bookMode: ImportBookMode;
  validCharIds: Set<string>;
  validCharIdsHash: string;
  totalChapters: number;
  rawChapterWordCount?: number | null;
  originalPageLength?: number | null;
}): CachedChapterValidationResult {
  const { chapter, expectedChapterId, validCharIds } = input;
  const issues: ValidationIssue[] = [];
  let failing = false;
  const localSeenSceneIds = new Set<string>();
  const sceneIds: string[] = [];
  const speakerCounts: Record<string, number> = {};

  const contextHash = computeUnabridgedChapterContextHash({
    expectedChapterId,
    bookMode: input.bookMode,
    validCharIdsHash: input.validCharIdsHash,
    totalChapters: input.totalChapters,
    originalPageLength: input.originalPageLength,
    rawChapterWordCount: input.rawChapterWordCount,
  });
  const contentHash = hashValidationPayload({ contextHash, chapter });

  if (chapter.id !== expectedChapterId) {
    issues.push({
      severity: "error",
      chapterId: chapter.id,
      code: "NON_SEQUENTIAL_CHAPTER_ID",
      message: `Chapter ${expectedChapterId} has id=${chapter.id} (expected ${expectedChapterId}).`,
      params: {
        chapterIndex: expectedChapterId,
        actualChapterId: chapter.id,
        expectedChapterId,
        chapterTitle: chapter.title || "",
      },
    });
    failing = true;
  }

  if (!chapter.title || chapter.title.trim().length < 2) {
    issues.push({
      severity: "error",
      chapterId: expectedChapterId,
      code: "EMPTY_CHAPTER_TITLE",
      message: `Chapter ${expectedChapterId} has an empty title.`,
      params: {
        chapterId: expectedChapterId,
        actualTitle: chapter.title || "",
      },
    });
    failing = true;
  } else if (NUMERAL_PATTERN.test(chapter.title)) {
    issues.push({
      severity: "error",
      chapterId: expectedChapterId,
      code: "NUMERAL_CHAPTER_TITLE",
      message: `Chapter ${expectedChapterId} title "${chapter.title}" contains numerals or "Chapter" prefix.`,
      params: {
        chapterId: expectedChapterId,
        chapterTitle: chapter.title,
      },
    });
    failing = true;
  }

  const scenes = Array.isArray(chapter.scenes) ? chapter.scenes : [];
  if (scenes.length === 0) {
    issues.push({
      severity: "error",
      chapterId: expectedChapterId,
      code: "EMPTY_CHAPTER_SCENES",
      message: `Chapter ${expectedChapterId} ("${chapter.title}") has no scenes.`,
      params: {
        chapterId: expectedChapterId,
        chapterTitle: chapter.title || "",
        sceneCount: 0,
      },
    });
    failing = true;
  }

  let chapterWordCount = 0;
  let missingModernCount = 0;
  let totalDialogueLines = 0;

  for (const scene of scenes) {
    sceneIds.push(scene.id);
    if (localSeenSceneIds.has(scene.id)) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "DUPLICATE_SCENE_ID",
        message: `Duplicate scene id "${scene.id}".`,
        params: {
          chapterId: expectedChapterId,
          sceneId: scene.id,
          sceneTitle: String(scene.title || ""),
        },
      });
      failing = true;
    }
    localSeenSceneIds.add(scene.id);

    const sceneTitle = String(scene.title || "").trim();
    if (!sceneTitle) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "EMPTY_SCENE_TITLE",
        message: `Scene ${scene.id} is missing a title.`,
        params: {
          chapterId: expectedChapterId,
          sceneId: scene.id,
        },
      });
      failing = true;
    } else {
      if (NUMERAL_PATTERN.test(sceneTitle)) {
        issues.push({
          severity: "error",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          code: "NUMERAL_SCENE_TITLE",
          message: `Scene ${scene.id} title "${sceneTitle}" contains numerals.`,
          params: {
            chapterId: expectedChapterId,
            sceneId: scene.id,
            sceneTitle,
          },
        });
        failing = true;
      }
      if (
        FORBIDDEN_GENERIC_SCENE_TITLES.has(sceneTitle) ||
        GENERIC_SCENE_PREFIX_RE.test(sceneTitle)
      ) {
        issues.push({
          severity: "error",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          code: "GENERIC_SCENE_TITLE",
          message: `Scene ${scene.id} uses forbidden generic title "${sceneTitle}".`,
          params: {
            chapterId: expectedChapterId,
            sceneId: scene.id,
            sceneTitle,
          },
        });
        failing = true;
      }
    }

    const dialogue = Array.isArray(scene.dialogue) ? scene.dialogue : [];
    if (dialogue.length === 0) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "EMPTY_SCENE_DIALOGUE",
        message: `Scene ${scene.id} has 0 dialogue entries.`,
        params: {
          chapterId: expectedChapterId,
          sceneId: scene.id,
          dialogueCount: 0,
        },
      });
      failing = true;
    } else if (dialogue.length > VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "SCENE_EXCEEDS_MAX_DIALOGS",
        message: `Scene ${scene.id} has ${dialogue.length} dialogs (max ${VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE}).`,
        params: {
          chapterId: expectedChapterId,
          sceneId: scene.id,
          dialogueCount: dialogue.length,
          maxDialogs: VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
        },
      });
      failing = true;
    }

    for (let lineIdx = 0; lineIdx < dialogue.length; lineIdx++) {
      const line = dialogue[lineIdx];
      totalDialogueLines += 1;
      const text = String(line.text || "").trim();
      chapterWordCount += countWordsSimple(text);
      if (!text) {
        issues.push({
          severity: "error",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          code: "EMPTY_DIALOGUE_TEXT",
          message: `Scene ${scene.id} contains an empty dialogue line.`,
          params: {
            chapterId: expectedChapterId,
            sceneId: scene.id,
            lineIndex: lineIdx,
            characterId: line.characterId || "narrator",
          },
        });
        failing = true;
      }
      const cid = line.characterId || "narrator";
      speakerCounts[cid] = (speakerCounts[cid] || 0) + 1;
      if (!validCharIds.has(cid)) {
        issues.push({
          severity: "error",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          code: "UNKNOWN_CHARACTER_ID",
          message: `Scene ${scene.id} references unknown characterId "${cid}".`,
          params: {
            chapterId: expectedChapterId,
            sceneId: scene.id,
            lineIndex: lineIdx,
            characterId: cid,
            validCharacterCount: validCharIds.size,
          },
        });
        failing = true;
      }
      if (input.bookMode === "early_modern_verse") {
        if (!line.modernText || !line.modernText.trim()) {
          missingModernCount += 1;
        }
      }
    }
  }

  if (input.bookMode === "early_modern_verse" && missingModernCount > 0) {
    issues.push({
      severity: "error",
      chapterId: expectedChapterId,
      code: "MISSING_MODERN_TEXT",
      message: `Chapter ${expectedChapterId} is missing modernText on ${missingModernCount}/${totalDialogueLines} lines.`,
      params: {
        chapterId: expectedChapterId,
        missingModernCount,
        totalDialogueLines,
      },
    });
    failing = true;
  }

  // Verbatim prose word-retention check for non-adaptation modes
  if (
    input.bookMode !== "editorial_adaptation" &&
    typeof input.rawChapterWordCount === "number" &&
    input.rawChapterWordCount >= 120
  ) {
    const ratio = chapterWordCount / input.rawChapterWordCount;
    const retentionPercent = Math.round(ratio * 100);
    if (ratio < 0.72) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        code: "LOW_PROSE_RETENTION",
        message: `Chapter ${expectedChapterId} retained only ${retentionPercent}% of source words (${chapterWordCount}/${input.rawChapterWordCount}).`,
        params: {
          chapterId: expectedChapterId,
          chapterWordCount,
          rawWordCount: input.rawChapterWordCount,
          retentionPercent,
          minRetentionPercent: 72,
        },
      });
      failing = true;
    } else if (ratio < 0.85) {
      issues.push({
        severity: "warning",
        chapterId: expectedChapterId,
        code: "MODERATE_PROSE_RETENTION",
        message: `Chapter ${expectedChapterId} retained ${retentionPercent}% of source words (${chapterWordCount}/${input.rawChapterWordCount}).`,
        params: {
          chapterId: expectedChapterId,
          chapterWordCount,
          rawWordCount: input.rawChapterWordCount,
          retentionPercent,
          recommendedRetentionPercent: 85,
        },
      });
    }
  }

  // Expanded Editorial Adaptation depth check
  if (input.bookMode === "editorial_adaptation") {
    const lengthPlan = computeAdaptationLengthPlan(
      input.originalPageLength ?? null,
      Math.max(1, input.totalChapters),
    );
    const minScenes = Math.max(2, lengthPlan.minScenesPerChapter - 1);
    const minLines = Math.max(16, minScenes * Math.max(6, lengthPlan.minDialogsPerScene - 2));
    const minRecommendedWords = Math.max(650, Math.round(lengthPlan.targetWordsPerChapter * 0.52));
    if (scenes.length < minScenes || totalDialogueLines < minLines) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        code: "ADAPTATION_UNDER_EXPANDED",
        message: `Chapter ${expectedChapterId} has only ${scenes.length} scenes / ${totalDialogueLines} lines (adaptation target: ${lengthPlan.minScenesPerChapter}–${lengthPlan.maxScenesPerChapter} scenes, >=${minLines} lines${lengthPlan.originalPageLength ? ` for 50% of ${lengthPlan.originalPageLength}-page original` : ""}).`,
        params: {
          chapterId: expectedChapterId,
          sceneCount: scenes.length,
          minScenes,
          totalDialogueLines,
          minLines,
          chapterWordCount,
          targetWordsPerChapter: lengthPlan.targetWordsPerChapter,
        },
      });
      failing = true;
    } else if (chapterWordCount < minRecommendedWords) {
      issues.push({
        severity: "warning",
        chapterId: expectedChapterId,
        code: "ADAPTATION_THIN_PROSE",
        message: `Chapter ${expectedChapterId} has ${chapterWordCount} words (target ~${lengthPlan.targetWordsPerChapter.toLocaleString()} words/chapter${lengthPlan.originalPageLength ? ` toward ~${lengthPlan.targetPages} adapted pages, 50% of ${lengthPlan.originalPageLength} pp. original` : ""}).`,
        params: {
          chapterId: expectedChapterId,
          chapterWordCount,
          minRecommendedWords,
          targetWordsPerChapter: lengthPlan.targetWordsPerChapter,
        },
      });
    }

    if (expectedChapterId === 1) {
      const firstLine = chapter.scenes?.[0]?.dialogue?.[0]?.text || "";
      if (!/Editorial Note:/i.test(firstLine)) {
        issues.push({
          severity: "error",
          chapterId: 1,
          code: "MISSING_EDITORIAL_NOTE",
          message:
            'Chapter 1, Scene 1, Line 1 must begin with an explicit "Editorial Note:" disclosure.',
          params: {
            edition: "unabridged",
            chapterId: 1,
            firstLinePreview: firstLine.slice(0, 80),
          },
        });
        failing = true;
      }
    }
  }

  return {
    chapterId: expectedChapterId,
    contentHash,
    contextHash,
    validatedAt: new Date().toISOString(),
    issues,
    failing,
    sceneIds,
    speakerCounts,
    lineCount: totalDialogueLines,
    wordCount: chapterWordCount,
  };
}

// ============================================================================
// Module 4: Single Abridged Chapter Validator (independently cacheable)
// ============================================================================

export function validateAbridgedChapterModule(input: {
  chapter: Chapter;
  expectedChapterId: number;
  bookMode: ImportBookMode;
  validCharIds: Set<string>;
  validCharIdsHash: string;
}): CachedAbridgedChapterValidationResult {
  const { chapter, expectedChapterId, validCharIds } = input;
  const issues: ValidationIssue[] = [];
  const localSeenSceneIds = new Set<string>();
  const sceneIds: string[] = [];
  let lineCount = 0;

  const contextHash = computeAbridgedChapterContextHash({
    expectedChapterId,
    bookMode: input.bookMode,
    validCharIdsHash: input.validCharIdsHash,
  });
  const contentHash = hashValidationPayload({ contextHash, chapter });

  if (chapter.id !== expectedChapterId) {
    issues.push({
      severity: "error",
      chapterId: expectedChapterId,
      code: "ABRIDGED_NON_SEQUENTIAL_CHAPTER_ID",
      message: `Abridged Chapter ${expectedChapterId} has id=${chapter.id} (expected ${expectedChapterId}).`,
      params: {
        edition: "abridged",
        chapterIndex: expectedChapterId,
        actualChapterId: chapter.id,
        expectedChapterId,
      },
    });
  }

  if (NUMERAL_PATTERN.test(String(chapter.title || ""))) {
    issues.push({
      severity: "error",
      chapterId: expectedChapterId,
      code: "ABRIDGED_NUMERAL_CHAPTER_TITLE",
      message: `Abridged Chapter ${expectedChapterId} title "${chapter.title}" contains numerals.`,
      params: {
        edition: "abridged",
        chapterId: expectedChapterId,
        chapterTitle: String(chapter.title || ""),
      },
    });
  }

  for (const scene of chapter.scenes || []) {
    sceneIds.push(scene.id);
    if (localSeenSceneIds.has(scene.id)) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "ABRIDGED_DUPLICATE_SCENE_ID",
        message: `Abridged duplicate scene id "${scene.id}".`,
        params: {
          edition: "abridged",
          chapterId: expectedChapterId,
          sceneId: scene.id,
        },
      });
    }
    localSeenSceneIds.add(scene.id);

    const st = String(scene.title || "").trim();
    if (NUMERAL_PATTERN.test(st)) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "ABRIDGED_NUMERAL_SCENE_TITLE",
        message: `Abridged scene ${scene.id} title "${st}" contains numerals.`,
        params: {
          edition: "abridged",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          sceneTitle: st,
        },
      });
    }
    if (FORBIDDEN_GENERIC_SCENE_TITLES.has(st) || GENERIC_SCENE_PREFIX_RE.test(st)) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "ABRIDGED_GENERIC_SCENE_TITLE",
        message: `Abridged scene ${scene.id} uses generic title "${st}".`,
        params: {
          edition: "abridged",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          sceneTitle: st,
        },
      });
    }

    const dlg = Array.isArray(scene.dialogue) ? scene.dialogue : [];
    lineCount += dlg.length;
    if (dlg.length === 0 || dlg.length > VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE) {
      issues.push({
        severity: "error",
        chapterId: expectedChapterId,
        sceneId: scene.id,
        code: "ABRIDGED_SCENE_DIALOG_BOUNDS",
        message: `Abridged scene ${scene.id} has ${dlg.length} dialogs (must be 1..${VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE}).`,
        params: {
          edition: "abridged",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          dialogueCount: dlg.length,
          minDialogs: 1,
          maxDialogs: VALIDATOR_MAX_DIALOGS_PER_ABRIDGED_SCENE,
        },
      });
    }

    for (let lineIdx = 0; lineIdx < dlg.length; lineIdx++) {
      const line = dlg[lineIdx];
      const cid = line.characterId || "narrator";
      if (!validCharIds.has(cid)) {
        issues.push({
          severity: "error",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          code: "ABRIDGED_UNKNOWN_CHARACTER_ID",
          message: `Abridged scene ${scene.id} references unknown characterId "${cid}".`,
          params: {
            edition: "abridged",
            chapterId: expectedChapterId,
            sceneId: scene.id,
            lineIndex: lineIdx,
            characterId: cid,
          },
        });
      }
      if (input.bookMode === "early_modern_verse" && (!line.modernText || !line.modernText.trim())) {
        issues.push({
          severity: "error",
          chapterId: expectedChapterId,
          sceneId: scene.id,
          code: "ABRIDGED_MISSING_MODERN_TEXT",
          message: `Abridged scene ${scene.id} is missing modernText on a verse line.`,
          params: {
            edition: "abridged",
            chapterId: expectedChapterId,
            sceneId: scene.id,
            lineIndex: lineIdx,
            characterId: cid,
          },
        });
      }
    }
  }

  if (input.bookMode === "editorial_adaptation" && expectedChapterId === 1) {
    const abridgedFirstLine = chapter.scenes?.[0]?.dialogue?.[0]?.text || "";
    if (!/Editorial Note:/i.test(abridgedFirstLine)) {
      issues.push({
        severity: "error",
        chapterId: 1,
        code: "MISSING_ABRIDGED_EDITORIAL_NOTE",
        message:
          'Abridged Chapter 1, Scene 1, Line 1 must begin with an explicit "Editorial Note:" disclosure.',
        params: {
          edition: "abridged",
          chapterId: 1,
          firstLinePreview: abridgedFirstLine.slice(0, 80),
        },
      });
    }
  }

  return {
    chapterId: expectedChapterId,
    contentHash,
    contextHash,
    validatedAt: new Date().toISOString(),
    issues,
    sceneIds,
    lineCount,
  };
}

// ============================================================================
// Module 5: Cross-Chapter Aggregate Invariants (runs on cached summaries only)
// ============================================================================

export function validateCrossChapterInvariantsModule(input: {
  bookMode: ImportBookMode;
  characters: Record<string, Character>;
  chapterResults: CachedChapterValidationResult[];
  abridgedResults: CachedAbridgedChapterValidationResult[];
}): {
  issues: ValidationIssue[];
  failingChapterIds: number[];
} {
  const issues: ValidationIssue[] = [];
  const failingChapters = new Set<number>();

  if (input.chapterResults.length === 0) {
    issues.push({
      severity: "error",
      code: "NO_CHAPTERS",
      message: "Book has zero chapters.",
      params: {
        chapterCount: 0,
        bookMode: input.bookMode,
      },
    });
  }

  // Cross-chapter duplicate scene IDs + aggregated speaker counts
  const seenSceneIds = new Set<string>();
  const speakerCounts = new Map<string, number>();
  let unabLineCount = 0;

  for (const chRes of input.chapterResults) {
    unabLineCount += chRes.lineCount;
    // Track per-chapter unique IDs so intra-chapter duplicates aren't double-reported
    const uniqueInThisChapter = new Set<string>();
    for (const sid of chRes.sceneIds) {
      if (uniqueInThisChapter.has(sid)) continue;
      uniqueInThisChapter.add(sid);
      if (seenSceneIds.has(sid)) {
        issues.push({
          severity: "error",
          chapterId: chRes.chapterId,
          sceneId: sid,
          code: "DUPLICATE_SCENE_ID",
          message: `Duplicate scene id "${sid}".`,
          params: {
            chapterId: chRes.chapterId,
            sceneId: sid,
          },
        });
        failingChapters.add(chRes.chapterId);
      }
      seenSceneIds.add(sid);
    }

    for (const [cid, count] of Object.entries(chRes.speakerCounts || {})) {
      speakerCounts.set(cid, (speakerCounts.get(cid) || 0) + count);
    }
  }

  // Per-character speaker count audit (flags silent cast members)
  const silentCast = Object.keys(input.characters || {}).filter(
    (cid) => cid !== "narrator" && (speakerCounts.get(cid) || 0) === 0,
  );
  if (silentCast.length > 0) {
    issues.push({
      severity: "warning",
      code: "SILENT_CAST_MEMBERS",
      message: `${silentCast.length} cast character(s) have 0 attributed dialogue lines: ${silentCast.slice(0, 6).join(", ")}.`,
      params: {
        silentCount: silentCast.length,
        silentCharacterIds: silentCast.slice(0, 12),
      },
    });
  }

  // Cross-chapter abridged scene duplicates + editorial adaptation condensation check
  if (input.abridgedResults.length > 0) {
    const seenAbridgedSceneIds = new Set<string>();
    let abrLineCount = 0;
    for (const abRes of input.abridgedResults) {
      abrLineCount += abRes.lineCount;
      const uniqueInThisChapter = new Set<string>();
      for (const sid of abRes.sceneIds) {
        if (uniqueInThisChapter.has(sid)) continue;
        uniqueInThisChapter.add(sid);
        if (seenAbridgedSceneIds.has(sid)) {
          issues.push({
            severity: "error",
            chapterId: abRes.chapterId,
            sceneId: sid,
            code: "ABRIDGED_DUPLICATE_SCENE_ID",
            message: `Abridged duplicate scene id "${sid}".`,
            params: {
              edition: "abridged",
              chapterId: abRes.chapterId,
              sceneId: sid,
            },
          });
        }
        seenAbridgedSceneIds.add(sid);
      }
    }

    if (input.bookMode === "editorial_adaptation" && input.chapterResults.length > 0) {
      if (input.chapterResults.length > 1 && unabLineCount > 0 && abrLineCount >= unabLineCount) {
        issues.push({
          severity: "error",
          chapterId: 1,
          code: "ABRIDGED_NOT_CONDENSED",
          message: `Abridged edition (${abrLineCount} lines) is not condensed relative to Unabridged (${unabLineCount} lines).`,
          params: {
            edition: "abridged",
            abridgedLines: abrLineCount,
            unabridgedLines: unabLineCount,
            ratioPercent: Math.round((abrLineCount / unabLineCount) * 100),
          },
        });
      } else if (unabLineCount > 0 && abrLineCount >= Math.round(unabLineCount * 0.85)) {
        issues.push({
          severity: "warning",
          chapterId: 1,
          code: "ABRIDGED_NOT_CONDENSED",
          message: `Abridged edition (${abrLineCount} lines) is too close in length to Unabridged (${unabLineCount} lines).`,
          params: {
            edition: "abridged",
            abridgedLines: abrLineCount,
            unabridgedLines: unabLineCount,
            ratioPercent: Math.round((abrLineCount / unabLineCount) * 100),
          },
        });
      }
    }
  }

  return {
    issues,
    failingChapterIds: Array.from(failingChapters),
  };
}

// ============================================================================
// Incremental Modular Orchestrator (`validateBookDraftModular`)
// ============================================================================

export interface ValidateBookDraftModularInput {
  bookMode: ImportBookMode;
  characters: Record<string, Character>;
  /** Full chapters array (optional if `chaptersById` + `totalChapters` is used for sparse incremental revalidation). */
  chapters?: Chapter[];
  /** Sparse map of loaded chapters (1-indexed chapterId -> Chapter). Unloaded chapters reuse `previousCache` if context matches. */
  chaptersById?: Record<number, Chapter>;
  totalChapters?: number;
  abridgedChapters?: Chapter[];
  abridgedChaptersById?: Record<number, Chapter>;
  totalAbridgedChapters?: number;
  rawChapters?: Array<{ index: number; wordCount: number }>;
  shortOverview?: string;
  genre?: string[];
  greatestBooksScore?: number | null;
  originalPageLength?: number | null;
  requireAssignedVoices?: boolean;
  previousRepairedChapterIds?: number[];
  repairRoundsUsed?: number;
  /** Previous cached per-module & per-chapter results for incremental revalidation. */
  previousCache?: ImportValidationCache | null;
  /** Explicitly force revalidation of these unabridged chapter IDs even if cached. */
  dirtyChapterIds?: number[];
  /** Explicitly force revalidation of these abridged chapter IDs even if cached. */
  dirtyAbridgedChapterIds?: number[];
  /** Optional allowlist of modules to revalidate (reuses cached results for omitted modules when available). */
  onlyModules?: ImportValidationModuleName[];
}

export interface ValidateBookDraftModularOutput {
  report: ImportValidationReport;
  cache: ImportValidationCache;
}

/**
 * Computes which unabridged / abridged chapter IDs actually need to be read from storage
 * and revalidated given a `previousCache` and optional dirty chapter IDs.
 * Allows callers (such as `bookImportPipeline.ts`) to skip S3 reads for unchanged chapters.
 */
export function resolveChaptersNeedingRevalidation(input: {
  totalChapters: number;
  includeAbridged: boolean;
  bookMode: ImportBookMode;
  characters: Record<string, Character>;
  rawChapters?: Array<{ index: number; wordCount: number }>;
  originalPageLength?: number | null;
  previousCache?: ImportValidationCache | null;
  dirtyChapterIds?: number[];
  dirtyAbridgedChapterIds?: number[];
}): {
  unabridgedChapterIdsToLoad: number[];
  abridgedChapterIdsToLoad: number[];
  reusableUnabridgedChapterIds: number[];
  reusableAbridgedChapterIds: number[];
} {
  const validCharIdsHash = computeValidCharacterIdsHash(input.characters || {});
  const dirtyUnab = new Set(input.dirtyChapterIds || []);
  const dirtyAbr = new Set(input.dirtyAbridgedChapterIds || []);
  const prev = input.previousCache;

  const unabridgedChapterIdsToLoad: number[] = [];
  const reusableUnabridgedChapterIds: number[] = [];
  for (let chapterId = 1; chapterId <= input.totalChapters; chapterId++) {
    const rawWordCount = input.rawChapters?.[chapterId - 1]?.wordCount ?? null;
    const expectedContextHash = computeUnabridgedChapterContextHash({
      expectedChapterId: chapterId,
      bookMode: input.bookMode,
      validCharIdsHash,
      totalChapters: input.totalChapters,
      originalPageLength: input.originalPageLength,
      rawChapterWordCount: rawWordCount,
    });
    const cached = prev?.chaptersById?.[chapterId];
    if (!dirtyUnab.has(chapterId) && cached && cached.contextHash === expectedContextHash) {
      reusableUnabridgedChapterIds.push(chapterId);
    } else {
      unabridgedChapterIdsToLoad.push(chapterId);
    }
  }

  const abridgedChapterIdsToLoad: number[] = [];
  const reusableAbridgedChapterIds: number[] = [];
  if (input.includeAbridged) {
    for (let chapterId = 1; chapterId <= input.totalChapters; chapterId++) {
      const expectedContextHash = computeAbridgedChapterContextHash({
        expectedChapterId: chapterId,
        bookMode: input.bookMode,
        validCharIdsHash,
      });
      const cached = prev?.abridgedById?.[chapterId];
      if (!dirtyAbr.has(chapterId) && cached && cached.contextHash === expectedContextHash) {
        reusableAbridgedChapterIds.push(chapterId);
      } else {
        abridgedChapterIdsToLoad.push(chapterId);
      }
    }
  }

  return {
    unabridgedChapterIdsToLoad,
    abridgedChapterIdsToLoad,
    reusableUnabridgedChapterIds,
    reusableAbridgedChapterIds,
  };
}

export function validateBookDraftModular(
  input: ValidateBookDraftModularInput,
): ValidateBookDraftModularOutput {
  const prev = input.previousCache || null;
  const onlySet =
    Array.isArray(input.onlyModules) && input.onlyModules.length > 0
      ? new Set(input.onlyModules)
      : null;
  const dirtyUnab = new Set(input.dirtyChapterIds || []);
  const dirtyAbr = new Set(input.dirtyAbridgedChapterIds || []);

  const modulesRun: ImportValidationModuleName[] = [];
  const modulesReused: ImportValidationModuleName[] = [];
  const chaptersValidated: number[] = [];
  const chaptersReused: number[] = [];
  const abridgedChaptersValidated: number[] = [];
  const abridgedChaptersReused: number[] = [];

  const validCharIds = new Set(Object.keys(input.characters || {}));
  const validCharIdsHash = computeValidCharacterIdsHash(input.characters || {});

  // 1. Characters module
  const sortedCharEntries = Object.entries(input.characters || {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const expectedCharactersHash = hashValidationPayload({
    requireAssignedVoices: Boolean(input.requireAssignedVoices),
    characters: sortedCharEntries.map(([key, ch]) => ({
      key,
      name: ch?.name || "",
      gender: ch?.gender ?? null,
      description: ch?.description || "",
      voiceId: ch?.voiceId ?? null,
      voiceName: ch?.voiceName ?? null,
    })),
  });
  let charactersResult: CachedModuleValidationResult;
  if (
    prev?.characters &&
    ((onlySet && !onlySet.has("characters")) ||
      prev.characters.contentHash === expectedCharactersHash)
  ) {
    charactersResult = prev.characters;
    modulesReused.push("characters");
  } else {
    charactersResult = validateCharactersModule({
      characters: input.characters || {},
      requireAssignedVoices: input.requireAssignedVoices,
    });
    modulesRun.push("characters");
  }

  // 2. Metadata module
  const expectedMetadataHash = hashValidationPayload({
    shortOverview: input.shortOverview ?? null,
    genre: Array.isArray(input.genre) ? input.genre : null,
  });
  let metadataResult: CachedModuleValidationResult;
  if (
    prev?.metadata &&
    ((onlySet && !onlySet.has("metadata")) ||
      prev.metadata.contentHash === expectedMetadataHash)
  ) {
    metadataResult = prev.metadata;
    modulesReused.push("metadata");
  } else {
    metadataResult = validateMetadataModule({
      shortOverview: input.shortOverview,
      genre: input.genre,
    });
    modulesRun.push("metadata");
  }

  // 3. Unabridged chapters (per-chapter modular cache)
  const totalChapters =
    typeof input.totalChapters === "number"
      ? input.totalChapters
      : Array.isArray(input.chapters)
        ? input.chapters.length
        : Object.keys(input.chaptersById || {}).length;

  const nextChaptersById: Record<number, CachedChapterValidationResult> = {};
  const orderedChapterResults: CachedChapterValidationResult[] = [];

  for (let idx = 0; idx < totalChapters; idx++) {
    const expectedChapterId = idx + 1;
    const chapter =
      input.chaptersById?.[expectedChapterId] ??
      (Array.isArray(input.chapters) ? input.chapters[idx] : undefined);
    const rawWordCount = input.rawChapters?.[idx]?.wordCount ?? null;
    const expectedContextHash = computeUnabridgedChapterContextHash({
      expectedChapterId,
      bookMode: input.bookMode,
      validCharIdsHash,
      totalChapters,
      originalPageLength: input.originalPageLength,
      rawChapterWordCount: rawWordCount,
    });
    const cached = prev?.chaptersById?.[expectedChapterId];

    // If chapter was omitted (sparse incremental call) and cache context matches -> reuse without S3 load
    if (!chapter) {
      if (cached && cached.contextHash === expectedContextHash) {
        nextChaptersById[expectedChapterId] = cached;
        orderedChapterResults.push(cached);
        chaptersReused.push(expectedChapterId);
      }
      continue;
    }

    const expectedContentHash = hashValidationPayload({
      contextHash: expectedContextHash,
      chapter,
    });
    const canReuse =
      cached &&
      !dirtyUnab.has(expectedChapterId) &&
      ((onlySet && !onlySet.has("chapters")) ||
        cached.contentHash === expectedContentHash);

    if (canReuse) {
      nextChaptersById[expectedChapterId] = cached;
      orderedChapterResults.push(cached);
      chaptersReused.push(expectedChapterId);
    } else {
      const fresh = validateUnabridgedChapterModule({
        chapter,
        expectedChapterId,
        bookMode: input.bookMode,
        validCharIds,
        validCharIdsHash,
        totalChapters,
        rawChapterWordCount: rawWordCount,
        originalPageLength: input.originalPageLength,
      });
      nextChaptersById[expectedChapterId] = fresh;
      orderedChapterResults.push(fresh);
      chaptersValidated.push(expectedChapterId);
    }
  }

  if (chaptersValidated.length > 0) {
    modulesRun.push("chapters");
  } else if (chaptersReused.length > 0) {
    modulesReused.push("chapters");
  }

  // 4. Abridged chapters (per-chapter modular cache)
  const totalAbridgedChapters =
    typeof input.totalAbridgedChapters === "number"
      ? input.totalAbridgedChapters
      : Array.isArray(input.abridgedChapters)
        ? input.abridgedChapters.length
        : Object.keys(input.abridgedChaptersById || {}).length;

  const nextAbridgedById: Record<number, CachedAbridgedChapterValidationResult> = {};
  const orderedAbridgedResults: CachedAbridgedChapterValidationResult[] = [];

  for (let idx = 0; idx < totalAbridgedChapters; idx++) {
    const expectedChapterId = idx + 1;
    const abChapter =
      input.abridgedChaptersById?.[expectedChapterId] ??
      (Array.isArray(input.abridgedChapters) ? input.abridgedChapters[idx] : undefined);
    const expectedContextHash = computeAbridgedChapterContextHash({
      expectedChapterId,
      bookMode: input.bookMode,
      validCharIdsHash,
    });
    const cached = prev?.abridgedById?.[expectedChapterId];

    if (!abChapter) {
      if (cached && cached.contextHash === expectedContextHash) {
        nextAbridgedById[expectedChapterId] = cached;
        orderedAbridgedResults.push(cached);
        abridgedChaptersReused.push(expectedChapterId);
      }
      continue;
    }

    const expectedContentHash = hashValidationPayload({
      contextHash: expectedContextHash,
      chapter: abChapter,
    });
    const canReuse =
      cached &&
      !dirtyAbr.has(expectedChapterId) &&
      ((onlySet && !onlySet.has("abridged")) ||
        cached.contentHash === expectedContentHash);

    if (canReuse) {
      nextAbridgedById[expectedChapterId] = cached;
      orderedAbridgedResults.push(cached);
      abridgedChaptersReused.push(expectedChapterId);
    } else {
      const fresh = validateAbridgedChapterModule({
        chapter: abChapter,
        expectedChapterId,
        bookMode: input.bookMode,
        validCharIds,
        validCharIdsHash,
      });
      nextAbridgedById[expectedChapterId] = fresh;
      orderedAbridgedResults.push(fresh);
      abridgedChaptersValidated.push(expectedChapterId);
    }
  }

  if (abridgedChaptersValidated.length > 0) {
    modulesRun.push("abridged");
  } else if (abridgedChaptersReused.length > 0) {
    modulesReused.push("abridged");
  }

  // 5. Cross-chapter invariants (fast aggregate pass from cached chapter summaries)
  const crossChapterResult = validateCrossChapterInvariantsModule({
    bookMode: input.bookMode,
    characters: input.characters || {},
    chapterResults: orderedChapterResults,
    abridgedResults: orderedAbridgedResults,
  });
  modulesRun.push("cross_chapter");

  // Assemble deterministic issue list & failing chapter IDs
  const allIssues: ValidationIssue[] = [
    ...charactersResult.issues,
    ...metadataResult.issues,
    ...orderedChapterResults.flatMap((r) => r.issues),
    ...orderedAbridgedResults.flatMap((r) => r.issues),
    ...crossChapterResult.issues,
  ];

  const failingChapters = new Set<number>();
  for (const chRes of orderedChapterResults) {
    if (chRes.failing) failingChapters.add(chRes.chapterId);
  }
  for (const cid of crossChapterResult.failingChapterIds) {
    failingChapters.add(cid);
  }

  const totalErrors = allIssues.filter((i) => i.severity === "error").length;
  const totalWarnings = allIssues.filter((i) => i.severity === "warning").length;
  const checkedAt = new Date().toISOString();

  const cache: ImportValidationCache = {
    version: 1,
    updatedAt: checkedAt,
    characters: charactersResult,
    metadata: metadataResult,
    chaptersById: nextChaptersById,
    abridgedById: nextAbridgedById,
  };

  const report: ImportValidationReport = {
    passed: totalErrors === 0,
    checkedAt,
    totalErrors,
    totalWarnings,
    failingChapterIds: Array.from(failingChapters).sort((a, b) => a - b),
    repairedChapterIds: Array.from(new Set(input.previousRepairedChapterIds || [])).sort(
      (a, b) => a - b,
    ),
    repairRoundsUsed: input.repairRoundsUsed || 0,
    issues: allIssues.slice(0, 250),
    moduleStats: {
      modulesRun,
      modulesReused,
      chaptersValidated,
      chaptersReused,
      abridgedChaptersValidated,
      abridgedChaptersReused,
    },
  };

  return { report, cache };
}

/**
 * Backward-compatible wrapper preserving the existing `validateBookDraft()` signature
 * while executing through the modular validation engine (with optional `previousCache`).
 */
export function validateBookDraft(input: {
  bookMode: ImportBookMode;
  characters: Record<string, Character>;
  chapters: Chapter[];
  abridgedChapters?: Chapter[];
  rawChapters?: Array<{ index: number; wordCount: number }>;
  shortOverview?: string;
  genre?: string[];
  greatestBooksScore?: number | null;
  originalPageLength?: number | null;
  requireAssignedVoices?: boolean;
  previousRepairedChapterIds?: number[];
  repairRoundsUsed?: number;
  previousCache?: ImportValidationCache | null;
  dirtyChapterIds?: number[];
  dirtyAbridgedChapterIds?: number[];
  onlyModules?: ImportValidationModuleName[];
}): ImportValidationReport {
  return validateBookDraftModular(input).report;
}
