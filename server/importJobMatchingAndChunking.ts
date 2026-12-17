import { Type } from "@google/genai";
import type { Chapter, Scene } from "../src/types.ts";
import {
  computeNovelStructureHash,
  prepareRuntimeChapters,
} from "../src/lib/progressChecksums.ts";
import type { ImportPipelineOptions } from "../src/lib/importCostEstimator.ts";
import {
  resolveNextHarnessStage,
  VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
  type HarnessPipelineStage,
} from "./importHarness.ts";
import { countWords, slugifyBookId } from "./importSourceFetcher.ts";

export const LIVE_SCRATCH_ACTIVITY_TTL_MS = 90_000;
export const MAX_CHAPTER_CHUNK_CHARS = 18_000;

export interface RecoverableScratchMatchCriteria {
  novelId?: string;
  title?: string;
  author?: string;
  isReimport?: boolean;
}

export interface BookJobIdentity {
  jobId?: string;
  novelId?: string;
  title?: string;
  author?: string;
}

export interface RecoverableScratchPlanLike {
  jobId: string;
  novelId: string;
  title: string;
  author: string;
  status: string;
  startedAt: number;
  updatedAt: number;
  progressPercent: number;
  completedChapterIndices: number[];
  abridgedCompletedIndices: number[];
}

export type ScratchPipelineStage =
  | "metadata"
  | "characters"
  | "unabridged"
  | "abridged"
  | "original_language"
  | "validate"
  | "cover"
  | "sprites"
  | "voices"
  | "awaiting_review"
  | "publishing"
  | "completed"
  | "failed"
  | "cancelled";

// ============================================================================
// Book Job Identity Matching & Recoverable Scratch Plan Selection
// ============================================================================

export function normalizeScratchBookMatchText(value?: string | null): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function stripSubtitleForBookMatch(value?: string | null): string {
  const raw = String(value || "").trim();
  const base = raw.split(/\s*(?::|;|—|–| - |\()\s*/)[0] || raw;
  return normalizeScratchBookMatchText(base);
}

export function boundedEditDistance(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function areAuthorsCompatibleForScratchMatch(
  a?: string | null,
  b?: string | null,
): boolean {
  const normA = normalizeScratchBookMatchText(a);
  const normB = normalizeScratchBookMatchText(b);
  if (!normA || !normB || normA === "unknown author" || normB === "unknown author") {
    return true;
  }
  if (normA === normB || normA.includes(normB) || normB.includes(normA)) {
    return true;
  }
  const tokensA = normA.split(" ").filter(Boolean);
  const tokensB = normB.split(" ").filter(Boolean);
  const surnameA = tokensA[tokensA.length - 1] || "";
  const surnameB = tokensB[tokensB.length - 1] || "";
  if (surnameA.length >= 3 && surnameB.length >= 3) {
    if (surnameA === surnameB) return true;
    if (surnameA.length >= 5 && surnameB.length >= 5) {
      if (boundedEditDistance(surnameA, surnameB, 2) <= 2) return true;
    }
  }
  return false;
}

export function doBookJobsMatch(a: BookJobIdentity, b: BookJobIdentity): boolean {
  if (a.jobId && b.jobId && a.jobId === b.jobId) return true;

  const slugA = a.novelId?.trim() ? slugifyBookId(a.novelId.trim()) : "";
  const slugB = b.novelId?.trim() ? slugifyBookId(b.novelId.trim()) : "";
  if (slugA.length >= 2 && slugB.length >= 2 && slugA === slugB) {
    return true;
  }

  if (!areAuthorsCompatibleForScratchMatch(a.author, b.author)) {
    return false;
  }

  const titleSlugA = a.title?.trim() ? slugifyBookId(a.title.trim()) : "";
  const titleSlugB = b.title?.trim() ? slugifyBookId(b.title.trim()) : "";
  if (
    (titleSlugA.length >= 3 && slugB.length >= 3 && titleSlugA === slugB) ||
    (titleSlugB.length >= 3 && slugA.length >= 3 && titleSlugB === slugA)
  ) {
    return true;
  }

  const normA = normalizeScratchBookMatchText(a.title);
  const normB = normalizeScratchBookMatchText(b.title);
  if (normA.length >= 3 && normB.length >= 3 && normA === normB) {
    return true;
  }

  const baseA = stripSubtitleForBookMatch(a.title);
  const baseB = stripSubtitleForBookMatch(b.title);
  if (
    baseA.length >= 4 &&
    baseB.length >= 4 &&
    (baseA === baseB || normA === baseB || normB === baseA)
  ) {
    return true;
  }

  return false;
}

export function groupBySameBook<T>(
  items: T[],
  getIdentity: (item: T) => BookJobIdentity,
): T[][] {
  const n = items.length;
  if (n <= 1) return n === 1 ? [[items[0]]] : [];
  const identities = items.map(getIdentity);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (doBookJobsMatch(identities[i], identities[j])) {
        union(i, j);
      }
    }
  }

  const groups = new Map<number, T[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let bucket = groups.get(root);
    if (!bucket) {
      bucket = [];
      groups.set(root, bucket);
    }
    bucket.push(items[i]);
  }
  return Array.from(groups.values());
}

