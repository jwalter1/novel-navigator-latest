import { describe, expect, it } from "vitest";
import {
  applySkipOriginalLanguageToPlan,
  computeDesiredImportActivationInstances,
} from "../server/bookImportPipeline.ts";
import { assertNewImportDoesNotOverwriteExistingBook } from "../server/importPublishing.ts";
import {
  MAX_COMBINED_SOURCE_BYTES,
  MAX_MULTI_VOLUME_URLS,
  MAX_SOURCE_BYTES,
  parseMultiVolumeUrls,
  stitchMultiVolumeChapters,
} from "../server/importSourceFetcher.ts";

describe("multi-volume omnibus source limits and stitching", () => {
  it("raises MAX_SOURCE_BYTES above 6 MB and sets omnibus combined cap", () => {
    expect(MAX_SOURCE_BYTES).toBe(20 * 1024 * 1024);
    expect(MAX_COMBINED_SOURCE_BYTES).toBe(25 * 1024 * 1024);
    expect(MAX_MULTI_VOLUME_URLS).toBe(20);
  });

  it("parses single URL, newline-separated URLs, and sourceUrls arrays in order with deduplication", () => {
    expect(parseMultiVolumeUrls("https://example.org/vol1.epub")).toEqual([
      "https://example.org/vol1.epub",
    ]);

    expect(
      parseMultiVolumeUrls(
        "  https://example.org/vol1.epub \n\n https://example.org/vol2.epub \r\n https://example.org/vol1.epub ",
      ),
    ).toEqual([
      "https://example.org/vol1.epub",
      "https://example.org/vol2.epub",
    ]);

    expect(
      parseMultiVolumeUrls("https://example.org/vol3.epub", [
        "https://example.org/vol1.epub",
        "https://example.org/vol2.epub",
      ]),
    ).toEqual([
      "https://example.org/vol1.epub",
      "https://example.org/vol2.epub",
      "https://example.org/vol3.epub",
    ]);
  });

  it("rejects more than MAX_MULTI_VOLUME_URLS volume URLs", () => {
    const tooMany = Array.from(
      { length: MAX_MULTI_VOLUME_URLS + 1 },
      (_, idx) => `https://example.org/vol-${idx + 1}.epub`,
    );
    expect(() => parseMultiVolumeUrls(undefined, tooMany)).toThrow(/Too many volume URLs/i);
  });

  it("stitches multi-volume chapters sequentially with volume prefixes and combined text", () => {
    const result = stitchMultiVolumeChapters([
      {
        volumeIndex: 1,
        volumeTitle: "Swann's Way",
        sourceUrl: "https://example.org/vol1.epub",
        cleanText: "For a long time I used to go to bed early.",
        chapters: [
          {
            index: 1,
            title: "Combray",
            text: "For a long time I used to go to bed early.",
            wordCount: 10,
            charCount: 42,
          },
          {
            index: 2,
            title: "Swann in Love",
            text: "To admit you to the little nucleus.",
            wordCount: 7,
            charCount: 36,
          },
        ],
      },
      {
        volumeIndex: 2,
        volumeTitle: "Within a Budding Grove",
        sourceUrl: "https://example.org/vol2.epub",
        cleanText: "My mother had been talking to M. de Norpois.",
        chapters: [
          {
            index: 1,
            title: "Madame Swann at Home",
            text: "My mother had been talking to M. de Norpois.",
            wordCount: 9,
            charCount: 44,
          },
          {
            index: 2,
            title: "Vol. 2: Place-Names: The Place",
            text: "We arrived at Balbec.",
            wordCount: 4,
            charCount: 21,
          },
        ],
      },
    ]);

    expect(result.volumeCount).toBe(2);
    expect(result.resolvedUrls).toEqual([
      "https://example.org/vol1.epub",
      "https://example.org/vol2.epub",
    ]);
    expect(result.chapters.map((c) => c.index)).toEqual([1, 2, 3, 4]);
    expect(result.chapters.map((c) => c.title)).toEqual([
      "Vol. 1: Swann's Way — Combray",
      "Vol. 1: Swann's Way — Swann in Love",
      "Vol. 2: Within a Budding Grove — Madame Swann at Home",
      "Vol. 2: Place-Names: The Place",
    ]);
    expect(result.totalWords).toBe(30);
    expect(result.cleanText).toBe(
      "For a long time I used to go to bed early.\n\nMy mother had been talking to M. de Norpois.",
    );
  });
});

describe("parallel import instance activation target calculation", () => {
  it("activates requested maxInstances when parallelChapters is enabled on a multi-chapter book", () => {
    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: true,
        maxInstances: 6,
        chapterConcurrency: 4,
        totalChapters: 20,
        bookMode: "public_domain_prose",
      }),
    ).toBe(6);

    // Bounded by totalChapters when book has fewer chapters than maxInstances
    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: true,
        maxInstances: 8,
        chapterConcurrency: 4,
        totalChapters: 3,
        bookMode: "public_domain_prose",
      }),
    ).toBe(3);

    // Auto (null) uses chapterConcurrency capped at 4
    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: true,
        maxInstances: null,
        chapterConcurrency: 6,
        totalChapters: 20,
        bookMode: "public_domain_prose",
      }),
    ).toBe(4);
  });

  it("stays at 1 instance when parallelChapters is off, maxInstances is 1, or editorial_adaptation", () => {
    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: false,
        maxInstances: 4,
        totalChapters: 20,
      }),
    ).toBe(1);

    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: true,
        maxInstances: 1,
        totalChapters: 20,
      }),
    ).toBe(1);

    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: true,
        maxInstances: 4,
        totalChapters: 20,
        bookMode: "editorial_adaptation",
      }),
    ).toBe(1);
  });

  it("scales multi-book headless batches up to maxInstances or item count", () => {
    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: false,
        maxInstances: 5,
        batchItemCount: 8,
      }),
    ).toBe(5);

    expect(
      computeDesiredImportActivationInstances({
        parallelChapters: false,
        maxInstances: null,
        batchItemCount: 3,
      }),
    ).toBe(3);
  });
});

