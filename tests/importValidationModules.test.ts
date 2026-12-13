import { describe, expect, it } from "vitest";
import type { Chapter, Character } from "../src/types.ts";
import {
  resolveChaptersNeedingRevalidation,
  validateAbridgedChapterModule,
  validateBookDraft,
  validateBookDraftModular,
  validateCharactersModule,
  validateMetadataModule,
  validateUnabridgedChapterModule,
  computeValidCharacterIdsHash,
} from "../server/importValidationModules.ts";

function makeCharacters(): Record<string, Character> {
  return {
    narrator: {
      id: "narrator",
      name: "Narrator",
      gender: "male",
      description: "Warm literary narrator with measured cadence.",
      voiceId: "21m00Tcm4TlvDq8ikWAM",
      voiceName: "Rachel Classic",
    },
    alice: {
      id: "alice",
      name: "Alice",
      gender: "female",
      description: "Curious young traveler with bright, expressive delivery.",
      voiceId: "EXAVITQu4vr4xnSDxMaL",
      voiceName: "Bella Bright",
    },
  };
}

function makeChapter(id: number, overrides?: Partial<Chapter>): Chapter {
  return {
    id,
    title: id === 1 ? "Down the Rabbit Hole" : id === 2 ? "The Pool of Tears" : "A Caucus Race",
    scenes: [
      {
        id: `ch${id}_s1`,
        title: id === 1 ? "The Golden Key" : id === 2 ? "Shrinking Fast" : "The Wet Shore",
        background: "forest",
        dialogue: [
          {
            characterId: "narrator",
            text: "The afternoon sun slanted across the meadow as the white rabbit checked his pocket watch.",
          },
          {
            characterId: "alice",
            text: "Oh dear, I must follow him before he vanishes down the hedge.",
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("Modular batch import validation engine", () => {
  it("runs individual validation modules independently", () => {
    const characters = makeCharacters();
    const charRes = validateCharactersModule({
      characters: {
        ...characters,
        bad: {
          id: "bad",
          name: "Bad",
          gender: "unknown" as any,
          description: "A 14-years-old courier.",
        },
      },
      requireAssignedVoices: true,
    });
    expect(charRes.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining([
        "INVALID_CHARACTER_GENDER",
        "HYPHENATED_AGE_DESCRIPTOR",
        "MISSING_VOICE_ID",
        "MISSING_VOICE_NAME",
      ]),
    );

    const metaRes = validateMetadataModule({
      shortOverview: "Pulitzer winner.",
      genre: ["Literary Fiction", "Made Up Genre"],
    });
    expect(metaRes.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["OVERVIEW_WORD_COUNT", "OVERVIEW_BOILERPLATE", "UNAUDITED_GENRE"]),
    );

    const chRes = validateUnabridgedChapterModule({
      chapter: makeChapter(1, { title: "Chapter 1: Bad Title" }),
      expectedChapterId: 1,
      bookMode: "classic_public_domain",
      validCharIds: new Set(Object.keys(characters)),
      validCharIdsHash: computeValidCharacterIdsHash(characters),
      totalChapters: 3,
    });
    expect(chRes.failing).toBe(true);
    expect(chRes.issues.map((i) => i.code)).toContain("NUMERAL_CHAPTER_TITLE");

    const abrRes = validateAbridgedChapterModule({
      chapter: makeChapter(1, {
        scenes: [
          {
            id: "ab1_s1",
            title: "Scene 1",
            background: "forest",
            dialogue: [{ characterId: "ghost", text: "Who goes there?" }],
          },
        ],
      }),
      expectedChapterId: 1,
      bookMode: "classic_public_domain",
      validCharIds: new Set(Object.keys(characters)),
      validCharIdsHash: computeValidCharacterIdsHash(characters),
    });
    expect(abrRes.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["NUMERAL_SCENE_TITLE", "ABRIDGED_UNKNOWN_CHARACTER_ID"].map((c) =>
        c === "NUMERAL_SCENE_TITLE" ? "ABRIDGED_NUMERAL_SCENE_TITLE" : c,
      )),
    );
  });

  it("reuses unchanged modules and chapters on revalidation without rerunning them", () => {
    const characters = makeCharacters();
    const chapters = [
      makeChapter(1),
      makeChapter(2, { title: "Chapter 2: Broken Title" }),
      makeChapter(3),
    ];
    const abridged = [makeChapter(1), makeChapter(2), makeChapter(3)];
    const shortOverview = "A curious girl falls down a rabbit hole into a surreal realm.";
    const genre = ["Fantasy", "Literary Fiction"];

    // Pass 1: initial full validation
    const first = validateBookDraftModular({
      bookMode: "classic_public_domain",
      characters,
      chapters,
      abridgedChapters: abridged,
      shortOverview,
      genre,
    });

    expect(first.report.passed).toBe(false);
    expect(first.report.failingChapterIds).toEqual([2]);
    expect(first.report.moduleStats?.chaptersValidated).toEqual([1, 2, 3]);
    expect(first.report.moduleStats?.chaptersReused).toEqual([]);
    expect(first.report.moduleStats?.modulesRun).toEqual(
      expect.arrayContaining(["characters", "metadata", "chapters", "abridged", "cross_chapter"]),
    );

    // Repair ONLY chapter 2
    const repairedChapters = [
      chapters[0],
      makeChapter(2, { title: "The Pool of Tears" }),
      chapters[2],
    ];

    // Pass 2: incremental revalidation reuses characters, metadata, abridged, and chapters 1 & 3
    const second = validateBookDraftModular({
      bookMode: "classic_public_domain",
      characters,
      chapters: repairedChapters,
      abridgedChapters: abridged,
      shortOverview,
      genre,
      previousCache: first.cache,
      previousRepairedChapterIds: [2],
      repairRoundsUsed: 1,
    });

    expect(second.report.passed).toBe(true);
    expect(second.report.totalErrors).toBe(0);
    expect(second.report.moduleStats?.chaptersValidated).toEqual([2]);
    expect(second.report.moduleStats?.chaptersReused).toEqual([1, 3]);
    expect(second.report.moduleStats?.abridgedChaptersValidated).toEqual([]);
    expect(second.report.moduleStats?.abridgedChaptersReused).toEqual([1, 2, 3]);
    expect(second.report.moduleStats?.modulesReused).toEqual(
      expect.arrayContaining(["characters", "metadata", "abridged"]),
    );
    expect(second.report.moduleStats?.modulesRun).toEqual(["chapters", "cross_chapter"]);

    // Verify 100% parity with a fresh full validation
    const fullFresh = validateBookDraft({
      bookMode: "classic_public_domain",
      characters,
      chapters: repairedChapters,
      abridgedChapters: abridged,
      shortOverview,
      genre,
      previousRepairedChapterIds: [2],
      repairRoundsUsed: 1,
    });
    expect(second.report.passed).toBe(fullFresh.passed);
    expect(second.report.totalErrors).toBe(fullFresh.totalErrors);
    expect(second.report.totalWarnings).toBe(fullFresh.totalWarnings);
    expect(second.report.issues).toEqual(fullFresh.issues);
  });

  it("supports sparse revalidation so untouched chapters do not even need to be loaded from S3", () => {
    const characters = makeCharacters();
    const chapters = [
      makeChapter(1),
      makeChapter(2, { title: "Chapter 2: Broken" }),
      makeChapter(3),
    ];

    const first = validateBookDraftModular({
      bookMode: "classic_public_domain",
      characters,
      chapters,
      shortOverview: "A curious girl explores a hidden subterranean wonderland of riddles.",
      genre: ["Fantasy"],
    });

    // Determine which chapters actually need to be loaded from storage after repairing chapter 2
    const loadPlan = resolveChaptersNeedingRevalidation({
      totalChapters: 3,
      includeAbridged: false,
      bookMode: "classic_public_domain",
      characters,
      previousCache: first.cache,
      dirtyChapterIds: [2],
    });

    expect(loadPlan.unabridgedChapterIdsToLoad).toEqual([2]);
    expect(loadPlan.reusableUnabridgedChapterIds).toEqual([1, 3]);

    // Pass ONLY chapter 2 in sparse `chaptersById` (simulating zero S3 reads for chapters 1 and 3)
    const repairedCh2 = makeChapter(2, { title: "The Pool of Tears" });
    const sparseReval = validateBookDraftModular({
      bookMode: "classic_public_domain",
      characters,
      chaptersById: { 2: repairedCh2 },
      totalChapters: 3,
      shortOverview: "A curious girl explores a hidden subterranean wonderland of riddles.",
      genre: ["Fantasy"],
      previousCache: first.cache,
      dirtyChapterIds: [2],
    });

    expect(sparseReval.report.passed).toBe(true);
    expect(sparseReval.report.moduleStats?.chaptersValidated).toEqual([2]);
    expect(sparseReval.report.moduleStats?.chaptersReused).toEqual([1, 3]);
    expect(Object.keys(sparseReval.cache.chaptersById).map(Number).sort()).toEqual([1, 2, 3]);
  });

  it("recomputes cross-chapter invariants (duplicate scene IDs & silent cast) accurately from cached summaries", () => {
    const characters = {
      ...makeCharacters(),
      hatter: {
        id: "hatter",
        name: "Mad Hatter",
        gender: "male" as const,
        description: "Eccentric host of an endless tea party.",
      },
    };
    const ch1 = makeChapter(1);
    const ch2 = makeChapter(2);

    const first = validateBookDraftModular({
      bookMode: "classic_public_domain",
      characters,
      chapters: [ch1, ch2],
    });
    // hatter has 0 dialogue lines -> SILENT_CAST_MEMBERS warning
    expect(first.report.issues.map((i) => i.code)).toContain("SILENT_CAST_MEMBERS");

    // Mutate ONLY ch2 so it collides with ch1's scene ID AND gives hatter a line
    const mutatedCh2: Chapter = {
      ...ch2,
      scenes: [
        {
          ...ch2.scenes[0],
          id: "ch1_s1", // collides with cached ch1!
          dialogue: [
            ...ch2.scenes[0].dialogue,
            { characterId: "hatter", text: "Why is a raven like a writing desk?" },
          ],
        },
      ],
    };

    const second = validateBookDraftModular({
      bookMode: "classic_public_domain",
      characters,
      chaptersById: { 2: mutatedCh2 },
      totalChapters: 2,
      previousCache: first.cache,
      dirtyChapterIds: [2],
    });

    expect(second.report.moduleStats?.chaptersReused).toEqual([1]);
    expect(second.report.moduleStats?.chaptersValidated).toEqual([2]);
    // Cross-chapter duplicate scene ID caught even though ch1 was reused from cache!
    expect(second.report.issues.map((i) => i.code)).toContain("DUPLICATE_SCENE_ID");
    expect(second.report.failingChapterIds).toEqual([2]);
    // Silent cast warning cleared because aggregated speakerCounts now include hatter!
    expect(second.report.issues.map((i) => i.code)).not.toContain("SILENT_CAST_MEMBERS");
  });
});
