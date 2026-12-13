import { Readable } from "stream";
import zlib from "zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  buildMergedSpriteAssignments,
  buildPublishedCatalogRecord,
  buildPublishedNovelMetadata,
  collectThemeBackgroundKeys,
  publishScratchJobAtomically,
  type ImportPublishingContext,
} from "../server/importPublishing.ts";
import {
  CATALOG_MANIFEST_S3_KEY,
  resetCatalogManifestStateForTests,
} from "../server/importedCatalogManifest.ts";
import { resetReimportAndArchiveStateForTests } from "../server/reimportAndArchiveStore.ts";
import type { BookImportPipelineDeps, ScratchPlanState } from "../server/bookImportPipeline.ts";

const SAVED_DB_ENV: Record<string, string | undefined> = {};
const DB_ENV_KEYS = ["NEON_DATABASE_URL", "DATABASE_URL", "SQL_HOST"];

function createMockS3() {
  const store = new Map<string, Buffer>();
  const client = {
    send: async (command: any) => {
      const name = command?.constructor?.name || "";
      const key = command?.input?.Key as string;
      if (name === "GetObjectCommand") {
        const buf = store.get(key);
        if (!buf) {
          const err: any = new Error("NoSuchKey");
          err.name = "NoSuchKey";
          throw err;
        }
        return { Body: Readable.from([buf]) };
      }
      if (name === "PutObjectCommand") {
        const body = command?.input?.Body;
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ""), "utf8");
        store.set(key, buf);
        return {};
      }
      if (name === "ListObjectsV2Command") {
        const prefix = String(command?.input?.Prefix || "");
        const contents = Array.from(store.keys())
          .filter((k) => k.startsWith(prefix))
          .map((k) => ({ Key: k, LastModified: new Date() }));
        return { Contents: contents, IsTruncated: false };
      }
      return {};
    },
  } as unknown as S3Client;

  return { client, store };
}

function makeTestPlan(overrides?: Partial<ScratchPlanState>): ScratchPlanState {
  return {
    version: 1,
    jobId: "imp_test_publish_01",
    novelId: "test-published-novel",
    title: "The Published Test",
    author: "Ada Author",
    translatedBy: "Clara Translator",
    year: "1892",
    description: "A test literary novel.",
    shortOverview: "Short test overview.",
    stylePrompt: "Oil painting",
    accentColor: "#5c4d3c",
    culture: "English",
    genre: ["Literary Fiction", "Drama"],
    mood: ["Atmospheric"],
    greatestBooksScore: 88,
    greatestAuthorScore: 91,
    goodreadsRating: 4.356,
    goodreadsUrl: "https://www.goodreads.com/book/show/12345",
    originalPageLength: 240,
    wikidataId: "Q12345",
    openLibraryWorkId: "OL123W",
    wikipediaUrl: "https://en.wikipedia.org/wiki/Test_Novel",
    status: "awaiting_review",
    stage: "awaiting_review",
    stageLabel: "Ready",
    progressPercent: 92,
    startedAt: 1_700_000_000_000,
    updatedAt: 1_700_000_001_000,
    finishedAt: null,
    options: {
      bookMode: "literary_novel",
      includeAbridged: true,
      generateCover: true,
      generateSprites: true,
      assignVoices: true,
      indexForSearch: false,
      generateEmbeddings: false,
      pauseForReview: true,
    },
    estimate: {
      estimatedCostUsd: 0.5,
      estimatedInputTokens: 1000,
      estimatedOutputTokens: 1000,
      estimatedImages: 1,
      estimatedDurationSeconds: 10,
      model: "gemini-4-hydrogen",
    } as any,
    actualUsage: {
      inputTokens: 100,
      outputTokens: 200,
      thinkingTokens: 0,
      embeddingTokens: 0,
      imagesGenerated: 1,
      s3PutCount: 0,
      s3BytesUploaded: 0,
      firestoreWrites: 0,
    } as any,
    actualCostUsd: 0,
    logs: [],
    error: null,
    totalChapters: 1,
    completedChapterIndices: [1],
    abridgedCompletedIndices: [1],
    chapterTitles: { 1: "Chapter I" },
    validationReport: null,
    repairedChapterIds: [],
    repairRoundsUsed: 0,
    pendingRepairQueue: [],
    hasCoverDraft: true,
    coverRevision: 1,
    coverCritic: null,
    generatedSpriteIds: ["alice"],
    skippedExistingSpriteIds: [],
    voicesAssigned: 1,
    voiceAuditSummary: null,
    ...overrides,
  };
}

