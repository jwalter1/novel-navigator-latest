import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  convertGeminiParamsToOpenAiPayload,
  resolveEffectiveTextModel,
  setTextAiModelSettingsInMemory,
  unwrapOpenAiTopLevelArrayResponse,
} from "../server/textAiModelConfig";
import { resolveModelPricing } from "../server/apiCostTracker";
import {
  normalizeChapterConcurrency,
  resolveEffectiveChapterBatchSize,
} from "../server/bookImportPipeline";

describe("Text AI Model Settings & gpt-6-luna routing", () => {
  const prevOpenAiKey = process.env.OPENAI_API_KEY;

  beforeEach(() => {
    setTextAiModelSettingsInMemory({
      defaultTextModel: "gemini-4-hydrogen",
      importPipelineTextModel: "inherit",
    });
  });

  afterEach(() => {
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
});
