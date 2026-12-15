/**
 * Shared Gemini API upstream error parsing, user-friendly HTTP error formatting,
 * and transient retry helper used across Express route modules.
 */

export interface ParsedGeminiError {
  httpStatus: number;
  apiStatus: string;
  rawMessage: string;
}

export interface FormattedGeminiRouteError {
  statusCode: number;
  error: string;
  message: string;
}

export function parseGeminiUpstreamError(error: any): ParsedGeminiError {
  let httpStatus =
    typeof error?.status === "number"
      ? error.status
      : typeof error?.code === "number"
        ? error.code
        : 500;
  let apiStatus =
    typeof error?.status === "string" ? error.status : "";
  let rawMessage =
    typeof error?.message === "string" ? error.message : String(error || "");

  // Google GenAI SDK often embeds serialized JSON inside error.message
  const jsonStart = rawMessage.indexOf("{");
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart));
      const inner = parsed?.error || parsed;
      if (typeof inner?.code === "number") httpStatus = inner.code;
      if (typeof inner?.status === "string") apiStatus = inner.status;
      if (typeof inner?.message === "string" && inner.message.trim()) {
        rawMessage = inner.message.trim();
      }
    } catch {
      // Keep rawMessage when not valid JSON
    }
  }

  return { httpStatus, apiStatus, rawMessage };
}

export function formatGeminiRouteError(
  error: any,
  fallbackLabel: string,
): FormattedGeminiRouteError {
  const { httpStatus, apiStatus, rawMessage } = parseGeminiUpstreamError(error);
  const lower = rawMessage.toLowerCase();

  if (
    httpStatus === 400 &&
    (apiStatus === "INVALID_ARGUMENT" ||
      lower.includes("api_key_invalid") ||
      lower.includes("api key not valid"))
  ) {
    return {
      statusCode: 400,
      error: fallbackLabel,
      message:
        "Invalid Gemini API key. Please verify GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  if (httpStatus === 403 || apiStatus === "PERMISSION_DENIED") {
    return {
      statusCode: 403,
      error: fallbackLabel,
      message:
        "Gemini API permission denied. Please check your GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  if (
    httpStatus === 402 ||
    lower.includes("prepayment credits") ||
    lower.includes("credits are depleted")
  ) {
    return {
      statusCode: 402,
      error: fallbackLabel,
      message:
        "Gemini API prepayment credits are depleted. Please add billing credits at ai.studio/projects or select a billing-enabled GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  if (httpStatus === 429 || apiStatus === "RESOURCE_EXHAUSTED") {
    if (lower.includes("spending cap") || lower.includes("spend cap")) {
      return {
        statusCode: 429,
        error: fallbackLabel,
        message:
          "Project monthly Gemini spending cap exceeded. Increase your spend cap at ai.studio/spend or switch GEMINI_API_KEY in Settings > Secrets.",
      };
    }
    return {
      statusCode: 429,
      error: fallbackLabel,
      message:
        "Gemini API quota or rate limit exceeded. Please wait a moment or select a billing-enabled API key in Settings > Secrets.",
    };
  }

  if (httpStatus === 404 || apiStatus === "NOT_FOUND") {
    return {
      statusCode: 404,
      error: fallbackLabel,
      message:
        "The configured Gemini model could not be found. Please try again.",
    };
  }

  return {
    statusCode: httpStatus >= 400 && httpStatus < 600 ? httpStatus : 500,
    error: fallbackLabel,
    message: rawMessage || `${fallbackLabel}. Please try again.`,
  };
}

export function isNonRetryableGeminiError(error: any): boolean {
  if (error?.name === "AbortError" || error?.name === "TimeoutError") {
    return true;
  }
  const { httpStatus, apiStatus, rawMessage } = parseGeminiUpstreamError(error);
  const lower = rawMessage.toLowerCase();
  return (
    httpStatus === 400 ||
    httpStatus === 401 ||
    httpStatus === 402 ||
    httpStatus === 403 ||
    httpStatus === 404 ||
    apiStatus === "PERMISSION_DENIED" ||
    apiStatus === "INVALID_ARGUMENT" ||
    apiStatus === "NOT_FOUND" ||
    lower.includes("prepayment") ||
    lower.includes("credits are depleted") ||
    lower.includes("spending cap") ||
    lower.includes("spend cap") ||
    lower.includes("api key not valid")
  );
}

export async function withGeminiRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 400,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err: any) {
      lastError = err;
      if (isNonRetryableGeminiError(err) || attempt === maxAttempts) {
        throw err;
      }

      const backoffMs = baseDelayMs * Math.pow(2, attempt - 1);
      if (backoffMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
  }
  throw lastError;
}
