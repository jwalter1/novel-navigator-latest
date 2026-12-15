import React from 'react';

const RELOAD_STORAGE_KEY = 'nn_dynamic_import_reload_ts';
const RELOAD_COOLDOWN_MS = 30_000;
let reloadInFlight = false;

export function isDynamicImportFetchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed|Unable to preload CSS|Expected a JavaScript(?:-or-Wasm)? module script|strict MIME type checking|Cannot read properties of undefined \(reading '[A-Z]/i.test(
    msg,
  );
}

export function isReloadInFlight(): boolean {
  return reloadInFlight;
}

export function triggerGuardedReloadOnce(): boolean {
  if (typeof window === 'undefined') return false;
  if (reloadInFlight) return true;
  try {
    const raw = sessionStorage.getItem(RELOAD_STORAGE_KEY);
    const lastReload = raw ? Number.parseInt(raw, 10) : 0;
    if (Number.isFinite(lastReload) && Date.now() - lastReload < RELOAD_COOLDOWN_MS) {
      return false;
    }
    reloadInFlight = true;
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
      if (reloadInFlight) {
        return await new Promise<{ default: T }>(() => {});
      }
      try {
        const mod = await factory();
        if (mod && mod.default) {
          return mod;
        }
        throw new TypeError('Failed to fetch dynamically imported module: empty module export');
      } catch (err) {
        if (reloadInFlight) {
          return await new Promise<{ default: T }>(() => {});
        }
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
