import React from 'react';

const RELOAD_STORAGE_KEY = 'nn_dynamic_import_reload_ts';
const RELOAD_COOLDOWN_MS = 30_000;

export function isDynamicImportFetchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed|Unable to preload CSS/i.test(
    msg,
  );
}

export function triggerGuardedReloadOnce(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(RELOAD_STORAGE_KEY);
    const lastReload = raw ? Number.parseInt(raw, 10) : 0;
    if (Number.isFinite(lastReload) && Date.now() - lastReload < RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(RELOAD_STORAGE_KEY, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Wraps React.lazy with automatic retries on transient dynamic-import fetch errors
 * (such as dev container wake-ups or brief network drops) and a single guarded reload
 * fallback when a stale chunk hash is requested after a new deployment.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    const delays = [600, 1500, 3000];
    let lastError: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportFetchError(err)) {
          throw err;
        }
        if (attempt < delays.length) {
          await new Promise((resolve) => window.setTimeout(resolve, delays[attempt]));
        }
      }
    }

    if (triggerGuardedReloadOnce()) {
      // Hold suspense briefly while the browser reloads cleanly
      return await new Promise<{ default: T }>(() => {});
    }

    throw lastError;
  });
}
