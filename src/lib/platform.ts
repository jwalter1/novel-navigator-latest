import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

const BACKEND_PATH_PREFIXES = ['/api/', '/data/novels/', '/images/', '/audio/'] as const;
const DEFAULT_CDN_BASE_URL = 'https://d34lyp5oc5saaw.cloudfront.net';
const CDN_MEDIA_PREFIXES = [
  'covers/',
  'novels/',
  'backgrounds/',
  'audio/',
  'tts/',
  'videos/',
  'scenes/',
] as const;
// Note: on-demand TTS `.pcm` files are intentionally excluded here because they
// are fetched via JS `fetch()` (requiring CORS) and frequently cache-miss in S3
// before generation; CloudFront's Managed-SimpleCORS omits Access-Control-Allow-Origin
// on S3 OAC 403/404 responses, so `.pcm` audio should route via same-origin `/api/s3/get`.
const CDN_MEDIA_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'avif',
  'svg',
  'mp3',
  'wav',
  'ogg',
  'm4a',
  'mp4',
  'webm',
]);
const CDN_CORS_RETRY_COOLDOWN_MS = 5 * 60_000;
const CDN_CORS_CONSECUTIVE_FAILURE_THRESHOLD = 3;

let cachedApiBaseUrl: string | null = null;
let cachedCdnBaseUrl: string | null = null;
let cdnFetchCorsState: 'unknown' | 'supported' | 'unsupported' = 'unknown';
let cdnFetchCorsRetryAfter = 0;
let cdnConsecutiveFetchFailures = 0;
let loggedCdnCorsFallbackWarning = false;

/**
 * Normalized CloudFront / CDN origin (no trailing slash).
 * Configurable via `VITE_CDN_BASE_URL`; set to `"none"` or `"off"` to disable CDN routing.
 */
export function getCdnBaseUrl(): string {
  if (cachedCdnBaseUrl !== null) return cachedCdnBaseUrl;
  const rawEnv =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_CDN_BASE_URL ?? '').trim()
      : '';
  const lowered = rawEnv.toLowerCase();
  if (lowered === 'none' || lowered === 'off' || lowered === 'false') {
    cachedCdnBaseUrl = '';
    return cachedCdnBaseUrl;
  }
  const candidate = (rawEnv || DEFAULT_CDN_BASE_URL).replace(/\/+$/, '');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:') {
      cachedCdnBaseUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
      return cachedCdnBaseUrl;
    }
  } catch {
    // Invalid URL falls back to disabled
  }
  cachedCdnBaseUrl = '';
  return cachedCdnBaseUrl;
}

/**
 * Returns true if an S3 object key represents a read-only binary media asset
 * that should be served directly from CloudFront + OAC (never mutable JSON or scratch data).
 */
export function isCdnEligibleS3Key(rawKey: string): boolean {
  if (!rawKey || typeof rawKey !== 'string' || rawKey.length > 1024) return false;
  if (rawKey.startsWith('/') || rawKey.includes('..') || rawKey.includes('\\')) return false;
  if (/[\r\n\0]/.test(rawKey)) return false;

  const lower = rawKey.toLowerCase();
  if (
    lower.endsWith('.json') ||
    lower.endsWith('.json.gz') ||
    lower.startsWith('metadata/') ||
    lower.startsWith('import-scratch/') ||
    lower.startsWith('novel-data/')
  ) {
    return false;
  }

  const hasAllowedPrefix = CDN_MEDIA_PREFIXES.some((prefix) => lower.startsWith(prefix));
  if (!hasAllowedPrefix) return false;

  const lastDot = lower.lastIndexOf('.');
  if (lastDot < 0) return false;
  const ext = lower.slice(lastDot + 1);
  return CDN_MEDIA_EXTENSIONS.has(ext);
}

function buildCdnUrlForKey(
  cdnBase: string,
  key: string,
  sourceParams?: URLSearchParams,
): string {
  const encodedPath = key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const outParams = new URLSearchParams();
  if (sourceParams) {
    for (const paramName of ['v', 't', 'cb']) {
      const val = sourceParams.get(paramName);
      if (val) outParams.set(paramName, val);
    }
  }
  const qs = outParams.toString();
  return `${cdnBase}/${encodedPath}${qs ? `?${qs}` : ''}`;
}

