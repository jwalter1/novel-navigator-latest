import { describe, expect, it, vi } from "vitest";
import {
  buildValidationErrorQueueEntries,
  generateCharacterSpriteWithGemini,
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

  it("rewrites trademarked character sprite prompts and retries when Gemini returns no image bytes", async () => {
    const rewrittenPrompt =
      "1980s East Asian ink-wash portrait of a serene antique stitched honey-colored stuffed woodland bear with gentle eyes against a warm misty parchment backdrop, head-and-shoulders 3:4 portrait, no text.";
    const fakeImageBytes = Buffer.from("fake-sprite-jpeg-bytes");
    const generateContent = vi
      .fn()
      // 1st call: primary image generation blocked / returns no image bytes
      .mockResolvedValueOnce({
        candidates: [{ finishReason: "IMAGE_OTHER", content: { parts: [] } }],
      })
      // 2nd call: gemini-4-hydrogen rewrites prompt stripping proper nouns/trademarks
      .mockResolvedValueOnce({
        text: rewrittenPrompt,
      })
      // 3rd call: rewritten image generation succeeds
      .mockResolvedValueOnce({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                {
                  inlineData: {
                    data: fakeImageBytes.toString("base64"),
                    mimeType: "image/jpeg",
                  },
                },
              ],
            },
          },
        ],
      });

    const mockGAI = { models: { generateContent } } as unknown as Parameters<
      typeof generateCharacterSpriteWithGemini
    >[0]["gAI"];

    const result = await generateCharacterSpriteWithGemini({
      gAI: mockGAI,
      title: "The Tao of Pooh",
      novelId: "the-tao-of-pooh",
      stylePrompt:
        "1980s editorial illustration blending traditional East Asian ink-wash minimalism with warm storybook charm.",
      character: {
        id: "winnie_the_pooh",
        name: "Winnie-the-Pooh",
        gender: "male",
        description: "A gentle, unhurried bear who embodies effortless harmony.",
      } as Character,
    });

    expect(generateContent).toHaveBeenCalledTimes(3);
    // Rewrite call asks to strip trademarked names & proper nouns
    expect(String(generateContent.mock.calls[1][0].contents)).toContain("Remove ALL proper nouns");
    // Retry image call uses the rewritten safe prompt
    expect(generateContent.mock.calls[2][0].contents).toEqual({
      parts: [{ text: rewrittenPrompt }],
    });
    expect(result.prompt).toBe(rewrittenPrompt);
    expect(result.buffer.length).toBeGreaterThan(0);
    expect(result.contentType).toMatch(/^image\//);
  });
});