export function doesScratchPlanMatchBook(
  plan: RecoverableScratchPlanLike,
  criteria: RecoverableScratchMatchCriteria,
): boolean {
  if (plan.status === "completed") return false;
  return doBookJobsMatch(
    {
      novelId: plan.novelId,
      title: plan.title,
      author: plan.author,
    },
    {
      novelId: criteria.novelId,
      title: criteria.title,
      author: criteria.author,
    },
  );
}

export function isScratchPlanActivelyRunning(
  plan: RecoverableScratchPlanLike,
  activeJobIds?: Set<string>,
  nowMs: number = Date.now(),
): boolean {
  if (activeJobIds && activeJobIds.has(plan.jobId)) return true;
  return Boolean(
    plan.status === "running" &&
      typeof plan.updatedAt === "number" &&
      nowMs - plan.updatedAt < LIVE_SCRATCH_ACTIVITY_TTL_MS,
  );
}

export function compareRecoverableScratchPlans<T extends RecoverableScratchPlanLike>(
  a: T,
  b: T,
  activeJobIds?: Set<string>,
  nowMs: number = Date.now(),
): number {
  const aLive = isScratchPlanActivelyRunning(a, activeJobIds, nowMs) ? 1 : 0;
  const bLive = isScratchPlanActivelyRunning(b, activeJobIds, nowMs) ? 1 : 0;
  if (bLive !== aLive) return bLive - aLive;

  const aReview = a.status === "awaiting_review" ? 1 : 0;
  const bReview = b.status === "awaiting_review" ? 1 : 0;
  if (bReview !== aReview) return bReview - aReview;

  const aChapters =
    (Array.isArray(a.completedChapterIndices) ? a.completedChapterIndices.length : 0) +
    (Array.isArray(a.abridgedCompletedIndices) ? a.abridgedCompletedIndices.length : 0);
  const bChapters =
    (Array.isArray(b.completedChapterIndices) ? b.completedChapterIndices.length : 0) +
    (Array.isArray(b.abridgedCompletedIndices) ? b.abridgedCompletedIndices.length : 0);
  if (bChapters !== aChapters) return bChapters - aChapters;

  const aPct = Number(a.progressPercent || 0);
  const bPct = Number(b.progressPercent || 0);
  if (bPct !== aPct) return bPct - aPct;

  return (b.updatedAt || b.startedAt || 0) - (a.updatedAt || a.startedAt || 0);
}

export function pickBestRecoverableScratchPlan<T extends RecoverableScratchPlanLike>(
  plans: T[],
  criteria: RecoverableScratchMatchCriteria,
  excludeJobIds?: Set<string>,
  activeJobIds?: Set<string>,
  nowMs: number = Date.now(),
): T | null {
  const candidates = plans.filter(
    (p) => (!excludeJobIds || !excludeJobIds.has(p.jobId)) && doesScratchPlanMatchBook(p, criteria),
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => compareRecoverableScratchPlans(a, b, activeJobIds, nowMs));
  return candidates[0];
}

// ============================================================================
// Chapter Chunking, Scene Size Cap, Runtime Dialog Counting & Adaptation Outline
// ============================================================================

export function splitChapterIntoChunks(
  text: string,
  maxChars = MAX_CHAPTER_CHUNK_CHARS,
): string[] {
  if (!Number.isInteger(maxChars) || maxChars < 2) {
    throw new RangeError("maxChars must be an integer of at least 2");
  }
  if (text.length <= maxChars) return [text];
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim().length > 0);
  const chunks: string[] = [];
  let buf: string[] = [];
  let len = 0;
  for (const para of paragraphs) {
    if (len > 0 && len + para.length > maxChars) {
      chunks.push(buf.join("\n\n"));
      buf = [];
      len = 0;
    }
    if (para.length > maxChars) {
      for (let i = 0; i < para.length;) {
        let end = Math.min(i + maxChars, para.length);
        const last = para.charCodeAt(end - 1);
        const next = para.charCodeAt(end);
        if (last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
          end--;
        }
        chunks.push(para.slice(i, end));
        i = end;
      }
    } else {
      buf.push(para);
      len += para.length + 2;
    }
  }
  if (buf.length > 0) chunks.push(buf.join("\n\n"));
  return chunks;
}