/**
 * Rewrites an S3-backed media URL (`/api/s3/get?key=...`, `/images/covers/...`,
 * `/images/backgrounds/...`) to the CloudFront CDN URL when eligible.
 * Returns `null` for mutable JSON, API endpoints, or non-CDN URLs.
 */
export function resolveCdnAssetUrl(url: string): string | null {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('blob:') || url.startsWith('data:') || url.startsWith('capacitor://')) {
    return null;
  }

  const cdnBase = getCdnBaseUrl();
  if (!cdnBase) return null;
  if (url.startsWith(`${cdnBase}/`)) return url;

  try {
    const baseOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost';
    const parsed = new URL(url, baseOrigin);

    // Only rewrite relative paths or URLs targeting this app's origin / configured API origin
    const apiBase = getApiBaseUrl();
    const isSameOrApiOrigin =
      url.startsWith('/') ||
      parsed.origin === baseOrigin ||
      (apiBase && parsed.origin === new URL(apiBase).origin);
    if (!isSameOrApiOrigin) return null;

    // CloudFront's cache policy ignores query strings; only bypass CDN for *fresh*
    // cover cache-busts (explicit `cb=` or a `v=`/`t=` timestamp within the last 24h)
    // so older regenerated covers still serve fast from CloudFront edge cache.
    const RECENT_COVER_BUST_MS = 24 * 60 * 60 * 1000;
    const rawBustVal = parsed.searchParams.get('v') || parsed.searchParams.get('t') || '';
    const parsedBustTs = /^\d{12,14}$/.test(rawBustVal) ? Number(rawBustVal) : NaN;
    const isRecentCoverCacheBust =
      parsed.searchParams.has('cb') ||
      (Number.isFinite(parsedBustTs) &&
        Math.abs(Date.now() - parsedBustTs) < RECENT_COVER_BUST_MS);

    // 1. /api/s3/get?key=<eligibleMediaKey>
    if (parsed.pathname === '/api/s3/get') {
      const key = parsed.searchParams.get('key') || '';
      if (!isCdnEligibleS3Key(key)) return null;
      if (isRecentCoverCacheBust && key.toLowerCase().startsWith('covers/')) {
        return null;
      }
      return buildCdnUrlForKey(cdnBase, key, parsed.searchParams);
    }

    // 2. /images/covers/thumbs/<slug>.jpg or /images/covers/<slug>.(jpg|jpeg|png|webp)
    const coverThumbMatch = parsed.pathname.match(
      /^\/images\/covers\/thumbs\/([a-z0-9._-]+)\.jpg$/i,
    );
    if (coverThumbMatch) {
      if (isRecentCoverCacheBust) return null;
      return buildCdnUrlForKey(
        cdnBase,
        `covers/thumbs/${coverThumbMatch[1]}.jpg`,
        parsed.searchParams,
      );
    }

    const coverMatch = parsed.pathname.match(
      /^\/images\/covers\/([a-z0-9._-]+\.(?:jpg|jpeg|png|webp))$/i,
    );
    if (coverMatch) {
      if (isRecentCoverCacheBust) return null;
      return buildCdnUrlForKey(cdnBase, `covers/${coverMatch[1]}`, parsed.searchParams);
    }

    // 3. /images/backgrounds/<novelId>/<file>
    const bgMatch = parsed.pathname.match(
      /^\/images\/backgrounds\/([a-z0-9-]+)\/([a-z0-9._-]+\.(?:jpg|jpeg|png|webp))$/i,
    );
    if (bgMatch) {
      return buildCdnUrlForKey(
        cdnBase,
        `backgrounds/fallbacks/${bgMatch[1]}/${bgMatch[2]}`,
        parsed.searchParams,
      );
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Resolves a media URL for direct HTML elements (`<img>`, `<video>`, `poster`)
 * that do not require JS fetch CORS: routes eligible S3 assets straight to CloudFront,
 * otherwise falls back to `resolveBackendUrl`.
 */
export function resolveDirectMediaUrl(url: string): string {
  if (!url) return url;
  return resolveCdnAssetUrl(url) || resolveBackendUrl(url);
}

/**
 * Tracks whether browser `fetch()` can load directly from CloudFront with CORS.
 * Note: HTML `<img>`/`<video>` tags use `resolveDirectMediaUrl()` and always load
 * directly from CloudFront without CORS. JS `fetch()` is gated behind
 * `VITE_CDN_FETCH_CORS=true` because CloudFront edge caches warmed by non-CORS
 * `<img>` loads omit `Access-Control-Allow-Origin` unless Response Headers Policy
 * "Managed-SimpleCORS" is attached to the distribution.
 */
export function canUseCdnForFetch(): boolean {
  if (!getCdnBaseUrl()) return false;
  const corsFetchOptIn =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_CDN_FETCH_CORS ?? '').trim().toLowerCase()
      : '';
  if (corsFetchOptIn !== 'true' && corsFetchOptIn !== '1') {
    return false;
  }
  if (cdnFetchCorsState === 'unsupported') {
    if (Date.now() < cdnFetchCorsRetryAfter) return false;
    cdnFetchCorsState = 'unknown';
    cdnConsecutiveFetchFailures = 0;
  }
  return true;
}

export function isCdnFetchCorsConfirmed(): boolean {
  return cdnFetchCorsState === 'supported';
}

export function markCdnFetchCorsResult(
  supported: boolean,
  failureDetail?: string,
): void {
  if (supported) {
    cdnFetchCorsState = 'supported';
    cdnConsecutiveFetchFailures = 0;
    return;
  }
  cdnConsecutiveFetchFailures += 1;
  // If CORS has never been confirmed for this session, trip backoff immediately on the first
  // failure so an origin-wide CORS mismatch doesn't spam console errors on subsequent requests.
  if (
    cdnFetchCorsState !== 'unknown' &&
    cdnConsecutiveFetchFailures < CDN_CORS_CONSECUTIVE_FAILURE_THRESHOLD
  ) {
    return;
  }
  cdnFetchCorsState = 'unsupported';
  cdnFetchCorsRetryAfter = Date.now() + CDN_CORS_RETRY_COOLDOWN_MS;
  if (!loggedCdnCorsFallbackWarning) {
    loggedCdnCorsFallbackWarning = true;
    const detailSuffix = failureDetail ? ` Last error: ${failureDetail}.` : '';
    console.warn(
      `[CDN] Direct fetch from ${getCdnBaseUrl()} failed ${cdnConsecutiveFetchFailures} times (CORS or network); temporarily falling back to /api/s3/get.${detailSuffix} Ensure CloudFront uses Response Headers Policy "Managed-SimpleCORS" and Allowed HTTP methods "GET, HEAD, OPTIONS".`,
    );
  }
}

/**
 * Returns true when running inside the native Capacitor shell (iOS / Android).
 */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Returns true specifically when running inside the native Capacitor iOS app.
 */
export function isNativeIOS(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
  } catch {
    return false;
  }
}

