import { describe, expect, it } from "vitest";
import { Type } from "@google/genai";
import {
  areAuthorsCompatibleForScratchMatch,
  boundedEditDistance,
  compareRecoverableScratchPlans,
  countRuntimeDialogs,
  dialogueItemSchema,
  doBookJobsMatch,
  doesScratchPlanMatchBook,
  enforceSceneSizeCap,
  groupBySameBook,
  isScratchPlanActivelyRunning,
  LIVE_SCRATCH_ACTIVITY_TTL_MS,
  normalizeScratchBookMatchText,
  parseAdaptationOutlineFromSynopsis,
  pickBestRecoverableScratchPlan,
  resolveNextStageAfter,
  splitChapterIntoChunks,
  stripSubtitleForBookMatch,
  type RecoverableScratchPlanLike,
} from "../server/importJobMatchingAndChunking.ts";
import type { Chapter, Scene } from "../src/types.ts";

function makePlan(
  overrides: Partial<RecoverableScratchPlanLike> & { jobId: string },
): RecoverableScratchPlanLike {
  return {
    novelId: "crime-and-punishment",
    title: "Crime and Punishment",
    author: "Fyodor Dostoevsky",
    status: "failed",
    startedAt: 1_000,
    updatedAt: 2_000,
    progressPercent: 40,
    completedChapterIndices: [1, 2],
    abridgedCompletedIndices: [],
    ...overrides,
  };
}

describe("Book job identity matching & union-find grouping", () => {
  it("normalizes accents, articles, punctuation, and subtitles", () => {
    expect(normalizeScratchBookMatchText("The Les Misérables!")).toBe("les miserables");
    expect(stripSubtitleForBookMatch("Frankenstein: Or, the Modern Prometheus")).toBe(
      "frankenstein",
    );
    expect(stripSubtitleForBookMatch("The Iliad — Translated by Pope")).toBe("iliad");
  });

  it("computes bounded edit distance accurately with early exit", () => {
    expect(boundedEditDistance("dostoevsky", "dostoyevsky", 2)).toBe(1);
    expect(boundedEditDistance("tolstoy", "tolstoi", 2)).toBe(1);
    expect(boundedEditDistance("dickens", "austen", 2)).toBeGreaterThan(2);
    expect(boundedEditDistance("short", "muchlongerstring", 2)).toBe(3);
  });

  it("matches compatible author transliterations and rejects distinct authors", () => {
    expect(areAuthorsCompatibleForScratchMatch("Fyodor Dostoevsky", "F. Dostoyevsky")).toBe(true);
    expect(areAuthorsCompatibleForScratchMatch("Unknown Author", "Jane Austen")).toBe(true);
    expect(areAuthorsCompatibleForScratchMatch("Leo Tolstoy", "Jane Austen")).toBe(false);
  });

  it("matches book jobs by jobId, slug, title+author, or subtitle stripping", () => {
    expect(
      doBookJobsMatch(
        { jobId: "imp_1", novelId: "a", title: "A", author: "X" },
        { jobId: "imp_1", novelId: "b", title: "B", author: "Y" },
      ),
    ).toBe(true);

    expect(
      doBookJobsMatch(
        { title: "Frankenstein: Or, the Modern Prometheus", author: "Mary Shelley" },
        { title: "Frankenstein", author: "Mary Wollstonecraft Shelley" },
      ),
    ).toBe(true);

    // Same title but incompatible authors must NOT match
    expect(
      doBookJobsMatch(
        { title: "The Republic", author: "Plato" },
        { title: "The Republic", author: "Jane Austen" },
      ),
    ).toBe(false);
  });

  it("groups transitively linked book identities via union-find", () => {
    const items = [
      { id: "1", novelId: "crime-and-punishment", title: "Crime and Punishment", author: "Dostoevsky" },
      { id: "2", novelId: "crime-punishment-alt", title: "Crime and Punishment: A Novel", author: "F. Dostoyevsky" },
      { id: "3", novelId: "crime-punishment-alt", title: "C&P", author: "Unknown Author" },
      { id: "4", novelId: "pride-and-prejudice", title: "Pride and Prejudice", author: "Jane Austen" },
    ];
    const groups = groupBySameBook(items, (x) => ({
      novelId: x.novelId,
      title: x.title,
      author: x.author,
    }));
    expect(groups).toHaveLength(2);
    const sizes = groups.map((g) => g.length).sort((a, b) => a - b);
    expect(sizes).toEqual([1, 3]);
  });
});

