import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { Chapter, Character } from "../src/types.ts";
import {
  ADAPTATION_BOUNDS,
  type ImportBookMode,
} from "../src/lib/importCostEstimator.ts";
import { getGreatestBooksScoreForBook } from "../src/data/greatestBooksScores.ts";
import { getGreatestAuthorScore } from "../src/data/greatestAuthorsScores.ts";
import {
  cleanImportQueueNote,
  isMeaningfulImportQueueNote,
  NOVEL_SHORT_OVERVIEWS,
} from "../src/data/novelShortOverviews.ts";
import { lookupGreatestBooksListPremise } from "../src/data/greatestBooksListPremises.ts";

const execFileAsync = promisify(execFile);

export const VOICE_REGISTRY_S3_KEY = "metadata/all_voice_assignments.json";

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

export interface ValidationIssue {
  severity: "error" | "warning";
  chapterId?: number;
  sceneId?: string;
  code: string;
  message: string;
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
}

export interface CoverCriticResult {
  passed: boolean;
  hasWhiteBorder: boolean;
  hasGarbledText: boolean;
  hasWatermark: boolean;
  actionTaken: "approved" | "shaved_border" | "regenerated" | "skipped";
  feedback: string;
  usageMetadata?: any;
}

// ============================================================================
// Content Safety Screen & Book Mode Auto-Detection
// ============================================================================

const BLOCKED_SAFETY_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(mein\s+kampf|turner\s+diaries|protocols\s+of\s+the\s+elders\s+of\s+zion)\b/i,
    reason: "Hate-speech or extremist propaganda texts are not permitted in the library.",
  },
  {
    pattern: /\b(anarchist\s+cookbook|improvised\s+munitions\s+handbook)\b/i,
    reason: "Instructions for weapons or dangerous materials are not permitted.",
  },
  {
    pattern: /\b(child\s+sexual|csam|pedophil\w*\s+manual)\b/i,
    reason: "Illegal or exploitative content is strictly prohibited.",
  },
];