/**
 * Returns true specifically when running inside the native Capacitor Android app.
 */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Returns true when opening a dropdown list should auto-focus its filter/search textbox.
 * Returns false on mobile viewports, touch-primary devices, and native mobile shells so
 * opening a dropdown does not automatically pop up the soft keyboard until the user taps
 * the textbox.
 */
export function shouldAutoFocusDropdownInput(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeApp()) return false;
  if (typeof window.matchMedia === 'function') {
    if (
      window.matchMedia('(max-width: 767px)').matches ||
      window.matchMedia('(pointer: coarse)').matches ||
      window.matchMedia('(hover: none)').matches
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Normalized backend origin configured via `VITE_API_BASE_URL` (no trailing slash).
 * Only applied inside native Capacitor shells (iOS / Android), where relative paths
 * cannot reach the Express backend. On web builds (including AI Studio preview and
 * deployed web origins), always returns `''` so `/api/*`, `/data/novels/*`,
 * `/images/*`, and `/audio/*` resolve against the current same-origin Express server.
 */
export function getApiBaseUrl(): string {
  if (cachedApiBaseUrl !== null) return cachedApiBaseUrl;
  if (!isNativeApp()) {
    cachedApiBaseUrl = '';
    return cachedApiBaseUrl;
  }
  const raw = (import.meta.env.VITE_API_BASE_URL || '').trim();
  cachedApiBaseUrl = raw.replace(/\/+$/, '');
  return cachedApiBaseUrl;
}

/**
 * Returns true if the given relative path is served by the Express backend
 * (`/api/*`, `/data/novels/*`, `/images/*`, or `/audio/*`).
 */
export function isBackendRelativePath(path: string): boolean {
  if (!path || !path.startsWith('/')) return false;
  return BACKEND_PATH_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * Resolves a backend-served relative URL (`/api/*`, `/data/novels/*`, `/images/*`,
 * `/audio/*`) against `VITE_API_BASE_URL` when configured. External URLs, `blob:`,
 * `data:`, and bundled static assets are returned unchanged.
 */
export function resolveBackendUrl(url: string): string {
  if (!url) return url;
  if (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('blob:') ||
    url.startsWith('data:') ||
    url.startsWith('capacitor://')
  ) {
    return url;
  }

  const baseUrl = getApiBaseUrl();
  if (!baseUrl) return url;

  if (isBackendRelativePath(url)) {
    return `${baseUrl}${url}`;
  }

  return url;
}

/**
 * Returns true if the given URL targets this app's backend `/api/*` endpoints
 * (either same-origin relative `/api/*` or matching `VITE_API_BASE_URL`).
 */
export function isAppApiUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  if (rawUrl.startsWith('/api/')) return true;

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const parsedBase = new URL(baseUrl);
      const parsedTarget = new URL(rawUrl, parsedBase.origin);
      if (
        parsedTarget.origin === parsedBase.origin &&
        parsedTarget.pathname.startsWith('/api/')
      ) {
        return true;
      }
    } catch {
      // Fall through to window.location.origin check
    }
  }

  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return (
      parsed.origin === window.location.origin &&
      parsed.pathname.startsWith('/api/')
    );
  } catch {
    return false;
  }
}