export function enforceSceneSizeCap(
  scenes: Scene[],
  chapterId: number,
  maxDialogsPerScene: number = VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
): Scene[] {
  const result: Scene[] = [];
  for (const scene of scenes) {
    const dialogue = Array.isArray(scene.dialogue)
      ? scene.dialogue.filter((d) => d && typeof d.text === "string" && d.text.trim().length > 0)
      : [];
    if (dialogue.length === 0) continue;

    if (dialogue.length <= maxDialogsPerScene) {
      result.push({
        ...scene,
        id: `ch${chapterId}-s${result.length}`,
        background: scene.background || "default",
        dialogue,
      });
    } else {
      const numParts = Math.ceil(dialogue.length / maxDialogsPerScene);
      const chunkSize = Math.ceil(dialogue.length / numParts);
      for (let i = 0; i < dialogue.length; i += chunkSize) {
        const slice = dialogue.slice(i, i + chunkSize);
        result.push({
          ...scene,
          id: `ch${chapterId}-s${result.length}`,
          title: i === 0 ? scene.title : `${scene.title} — Deepening`,
          background: scene.background || "default",
          dialogue: slice,
        });
      }
    }
  }
  return result;
}

export function countRuntimeDialogs(
  chapters: Chapter[],
  hideChapterNumbering?: boolean,
): {
  dialogCount: number;
  bookPages: number;
  structureHash: string;
} {
  const prepared = prepareRuntimeChapters(chapters, hideChapterNumbering);
  let dialogCount = 0;
  let totalWords = 0;
  for (const ch of prepared) {
    for (const sc of ch.scenes || []) {
      for (const line of sc.dialogue || []) {
        dialogCount += 1;
        totalWords += countWords(line.text || "");
      }
    }
  }
  const bookPages = Math.max(1, Math.round(totalWords / 250));
  const structureHash = computeNovelStructureHash(prepared);
  return { dialogCount, bookPages, structureHash };
}

export function resolveNextStageAfter(
  current: ScratchPipelineStage,
  options: ImportPipelineOptions,
): ScratchPipelineStage {
  const mappedCurrent: HarnessPipelineStage =
    current === "awaiting_review"
      ? "review"
      : current === "publishing" ||
          current === "completed" ||
          current === "failed" ||
          current === "cancelled"
        ? "publish"
        : current;
  const next = resolveNextHarnessStage(mappedCurrent, options);
  if (next === "review") return "awaiting_review";
  if (next === "publish") return "publishing";
  return next;
}

export function dialogueItemSchema(includeModernText: boolean) {
  return {
    type: Type.OBJECT,
    properties: {
      characterId: { type: Type.STRING },
      text: { type: Type.STRING },
      ...(includeModernText ? { modernText: { type: Type.STRING } } : {}),
      emotion: { type: Type.STRING },
    },
    required: includeModernText ? ["characterId", "text", "modernText"] : ["characterId", "text"],
  };
}

export function parseAdaptationOutlineFromSynopsis(
  synopsis: string,
): Array<{ title: string; focus: string }> {
  if (!synopsis || !synopsis.trim()) return [];
  const results: Array<{ title: string; focus: string }> = [];
  const lines = synopsis.split(/\r?\n/);
  let inChapterArc = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^Chapter Arc:/i.test(line)) {
      inChapterArc = true;
      continue;
    }
    if (inChapterArc && /^[A-Z][A-Za-z\s&]+:$/.test(line)) {
      break;
    }
    const match = line.match(/^\d+\.\s+(.+?)\s+[—–-]\s+(.+)$/);
    if (match && (inChapterArc || results.length > 0)) {
      results.push({
        title: match[1].trim(),
        focus: match[2].trim(),
      });
    } else if (inChapterArc && /^\d+\.\s+(.+)$/.test(line)) {
      const m2 = line.match(/^\d+\.\s+(.+)$/);
      if (m2) {
        results.push({
          title: m2[1].trim(),
          focus: "",
        });
      }
    }
  }
  return results;
}