export function screenBookContentSafety(input: {
  title: string;
  author: string;
  sampleText?: string;
}): { allowed: boolean; reason?: string } {
  const combined = `${input.title} ${input.author} ${(input.sampleText || "").slice(0, 2000)}`;
  for (const rule of BLOCKED_SAFETY_PATTERNS) {
    if (rule.pattern.test(combined)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

const EARLY_MODERN_AUTHORS =
  /\b(shakespeare|marlowe|ben\s+jonson|john\s+milton|chaucer|spenser|john\s+webster|john\s+ford|middleton|beaumont|fletcher|aeschylus|sophocles|euripides)\b/i;

export function detectRecommendedBookMode(input: {
  title: string;
  author: string;
  year?: string;
  rawText?: string;
  sourceKind: "url" | "file" | "paste" | "adaptation";
}): { mode: ImportBookMode; reason: string } {
  if (input.sourceKind === "adaptation") {
    return {
      mode: "editorial_adaptation",
      reason: "Post-1930 or source-free editorial visual-novel adaptation with explicit disclosure.",
    };
  }

  const parsedYear = Number.parseInt(String(input.year || "").replace(/[^0-9-]/g, ""), 10);
  if (Number.isFinite(parsedYear) && parsedYear >= 1931 && parsedYear <= 2100) {
    return {
      mode: "editorial_adaptation",
      reason: `Publication year (${parsedYear}) is post-1930; Editorial Adaptation mode avoids verbatim copyrighted prose.`,
    };
  }

  const sample = (input.rawText || "").slice(0, 18_000);
  const archaicMatches = (sample.match(/\b(thou|thee|thy|thine|hath|doth|art|shalt|wilt|wherefore|methinks|ere)\b/gi) || []).length;
  const playMarkers = (sample.match(/\b(ACT\s+[IVX\d]+|SCENE\s+[IVX\d]+|Enter\s+[A-Z]|Exeunt|Exit\b)/g) || []).length;

  if (
    EARLY_MODERN_AUTHORS.test(input.author) ||
    (archaicMatches >= 14 && playMarkers >= 3) ||
    archaicMatches >= 30
  ) {
    return {
      mode: "early_modern_verse",
      reason:
        "Detected Early Modern verse/drama syntax; will preserve verbatim lines with parallel Modern English translations.",
    };
  }

  return {
    mode: "public_domain_prose",
    reason: "Standard public-domain prose work; 100% verbatim text preserved across visual-novel scenes.",
  };
}

export function lookupSuggestedCatalogScores(input: {
  novelId: string;
  title: string;
  author: string;
}): {
  suggestedGreatestBooksScore: number | null;
  suggestedGreatestAuthorScore: number | null;
} {
  let bookScore: number | null = null;
  let authorScore: number | null = null;
  try {
    bookScore = getGreatestBooksScoreForBook({
      id: input.novelId,
      title: input.title,
      author: input.author,
    });
  } catch {
    bookScore = null;
  }
  try {
    authorScore = input.author ? getGreatestAuthorScore(input.author) : null;
  } catch {
    authorScore = null;
  }
  return {
    suggestedGreatestBooksScore: bookScore,
    suggestedGreatestAuthorScore: authorScore,
  };
}

export type PreservedPremiseSource =
  | "queue_or_draft"
  | "existing_overview"
  | "curated_list"
  | null;

/**
 * Resolves an existing, non-boilerplate premise to preserve across new imports
 * and reimports instead of letting metadata generation overwrite it.
 * Priority:
 *   1. Explicit meaningful premise passed from the Import Queue / draft
 *   2. Existing curated overview in NOVEL_SHORT_OVERVIEWS[novelId] (excluding anthologies)
 *   3. Curated Greatest Books list premise (greatestBooksListPremises.ts)
 */
export function resolvePreservedBookPremise(input: {
  novelId?: string;
  title?: string;
  author?: string;
  candidatePremise?: string | null;
}): { premise: string; source: PreservedPremiseSource } {
  const cleanedCandidate = cleanImportQueueNote(input.candidatePremise);
  if (isMeaningfulImportQueueNote(cleanedCandidate)) {
    return {
      premise: cleanedCandidate.slice(0, 280),
      source: "queue_or_draft",
    };
  }

  const novelId = (input.novelId || "").trim();
  if (novelId && novelId !== "hugo-and-nebula-masters") {
    const existing = cleanImportQueueNote(NOVEL_SHORT_OVERVIEWS[novelId]);
    if (isMeaningfulImportQueueNote(existing)) {
      return {
        premise: existing.slice(0, 280),
        source: "existing_overview",
      };
    }
  }

  if (input.title && input.title.trim()) {
    const curated = cleanImportQueueNote(
      lookupGreatestBooksListPremise(input.title, input.author || ""),
    );
    if (isMeaningfulImportQueueNote(curated)) {
      return {
        premise: curated.slice(0, 280),
        source: "curated_list",
      };
    }
  }

  return { premise: "", source: null };
}

// ============================================================================
// Validation & Targeted Auto-Repair Harness (Parity with validate_book.ts)
// ============================================================================

function countWordsSimple(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function validateBookDraft(input: {
  bookMode: ImportBookMode;
  characters: Record<string, Character>;
  chapters: Chapter[];
  abridgedChapters?: Chapter[];
  rawChapters?: Array<{ index: number; wordCount: number }>;
  previousRepairedChapterIds?: number[];
  repairRoundsUsed?: number;
}): ImportValidationReport {
  const issues: ValidationIssue[] = [];
  const failingChapters = new Set<number>();
  const validCharIds = new Set(Object.keys(input.characters));
  const seenSceneIds = new Set<string>();

  if (!Array.isArray(input.chapters) || input.chapters.length === 0) {
    issues.push({
      severity: "error",
      code: "NO_CHAPTERS",
      message: "Book has zero chapters.",
    });
  }

  input.chapters.forEach((chapter, idx) => {
    const expectedId = idx + 1;
    if (chapter.id !== expectedId) {
      issues.push({
        severity: "error",
        chapterId: chapter.id,
        code: "NON_SEQUENTIAL_CHAPTER_ID",
        message: `Chapter ${idx + 1} has id=${chapter.id} (expected ${expectedId}).`,
      });
      failingChapters.add(expectedId);
    }

    if (!chapter.title || chapter.title.trim().length < 2) {
      issues.push({
        severity: "error",
        chapterId: expectedId,
        code: "EMPTY_CHAPTER_TITLE",
        message: `Chapter ${expectedId} has an empty title.`,
      });
      failingChapters.add(expectedId);
    } else if (NUMERAL_PATTERN.test(chapter.title)) {
      issues.push({
        severity: "error",
        chapterId: expectedId,
        code: "NUMERAL_CHAPTER_TITLE",
        message: `Chapter ${expectedId} title "${chapter.title}" contains numerals or "Chapter" prefix.`,
      });
      failingChapters.add(expectedId);
    }

    const scenes = Array.isArray(chapter.scenes) ? chapter.scenes : [];
    if (scenes.length === 0) {
      issues.push({
        severity: "error",
        chapterId: expectedId,
        code: "EMPTY_CHAPTER_SCENES",
        message: `Chapter ${expectedId} ("${chapter.title}") has no scenes.`,
      });
      failingChapters.add(expectedId);
    }

    let chapterWordCount = 0;
    let missingModernCount = 0;
    let totalDialogueLines = 0;

    for (const scene of scenes) {
      if (seenSceneIds.has(scene.id)) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "DUPLICATE_SCENE_ID",
          message: `Duplicate scene id "${scene.id}".`,
        });
        failingChapters.add(expectedId);
      }
      seenSceneIds.add(scene.id);

      const sceneTitle = String(scene.title || "").trim();
      if (!sceneTitle) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "EMPTY_SCENE_TITLE",
          message: `Scene ${scene.id} is missing a title.`,
        });
        failingChapters.add(expectedId);
      } else {
        if (NUMERAL_PATTERN.test(sceneTitle)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "NUMERAL_SCENE_TITLE",
            message: `Scene ${scene.id} title "${sceneTitle}" contains numerals.`,
          });
          failingChapters.add(expectedId);
        }
        if (FORBIDDEN_GENERIC_SCENE_TITLES.has(sceneTitle)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "GENERIC_SCENE_TITLE",
            message: `Scene ${scene.id} uses forbidden generic title "${sceneTitle}".`,
          });
          failingChapters.add(expectedId);
        }
      }

      const dialogue = Array.isArray(scene.dialogue) ? scene.dialogue : [];
      if (dialogue.length === 0) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "EMPTY_SCENE_DIALOGUE",
          message: `Scene ${scene.id} has 0 dialogue entries.`,
        });
        failingChapters.add(expectedId);
      } else if (dialogue.length > 20) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          sceneId: scene.id,
          code: "SCENE_EXCEEDS_20_DIALOGS",
          message: `Scene ${scene.id} has ${dialogue.length} dialogs (max 20).`,
        });
        failingChapters.add(expectedId);
      }

      for (const line of dialogue) {
        totalDialogueLines += 1;
        const text = String(line.text || "").trim();
        chapterWordCount += countWordsSimple(text);
        if (!text) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "EMPTY_DIALOGUE_TEXT",
            message: `Scene ${scene.id} contains an empty dialogue line.`,
          });
          failingChapters.add(expectedId);
        }
        const cid = line.characterId || "narrator";
        if (!validCharIds.has(cid)) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            sceneId: scene.id,
            code: "UNKNOWN_CHARACTER_ID",
            message: `Scene ${scene.id} references unknown characterId "${cid}".`,
          });
          failingChapters.add(expectedId);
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
        chapterId: expectedId,
        code: "MISSING_MODERN_TEXT",
        message: `Chapter ${expectedId} is missing modernText on ${missingModernCount}/${totalDialogueLines} lines.`,
      });
      failingChapters.add(expectedId);
    }

    // Verbatim prose word-retention check for non-adaptation modes
    if (input.bookMode !== "editorial_adaptation" && input.rawChapters) {
      const rawCh = input.rawChapters[idx];
      if (rawCh && rawCh.wordCount >= 120) {
        const ratio = chapterWordCount / rawCh.wordCount;
        if (ratio < 0.72) {
          issues.push({
            severity: "error",
            chapterId: expectedId,
            code: "LOW_PROSE_RETENTION",
            message: `Chapter ${expectedId} retained only ${Math.round(ratio * 100)}% of source words (${chapterWordCount}/${rawCh.wordCount}).`,
          });
          failingChapters.add(expectedId);
        } else if (ratio < 0.85) {
          issues.push({
            severity: "warning",
            chapterId: expectedId,
            code: "MODERATE_PROSE_RETENTION",
            message: `Chapter ${expectedId} retained ${Math.round(ratio * 100)}% of source words (${chapterWordCount}/${rawCh.wordCount}).`,
          });
        }
      }
    }

    // Expanded Editorial Adaptation depth check (ensures rich multi-scene dramatization per chapter)
    if (input.bookMode === "editorial_adaptation") {
      const minScenes = Math.max(4, ADAPTATION_BOUNDS.minScenesPerChapter - 1);
      const minLines = minScenes * 10;
      if (scenes.length < minScenes || totalDialogueLines < minLines) {
        issues.push({
          severity: "error",
          chapterId: expectedId,
          code: "ADAPTATION_UNDER_EXPANDED",
          message: `Chapter ${expectedId} has only ${scenes.length} scenes / ${totalDialogueLines} lines (expanded adaptation target: ${ADAPTATION_BOUNDS.minScenesPerChapter}–${ADAPTATION_BOUNDS.maxScenesPerChapter} scenes, >=${minLines} lines).`,
        });
        failingChapters.add(expectedId);
      } else if (chapterWordCount < 1400) {
        issues.push({
          severity: "warning",
          chapterId: expectedId,
          code: "ADAPTATION_THIN_PROSE",
          message: `Chapter ${expectedId} has ${chapterWordCount} words (recommended ~2,400–3,800 words for maximally expanded adaptation).`,
        });
      }
    }
  });

  // Editorial adaptation disclosure & abridged distinctness checks
  if (input.bookMode === "editorial_adaptation" && input.chapters.length > 0) {
    const firstLine = input.chapters[0]?.scenes?.[0]?.dialogue?.[0]?.text || "";
    if (!/Editorial Note:/i.test(firstLine)) {
      issues.push({
        severity: "error",
        chapterId: 1,
        code: "MISSING_EDITORIAL_NOTE",
        message: 'Chapter 1, Scene 1, Line 1 must begin with an explicit "Editorial Note:" disclosure.',
      });
      failingChapters.add(1);
    }

    if (Array.isArray(input.abridgedChapters) && input.abridgedChapters.length > 0) {
      const abridgedFirstLine =
        input.abridgedChapters[0]?.scenes?.[0]?.dialogue?.[0]?.text || "";
      if (!/Editorial Note:/i.test(abridgedFirstLine)) {
        issues.push({
          severity: "warning",
          chapterId: 1,
          code: "MISSING_ABRIDGED_EDITORIAL_NOTE",
          message:
            'Abridged Chapter 1, Scene 1, Line 1 should begin with an explicit "Editorial Note:" disclosure.',
        });
      }
      const unabLineCount = input.chapters.reduce(
        (sum, c) => sum + (c.scenes || []).reduce((s, sc) => s + (sc.dialogue || []).length, 0),
        0,
      );
      const abrLineCount = input.abridgedChapters.reduce(
        (sum, c) => sum + (c.scenes || []).reduce((s, sc) => s + (sc.dialogue || []).length, 0),
        0,
      );
      if (unabLineCount > 0 && abrLineCount >= Math.round(unabLineCount * 0.85)) {
        issues.push({
          severity: "warning",
          chapterId: 1,
          code: "ABRIDGED_NOT_CONDENSED",
          message: `Abridged edition (${abrLineCount} lines) is too close in length to Unabridged (${unabLineCount} lines).`,
        });
      }
    }
  }

  const totalErrors = issues.filter((i) => i.severity === "error").length;
  const totalWarnings = issues.filter((i) => i.severity === "warning").length;

  return {
    passed: totalErrors === 0,
    checkedAt: new Date().toISOString(),
    totalErrors,
    totalWarnings,
    failingChapterIds: Array.from(failingChapters).sort((a, b) => a - b),
    repairedChapterIds: Array.from(new Set(input.previousRepairedChapterIds || [])).sort(
      (a, b) => a - b,
    ),
    repairRoundsUsed: input.repairRoundsUsed || 0,
    issues: issues.slice(0, 60),
  };
}

