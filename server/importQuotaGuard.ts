import { AsyncLocalStorage } from "async_hooks";

export interface ImportQuotaContext {
  jobId?: string;
  novelId?: string;
  title?: string;
  source?: string;
  textModelOverride?: string | null;
  textModelSetAt?: number | null;
}

export interface ImportQuotaHaltEvent {
  triggeredAt: number;
  provider: string;
  reason: string;
  rawMessage: string;
  jobId?: string;
  novelId?: string;
  title?: string;
}

const CREDIT_OR_QUOTA_ERROR_RE =
  /resource_exhausted|quota[_\s-]*exceeded|exceeded\s+(?:your\s+)?(?:current\s+)?quota|insufficient[_\s-]*quota|out\s+of\s+quota|daily\s+quota|monthly\s+quota|free[\s-]*tier\s+quota|api\s+quota|token\s+quota|character\s+quota|quota\s+limit|character[_\s-]*limit[_\s-]*exceeded|out\s+of\s+credits?|insufficient[_\s-]*credits?|no\s+credits?\s+(?:left|remaining)|credits?\s+(?:are\s+)?(?:exhausted|depleted)|credit\s+balance|not\s+enough\s+credits?|low\s+credits?|prepayment|insufficient\s+(?:funds|balance)|payment\s+required|billing\s+(?:not\s+enabled|disabled|limit|issue|required|account|hard\s+limit)|check\s+your\s+(?:plan\s+and\s+)?billing|spending\s+(?:limit|cap)|spend\s+cap|budget\s+exceeded|usage\s+limit\s+exceeded|\b402\b/i;

const importQuotaContextStorage = new AsyncLocalStorage<ImportQuotaContext>();

type ImportQuotaHaltListener = (event: ImportQuotaHaltEvent) => void;
const haltListeners = new Set<ImportQuotaHaltListener>();

let activeHaltEvent: ImportQuotaHaltEvent | null = null;
let activeAbortController = new AbortController();

export class ImportQuotaHaltError extends Error {
  public readonly code = "IMPORT_QUOTA_HALT";
  public readonly isQuotaHalt = true;
  public readonly status = 429;
  public readonly event: ImportQuotaHaltEvent;

  constructor(event: ImportQuotaHaltEvent) {
    super(
      `Import auto-paused (${event.provider} credits/quota): ${event.reason}`,
    );
    this.name = "ImportQuotaHaltError";
    this.event = event;
  }
}

export function isImportQuotaHaltError(err: unknown): err is ImportQuotaHaltError {
  if (!err || typeof err !== "object") return false;
  return (
    err instanceof ImportQuotaHaltError ||
    (err as any).code === "IMPORT_QUOTA_HALT" ||
    (err as any).isQuotaHalt === true
  );
}

function collectErrorText(err: unknown): { status: number | null; text: string } {
  if (!err) return { status: null, text: "" };
  if (typeof err === "string") return { status: null, text: err };

  const obj = err as Record<string, any>;
  const statusCandidates = [
    obj.status,
    obj.statusCode,
    obj.httpStatus,
    obj.response?.status,
    obj.error?.code,
    obj.cause?.status,
  ];
  let status: number | null = null;
  for (const cand of statusCandidates) {
    const n = Number(cand);
    if (Number.isFinite(n) && n >= 100 && n < 600) {
      status = n;
      break;
    }
  }

  const parts: string[] = [];
  const push = (val: unknown) => {
    if (typeof val === "string" && val.trim()) {
      parts.push(val.trim());
    }
  };

  push(obj.message);
  push(obj.statusText);
  if (typeof obj.code === "string") push(obj.code);
  push(obj.reason);
  push(obj.error?.message);
  push(obj.error?.status);
  push(obj.detail?.message);
  push(obj.detail?.status);
  push(obj.cause?.message);

  if (obj.details) {
    try {
      parts.push(typeof obj.details === "string" ? obj.details : JSON.stringify(obj.details));
    } catch {
      // ignore non-serializable details
    }
  }
  if (obj.errorDetails) {
    try {
      parts.push(
        typeof obj.errorDetails === "string"
          ? obj.errorDetails
          : JSON.stringify(obj.errorDetails),
      );
    } catch {
      // ignore
    }
  }

  if (parts.length === 0) {
    try {
      parts.push(String(err));
    } catch {
      // ignore
    }
  }

  return { status, text: parts.join(" | ").slice(0, 2000) };
}

export function isCreditOrQuotaError(err: unknown): boolean {
  if (isImportQuotaHaltError(err)) return true;
  const { status, text } = collectErrorText(err);
  if (status === 402) return true;
  if (!text) return false;
  return CREDIT_OR_QUOTA_ERROR_RE.test(text);
}

export function summarizeCreditOrQuotaError(err: unknown): string {
  if (isImportQuotaHaltError(err)) return err.event.reason;
  const { text } = collectErrorText(err);
  const compact = text.replace(/\s+/g, " ").trim();
  if (!compact) return "API credits or quota exhausted";
  return compact.length > 220 ? `${compact.slice(0, 217)}...` : compact;
}

