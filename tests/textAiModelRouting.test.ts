import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureTextAiModelSettingsS3,
  convertGeminiParamsToOpenAiPayload,
  getTextAiModelSettings,
  refreshTextAiModelSettingsIfStale,
  resolveEffectiveTextModel,
  setTextAiModelSettingsInMemory,
  unwrapOpenAiTopLevelArrayResponse,
} from "../server/textAiModelConfig";
import { instrumentGenAI, resolveModelPricing } from "../server/apiCostTracker";
import { runWithImportContext } from "../server/importQuotaGuard";
import {
  normalizeChapterConcurrency,
  normalizeImportMaxInstances,
  resolveEffectiveChapterBatchSize,
} from "../server/bookImportPipeline";
import { estimateImportCost } from "../src/lib/importCostEstimator";

describe("Text AI Model Settings & gpt-6-luna routing", () => {
  const prevOpenAiKey = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gemini-4-hydrogen",
      importPipelineTextModel: "inherit",
    });
  });

  afterEach(() => {
    configureTextAiModelSettingsS3(null);
    vi.useRealTimers();
    if (prevOpenAiKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = prevOpenAiKey;
    }
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gemini-4-hydrogen",
      importPipelineTextModel: "inherit",
    });
  });

  it("routes standard text calls to gpt-6-luna when selected and OPENAI_API_KEY is set", () => {
    process.env.OPENAI_API_KEY = "sk-test-key";
    setTextAiModelSettingsInMemory({ defaultTextModel: "gpt-6-luna" });

    const res = resolveEffectiveTextModel({
      requestedModel: "gemini-4-hydrogen",
      inImport: false,
      searchGrounded: false,
      imageCall: false,
    });
    expect(res).toEqual({ provider: "openai", model: "gpt-6-luna", overridden: true });
  });

  it("falls back safely to Gemini if gpt-6-luna is selected without OPENAI_API_KEY", () => {
    delete process.env.OPENAI_API_KEY;
    setTextAiModelSettingsInMemory({ defaultTextModel: "gpt-6-luna" });

    const res = resolveEffectiveTextModel({
      requestedModel: "gemini-4-hydrogen",
      inImport: false,
      searchGrounded: false,
      imageCall: false,
    });
    expect(res).toEqual({ provider: "gemini", model: "gemini-4-hydrogen", overridden: false });
  });

  it("applies Book Import Pipeline override independently of defaultTextModel", () => {
    process.env.OPENAI_API_KEY = "sk-test-key";
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gemini-4-hydrogen",
      importPipelineTextModel: "gpt-6-luna",
    });

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: false,
        searchGrounded: false,
        imageCall: false,
      }),
    ).toEqual({ provider: "gemini", model: "gemini-4-hydrogen", overridden: false });

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: true,
        searchGrounded: false,
        imageCall: false,
      }),
    ).toEqual({ provider: "openai", model: "gpt-6-luna", overridden: true });
  });

  it("never overrides image, TTS, or Google Search grounded calls", () => {
    process.env.OPENAI_API_KEY = "sk-test-key";
    setTextAiModelSettingsInMemory({ defaultTextModel: "gpt-6-luna" });

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: true,
        searchGrounded: true,
        imageCall: false,
      }).provider,
    ).toBe("gemini");

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-3.1-flash-lite-image",
        inImport: true,
        searchGrounded: false,
        imageCall: true,
      }).provider,
    ).toBe("gemini");

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-3.8-flash-lite-tts",
        inImport: false,
        searchGrounded: false,
        imageCall: false,
      }).provider,
    ).toBe("gemini");
  });

  it("converts Gemini generateContent params into OpenAI Chat Completions JSON payload", () => {
    const payload = convertGeminiParamsToOpenAiPayload(
      {
        contents: [
          { role: "user", parts: [{ text: "Translate 'Hello' to Greek." }] },
        ],
        config: {
          systemInstruction: "You are a literary translator.",
          responseMimeType: "application/json",
          temperature: 0.2,
          maxOutputTokens: 512,
        },
      },
      "gpt-6-luna",
    );

    expect(payload.model).toBe("gpt-6-luna");
    expect(payload.temperature).toBeUndefined();
    expect(payload.max_completion_tokens).toBe(512);
    expect(payload.response_format).toEqual({ type: "json_object" });
    expect(payload.messages[0].role).toBe("system");
    expect(payload.messages[0].content).toContain("literary translator");
    expect(payload.messages[1]).toEqual({
      role: "user",
      content: "Translate 'Hello' to Greek.",
    });

    const solPayload = convertGeminiParamsToOpenAiPayload(
      { contents: "Summarize", config: { temperature: 0.1 } },
      "gpt-6.2-sol",
    );
    expect(solPayload.model).toBe("gpt-6.2-sol");
    expect(solPayload.temperature).toBeUndefined();
  });

  it("resolves gpt-6-luna pricing accurately in apiCostTracker", () => {
    const pricing = resolveModelPricing("gpt-6-luna", "openai");
    expect(pricing.model).toBe("gpt-6-luna");
    expect(pricing.inputPer1M).toBe(0.1);
    expect(pricing.outputPer1M).toBe(0.5);
  });

  it("routes standard text calls and import overrides to gpt-6.1-terra when OPENAI_API_KEY is set", () => {
    process.env.OPENAI_API_KEY = "sk-test-key";
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gpt-6.1-terra",
      importPipelineTextModel: "inherit",
    });

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: false,
        searchGrounded: false,
        imageCall: false,
      }),
    ).toEqual({ provider: "openai", model: "gpt-6.1-terra", overridden: true });

    const pricing = resolveModelPricing("gpt-6.1-terra", "openai");
    expect(pricing.model).toBe("gpt-6.1-terra");
    expect(pricing.inputPer1M).toBe(1.0);
    expect(pricing.outputPer1M).toBe(5.0);
  });

  it("routes standard text calls and pricing for gpt-6.2-sol when OPENAI_API_KEY is set", () => {
    process.env.OPENAI_API_KEY = "sk-test-key";
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gpt-6.2-sol",
      importPipelineTextModel: "inherit",
    });

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: false,
        searchGrounded: false,
        imageCall: false,
      }),
    ).toEqual({ provider: "openai", model: "gpt-6.2-sol", overridden: true });

    const pricing = resolveModelPricing("gpt-6.2-sol", "openai");
    expect(pricing.model).toBe("gpt-6.2-sol");
    expect(pricing.inputPer1M).toBe(2.0);
    expect(pricing.outputPer1M).toBe(10.0);
  });

  it("routes standard text calls and pricing for gemini-4-neon on Gemini", () => {
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gemini-4-neon",
      importPipelineTextModel: "inherit",
    });

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: false,
        searchGrounded: false,
        imageCall: false,
      }),
    ).toEqual({ provider: "gemini", model: "gemini-4-neon", overridden: true });

    const pricing = resolveModelPricing("gemini-4-neon", "gemini");
    expect(pricing.model).toBe("gemini-4-neon");
    expect(pricing.inputPer1M).toBe(3.0);
    expect(pricing.outputPer1M).toBe(15.0);
  });

  it("wraps Type.ARRAY schemas for OpenAI json_object and unwraps responses back to arrays", () => {
    const payload = convertGeminiParamsToOpenAiPayload(
      {
        contents: "Extract characters.",
        config: {
          responseMimeType: "application/json",
          responseSchema: { type: "ARRAY", items: { type: "OBJECT" } },
          thinkingConfig: { thinkingLevel: "LOW" },
        },
      },
      "gpt-6.2-sol",
    );

    expect(payload.reasoning_effort).toBe("low");
    expect(payload.response_format).toEqual({ type: "json_object" });
    expect(payload.messages[0].content).toContain('"items"');

    expect(
      JSON.parse(
        unwrapOpenAiTopLevelArrayResponse(JSON.stringify({ items: [{ id: "moses", name: "Moses" }] })),
      ),
    ).toEqual([{ id: "moses", name: "Moses" }]);

    expect(
      JSON.parse(
        unwrapOpenAiTopLevelArrayResponse(
          JSON.stringify({ characters: [{ id: "adam", name: "Adam" }] }),
        ),
      ),
    ).toEqual([{ id: "adam", name: "Adam" }]);
  });

  it("resolves parallel chapter concurrency and keeps editorial_adaptation sequential", () => {
    expect(normalizeChapterConcurrency(undefined)).toBe(4);
    expect(normalizeChapterConcurrency(1)).toBe(2);
    expect(normalizeChapterConcurrency(99)).toBe(8);

    expect(
      resolveEffectiveChapterBatchSize(
        { bookMode: "public_domain_prose", parallelChapters: true, chapterConcurrency: 6 },
        "unabridged",
      ),
    ).toBe(6);

    expect(
      resolveEffectiveChapterBatchSize(
        { bookMode: "public_domain_prose", parallelChapters: false, chapterConcurrency: 6 },
        "unabridged",
      ),
    ).toBe(1);

    expect(
      resolveEffectiveChapterBatchSize(
        { bookMode: "editorial_adaptation", parallelChapters: true, chapterConcurrency: 8 },
        "unabridged",
      ),
    ).toBe(1);

    expect(
      resolveEffectiveChapterBatchSize(
        { bookMode: "public_domain_prose" },
        "unabridged",
      ),
    ).toBe(2);
  });

  it("refreshes S3 model settings with ETag 304 caching and allows an in-process import job to switch models mid-run", async () => {
    let s3Doc = {
      defaultTextModel: "gemini-4-hydrogen",
      importPipelineTextModel: "inherit",
    };
    let s3Etag = '"etag-v1"';
    let s3GetCount = 0;

    const fakeS3Client = {
      send: vi.fn(async (cmd: any) => {
        s3GetCount += 1;
        if (cmd?.input?.IfNoneMatch && cmd.input.IfNoneMatch === s3Etag) {
          const notMod: any = new Error("Not Modified");
          notMod.name = "NotModified";
          notMod.$metadata = { httpStatusCode: 304 };
          throw notMod;
        }
        return {
          ETag: s3Etag,
          Body: (async function* () {
            yield Buffer.from(JSON.stringify(s3Doc), "utf8");
          })(),
        };
      }),
    };

    configureTextAiModelSettingsS3({
      getS3Client: () => fakeS3Client as any,
      getS3Bucket: () => "test-bucket",
    });

    const invokedModels: string[] = [];
    const fakeGenAi = instrumentGenAI({
      models: {
        generateContent: vi.fn(async (params: any) => {
          invokedModels.push(String(params?.model || ""));
          return {
            text: "ok",
            usageMetadata: {
              promptTokenCount: 10,
              candidatesTokenCount: 5,
              totalTokenCount: 15,
            },
          };
        }),
      },
    } as any);

    await runWithImportContext({ jobId: "job-mid-switch", source: "step" }, async () => {
      // First call during import uses initial S3 model (gemini-4-hydrogen)
      await fakeGenAi.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: "Chapter 1",
      });
      expect(invokedModels).toEqual(["gemini-4-hydrogen"]);
      expect(s3GetCount).toBe(1);

      // Immediate second call within TTL does not hit S3 again
      await fakeGenAi.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: "Chapter 2",
      });
      expect(s3GetCount).toBe(1);

      // Force refresh when unchanged returns 304 NotModified and keeps current model
      await refreshTextAiModelSettingsIfStale({ force: true });
      expect(s3GetCount).toBe(2);
      expect(getTextAiModelSettings().importPipelineTextModel).toBe("inherit");

      // Simulate admin updating Text AI Model Settings on another instance (writes new S3 object + ETag)
      s3Doc = {
        defaultTextModel: "gemini-4-hydrogen",
        importPipelineTextModel: "gemini-4-neon",
      };
      s3Etag = '"etag-v2"';

      // Next step force-refreshes S3 -> same in-process import job switches to gemini-4-neon
      await refreshTextAiModelSettingsIfStale({ force: true });
      await fakeGenAi.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: "Chapter 3",
      });
      expect(invokedModels).toEqual([
        "gemini-4-hydrogen",
        "gemini-4-hydrogen",
        "gemini-4-neon",
      ]);

      // Simulate another mid-run update after TTL expires without an explicit force refresh
      s3Doc = {
        defaultTextModel: "gemini-3.5-flash-lite",
        importPipelineTextModel: "inherit",
      };
      s3Etag = '"etag-v3"';

      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 10_000);
      try {
        await fakeGenAi.models.generateContent({
          model: "gemini-4-hydrogen",
          contents: "Chapter 4",
        });
      } finally {
        nowSpy.mockRestore();
      }

      expect(invokedModels).toEqual([
        "gemini-4-hydrogen",
        "gemini-4-hydrogen",
        "gemini-4-neon",
        "gemini-3.5-flash-lite",
      ]);
    });
  });

  it("honors per-job textModelOverride unless server-wide settings are updated more recently", () => {
    process.env.OPENAI_API_KEY = "sk-test-key";
    const jobCreatedAt = Date.parse("2026-12-16T04:00:00.000Z");

    setTextAiModelSettingsInMemory({
      defaultTextModel: "gemini-4-hydrogen",
      importPipelineTextModel: "inherit",
      updatedAt: "2026-12-16T03:00:00.000Z",
    });

    // Job chose gpt-6-luna at the cost estimation window -> uses gpt-6-luna
    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: true,
        searchGrounded: false,
        imageCall: false,
        jobTextModelOverride: "gpt-6-luna",
        jobTextModelSetAt: jobCreatedAt,
      }),
    ).toEqual({ provider: "openai", model: "gpt-6-luna", overridden: true });

    // Admin later updates server-wide Text AI Model Settings -> newer server setting wins mid-import
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gemini-4-hydrogen",
      importPipelineTextModel: "gemini-4-neon",
      updatedAt: "2026-12-16T04:05:00.000Z",
    });

    expect(
      resolveEffectiveTextModel({
        requestedModel: "gemini-4-hydrogen",
        inImport: true,
        searchGrounded: false,
        imageCall: false,
        jobTextModelOverride: "gpt-6-luna",
        jobTextModelSetAt: jobCreatedAt,
      }),
    ).toEqual({ provider: "gemini", model: "gemini-4-neon", overridden: true });
  });

  it("updates cost estimate pricing by selected textModel and normalizes maxInstances", () => {
    const metrics = {
      title: "Sample Novel",
      author: "Author",
      suggestedId: "sample-novel",
      sourceKind: "url" as const,
      detectedBookMode: "public_domain_prose" as const,
      charCount: 120_000,
      wordCount: 20_000,
      chapterCount: 8,
      estimatedDialogs: 300,
      estimatedBookPages: 80,
      estimatedUnabridgedMinutes: 100,
      estimatedAbridgedMinutes: 20,
      chaptersPreview: Array.from({ length: 8 }, (_, idx) => ({
        index: idx + 1,
        title: `Chapter ${idx + 1}`,
        wordCount: 2_500,
        charCount: 15_000,
      })),
    };
    const baseOptions = {
      bookMode: "public_domain_prose" as const,
      includeAbridged: true,
      generateCover: false,
      runCoverCritic: false,
      generateSprites: false,
      autoAssignVoices: false,
      runValidationHarness: true,
      pauseForReview: true,
      indexForSearch: false,
      generateEmbeddings: false,
      parallelChapters: true,
      chapterConcurrency: 4,
    };

    const lunaEstimate = estimateImportCost(metrics, { ...baseOptions, textModel: "gpt-6-luna" });
    const neonEstimate = estimateImportCost(metrics, { ...baseOptions, textModel: "gemini-4-neon" });

    expect(neonEstimate.expectedUsd).toBeGreaterThan(lunaEstimate.expectedUsd * 10);
    expect(lunaEstimate.lineItems.find((i) => i.id === "unabridged")?.modelOrResource).toBe(
      "gpt-6-luna",
    );
    expect(neonEstimate.lineItems.find((i) => i.id === "unabridged")?.modelOrResource).toBe(
      "gemini-4-neon",
    );

    expect(normalizeImportMaxInstances(null)).toBeNull();
    expect(normalizeImportMaxInstances("auto")).toBeNull();
    expect(normalizeImportMaxInstances(1)).toBe(1);
    expect(normalizeImportMaxInstances(4)).toBe(4);
    expect(normalizeImportMaxInstances(99)).toBe(10);
  });
});