describe("Recoverable scratch plan ranking & selection", () => {
  it("excludes completed plans and ranks live > awaiting_review > chapters > progress > recency", () => {
    const now = 1_000_000;
    const completed = makePlan({ jobId: "imp_done", status: "completed", progressPercent: 100 });
    expect(doesScratchPlanMatchBook(completed, { novelId: "crime-and-punishment" })).toBe(false);

    const liveLocked = makePlan({ jobId: "imp_live", status: "running", updatedAt: now - 500_000, progressPercent: 5, completedChapterIndices: [] });
    const liveRecent = makePlan({ jobId: "imp_recent_run", status: "running", updatedAt: now - 10_000, progressPercent: 10, completedChapterIndices: [] });
    const review = makePlan({ jobId: "imp_review", status: "awaiting_review", updatedAt: now - 500_000, progressPercent: 95, completedChapterIndices: [1, 2, 3, 4] });
    const moreChapters = makePlan({ jobId: "imp_more_ch", status: "failed", updatedAt: now - 400_000, progressPercent: 50, completedChapterIndices: [1, 2, 3] });
    const fewerChapters = makePlan({ jobId: "imp_fewer_ch", status: "failed", updatedAt: now - 5_000, progressPercent: 90, completedChapterIndices: [1] });

    const activeIds = new Set(["imp_live"]);
    expect(isScratchPlanActivelyRunning(liveLocked, activeIds, now)).toBe(true);
    expect(isScratchPlanActivelyRunning(liveRecent, undefined, now)).toBe(true);
    expect(
      isScratchPlanActivelyRunning(
        makePlan({ jobId: "imp_stale", status: "running", updatedAt: now - LIVE_SCRATCH_ACTIVITY_TTL_MS - 1 }),
        undefined,
        now,
      ),
    ).toBe(false);

    const ranked = [fewerChapters, moreChapters, review, liveRecent].sort((a, b) =>
      compareRecoverableScratchPlans(a, b, activeIds, now),
    );
    expect(ranked.map((p) => p.jobId)).toEqual([
      "imp_recent_run",
      "imp_review",
      "imp_more_ch",
      "imp_fewer_ch",
    ]);

    const picked = pickBestRecoverableScratchPlan(
      [completed, fewerChapters, moreChapters, review, liveLocked],
      { novelId: "crime-and-punishment" },
      new Set(["imp_live"]),
      activeIds,
      now,
    );
    expect(picked?.jobId).toBe("imp_review");
  });
});

