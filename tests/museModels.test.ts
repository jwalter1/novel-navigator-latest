import { afterEach, describe, expect, it, vi } from "vitest";
import {
  callOpenAiTextModel,
  getMetaApiKey,
  resolveEffectiveTextModel,
  setTextAiModelSettingsInMemory,
  streamOpenAiTextModel,
} from "../server/textAiModelConfig";
import { calculateApiCost, instrumentGenAI } from "../server/apiCostTracker";
import { generateMetaMuseImage } from "../server/externalImageProviders";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setTextAiModelSettingsInMemory({
    defaultTextModel: "gemini-4-hydrogen",
    importPipelineTextModel: "inherit",
  });
});

describe("Meta Muse models", () => {
  it("routes selected text calls to Meta and requests Ember 1.1 at max reasoning", async () => {
    vi.stubEnv("META_MUSE_TOKEN", "test-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
    })));
    vi.stubGlobal("fetch", fetchMock);
    setTextAiModelSettingsInMemory({ defaultTextModel: "muse-ember-1.1" });
    const genai = instrumentGenAI({ models: { generateContent: vi.fn() } } as never);

    const result = await genai.models.generateContent({ model: "gemini-4-hydrogen", contents: "hello" });
    expect(result.text).toBe("ok");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.meta.ai/v1/chat/completions");
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      model: "muse-ember-1.1",
      reasoning_effort: "max",
      messages: [{ role: "user", content: "hello" }],
    });
    expect(resolveEffectiveTextModel({
      requestedModel: "gemini-4-hydrogen", inImport: false, searchGrounded: true, imageCall: false,
    }).provider).toBe("gemini");
  });

  it("fails explicitly when a selected Muse model lacks credentials", async () => {
    vi.stubEnv("META_MUSE_TOKEN", "");
    vi.stubEnv("META_API_KEY", "");
    vi.stubEnv("MODEL_API_KEY", "");
    vi.stubEnv("meta_muse_token", "");
    await expect(callOpenAiTextModel({ contents: "hello" }, "muse-ember-1.1", "meta"))
      .rejects.toThrow("META_MUSE_TOKEN or META_API_KEY is not configured");
    vi.stubEnv("meta_muse_token", "lower-token");
    expect(getMetaApiKey()).toBe("lower-token");
    vi.stubEnv("MODEL_API_KEY", "model-token");
    expect(getMetaApiKey()).toBe("model-token");
  });

  it("streams Muse text and usage from the Meta endpoint", async () => {
    vi.stubEnv("META_MUSE_TOKEN", "test-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: {"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6},"choices":[]}\n\ndata: [DONE]\n\n',
    ));
    vi.stubGlobal("fetch", fetchMock);
    const chunks = [];
    for await (const chunk of streamOpenAiTextModel({ contents: "hello" }, "muse-spark-1.3", "meta")) {
      chunks.push(chunk);
    }
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.meta.ai/v1/chat/completions");
    expect(chunks[0].text).toBe("Hello");
    expect(chunks[1].usageMetadata?.totalTokenCount).toBe(6);
  });

  it("uses the documented Image 2 edit endpoint and preserves references", async () => {
    vi.stubEnv("META_MUSE_TOKEN", "test-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: "a".repeat(80) }],
    })));
    vi.stubGlobal("fetch", fetchMock);
    const result = await generateMetaMuseImage({
      prompt: "A library",
      model: "muse-image-2.0",
      aspectRatio: "16:9",
      referenceImages: [{ role: "style", base64: "YWJj", mimeType: "image/png" }],
    });
    expect(result.model).toBe("muse-image-2.0");
    expect(result.appliedReferencesCount).toBe(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.meta.ai/v1/images/edits");
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      model: "muse-image-2.0",
      size: "1280x720",
      images: [{ image_url: "data:image/png;base64,YWJj" }],
    });
  });

  it("uses the Image 1 generation endpoint with built-in search and shell disabled", async () => {
    vi.stubEnv("META_MUSE_TOKEN", "test-token");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{ b64_json: "a".repeat(80) }],
    })));
    vi.stubGlobal("fetch", fetchMock);
    await generateMetaMuseImage({ prompt: "A library", model: "muse-image-1.0" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.meta.ai/v1/images/generations");
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      model: "muse-image-1.0",
      tool_enablement: { enable_web_search: false, enable_image_search: false, enable_shell: false },
    });
  });

  it("applies Ember 1.0 long-context rates", () => {
    const cost = calculateApiCost({
      model: "muse-ember-1.0", provider: "meta", inputTokens: 200_001, cachedInputTokens: 0,
      outputTokens: 1000, thinkingTokens: 0, toolPromptTokens: 0, imageCount: 0,
      videoSeconds: 0, characterCount: 0, searchGrounded: false, status: "success",
    });
    expect(cost.inputCostUsd).toBeCloseTo(0.0600003);
    expect(cost.outputCostUsd).toBeCloseTo(0.0015);
  });
});