describe("importPublishing pure helpers & atomic publish stage", () => {
  beforeEach(() => {
    for (const k of DB_ENV_KEYS) {
      SAVED_DB_ENV[k] = process.env[k];
      delete process.env[k];
    }
    resetCatalogManifestStateForTests();
    resetReimportAndArchiveStateForTests();
  });

  afterEach(() => {
    for (const k of DB_ENV_KEYS) {
      if (SAVED_DB_ENV[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = SAVED_DB_ENV[k];
      }
    }
  });

  it("collectThemeBackgroundKeys deduplicates, sorts, and filters default/empty keys", () => {
    const keys = collectThemeBackgroundKeys([
      {
        id: 1,
        title: "Ch 1",
        scenes: [
          { id: "s1", title: "S1", background: "parlor", dialogue: [] },
          { id: "s2", title: "S2", background: "default", dialogue: [] },
          { id: "s3", title: "S3", background: "  garden ", dialogue: [] },
          { id: "s4", title: "S4", background: "", dialogue: [] },
          { id: "s5", title: "S5", background: "parlor", dialogue: [] },
        ],
      },
    ]);
    expect(keys).toEqual(["garden", "parlor"]);
  });

  it("buildPublishedNovelMetadata formats modes, Goodreads ratings, estimates, and versions", () => {
    const plan = makeTestPlan({
      options: {
        bookMode: "early_modern_verse",
        includeAbridged: false,
        generateCover: false,
        generateSprites: false,
        assignVoices: false,
        indexForSearch: false,
        generateEmbeddings: false,
        pauseForReview: false,
      },
    });
    const meta = buildPublishedNovelMetadata({
      plan,
      coverImage: "/images/covers/test-published-novel.jpg",
      resolvedHomepage: "https://www.gutenberg.org/ebooks/1",
      resolvedWorkAuthorityIds: {
        wikidataId: "Q12345",
        openLibraryWorkId: "OL123W",
        wikipediaUrl: "https://en.wikipedia.org/wiki/Test_Novel",
      },
      normalizedOriginalPageLength: 240,
      effectiveWordCount: 5000,
      hasAbridged: false,
      nowIso: "2026-12-13T00:00:00.000Z",
    });

    expect(meta.hasModernEnglish).toBe(true);
    expect(meta.sourceType).toBe("public-domain");
    expect(meta.allowedVersions).toEqual(["unabridged"]);
    expect(meta.goodreadsRating).toBe(4.36);
    expect(meta.originalPageLength).toBe(240);
    expect(meta.translatedBy).toBe("Clara Translator");
  });

  it("buildPublishedCatalogRecord clamps/rounds scores and populates counts", () => {
    const plan = makeTestPlan();
    const metadata = buildPublishedNovelMetadata({
      plan,
      coverImage: "/images/covers/test-published-novel.jpg",
      resolvedWorkAuthorityIds: {},
      effectiveWordCount: 1200,
      hasAbridged: true,
      nowIso: "2026-12-13T00:00:00.000Z",
    });
    const rec = buildPublishedCatalogRecord({
      plan,
      metadata,
      pageCounts: {
        abridged: 10,
        unabridged: 20,
        total: 20,
        abridgedBookPages: 2,
        unabridgedBookPages: 4,
      },
      dataVersion: "v123",
      themeBackgroundKeys: ["study"],
      characterCount: 3,
      chapterCount: 1,
      abridgedChapterCount: 1,
      effectiveWordCount: 1200,
      nowIso: "2026-12-13T00:00:00.000Z",
    });

    expect(rec.id).toBe("test-published-novel");
    expect(rec.greatestBooksScore).toBe(88);
    expect(rec.greatestAuthorScore).toBe(91);
    expect(rec.themeBackgroundKeys).toEqual(["study"]);
    expect(rec.wordCount).toBe(1200);
  });

  it("buildMergedSpriteAssignments preserves existing bindings, strips narrator, and merges promoted sprites", () => {
    const merged = buildMergedSpriteAssignments(
      {
        novelId: "test-published-novel",
        chapters: { "1": "bg1" },
        sprites: { narrator: "/bad.jpg", bob: "/bob.jpg" },
      },
      "test-published-novel",
      { alice: "/api/s3/get?key=novels%2Ftest-published-novel%2Fsprites%2Falice.jpg" },
      "2026-12-13T00:00:00.000Z",
    );

    expect(merged.chapters).toEqual({ "1": "bg1" });
    expect(merged.sprites).toEqual({
      bob: "/bob.jpg",
      alice: "/api/s3/get?key=novels%2Ftest-published-novel%2Fsprites%2Falice.jpg",
    });
    expect(merged.updatedAt).toBe("2026-12-13T00:00:00.000Z");
  });

  it("publishScratchJobAtomically promotes cover, datasets, sprites, voice registry, and catalog manifest", async () => {
    const { client, store } = createMockS3();
    const plan = makeTestPlan();

    store.set(
      `import-scratch/${plan.jobId}/characters.json`,
      Buffer.from(
        JSON.stringify({
          alice: {
            id: "alice",
            name: "Alice",
            gender: "female",
            color: "#c27d38",
            voiceId: "voice_alice_1",
            voiceName: "Alice Voice",
            isMain: true,
          },
        }),
        "utf8",
      ),
    );
    const chapterPayload = {
      id: 1,
      title: "Chapter I",
      scenes: [
        {
          id: "s1",
          title: "Opening",
          background: "library",
          dialogue: [
            { characterId: "alice", text: "Hello world from the library." },
            { text: "The fire crackled softly." },
          ],
        },
      ],
    };
    store.set(
      `import-scratch/${plan.jobId}/chapters/ch-0001.json`,
      Buffer.from(JSON.stringify(chapterPayload), "utf8"),
    );
    store.set(
      `import-scratch/${plan.jobId}/abridged/ch-0001.json`,
      Buffer.from(JSON.stringify(chapterPayload), "utf8"),
    );
    store.set(
      `import-scratch/${plan.jobId}/cover-draft.jpg`,
      Buffer.from("fake-cover-jpg"),
    );
    store.set(
      `import-scratch/${plan.jobId}/cover-draft-thumb.jpg`,
      Buffer.from("fake-thumb-jpg"),
    );
    store.set(
      `import-scratch/${plan.jobId}/sprites/alice.jpg`,
      Buffer.from("fake-sprite-jpg"),
    );
    store.set(
      `import-scratch/${plan.jobId}/sprites/alice.json`,
      Buffer.from(JSON.stringify({ prompt: "portrait" })),
    );

    const invalidatedCovers: string[] = [];
    const cachedNovels: string[] = [];
    const deps: BookImportPipelineDeps = {
      getGenAI: () => null,
      getS3Client: () => client,
      getS3Bucket: () => "test-bucket",
      invalidateS3NovelDataCache: () => undefined,
      setCachedS3NovelData: (key) => cachedNovels.push(key),
      invalidateS3CoverCache: (key) => invalidatedCovers.push(key),
      setCachedS3Cover: () => undefined,
      invalidateNovelAssetsBundleCache: () => undefined,
    };

    const activeBookStepLocks = new Map<string, string>();
    const recentCompletedJobs = new Map<string, any>();
    const ctx: ImportPublishingContext = {
      activeBookStepLocks,
      recentCompletedJobs,
      loadScratchPlan: async () => plan,
      saveScratchPlan: async () => undefined,
      appendPlanLog: (p, msg) => p.logs.push(msg),
      recordStageTransition: () => undefined,
      recordPlanErrorAndEnqueue: async (_c, _b, _p, input) => ({
        errorId: "err_1",
        jobId: plan.jobId,
        novelId: plan.novelId,
        title: plan.title,
        author: plan.author,
        kind: input.kind,
        stage: input.stage,
        severity: input.severity,
        code: input.code,
        message: input.message,
        status: "open",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
      listScratchPlansFromS3: async () => [],
      isScratchPlanActivelyRunning: () => false,
      invalidateScratchAndArchivedJob: async () => undefined,
      createHttpError: (status, message) => Object.assign(new Error(message), { status }),
    };

    const snapshot = await publishScratchJobAtomically(deps, plan.jobId, ctx);

    expect(snapshot.status).toBe("completed");
    expect(snapshot.stage).toBe("completed");
    expect(snapshot.result?.coverGenerated).toBe(true);
    expect(snapshot.result?.spritesGenerated).toBe(1);
    expect(snapshot.result?.voiceRegistrySynced).toBe(true);
    expect(invalidatedCovers).toContain(`covers/${plan.novelId}`);
    expect(cachedNovels).toContain(`novel-data/${plan.novelId}/unabridged.json.gz`);
    expect(store.has(`covers/${plan.novelId}.jpg`)).toBe(true);
    expect(store.has(`covers/thumbs/${plan.novelId}.jpg`)).toBe(true);
    expect(store.has(`novels/${plan.novelId}/sprites/alice.jpg`)).toBe(true);
    expect(store.has(`novels/${plan.novelId}/assignments.json`)).toBe(true);
    expect(store.has(CATALOG_MANIFEST_S3_KEY)).toBe(true);
    expect(activeBookStepLocks.size).toBe(0);

    const gzBuf = store.get(`novel-data/${plan.novelId}/unabridged.json.gz`);
    expect(gzBuf).toBeDefined();
    const parsedChapters = JSON.parse(zlib.gunzipSync(gzBuf!).toString("utf8"));
    expect(parsedChapters).toHaveLength(1);
  });

  it("rejects concurrent publish when another job holds the active book lock", async () => {
    const { client } = createMockS3();
    const plan = makeTestPlan();
    const deps: BookImportPipelineDeps = {
      getGenAI: () => null,
      getS3Client: () => client,
      getS3Bucket: () => "test-bucket",
      invalidateS3NovelDataCache: () => undefined,
      setCachedS3NovelData: () => undefined,
      invalidateS3CoverCache: () => undefined,
      setCachedS3Cover: () => undefined,
    };

    const activeBookStepLocks = new Map<string, string>([
      ["test-published-novel", "imp_other_active_job"],
    ]);
    const ctx: ImportPublishingContext = {
      activeBookStepLocks,
      recentCompletedJobs: new Map(),
      loadScratchPlan: async () => plan,
      saveScratchPlan: async () => undefined,
      appendPlanLog: () => undefined,
      recordStageTransition: () => undefined,
      recordPlanErrorAndEnqueue: async () => ({} as any),
      listScratchPlansFromS3: async () => [],
      isScratchPlanActivelyRunning: () => false,
      invalidateScratchAndArchivedJob: async () => undefined,
      createHttpError: (status, message) => Object.assign(new Error(message), { status }),
    };

    await expect(
      publishScratchJobAtomically(deps, plan.jobId, ctx),
    ).rejects.toMatchObject({
      status: 409,
      code: "DUPLICATE_BOOK_ACTIVE",
    });
  });
});
