import { onIdTokenChanged } from "firebase/auth";
import { auth } from "../firebase";
import {
  canUseCdnForFetch,
  isAppApiUrl,
  isCdnFetchCorsConfirmed,
  markCdnFetchCorsResult,
  resolveBackendUrl,
  resolveCdnAssetUrl,
} from "./platform";
import { isAppOffline } from "../services/offlineModeService";

export interface ApiQuotaHeaderSnapshot {
  category: "ai" | "tts";
  limit: number | "unlimited";
  remaining: number | "unlimited";
  resetAt: string | null;
  updatedAt: number;
}

const quotaEmitter = new EventTarget();
let lastQuotaSnapshots: Partial<Record<"ai" | "tts", ApiQuotaHeaderSnapshot>> = {};
let isInstalled = false;
let capturedNativeFetch: typeof globalThis.fetch | null = null;
let apiResponseObserver:
  | ((info: { method: string; url: string; status: number; requestId: string | null }) => void)
  | null = null;

export function setApiResponseObserver(
  fn:
    | ((info: { method: string; url: string; status: number; requestId: string | null }) => void)
    | null,
): void {
  apiResponseObserver = fn;
}

// Strictly in-memory ID token cache (never written to localStorage/sessionStorage)
// so synchronous pagehide/beforeunload keepalive flushes can attach a fresh Bearer token.
const CACHED_ID_TOKEN_MAX_AGE_MS = 50 * 60 * 1000;
let cachedIdTokenState: { uid: string; token: string; cachedAt: number } | null = null;
let idTokenListenerRegistered = false;

function rememberIdToken(uid: string, token: string): void {
  if (!uid || !token) return;
  cachedIdTokenState = { uid, token, cachedAt: Date.now() };
}

function clearCachedIdToken(): void {
  cachedIdTokenState = null;
}

function ensureIdTokenCacheListener(): void {
  if (idTokenListenerRegistered || typeof window === "undefined") return;
  idTokenListenerRegistered = true;
  try {
    onIdTokenChanged(auth, (currentUser) => {
      if (!currentUser) {
        clearCachedIdToken();
        return;
      }
      const targetUid = currentUser.uid;
      void currentUser
        .getIdToken()
        .then((token) => {
          if (auth.currentUser?.uid === targetUid && token) {
            rememberIdToken(targetUid, token);
          }
        })
        .catch(() => {
          // Non-fatal: token will be refreshed on next regular apiFetch
        });
    });
  } catch {
    // Ignore if auth is not initialized in non-browser tests
  }
}

export function getCachedAuthTokenSync(expectedUid?: string | null): string | null {
  ensureIdTokenCacheListener();
  const currentUid = auth.currentUser?.uid ?? null;
  if (!currentUid || !cachedIdTokenState) return null;
  if (cachedIdTokenState.uid !== currentUid) return null;
  if (expectedUid && cachedIdTokenState.uid !== expectedUid) return null;
  if (Date.now() - cachedIdTokenState.cachedAt > CACHED_ID_TOKEN_MAX_AGE_MS) {
    return null;
  }
  return cachedIdTokenState.token;
}

/**
 * Synchronously fires a `fetch(..., { keepalive: true })` POST request to an app `/api/*`
 * route using the in-memory cached Firebase ID token. Designed for `pagehide`,
 * `beforeunload`, and `visibilitychange: hidden` handlers where async token awaits would
 * be canceled by the browser before the request leaves the tab.
 *
 * Returns the underlying Response promise if dispatched, or `null` if no valid cached token
 * is available or the request could not be started synchronously.
 */
export function apiKeepalivePost(
  path: string,
  bodyJson: string,
  expectedUid?: string | null,
): Promise<Response> | null {
  if (isAppOffline()) return null;
  const token = getCachedAuthTokenSync(expectedUid);
  if (!token) return null;
  const resolvedUrl = resolveBackendUrl(path);
  if (!isAppApiUrl(resolvedUrl)) return null;

  const nativeFetch = getNativeFetch();
  try {
    return nativeFetch(resolvedUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: bodyJson,
      keepalive: true,
    });
  } catch {
    return null;
  }
}

function getNativeFetch(): typeof globalThis.fetch {
  if (!capturedNativeFetch) {
    capturedNativeFetch = globalThis.fetch.bind(globalThis);
  }
  return capturedNativeFetch;
}

export function getLastApiQuotaSnapshots(): Partial<
  Record<"ai" | "tts", ApiQuotaHeaderSnapshot>
> {
  return { ...lastQuotaSnapshots };
}

export function subscribeToApiQuotaUpdates(callback: () => void): () => void {
  quotaEmitter.addEventListener("change", callback);
  return () => quotaEmitter.removeEventListener("change", callback);
}

function extractRawUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  if (typeof Request !== "undefined" && input instanceof Request) return input.url;
  return "";
}

function rewriteBackendFetchInput(
  input: RequestInfo | URL,
  init?: RequestInit,
): { resolvedInput: RequestInfo | URL; rawUrl: string } {
  if (typeof input === "string") {
    const resolved = resolveBackendUrl(input);
    return { resolvedInput: resolved, rawUrl: resolved };
  }
  if (input instanceof URL) {
    const resolved = resolveBackendUrl(input.toString());
    return { resolvedInput: resolved, rawUrl: resolved };
  }
  if (typeof Request !== "undefined" && input instanceof Request) {
    const resolved = resolveBackendUrl(input.url);
    if (resolved !== input.url) {
      return {
        resolvedInput: new Request(resolved, input),
        rawUrl: resolved,
      };
    }
    return { resolvedInput: input, rawUrl: input.url };
  }
  return { resolvedInput: input, rawUrl: extractRawUrl(input) };
}

let authReadyPromise: Promise<void> | null = null;
function waitForInitialAuthState(): Promise<void> {
  if (auth.currentUser) return Promise.resolve();
  if (!authReadyPromise) {
    const maybeReady =
      typeof (auth as { authStateReady?: () => Promise<void> }).authStateReady ===
      "function"
        ? (auth as { authStateReady: () => Promise<void> }).authStateReady()
        : Promise.resolve();
    authReadyPromise = Promise.race([
      maybeReady.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
    ]);
  }
  return authReadyPromise;
}

function captureQuotaHeaders(response: Response): void {
  const category = response.headers.get("X-API-Quota-Category");
  if (category !== "ai" && category !== "tts") return;

  const limitRaw = response.headers.get("X-API-Quota-Limit");
  const remainingRaw = response.headers.get("X-API-Quota-Remaining");
  const resetAt = response.headers.get("X-API-Quota-Reset");

  const limit: number | "unlimited" =
    limitRaw === "unlimited"
      ? "unlimited"
      : Number.isFinite(Number(limitRaw))
        ? Number(limitRaw)
        : 0;
  const remaining: number | "unlimited" =
    remainingRaw === "unlimited"
      ? "unlimited"
      : Number.isFinite(Number(remainingRaw))
        ? Number(remainingRaw)
        : 0;

  lastQuotaSnapshots = {
    ...lastQuotaSnapshots,
    [category]: {
      category,
      limit,
      remaining,
      resetAt,
      updatedAt: Date.now(),
    },
  };
  quotaEmitter.dispatchEvent(new Event("change"));
}

const TRANSIENT_API_RETRY_DELAYS_MS = [350, 900, 1800];
const RETRIABLE_HTTP_STATUSES = new Set([502, 503, 504]);
const RETRIABLE_IDEMPOTENT_POST_PATHS = new Set([
  "/api/s3/get-object-post",
  "/api/s3/put-object-post",
  "/api/s3/upload-json",
]);

function isUnexpectedHtmlApiResponse(response: Response): boolean {
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  return contentType.includes("text/html") || contentType.includes("application/xhtml+xml");
}

function isRetriableApiRequest(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  rawUrl: string,
): boolean {
  const rawMethod =
    init?.method ??
    (typeof Request !== "undefined" && input instanceof Request
      ? input.method
      : "GET");
  const method = rawMethod.toUpperCase();
  if (method === "GET" || method === "HEAD") return true;
  // Read-only POST lookup and idempotent S3 JSON upserts are safe to retry on transient proxy errors
  if (method === "POST") {
    try {
      const parsed = new URL(
        rawUrl,
        typeof window !== "undefined" ? window.location.origin : "http://localhost",
      );
      return RETRIABLE_IDEMPOTENT_POST_PATHS.has(parsed.pathname);
    } catch {
      const cleanPath = rawUrl.split("?")[0];
      return Array.from(RETRIABLE_IDEMPOTENT_POST_PATHS).some((p) => cleanPath.endsWith(p));
    }
  }
  return false;
}

function isAbortSignalAborted(
  input: RequestInfo | URL,
  init?: RequestInit,
): boolean {
  if (init?.signal?.aborted) return true;
  if (typeof Request !== "undefined" && input instanceof Request) {
    return Boolean(input.signal?.aborted);
  }
  return false;
}

function isTransientNetworkError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name;
  if (name === "AbortError") return false;
  return err instanceof TypeError;
}

