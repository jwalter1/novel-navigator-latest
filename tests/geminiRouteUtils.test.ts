import { describe, expect, it, vi } from "vitest";
import {
  parseGeminiUpstreamError,
  formatGeminiRouteError,
  isNonRetryableGeminiError,
  withGeminiRetry,
} from "../server/geminiRouteUtils.ts";

describe("geminiRouteUtils", () => {
  it("parses plain errors and embedded GenAI SDK JSON error payloads", () => {
    const plain = parseGeminiUpstreamError({ status: 503, message: "Service unavailable" });
    expect(plain).toEqual({
      httpStatus: 503,
      apiStatus: "",
      rawMessage: "Service unavailable",
    });

    const embedded = parseGeminiUpstreamError(
      new Error(
        'Got status: 429 . {"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded for model"}}',
      ),
    );
    expect(embedded).toEqual({
      httpStatus: 429,
      apiStatus: "RESOURCE_EXHAUSTED",
      rawMessage: "Quota exceeded for model",
    });
  });

  it("formats 400 invalid key, 402 credits, 403 permission, 404 model, 429 spend cap/quota, and 500 fallback cleanly", () => {
    expect(
      formatGeminiRouteError(
        { status: 400, message: "API_KEY_INVALID: API key not valid" },
        "Failed to respond",
      ).statusCode,
    ).toBe(400);

    const credits = formatGeminiRouteError(
      { status: 402, message: "Prepayment credits are depleted" },
      "Failed to respond",
    );
    expect(credits.statusCode).toBe(402);
    expect(credits.message).toMatch(/prepayment credits/i);

    expect(
      formatGeminiRouteError({ status: 403, message: "Forbidden" }, "Failed").statusCode,
    ).toBe(403);

    expect(
      formatGeminiRouteError({ status: 404, message: "Not found" }, "Failed").statusCode,
    ).toBe(404);

    const spendCap = formatGeminiRouteError(
      { status: 429, message: "Project monthly spending cap exceeded" },
      "Failed",
    );
    expect(spendCap.statusCode).toBe(429);
    expect(spendCap.message).toMatch(/spending cap/i);

    const rateLimit = formatGeminiRouteError(
      { status: 429, message: "Too many requests" },
      "Failed",
    );
    expect(rateLimit.statusCode).toBe(429);
    expect(rateLimit.message).toMatch(/quota or rate limit/i);

    const fallback = formatGeminiRouteError(new Error(""), "Custom fallback");
    expect(fallback).toEqual({
      statusCode: 500,
      error: "Custom fallback",
      message: "Custom fallback. Please try again.",
    });
  });

  it("classifies non-retryable vs transient Gemini errors accurately", () => {
    expect(isNonRetryableGeminiError({ status: 400, message: "Bad request" })).toBe(true);
    expect(isNonRetryableGeminiError({ status: 402, message: "Prepayment credits depleted" })).toBe(true);
    expect(isNonRetryableGeminiError({ status: 403, message: "Permission denied" })).toBe(true);
    expect(isNonRetryableGeminiError({ status: 404, message: "Model not found" })).toBe(true);
    expect(isNonRetryableGeminiError({ status: 429, message: "Monthly spend cap hit" })).toBe(true);
    expect(isNonRetryableGeminiError({ status: 503, message: "Temporarily overloaded" })).toBe(false);
    expect(isNonRetryableGeminiError({ status: 429, message: "Rate limit burst" })).toBe(false);
  });

  it("retries transient failures and fails fast on non-retryable errors", async () => {
    let transientCalls = 0;
    const recovered = await withGeminiRetry(
      async () => {
        transientCalls += 1;
        if (transientCalls < 3) {
          throw Object.assign(new Error("Temporary 503"), { status: 503 });
        }
        return "ok";
      },
      3,
      0,
    );
    expect(recovered).toBe("ok");
    expect(transientCalls).toBe(3);

    const fatalOp = vi.fn().mockRejectedValue(
      Object.assign(new Error("API key not valid"), { status: 400 }),
    );
    await expect(withGeminiRetry(fatalOp, 3, 0)).rejects.toThrow("API key not valid");
    expect(fatalOp).toHaveBeenCalledTimes(1);
  });
});