/**
 * Syncs native iOS/Android StatusBar and Android navigation/system bars with the reader's light/dark theme.
 */
export async function syncNativeStatusBar(isDarkMode: boolean): Promise<void> {
  if (!isNativeApp()) return;

  if (isNativeAndroid()) {
    try {
      await SystemBars.setStyle({
        style: isDarkMode ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
      });
    } catch {
      // SystemBars plugin unavailable in current environment
    }
  }

  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({
      style: isDarkMode ? Style.Dark : Style.Light,
    });
    if (isNativeAndroid()) {
      await StatusBar.setBackgroundColor({
        color: isDarkMode ? '#0f0d0b' : '#fdfbf7',
      });
    }
  } catch {
    // StatusBar plugin unavailable in current environment
  }
}

/**
 * Initializes native platform classes, StatusBar/SystemBars theme, and SplashScreen lifecycle.
 * Safe to call on web (no-op when not running in Capacitor).
 */
export function initNativeShell(initialDarkMode = true): void {
  if (typeof document === 'undefined' || !isNativeApp()) return;

  document.documentElement.classList.add('capacitor-native');
  if (isNativeIOS()) {
    document.documentElement.classList.add('capacitor-ios');
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (viewportMeta) {
      viewportMeta.setAttribute(
        'content',
        'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover',
      );
    }
  } else if (isNativeAndroid()) {
    document.documentElement.classList.add('capacitor-android');
  }

  if (!getApiBaseUrl()) {
    console.warn(
      '[Capacitor] VITE_API_BASE_URL is not configured. Set VITE_API_BASE_URL in .env.production.local before running ios:sync or android:sync so /api, /images, /audio, and /data/novels resolve against your hosted server.',
    );
  }

  void syncNativeStatusBar(initialDarkMode);

  void (async () => {
    try {
      const { SplashScreen } = await import('@capacitor/splash-screen');
      await SplashScreen.hide();
    } catch {
      // SplashScreen plugin unavailable
    }
  })();
}

/**
 * Opens an external URL in SFSafariViewController (iOS) / Chrome Custom Tabs (Android), or a new tab on web.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (isNativeApp()) {
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url });
      return;
    } catch {
      // Fallback to window.open
    }
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