async function sleepWithAbort(
  ms: number,
  signal?: AbortSignal | null,
): Promise<boolean> {
  if (signal?.aborted) return false;
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    if (signal) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

async function fetchWithTransientRetry(
  nativeFetch: typeof globalThis.fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  allowRetry: boolean,
): Promise<Response> {
  if (!allowRetry || isAppOffline()) {
    return nativeFetch(input, init);
  }

  const signal =
    init?.signal ??
    (typeof Request !== "undefined" && input instanceof Request
      ? input.signal
      : null);

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= TRANSIENT_API_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const attemptInput =
        typeof Request !== "undefined" && input instanceof Request
          ? input.clone()
          : input;
      const response = await nativeFetch(attemptInput, init);
      const isRetriableResponse =
        RETRIABLE_HTTP_STATUSES.has(response.status) ||
        isUnexpectedHtmlApiResponse(response);
      if (
        isRetriableResponse &&
        attempt < TRANSIENT_API_RETRY_DELAYS_MS.length &&
        !isAbortSignalAborted(input, init)
      ) {
        const shouldContinue = await sleepWithAbort(
          TRANSIENT_API_RETRY_DELAYS_MS[attempt],
          signal,
        );
        if (!shouldContinue) return response;
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (
        isAppOffline() ||
        !isTransientNetworkError(err) ||
        attempt >= TRANSIENT_API_RETRY_DELAYS_MS.length ||
        isAbortSignalAborted(input, init)
      ) {
        throw err;
      }
      const shouldContinue = await sleepWithAbort(
        TRANSIENT_API_RETRY_DELAYS_MS[attempt],
        signal,
      );
      if (!shouldContinue) {
        throw err;
      }
    }
  }

  throw lastError;
}

