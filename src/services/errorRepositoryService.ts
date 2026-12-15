import { apiFetch, setApiResponseObserver } from "../lib/apiAuthFetch";

export type ClientErrorSource = "client" | "storyboard-harness" | "import-pipeline";
export type ClientErrorSeverity = "fatal" | "error" | "warn";

export interface ClientErrorBreadcrumb {
  timestamp: string;
  type: "navigation" | "api" | "ui" | "harness" | "console" | "system";
  message: string;
  level?: "info" | "warn" | "error";
  data?: Record<string, unknown>;
}

export interface ReportClientErrorParams {
  source?: ClientErrorSource;
  severity?: ClientErrorSeverity;
  category?: string;
  module?: string;
  message?: string;
  error?: unknown;
  errorName?: string;
  errorCode?: string;
  httpStatus?: number;
  stack?: string;
  componentStack?: string;
  requestId?: string;
  novelId?: string;
  request?: {
    method?: string;
    route?: string;
    url?: string;
    durationMs?: number;
    body?: unknown;
    responseBody?: unknown;
  };
  context?: Record<string, unknown>;
}

const MAX_BREADCRUMBS = 30;
const DEDUPE_WINDOW_MS = 1_500;

const breadcrumbs: ClientErrorBreadcrumb[] = [];
const recentFingerprints = new Map<string, number>();
let globalHooksInstalled = false;
let lastApiRequestId: string | undefined;

const clientSessionId = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function isTestRuntime(): boolean {
  try {
    if (typeof process !== "undefined" && (process.env?.VITEST || process.env?.NODE_ENV === "test")) {
      return true;
    }
  } catch {
    // ignore
  }
  return typeof window === "undefined";
}

export function setLastApiRequestId(requestId: string | null | undefined): void {
  if (requestId && requestId.trim()) {
    lastApiRequestId = requestId.trim();
  }
}

export function getLastApiRequestId(): string | undefined {
  return lastApiRequestId;
}

export function addErrorBreadcrumb(
  entry: Omit<ClientErrorBreadcrumb, "timestamp"> & { timestamp?: string },
): void {
  const stamped: ClientErrorBreadcrumb = {
    timestamp: entry.timestamp || new Date().toISOString(),
    type: entry.type,
    message: String(entry.message || "").slice(0, 400),
    level: entry.level || "info",
    ...(entry.data ? { data: entry.data } : {}),
  };
  breadcrumbs.push(stamped);
  if (breadcrumbs.length > MAX_BREADCRUMBS) {
    breadcrumbs.splice(0, breadcrumbs.length - MAX_BREADCRUMBS);
  }
}

export function getErrorBreadcrumbs(): ClientErrorBreadcrumb[] {
  return [...breadcrumbs];
}

function extractClientErrorMeta(err: unknown): {
  errorName?: string;
  message?: string;
  errorCode?: string;
  httpStatus?: number;
  requestId?: string;
  stack?: string;
} {
  if (!err) return {};
  if (typeof err === "string") return { message: err };
  if (typeof err !== "object") return { message: String(err) };
  const e = err as Record<string, unknown>;
  return {
    errorName: typeof e.name === "string" ? e.name : undefined,
    message: typeof e.message === "string" ? e.message : undefined,
    errorCode: e.code !== undefined ? String(e.code) : undefined,
    httpStatus:
      typeof e.status === "number"
        ? e.status
        : typeof e.statusCode === "number"
          ? e.statusCode
          : undefined,
    requestId: typeof e.requestId === "string" ? e.requestId : undefined,
    stack: typeof e.stack === "string" ? e.stack : undefined,
  };
}

/**
 * Ships a richly contextualized error report to the Central Error Repository
 * (`/api/error-logs/client`). Never throws and never creates reporting loops.
 */
