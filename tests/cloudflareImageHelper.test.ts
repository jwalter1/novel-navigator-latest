import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_CLOUDFLARE_IMAGE_MODEL,
  generateCloudflareWorkersAiImage,
  getCloudflareImageConfig,
  isCloudflareWorkersAiConfigured,
} from "../server/cloudflareImageHelper.ts";
import { calculateApiCost, resolveModelPricing } from "../server/apiCostTracker.ts";
import { generateCharacterSpriteWithGemini } from "../server/importHarness.ts";

const ENV_KEYS = [
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_WORKERS_AI_IMAGE_MODEL",
  "CLOUDFLARE_WORKERS_AI_STEPS",
  "CLOUDFLARE_IMAGE_ENABLED",
] as const;

describe("Cloudflare Workers AI image generation", () => {
  const savedEnv: Record<string, string | undefined> = {};
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("validates configuration, rejects malformed account IDs, and respects CLOUDFLARE_IMAGE_ENABLED=false", () => {
    expect(isCloudflareWorkersAiConfigured()).toBe(false);

    process.env.CLOUDFLARE_ACCOUNT_ID = "abc1234567890def";
    process.env.CLOUDFLARE_API_TOKEN = "cf_test_token_secret";
    expect(isCloudflareWorkersAiConfigured()).toBe(true);
    expect(getCloudflareImageConfig()).toEqual({
      accountId: "abc1234567890def",
      apiToken: "cf_test_token_secret",
      model: DEFAULT_CLOUDFLARE_IMAGE_MODEL,
      steps: 4,
    });

    // Reject path-injection / malformed account ID
    process.env.CLOUDFLARE_ACCOUNT_ID = "../../evil/path";
    expect(isCloudflareWorkersAiConfigured()).toBe(false);

    // Respect explicit disable toggle
    process.env.CLOUDFLARE_ACCOUNT_ID = "abc1234567890def";
    process.env.CLOUDFLARE_IMAGE_ENABLED = "false";
    expect(isCloudflareWorkersAiConfigured()).toBe(false);

    // Clamp steps and sanitize model
    delete process.env.CLOUDFLARE_IMAGE_ENABLED;
    process.env.CLOUDFLARE_WORKERS_AI_STEPS = "99";
    process.env.CLOUDFLARE_WORKERS_AI_IMAGE_MODEL = "../bad-model";
    expect(getCloudflareImageConfig()).toEqual({
      accountId: "abc1234567890def",
      apiToken: "cf_test_token_secret",
      model: DEFAULT_CLOUDFLARE_IMAGE_MODEL,
      steps: 8,
    });
  });

  it("sends a valid FLUX.1 Schnell payload without width/height and clamps prompt length", async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "cfaccount12345678";
    process.env.CLOUDFLARE_API_TOKEN = "cf_secret_token_xyz";

    const fakeImageB64 = Buffer.from("fake-jpeg-payload").toString("base64");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          errors: [],
          messages: [],
          result: { image: fakeImageB64 },
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    globalThis.fetch = fetchMock as typeof fetch;

    const longPrompt = "A classic pastoral watercolor painting of rolling hills. ".repeat(60);
    const result = await generateCloudflareWorkersAiImage({
      prompt: longPrompt,
      aspectRatio: "1:1",
      steps: 12,
      seed: 42,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(
      "https://api.cloudflare.com/client/v4/accounts/cfaccount12345678/ai/run/@cf/black-forest-labs/flux-1-schnell",
    );
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer cf_secret_token_xyz",
    );

    const parsedBody = JSON.parse(String(init?.body));
    expect(parsedBody.steps).toBe(8);
    expect(parsedBody.seed).toBe(42);
    expect(parsedBody.width).toBeUndefined();
    expect(parsedBody.height).toBeUndefined();
    expect(parsedBody.prompt.length).toBeLessThanOrEqual(2000);

    expect(result.base64).toBe(fakeImageB64);
    expect(result.model).toBe(DEFAULT_CLOUDFLARE_IMAGE_MODEL);
  });

  it("redacts API token and account ID from Cloudflare error messages", async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "cfaccount98765432";
    process.env.CLOUDFLARE_API_TOKEN = "super_secret_cf_token_999";

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          errors: [
            {
              message:
                "Auth failed for account cfaccount98765432 with token super_secret_cf_token_999",
            },
          ],
        }),
        {
          status: 401,
          headers: { "content-type": "application/json" },
        },
      ),
    ) as typeof fetch;

    await expect(
      generateCloudflareWorkersAiImage({ prompt: "Warm library interior" }),
    ).rejects.toThrow(/\[REDACTED_TOKEN\]/);

    try {
      await generateCloudflareWorkersAiImage({ prompt: "Warm library interior" });
    } catch (err: any) {
      expect(String(err.message)).not.toContain("super_secret_cf_token_999");
      expect(String(err.message)).not.toContain("cfaccount98765432");
    }
  });

  it("resolves accurate Cloudflare FLUX.1 Schnell pricing in apiCostTracker", () => {
    const pricing = resolveModelPricing(DEFAULT_CLOUDFLARE_IMAGE_MODEL, "cloudflare");
    expect(pricing.provider).toBe("cloudflare");
    expect(pricing.perImage).toBeCloseTo(0.0006, 6);

    const cost = calculateApiCost({
      model: DEFAULT_CLOUDFLARE_IMAGE_MODEL,
      provider: "cloudflare",
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      toolPromptTokens: 0,
      imageCount: 10,
      videoSeconds: 0,
      characterCount: 0,
      searchGrounded: false,
      status: "success",
    });
    expect(cost.mediaCostUsd).toBeCloseTo(0.006, 6);
    expect(cost.totalCostUsd).toBeCloseTo(0.006, 6);
  });

  it("uses Cloudflare Workers AI for character sprites when configured and falls back to Gemini on error", async () => {
    process.env.CLOUDFLARE_ACCOUNT_ID = "cfaccount12345678";
    process.env.CLOUDFLARE_API_TOKEN = "cf_secret_token_xyz";

    const cfImageB64 = Buffer.from("cf-sprite-bytes").toString("base64");
    const geminiImageB64 = Buffer.from("gemini-sprite-bytes").toString("base64");

    const geminiGenerateContent = vi.fn().mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [{ inlineData: { data: geminiImageB64, mimeType: "image/jpeg" } }],
          },
        },
      ],
    });
    const fakeGAI = { models: { generateContent: geminiGenerateContent } } as any;

    const testCharacter = {
      id: "hero",
      name: "Elizabeth Bennet",
      description: "Quick-witted young Regency woman in a warm muslin gown.",
      gender: "female" as const,
      sprite: "",
      voice: "female",
    };

    // 1. Happy path: Cloudflare succeeds -> Gemini is not called
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ success: true, result: { image: cfImageB64 } }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ) as typeof fetch;

    const cfRes = await generateCharacterSpriteWithGemini({
      gAI: fakeGAI,
      title: "Pride and Prejudice",
      stylePrompt: "Regency watercolor portrait",
      character: testCharacter,
      novelId: "pride-and-prejudice",
    });
    expect(cfRes.provider).toBe("cloudflare");
    expect(cfRes.buffer.length).toBeGreaterThan(0);
    expect(geminiGenerateContent).not.toHaveBeenCalled();

    // 2. Fallback path: Cloudflare returns 500 -> automatically falls back to Gemini
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ success: false, errors: [{ message: "Workers AI overloaded" }] }),
        { status: 500, headers: { "content-type": "application/json" } },
      ),
    ) as typeof fetch;

    const fallbackRes = await generateCharacterSpriteWithGemini({
      gAI: fakeGAI,
      title: "Pride and Prejudice",
      stylePrompt: "Regency watercolor portrait",
      character: testCharacter,
      novelId: "pride-and-prejudice",
    });
    expect(fallbackRes.provider).toBe("gemini");
    expect(fallbackRes.buffer.length).toBeGreaterThan(0);
    expect(geminiGenerateContent).toHaveBeenCalledTimes(1);
  });
});
