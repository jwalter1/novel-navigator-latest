import { describe, expect, it } from "vitest";
import {
  buildValidationErrorQueueEntries,
  resolveNextHarnessStage,
  sanitizeChapterTitleDeterministic,
  sanitizeSceneTitleDeterministic,
  sanitizeStagedChapterDeterministic,
  validateBookDraft,
  VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE,
} from "../server/importHarness.ts";
import type { ImportPipelineOptions } from "../src/lib/importCostEstimator.ts";
import type { Chapter, Character } from "../src/types.ts";

const BASE_CHARACTERS: Record<string, Character> = {
  narrator: {
    id: "narrator",
    name: "Narrator",
    gender: "male",
    description: "Warm literary narrator.",
  } as Character,
  hamlet: {
    id: "hamlet",
    name: "Hamlet",
    gender: "male",
    description: "Young prince of Denmark.",
  } as Character,
};

const BASE_OPTIONS: ImportPipelineOptions = {
  bookMode: "verbatim_prose",
  includeAbridged: true,
  runValidationHarness: true,
  generateCover: true,
  runCoverCritic: true,
  generateSprites: true,
  autoAssignVoices: true,
  pauseForReview: true,
};

describe("importHarness stage progression & deterministic pre-repair", () => {
  it("advances cleanly through SHARED_HARNESS_STAGE_ORDER and skips disabled stages", () => {
    expect(resolveNextHarnessStage("unabridged", BASE_OPTIONS)).toBe("abridged");
    expect(resolveNextHarnessStage("abridged", BASE_OPTIONS)).toBe("validate");
    expect(resolveNextHarnessStage("voices", BASE_OPTIONS)).toBe("review");

    const fastOpts: ImportPipelineOptions = {
      ...BASE_OPTIONS,
      includeAbridged: false,
      runValidationHarness: false,
      generateCover: false,
      generateSprites: false,
      autoAssignVoices: false,
      pauseForReview: false,
    };
    expect(resolveNextHarnessStage("unabridged", fastOpts)).toBe("publish");
  });

  it("strips numerals and prefixes deterministically from chapter and scene titles", () => {
    expect(sanitizeChapterTitleDeterministic("Chapter IV: The Ghost on the Ramparts", 0)).toBe(
      "The Ghost on the Ramparts",
    );
    expect(sanitizeChapterTitleDeterministic("Chapter 12", 1)).toBe("Gathering Currents");
    expect(sanitizeSceneTitleDeterministic("Opening Passage", "The Ghost on the Ramparts", 0)).toBe(
      "The Ghost on the Ramparts — Deepening",
    );
    expect(sanitizeSceneTitleDeterministic("Scene 3: Elsinore Hall", "The Ghost on the Ramparts", 1)).toBe(
      "The Ghost on the Ramparts — Reckoning",
    );
  });

  it("deterministically repairs mechanical chapter defects so the draft passes validateBookDraft at $0", () => {
    const oversizedDialogue = Array.from(
      { length: VALIDATOR_MAX_DIALOGS_PER_UNABRIDGED_SCENE + 15 },
      (_, idx) => ({
        characterId: idx === 0 ? "unknown_ghost_id" : "hamlet",
        text: `Substantive literary line number ${idx + 1} carrying the scene forward cleanly.`,
      }),
    );
    // Inject an empty dialogue line too
    oversizedDialogue.push({ characterId: "narrator", text: "   " });

    const brokenChapter: Chapter = {
      id: 99,
      title: "Chapter 1: Midnight Watch",
      scenes: [
        {
          id: "dup-scene",
          title: "Opening Passage",
          background: "castle",
          dialogue: oversizedDialogue,
        },
        {
          id: "dup-scene",
          title: "Scene 2",
          background: "castle",
          dialogue: [{ characterId: "narrator", text: "Dawn breaks over Elsinore." }],
        },
      ],
    };

    const beforeReport = validateBookDraft({
      bookMode: "verbatim_prose",
      characters: BASE_CHARACTERS,
      chapters: [brokenChapter],
      genre: ["Tragedy"],
    });
    expect(beforeReport.passed).toBe(false);
    expect(beforeReport.failingChapterIds).toEqual([1]);

    const sanitized = sanitizeStagedChapterDeterministic({
      chapter: brokenChapter,
      expectedChapterId: 1,
      validCharacterIds: new Set(Object.keys(BASE_CHARACTERS)),
    });
    expect(sanitized.changed).toBe(true);
    expect(sanitized.fixesApplied).toEqual(
      expect.arrayContaining([
        "NON_SEQUENTIAL_CHAPTER_ID",
        "CHAPTER_TITLE",
        "EMPTY_DIALOGUE_TEXT",
        "UNKNOWN_CHARACTER_ID",
        "SCENE_TITLE",
        "SCENE_EXCEEDS_MAX_DIALOGS",
      ]),
    );

    const afterReport = validateBookDraft({
      bookMode: "verbatim_prose",
      characters: BASE_CHARACTERS,
      chapters: [sanitized.chapter],
      genre: ["Tragedy"],
    });
    expect(afterReport.passed).toBe(true);
    expect(afterReport.totalErrors).toBe(0);
    expect(afterReport.failingChapterIds).toEqual([]);
  });

  it("flags substantive defects (low prose retention, missing modernText, missing Editorial Note, unaudited genre)", () => {
    const verseChapter: Chapter = {
      id: 1,
      title: "The Watch on the Battlements",
      scenes: [
        {
          id: "ch1-s0",
          title: "Cold Midnight",
          background: "ramparts",
          dialogue: [{ characterId: "hamlet", text: "Who is there?" }],
        },
      ],
    };

    const verseReport = validateBookDraft({
      bookMode: "early_modern_verse",
      characters: BASE_CHARACTERS,
      chapters: [verseChapter],
      rawChapters: [{ index: 1, wordCount: 500 }],
      genre: ["NotARealAuditedGenre"],
    });
    expect(verseReport.passed).toBe(false);
    const codes = verseReport.issues.map((i) => i.code);
    expect(codes).toContain("MISSING_MODERN_TEXT");
    expect(codes).toContain("LOW_PROSE_RETENTION");
    expect(codes).toContain("UNAUDITED_GENRE");

    const adaptationReport = validateBookDraft({
      bookMode: "editorial_adaptation",
      characters: BASE_CHARACTERS,
      chapters: [verseChapter],
    });
    expect(adaptationReport.issues.map((i) => i.code)).toContain("MISSING_EDITORIAL_NOTE");

    const queueEntries = buildValidationErrorQueueEntries({
      jobId: "job-1",
      novelId: "hamlet",
      title: "Hamlet",
      author: "William Shakespeare",
      bookMode: "early_modern_verse",
      stage: "validate",
      issues: verseReport.issues,
    });
    expect(queueEntries.length).toBeGreaterThanOrEqual(3);
    expect(queueEntries.every((e) => e.jobId === "job-1" && e.kind === "validation")).toBe(true);
  });
});