export async function reportClientError(
  params: ReportClientErrorParams,
): Promise<{ id?: string; fingerprint?: string } | null> {
  if (isTestRuntime()) return null;

  try {
    const extracted = extractClientErrorMeta(params.error);
    const source: ClientErrorSource = params.source || "client";
    const moduleName = params.module || (source === "storyboard-harness" ? "Storyboard Harness" : "Client UI");
    const message = (params.message || extracted.message || "Unknown client error").trim();
    if (!message) return null;

    // Avoid infinite loops if error reporting itself fails
    if (message.includes("/api/error-logs/client")) return null;

    const dedupeKey = `${source}|${moduleName}|${params.httpStatus ?? ""}|${message.slice(0, 180)}`;
    const now = Date.now();
    const lastSent = recentFingerprints.get(dedupeKey);
    if (lastSent && now - lastSent < DEDUPE_WINDOW_MS) {
      return null;
    }
    recentFingerprints.set(dedupeKey, now);
    if (recentFingerprints.size > 100) {
      for (const [k, t] of recentFingerprints.entries()) {
        if (now - t > 10_000) recentFingerprints.delete(k);
      }
    }

    const payload = {
      source,
      severity: params.severity || "error",
      category: params.category,
      module: moduleName,
      message,
      errorName: params.errorName || extracted.errorName,
      errorCode: params.errorCode || extracted.errorCode,
      httpStatus: params.httpStatus ?? extracted.httpStatus,
      stack: params.stack || extracted.stack,
      componentStack: params.componentStack,
      requestId: params.requestId || extracted.requestId || lastApiRequestId,
      sessionId: clientSessionId,
      novelId: params.novelId,
      request: params.request,
      context: params.context,
      breadcrumbs: getErrorBreadcrumbs(),
      appUrl: typeof window !== "undefined" ? window.location.href : undefined,
      viewport:
        typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight}` : undefined,
      language: typeof navigator !== "undefined" ? navigator.language : undefined,
      online: typeof navigator !== "undefined" ? navigator.onLine : undefined,
    };

    const res = await apiFetch("/api/error-logs/client", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data && typeof data === "object"
      ? { id: data.id, fingerprint: data.fingerprint }
      : null;
  } catch {
    return null;
  }
}

/**
 * Installs global `window.onerror` and `unhandledrejection` listeners once so
 * uncaught browser runtime crashes are automatically logged with full context.
 */
export function installGlobalClientErrorCapture(): void {
  if (globalHooksInstalled || typeof window === "undefined") return;
  globalHooksInstalled = true;

  addErrorBreadcrumb({
    type: "navigation",
    message: `App loaded at ${window.location.pathname}${window.location.search}`,
  });

  setApiResponseObserver(({ method, url, status, requestId }) => {
    setLastApiRequestId(requestId);
    let cleanPath = url;
    try {
      const parsed = new URL(url, window.location.origin);
      cleanPath = parsed.pathname;
    } catch {
      cleanPath = url.split("?")[0];
    }
    addErrorBreadcrumb({
      type: "api",
      level: status >= 500 ? "error" : status >= 400 ? "warn" : "info",
      message: `${method} ${cleanPath} -> HTTP ${status}`,
      data: requestId ? { requestId, status } : { status },
    });
  });

  window.addEventListener("error", (event) => {
    // Ignore benign ResizeObserver loop notifications
    if (
      typeof event.message === "string" &&
      /ResizeObserver loop/i.test(event.message)
    ) {
      return;
    }
    void reportClientError({
      source: "client",
      severity: "fatal",
      category: "window_uncaught_error",
      module: "Browser Runtime",
      message: event.message || "Uncaught window error",
      error: event.error,
      context: {
        filename: event.filename || undefined,
        lineno: event.lineno || undefined,
        colno: event.colno || undefined,
      },
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === "string"
          ? reason
          : "Unhandled Promise rejection";
    if (/ResizeObserver loop/i.test(msg)) return;

    void reportClientError({
      source: "client",
      severity: "error",
      category: "unhandled_promise_rejection",
      module: "Browser Runtime",
      message: msg,
      error: reason,
    });
  });
}
