import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

const BACKEND_PATH_PREFIXES = ['/api/', '/data/novels/', '/images/', '/audio/'] as const;

let cachedApiBaseUrl: string | null = null;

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