describe("Chapter chunking, scene cap, runtime dialog counting, stage transitions, and outline parsing", () => {
  it("splits long chapters on paragraph boundaries and slices oversized single paragraphs", () => {
    expect(splitChapterIntoChunks("Short chapter.", 100)).toEqual(["Short chapter."]);

    const multiPara = ["Paragraph one.", "Paragraph two.", "Paragraph three."].join("\n\n");
    const chunks = splitChapterIntoChunks(multiPara, 30);
    expect(chunks).toEqual(["Paragraph one.\n\nParagraph two.", "Paragraph three."]);

    const giantPara = "A".repeat(55);
    expect(splitChapterIntoChunks(giantPara, 20).map((c) => c.length)).toEqual([20, 20, 15]);
  });

  it("preserves supplementary Unicode characters across hard chunk boundaries", () => {
    const text = "abc😀def😀ghi";
    const chunks = splitChapterIntoChunks(text, 4);
    expect(chunks).toEqual(["abc", "😀de", "f😀g", "hi"]);
    expect(chunks.join("")).toBe(text);
    expect(chunks.every((chunk) => chunk.length <= 4)).toBe(true);
  });

  it("rejects invalid chunk sizes instead of looping indefinitely", () => {
    for (const size of [0, 1, -1, 2.5, Infinity, NaN]) {
      expect(() => splitChapterIntoChunks("a long chapter", size)).toThrow(RangeError);
    }
  });

  it("caps oversized scenes into balanced parts and drops empty dialogue lines", () => {
    const scenes: Scene[] = [
      {
        id: "old-empty",
        title: "Empty",
        background: "",
        dialogue: [{ characterId: "narrator", text: "   " }],
      },
      {
        id: "old-big",
        title: "Courtroom",
        background: "",
        dialogue: Array.from({ length: 7 }, (_, i) => ({
          characterId: "narrator",
          text: `Line ${i + 1}`,
        })),
      },
    ];

    const capped = enforceSceneSizeCap(scenes, 3, 3);
    expect(capped).toHaveLength(3);
    expect(capped.map((s) => s.id)).toEqual(["ch3-s0", "ch3-s1", "ch3-s2"]);
    expect(capped.map((s) => s.dialogue.length)).toEqual([3, 3, 1]);
    expect(capped[0].title).toBe("Courtroom");
    expect(capped[1].title).toBe("Courtroom — Deepening");
    expect(capped[0].background).toBe("default");
  });

  it("counts runtime dialogs (including injected chapter intro), book pages, and produces deterministic structure hash", () => {
    const chapters: Chapter[] = [
      {
        id: 1,
        title: "Chapter 1",
        scenes: [
          {
            id: "ch1-s0",
            title: "Opening",
            background: "default",
            dialogue: [
              { characterId: "narrator", text: "Call me Ishmael." },
              { characterId: "narrator", text: "Some years ago never mind how long precisely." },
            ],
          },
        ],
      },
    ];
    const stats = countRuntimeDialogs(chapters, true);
    // prepareRuntimeChapters prepends 1 chapter-intro scene dialogue line + 2 scene lines = 3
    expect(stats.dialogCount).toBe(3);
    expect(stats.bookPages).toBe(1);
    expect(stats.structureHash.length).toBeGreaterThan(0);
  });

  it("maps ScratchPipelineStage transitions cleanly through resolveNextStageAfter", () => {
    const baseOpts = {
      includeAbridged: true,
      runValidationHarness: true,
      generateCover: true,
      generateSprites: true,
      autoAssignVoices: true,
      pauseForReview: true,
    } as any;
    expect(resolveNextStageAfter("metadata", baseOpts)).toBe("characters");
    expect(resolveNextStageAfter("voices", baseOpts)).toBe("awaiting_review");
    expect(resolveNextStageAfter("awaiting_review", baseOpts)).toBe("publishing");

    const skipOpts = {
      includeAbridged: false,
      runValidationHarness: true,
      generateCover: false,
      generateSprites: false,
      autoAssignVoices: false,
      pauseForReview: false,
    } as any;
    expect(resolveNextStageAfter("unabridged", skipOpts)).toBe("validate");
    expect(resolveNextStageAfter("validate", skipOpts)).toBe("publishing");
  });

  it("builds dialogueItemSchema with optional modernText requirement", () => {
    const prose = dialogueItemSchema(false);
    expect(prose.type).toBe(Type.OBJECT);
    expect(prose.required).toEqual(["characterId", "text"]);
    expect("modernText" in prose.properties).toBe(false);

    const verse = dialogueItemSchema(true);
    expect(verse.required).toEqual(["characterId", "text", "modernText"]);
    expect("modernText" in verse.properties).toBe(true);
  });

  it("parses numbered Chapter Arc outlines from adaptation synopses", () => {
    const synopsis = [
      "Premise: A philosopher debates justice in Athens.",
      "Chapter Arc:",
      "1. The Harbor at Piraeus — Cephalus introduces the question of justice.",
      "2. Thrasymachus Intervenes - Power vs. virtue takes center stage.",
      "3. The Ring of Gyges",
      "Key Themes:",
      "1. Should not be included after next section header.",
    ].join("\n");

    expect(parseAdaptationOutlineFromSynopsis(synopsis)).toEqual([
      { title: "The Harbor at Piraeus", focus: "Cephalus introduces the question of justice." },
      { title: "Thrasymachus Intervenes", focus: "Power vs. virtue takes center stage." },
      { title: "The Ring of Gyges", focus: "" },
    ]);
    expect(parseAdaptationOutlineFromSynopsis("")).toEqual([]);
  });
});