/**
 * Auth-aware fetch wrapper that resolves backend-relative paths (`/api/*`,
 * `/data/novels/*`, `/images/*`, `/audio/*`) against `VITE_API_BASE_URL` when
 * running in Capacitor, attaches the signed-in user's Firebase ID token
 * (`Authorization: Bearer <token>`) to app `/api/*` requests, and captures
 * `X-API-Quota-*` response headers. Never attaches Firebase tokens to external origins.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const nativeFetch = getNativeFetch();
  const { resolvedInput, rawUrl } = rewriteBackendFetchInput(input, init);

  // Fast path: route eligible read-only S3 media GET/HEAD fetches directly to CloudFront + OAC
  // using a CORS-simple request (no preflight-triggering headers or cache modes) with automatic
  // fallback to the Express proxy if CloudFront CORS is blocked.
  const rawMethod = (
    init?.method ??
    (typeof Request !== "undefined" && input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  if ((rawMethod === "GET" || rawMethod === "HEAD") && canUseCdnForFetch()) {
    const incomingHeaders = init?.headers ? new Headers(init.headers) : null;
    const hasRangeHeader = Boolean(incomingHeaders?.has("range"));
    const cdnUrl = !hasRangeHeader ? resolveCdnAssetUrl(rawUrl) : null;
    if (cdnUrl && cdnUrl !== rawUrl) {
      // Tag CORS fetch URLs with ?cors=1 so the browser HTTP cache never collides with
      // non-CORS <img> loads or pre-CORS immutable disk-cache entries (CloudFront's
      // CachingOptimized policy ignores query strings, so edge cache hits are unaffected).
      let effectiveCdnUrl = cdnUrl;
      if (!effectiveCdnUrl.includes("cors=")) {
        const sep = effectiveCdnUrl.includes("?") ? "&" : "?";
        effectiveCdnUrl = `${effectiveCdnUrl}${sep}cors=1`;
      }
      // Avoid cache: 'no-store'/'no-cache'/'reload' on cross-origin CDN fetches because
      // browsers attach Cache-Control/Pragma headers that trigger an OPTIONS preflight.
      // Instead, preserve or append a ?cb= query param for fresh fetches.
      const wantsFresh =
        init?.cache === "no-store" ||
        init?.cache === "no-cache" ||
        init?.cache === "reload";
      if (wantsFresh && !effectiveCdnUrl.includes("cb=")) {
        const sep = effectiveCdnUrl.includes("?") ? "&" : "?";
        effectiveCdnUrl = `${effectiveCdnUrl}${sep}cb=${Date.now()}`;
      }

      const cdnInit: RequestInit = {
        method: rawMethod,
        mode: "cors",
        credentials: "omit",
        signal: init?.signal,
      };

      const fetchCdnWith304Recovery = async (): Promise<Response> => {
        try {
          return await nativeFetch(effectiveCdnUrl, cdnInit);
        } catch (firstErr) {
          if (
            isAbortSignalAborted(input, init) ||
            !(firstErr instanceof TypeError) ||
            !isCdnFetchCorsConfirmed() ||
            effectiveCdnUrl.includes("cb=")
          ) {
            throw firstErr;
          }
          // CloudFront's Managed-SimpleCORS omits Access-Control-Allow-Origin on HTTP 304
          // Not Modified responses (and pre-CORS browser disk cache entries also lack it).
          // Retrying once with a fresh &cb= param bypasses browser conditional revalidation
          // while still hitting the same CloudFront edge cache with a 200 OK + ACAO: *.
          const sep = effectiveCdnUrl.includes("?") ? "&" : "?";
          const freshCdnUrl = `${effectiveCdnUrl}${sep}cb=${Date.now()}`;
          return await nativeFetch(freshCdnUrl, cdnInit);
        }
      };

      try {
        const cdnResponse = await fetchCdnWith304Recovery();
        markCdnFetchCorsResult(true);
        if (/\.(?:pcm|mp3|wav|ogg|m4a)(?:\?|$)/i.test(effectiveCdnUrl)) {
          const cleanUrl = effectiveCdnUrl.split("?")[0];
          if (cdnResponse.ok) {
            const bytes = Number(cdnResponse.headers.get("content-length") || 0);
            const sizeSuffix = bytes > 0 ? ` (${Math.max(1, Math.round(bytes / 1024))} KB)` : "";
            console.log(`[CDN] Loaded audio from CloudFront: ${cleanUrl}${sizeSuffix}`);
          } else if (cdnResponse.status === 403 || cdnResponse.status === 404) {
            console.log(
              `[CDN] Audio cache miss (HTTP ${cdnResponse.status}, not yet generated): ${cleanUrl}`,
            );
          }
        }
        // For /images/covers/* paths, Express has an S3 covers/*.jpg fallback; fall through on 403/404.
        const isCoverFallbackPath =
          rawUrl.includes("/images/covers/") &&
          (cdnResponse.status === 404 || cdnResponse.status === 403);
        if (!isCoverFallbackPath) {
          return cdnResponse;
        }
      } catch (err) {
        if (isAbortSignalAborted(input, init)) {
          throw err;
        }
        if (err instanceof TypeError) {
          markCdnFetchCorsResult(false, `${effectiveCdnUrl} (${err.message})`);
        }
      }
    }
  }

  if (!isAppApiUrl(rawUrl)) {
    return nativeFetch(resolvedInput, init);
  }

  const allowRetry = isRetriableApiRequest(resolvedInput, init, rawUrl);

  let idToken: string | null = null;
  try {
    ensureIdTokenCacheListener();
    await waitForInitialAuthState();
    if (auth.currentUser) {
      const uid = auth.currentUser.uid;
      idToken = await auth.currentUser.getIdToken();
      if (idToken) {
        rememberIdToken(uid, idToken);
      }
    }
  } catch {
    idToken = null;
  }

  const notifyResponse = (response: Response) => {
    captureQuotaHeaders(response);
    if (apiResponseObserver && !rawUrl.includes("/api/error-logs")) {
      try {
        apiResponseObserver({
          method: rawMethod,
          url: rawUrl,
          status: response.status,
          requestId: response.headers.get("X-Request-Id"),
        });
      } catch {
        // Non-fatal observer error
      }
    }
  };

  if (!idToken) {
    const response = await fetchWithTransientRetry(
      nativeFetch,
      resolvedInput,
      init,
      allowRetry,
    );
    notifyResponse(response);
    return response;
  }

  const headers = new Headers(
    init?.headers ??
      (typeof Request !== "undefined" && resolvedInput instanceof Request
        ? resolvedInput.headers
        : undefined),
  );
  if (!headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${idToken}`);
  }

  const response = await fetchWithTransientRetry(
    nativeFetch,
    resolvedInput,
    {
      ...init,
      headers,
    },
    allowRetry,
  );
  notifyResponse(response);
  return response;
}

/**
 * Safely installs `apiFetch` as `window.fetch` when the host runtime permits
 * redefining or assigning `window.fetch`. Never throws if `window.fetch` is
 * getter-only or non-configurable.
 */
export function installApiAuthFetchInterceptor(): void {
  if (
    isInstalled ||
    typeof window === "undefined" ||
    typeof window.fetch !== "function"
  ) {
    return;
  }
  isInstalled = true;

  // Capture the original fetch before attempting any override
  getNativeFetch();
  ensureIdTokenCacheListener();

  try {
    const descriptor = Object.getOwnPropertyDescriptor(window, "fetch");
    if (!descriptor || descriptor.configurable) {
      Object.defineProperty(window, "fetch", {
        value: apiFetch,
        writable: true,
        configurable: true,
        enumerable: descriptor ? descriptor.enumerable : true,
      });
      return;
    }

    if (descriptor.writable || typeof descriptor.set === "function") {
      window.fetch = apiFetch;
    }
  } catch {
    // Host environment defines a non-configurable getter-only window.fetch;
    // direct apiFetch(...) callers still attach Firebase ID tokens reliably.
  }
}