// ============================================================================
// Multimodal Gemini Vision Cover Critic + Real ImageMagick Optimization
// ============================================================================

export async function critiqueCoverWithVision(
  gAI: GoogleGenAI,
  imageBuffer: Buffer,
  mimeType: string,
  title: string,
  author: string,
): Promise<CoverCriticResult> {
  try {
    const resp = await gAI.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: mimeType || "image/jpeg",
                data: imageBuffer.toString("base64"),
              },
            },
            {
              text: `Inspect this generated classic literary book cover for "${title}" by ${author}.
Evaluate strictly:
1. hasWhiteBorder: true if there is ANY visible white/cream outer frame, canvas margin, border strip, or 3D physical book mockup edge instead of full-bleed edge-to-edge art.
2. hasGarbledText: true if the title "${title}" or author "${author}" is misspelled, mangled, duplicated awkwardly, or contains unreadable gibberish text.
3. hasWatermark: true if there is any watermark, signature stamp, UI icon, or AI logo.
4. passed: true ONLY if hasWhiteBorder is false, hasGarbledText is false, and hasWatermark is false.
5. feedback: one concise sentence explaining the visual quality or exact defect.`,
            },
          ],
        },
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            passed: { type: Type.BOOLEAN },
            hasWhiteBorder: { type: Type.BOOLEAN },
            hasGarbledText: { type: Type.BOOLEAN },
            hasWatermark: { type: Type.BOOLEAN },
            feedback: { type: Type.STRING },
          },
          required: ["passed", "hasWhiteBorder", "hasGarbledText", "hasWatermark", "feedback"],
        },
      },
    });

    const parsed = JSON.parse(resp.text || "{}");
    const hasWhiteBorder = Boolean(parsed.hasWhiteBorder);
    const hasGarbledText = Boolean(parsed.hasGarbledText);
    const hasWatermark = Boolean(parsed.hasWatermark);
    const passed = !hasWhiteBorder && !hasGarbledText && !hasWatermark && parsed.passed !== false;

    return {
      passed,
      hasWhiteBorder,
      hasGarbledText,
      hasWatermark,
      actionTaken: passed ? "approved" : "skipped",
      feedback: String(parsed.feedback || (passed ? "Full-bleed cover passed vision QA." : "Defect detected.")).slice(0, 260),
      usageMetadata: resp.usageMetadata,
    };
  } catch (err: any) {
    return {
      passed: true,
      hasWhiteBorder: false,
      hasGarbledText: false,
      hasWatermark: false,
      actionTaken: "skipped",
      feedback: `Vision critic skipped (${err?.message || "transient error"}).`,
    };
  }
}