export function runWithImportContext<T>(
  ctx: ImportQuotaContext,
  fn: () => T,
): T {
  const parent = importQuotaContextStorage.getStore();
  const merged: ImportQuotaContext = {
    jobId: ctx.jobId ?? parent?.jobId,
    novelId: ctx.novelId ?? parent?.novelId,
    title: ctx.title ?? parent?.title,
    source: ctx.source ?? parent?.source,
    textModelOverride: ctx.textModelOverride ?? parent?.textModelOverride,
    textModelSetAt: ctx.textModelSetAt ?? parent?.textModelSetAt,
  };
  return importQuotaContextStorage.run(merged, fn);
}

export function getImportQuotaContext(): ImportQuotaContext | undefined {
  return importQuotaContextStorage.getStore();
}

export function isInsideImportContext(): boolean {
  return importQuotaContextStorage.getStore() !== undefined;
}

export function isImportQuotaHalted(): boolean {
  return activeHaltEvent !== null;
}

export function getImportQuotaHaltEvent(): ImportQuotaHaltEvent | null {
  return activeHaltEvent;
}

export function getImportAbortSignal(): AbortSignal {
  return activeAbortController.signal;
}

export function combineWithImportAbortSignal(
  existing?: AbortSignal | null,
): AbortSignal | undefined {
  if (!isInsideImportContext()) {
    return existing ?? undefined;
  }
  const importSignal = activeAbortController.signal;
  if (!existing) return importSignal;
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function") {
    return AbortSignal.any([existing, importSignal]);
  }
  return importSignal;
}

export function assertImportQuotaNotHalted(): void {
  if (activeHaltEvent) {
    throw new ImportQuotaHaltError(activeHaltEvent);
  }
}

export function onImportQuotaHalt(listener: ImportQuotaHaltListener): () => void {
  haltListeners.add(listener);
  return () => {
    haltListeners.delete(listener);
  };
}

export function tripImportQuotaHalt(params: {
  provider?: string;
  err?: unknown;
  reason?: string;
  jobId?: string;
  novelId?: string;
  title?: string;
}): ImportQuotaHaltEvent {
  if (activeHaltEvent) {
    return activeHaltEvent;
  }
  const ctx = importQuotaContextStorage.getStore();
  const rawMessage =
    params.reason ||
    (params.err ? summarizeCreditOrQuotaError(params.err) : "API credits or quota exhausted");
  const event: ImportQuotaHaltEvent = {
    triggeredAt: Date.now(),
    provider: params.provider || "API",
    reason: rawMessage.slice(0, 220),
    rawMessage,
    jobId: params.jobId ?? ctx?.jobId,
    novelId: params.novelId ?? ctx?.novelId,
    title: params.title ?? ctx?.title,
  };
  activeHaltEvent = event;

  const haltError = new ImportQuotaHaltError(event);
  if (!activeAbortController.signal.aborted) {
    try {
      activeAbortController.abort(haltError);
    } catch {
      // ignore abort errors
    }
  }

  console.warn(
    `[ImportQuotaGuard] Auto-pausing all imports immediately (${event.provider}${event.title ? ` / "${event.title}"` : ""}): ${event.reason}`,
  );

  for (const listener of haltListeners) {
    try {
      listener(event);
    } catch (listenerErr) {
      console.warn("[ImportQuotaGuard] Listener failed:", listenerErr);
    }
  }

  return event;
}

export function clearImportQuotaHalt(): void {
  activeHaltEvent = null;
  if (activeAbortController.signal.aborted) {
    activeAbortController = new AbortController();
  }
}

/**
 * Races an in-flight API call promise against the shared import abort signal.
 * When another concurrent import job hits a credit/quota limit, this rejects
 * immediately so all other in-flight jobs unwind and pause without waiting.
 */
export function raceWithImportAbort<T>(promise: Promise<T>): Promise<T> {
  if (!isInsideImportContext()) {
    return promise;
  }
  if (activeHaltEvent) {
    promise.catch(() => {});
    return Promise.reject(new ImportQuotaHaltError(activeHaltEvent));
  }

  const signal = activeAbortController.signal;
  if (signal.aborted) {
    promise.catch(() => {});
    const reason =
      isImportQuotaHaltError(signal.reason)
        ? signal.reason
        : new ImportQuotaHaltError(
            activeHaltEvent || {
              triggeredAt: Date.now(),
              provider: "API",
              reason: "Import halted due to credits or quota limit",
              rawMessage: "Import halted due to credits or quota limit",
            },
          );
    return Promise.reject(reason);
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      promise.catch(() => {});
      const err = isImportQuotaHaltError(signal.reason)
        ? signal.reason
        : new ImportQuotaHaltError(
            activeHaltEvent || {
              triggeredAt: Date.now(),
              provider: "API",
              reason: "Import halted due to credits or quota limit",
              rawMessage: "Import halted due to credits or quota limit",
            },
          );
      reject(err);
    };
    signal.addEventListener("abort", onAbort, { once: true });

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (err) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
        reject(err);
      },
    );
  });
}