describe("existing-book overwrite protection for new imports", () => {
  const makeErr = (status: number, message: string) => {
    const err: any = new Error(message);
    err.status = status;
    return err;
  };

  it("blocks new import creation and publishing when novelId already exists in the library", () => {
    const existing = {
      id: "in-search-of-lost-time",
      title: "In Search of Lost Time",
      author: "Marcel Proust",
    };

    expect(() =>
      assertNewImportDoesNotOverwriteExistingBook(existing, {
        novelId: "in-search-of-lost-time",
        isReimport: false,
        phase: "create",
        createHttpError: makeErr,
      }),
    ).toThrow(/already exists in the library/i);

    try {
      assertNewImportDoesNotOverwriteExistingBook(existing, {
        novelId: "in-search-of-lost-time",
        isReimport: false,
        phase: "publish",
        createHttpError: makeErr,
      });
      throw new Error("Expected publish guard to throw");
    } catch (err: any) {
      expect(err.status).toBe(409);
      expect(err.code).toBe("BOOK_ALREADY_IN_LIBRARY");
      expect(err.message).toMatch(/Cannot publish as a new import/i);
    }
  });

  it("allows Reimport mode and non-colliding new book IDs", () => {
    const existing = {
      id: "in-search-of-lost-time",
      title: "In Search of Lost Time",
      author: "Marcel Proust",
    };

    expect(() =>
      assertNewImportDoesNotOverwriteExistingBook(existing, {
        novelId: "in-search-of-lost-time",
        isReimport: true,
        phase: "create",
        createHttpError: makeErr,
      }),
    ).not.toThrow();

    expect(() =>
      assertNewImportDoesNotOverwriteExistingBook(null, {
        novelId: "brand-new-novel",
        isReimport: false,
        phase: "publish",
        createHttpError: makeErr,
      }),
    ).not.toThrow();
  });
});

describe("skip aligning native-language text for in-flight import", () => {
  const makePlan = (overrides: Partial<Parameters<typeof applySkipOriginalLanguageToPlan>[0]> = {}) => ({
    isReimport: false,
    reimportOptions: undefined,
    options: {
      bookMode: "public_domain_prose" as const,
      includeAbridged: true,
      importOriginalLanguageText: true,
      castOriginalLanguageVoices: true,
      generateCover: true,
      runCoverCritic: true,
      generateSprites: true,
      autoAssignVoices: true,
      runValidationHarness: true,
      pauseForReview: true,
      indexForSearch: true,
      generateEmbeddings: false,
      maxChapters: null,
    },
    stage: "original_language" as const,
    stageLabel: "Aligning verbatim French passages (2/10)",
    status: "running" as const,
    error: null,
    originalLanguageStatus: "pending" as const,
    originalLanguageNotes: undefined,
    stageHistory: {},
    logs: [],
    ...overrides,
  });

  it("advances past original_language immediately when currently in that stage", () => {
    const plan = makePlan({ status: "failed", error: "Temporary alignment error" });
    const res = applySkipOriginalLanguageToPlan(plan);
    expect(res).toEqual({ ok: true, advancedStage: true });
    expect(plan.options.importOriginalLanguageText).toBe(false);
    expect(plan.options.castOriginalLanguageVoices).toBe(false);
    expect(plan.originalLanguageStatus).toBe("skipped_by_admin");
    expect(plan.stage).toBe("validate");
    expect(plan.status).toBe("running");
    expect(plan.error).toBeNull();
  });

  it("disables native-language stage ahead of time when still in chapters stage", () => {
    const plan = makePlan({ stage: "chapters", stageLabel: "Structuring chapters" });
    const res = applySkipOriginalLanguageToPlan(plan);
    expect(res).toEqual({ ok: true, advancedStage: false });
    expect(plan.options.importOriginalLanguageText).toBe(false);
    expect(plan.options.castOriginalLanguageVoices).toBe(false);
    expect(plan.originalLanguageStatus).toBe("skipped_by_admin");
    expect(plan.stage).toBe("chapters");
  });

  it("rejects skipping on a native-language-only reimport", () => {
    const plan = makePlan({
      isReimport: true,
      reimportOptions: {
        preserveCover: true,
        preserveThematicBackgrounds: true,
        preserveSpritesAndCharacterIds: true,
        preserveVoices: true,
        cleanStaleAudio: false,
        cleanStaleSceneBackgrounds: false,
        useAdaptiveSourceParser: false,
        nativeLanguageOnly: true,
      },
    });
    const res = applySkipOriginalLanguageToPlan(plan);
    expect(res.ok).toBe(false);
  });
});