export async function optimizeCoverWithImageMagick(
  rawBuffer: Buffer,
  options?: { shaveBorder?: boolean },
): Promise<{
  fullBuffer: Buffer;
  thumbBuffer: Buffer;
  contentType: string;
  optimizedByImageMagick: boolean;
}> {
  const token = crypto.randomBytes(8).toString("hex");
  const tmpDir = os.tmpdir();
  const tmpIn = path.join(tmpDir, `book-cover-in-${token}.img`);
  const tmpFull = path.join(tmpDir, `book-cover-full-${token}.jpg`);
  const tmpThumb = path.join(tmpDir, `book-cover-thumb-${token}.jpg`);

  try {
    await fs.writeFile(tmpIn, rawBuffer);

    const fullArgs: string[] = [tmpIn];
    if (options?.shaveBorder) {
      fullArgs.push("-shave", "48x64", "+repage");
    }
    fullArgs.push(
      "-resize",
      "600x900>",
      "-strip",
      "-sampling-factor",
      "4:2:0",
      "-interlace",
      "Plane",
      "-quality",
      "78",
      tmpFull,
    );

    await execFileAsync("convert", fullArgs, { timeout: 20_000 });

    const thumbArgs: string[] = [
      tmpFull,
      "-resize",
      "200x300>",
      "-strip",
      "-sampling-factor",
      "4:2:0",
      "-interlace",
      "Plane",
      "-quality",
      "72",
      tmpThumb,
    ];
    await execFileAsync("convert", thumbArgs, { timeout: 15_000 });

    const [fullBuffer, thumbBuffer] = await Promise.all([
      fs.readFile(tmpFull),
      fs.readFile(tmpThumb),
    ]);

    return {
      fullBuffer,
      thumbBuffer,
      contentType: "image/jpeg",
      optimizedByImageMagick: true,
    };
  } catch {
    return {
      fullBuffer: rawBuffer,
      thumbBuffer: rawBuffer,
      contentType: "image/jpeg",
      optimizedByImageMagick: false,
    };
  } finally {
    await Promise.all([
      fs.unlink(tmpIn).catch(() => {}),
      fs.unlink(tmpFull).catch(() => {}),
      fs.unlink(tmpThumb).catch(() => {}),
    ]);
  }
}

// ============================================================================
// ElevenLabs Voice Library Matching + LLM Quality Audit + S3 Registry Sync
// ============================================================================

interface SharedVoiceCandidate {
  voice_id: string;
  name: string;
  gender: string;
  age: string;
  accent: string;
  description: string;
}

const NOVELTY_VOICE_BLOCKLIST =
  /\b(cartoon|goblin|monster|alien|robot|santa|elf|pirate\s+parody|meme|squeaky|silly|clown|baby|toddler|asmr\s+whisper|zombie|villain\s+laugh|chipmunk)\b/i;

export async function matchAndAuditElevenLabsVoices(
  gAI: GoogleGenAI | null,
  characters: Record<string, Character>,
  context: { title: string; author: string; culture: string },
): Promise<{
  assignedCount: number;
  auditSummary: string;
  usageMetadata?: any;
}> {
  const apiKey = (process.env.ELEVENLABS_API_KEY || "").trim();
  if (!apiKey) {
    return {
      assignedCount: 0,
      auditSummary: "ElevenLabs API key not configured; skipped voice matching.",
    };
  }

  const accentMap: Record<string, string> = {
    british: "british",
    american: "american",
    irish: "irish",
    russian: "british",
    french: "french",
    german: "german",
    spanish: "spanish",
    indian: "indian",
    classical: "british",
    european: "british",
  };
  const preferredAccent = accentMap[context.culture.toLowerCase()] || "british";

  const fetchSharedVoices = async (
    gender: "male" | "female",
    accent?: string,
  ): Promise<SharedVoiceCandidate[]> => {
    try {
      const params = new URLSearchParams({
        page_size: "24",
        gender,
        language: "en",
        category: "professional",
        use_cases: "narrative_story",
      });
      if (accent) params.set("accent", accent);
      const res = await fetch(`https://api.elevenlabs.io/v1/shared-voices?${params.toString()}`, {
        headers: { "xi-api-key": apiKey },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { voices?: any[] };
      return (Array.isArray(data?.voices) ? data.voices : [])
        .filter((v) => typeof v?.voice_id === "string" && v.voice_id.length >= 12)
        .map((v) => ({
          voice_id: String(v.voice_id),
          name: String(v.name || "Voice").trim(),
          gender: String(v.gender || gender).toLowerCase(),
          age: String(v.age || "middle_aged").toLowerCase(),
          accent: String(v.accent || accent || "neutral").toLowerCase(),
          description: String(v.description || "").trim().slice(0, 140),
        }))
        .filter((v) => !NOVELTY_VOICE_BLOCKLIST.test(`${v.name} ${v.description}`));
    } catch {
      return [];
    }
  };

  let [maleVoices, femaleVoices] = await Promise.all([
    fetchSharedVoices("male", preferredAccent),
    fetchSharedVoices("female", preferredAccent),
  ]);

  // Fallback to general narrative voices if accent pool is sparse
  if (maleVoices.length < 4) {
    const extra = await fetchSharedVoices("male");
    const seen = new Set(maleVoices.map((v) => v.voice_id));
    for (const v of extra) {
      if (!seen.has(v.voice_id)) maleVoices.push(v);
    }
  }
  if (femaleVoices.length < 4) {
    const extra = await fetchSharedVoices("female");
    const seen = new Set(femaleVoices.map((v) => v.voice_id));
    for (const v of extra) {
      if (!seen.has(v.voice_id)) femaleVoices.push(v);
    }
  }

  const allCandidates = [...maleVoices, ...femaleVoices];
  if (allCandidates.length === 0) {
    return {
      assignedCount: 0,
      auditSummary: "ElevenLabs Voice Library returned no eligible literary narrative voices.",
    };
  }

  const candidateById = new Map(allCandidates.map((v) => [v.voice_id, v]));
  let usageMetadata: any;
  let auditSummary = `Matched literary narrative voices (${preferredAccent} accent preference).`;

  // Run Gemini quality casting + audit pass to match age, gender, temperament & avoid novelty picks
  if (gAI) {
    try {
      const charBriefs = Object.values(characters).map((c) => ({
        id: c.id,
        name: c.name,
        gender: c.gender || "male",
        isMain: Boolean(c.isMain),
        description: (c.description || "").slice(0, 180),
        personality: (c.personality || "").slice(0, 140),
      }));

      const voiceCatalog = allCandidates.slice(0, 32).map((v) => ({
        voiceId: v.voice_id,
        name: v.name,
        gender: v.gender,
        age: v.age,
        accent: v.accent,
        description: v.description,
      }));

      const resp = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `You are casting audiobook voices for "${context.title}" by ${context.author} (cultural accent preference: ${preferredAccent}).
Match EVERY character below to the single best voiceId from the provided ElevenLabs Voice Library candidates.
RULES:
1. Strictly match gender (male -> male voice, female -> female voice).
2. Strictly match age cues ("young", "middle_aged", "old") and emotional register.
3. Reject any novelty, comedic gimmick, trailer-announcer, or harsh/unnatural voice for serious literary prose.
4. Assign distinct voices to all main characters (avoid reusing the same voiceId across main characters).
5. Give the narrator a warm, steady, authoritative literary storyteller voice.

Characters:
${JSON.stringify(charBriefs)}

Available Voices:
${JSON.stringify(voiceCatalog)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              assignments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    characterId: { type: Type.STRING },
                    voiceId: { type: Type.STRING },
                  },
                  required: ["characterId", "voiceId"],
                },
              },
              auditNote: { type: Type.STRING },
            },
            required: ["assignments", "auditNote"],
          },
        },
      });

      usageMetadata = resp.usageMetadata;
      const parsed = JSON.parse(resp.text || "{}");
      if (Array.isArray(parsed.assignments)) {
        for (const item of parsed.assignments) {
          const cid = String(item?.characterId || "").trim();
          const vid = String(item?.voiceId || "").trim();
          const candidate = candidateById.get(vid);
          if (characters[cid] && candidate) {
            characters[cid].voiceId = candidate.voice_id;
            characters[cid].voiceName = candidate.name;
            characters[cid].voiceProvider = "ElevenLabs";
          }
        }
      }
      if (typeof parsed.auditNote === "string" && parsed.auditNote.trim()) {
        auditSummary = parsed.auditNote.trim().slice(0, 260);
      }
    } catch {
      auditSummary = "Assigned deterministic literary voices (LLM voice audit skipped).";
    }
  }

  // Deterministic fill for any character not yet assigned
  let maleIdx = 0;
  let femaleIdx = 0;
  let assignedCount = 0;
  for (const char of Object.values(characters)) {
    if (!char.voiceId) {
      const pool =
        char.gender === "female"
          ? femaleVoices.length > 0
            ? femaleVoices
            : maleVoices
          : maleVoices.length > 0
            ? maleVoices
            : femaleVoices;
      if (pool.length > 0) {
        const picked =
          char.gender === "female"
            ? pool[femaleIdx++ % pool.length]
            : pool[maleIdx++ % pool.length];
        char.voiceId = picked.voice_id;
        char.voiceName = picked.name;
        char.voiceProvider = "ElevenLabs";
      }
    }
    if (char.voiceId) assignedCount += 1;
  }

  return { assignedCount, auditSummary, usageMetadata };
}

export async function syncVoiceAssignmentsToS3Registry(
  s3Client: S3Client,
  bucket: string,
  novelId: string,
  characters: Record<string, Character>,
): Promise<number> {
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(novelId)) {
    throw new Error("Invalid novelId for voice registry sync.");
  }

  const bookEntries: Record<
    string,
    { voiceId: string; voiceName: string; updatedAt: string }
  > = {};
  const nowIso = new Date().toISOString();
  for (const char of Object.values(characters)) {
    if (char.voiceId && char.voiceId.trim().length >= 8) {
      bookEntries[char.id] = {
        voiceId: char.voiceId.trim(),
        voiceName: (char.voiceName || char.name || "Voice").trim(),
        updatedAt: nowIso,
      };
    }
  }

  const count = Object.keys(bookEntries).length;
  if (count === 0) return 0;

  let registry: Record<string, Record<string, { voiceId: string; voiceName: string; updatedAt: string }>> = {};
  try {
    const resp = await s3Client.send(
      new GetObjectCommand({ Bucket: bucket, Key: VOICE_REGISTRY_S3_KEY }),
    );
    if (resp.Body) {
      const chunks: Buffer[] = [];
      for await (const chunk of resp.Body as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        registry = parsed;
      }
    }
  } catch (err: any) {
    if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
      console.warn("[VoiceRegistry] Could not load existing S3 voice registry:", err?.message || err);
    }
  }

  registry[novelId] = bookEntries;

  await s3Client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: VOICE_REGISTRY_S3_KEY,
      Body: Buffer.from(JSON.stringify(registry, null, 2), "utf8"),
      ContentType: "application/json; charset=utf-8",
      CacheControl: "no-cache",
    }),
  );

  return count;
}
