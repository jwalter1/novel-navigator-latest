import { AsyncLocalStorage } from "async_hooks";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import type { Express, NextFunction, Request, Response } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { isSqlConfigured, queryWithRetry } from "../src/db/index.ts";

export type CentralErrorSource =
  | "server"
  | "client"
  | "api-provider"
  | "storyboard-harness"
  | "import-pipeline"
  | "process";

export type CentralErrorSeverity = "fatal" | "error" | "warn";

export type CentralErrorStatus = "open" | "investigating" | "resolved" | "ignored";

export interface ErrorBreadcrumb {
  timestamp: string;
  type: "navigation" | "api" | "ui" | "harness" | "console" | "system";
  message: string;
  level?: "info" | "warn" | "error";
  data?: Record<string, unknown>;
}

export interface SerializedErrorCause {
  name: string;
  message: string;
  code?: string;
  syscall?: string;
  stack?: string;
}

export interface CentralErrorRequestSnapshot {
  method?: string;
  route?: string;
  url?: string;
  query?: Record<string, unknown>;
  body?: unknown;
  responseBody?: unknown;
  durationMs?: number;
  userAgent?: string;
  referer?: string;
  ip?: string;
}

export interface CentralErrorEnvironment {
  runtime: "node" | "browser";
  nodeVersion?: string;
  platform?: string;
  revision?: string;
  appUrl?: string;
  userAgent?: string;
  viewport?: string;
  language?: string;
  online?: boolean;
  memoryRssMb?: number;
}

export interface CentralErrorRecord {
  id: string;
  fingerprint: string;
  timestamp: string;
  source: CentralErrorSource;
  severity: CentralErrorSeverity;
  status: CentralErrorStatus;
  category: string;
  module: string;
  message: string;
  errorName?: string;
  errorCode?: string;
  syscall?: string;
  httpStatus?: number;
  stack?: string;
  componentStack?: string;
  causeChain?: SerializedErrorCause[];
  requestId?: string;
  sessionId?: string;
  novelId?: string;
  userEmail?: string;
  request?: CentralErrorRequestSnapshot;
  context?: Record<string, unknown>;
  breadcrumbs?: ErrorBreadcrumb[];
  environment?: CentralErrorEnvironment;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNote?: string;
}

export interface RecordCentralErrorInput {
  source: CentralErrorSource;
  severity?: CentralErrorSeverity;
  category?: string;
  module?: string;
  message?: string;
  error?: unknown;
  errorName?: string;
  errorCode?: string;
  syscall?: string;
  httpStatus?: number;
  stack?: string;
  componentStack?: string;
  causeChain?: SerializedErrorCause[];
  requestId?: string;
  sessionId?: string;
  novelId?: string;
  userEmail?: string;
  request?: CentralErrorRequestSnapshot;
  context?: Record<string, unknown>;
  breadcrumbs?: ErrorBreadcrumb[];
  environment?: Partial<CentralErrorEnvironment>;
}

export interface CentralErrorQueryFilters {
  range?: "1h" | "24h" | "7d" | "30d" | "all";
  status?: CentralErrorStatus | "all";
  severity?: CentralErrorSeverity | "all";
  source?: CentralErrorSource | "all";
  category?: string;
  novelId?: string;
  httpStatus?: string;
  fingerprint?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface CentralErrorIssueGroup {
  fingerprint: string;
  count: number;
  openCount: number;
  firstSeen: string;
  lastSeen: string;
  latestId: string;
  source: CentralErrorSource;
  severity: CentralErrorSeverity;
  status: CentralErrorStatus;
  category: string;
  module: string;
  message: string;
  errorName?: string;
  errorCode?: string;
  httpStatus?: number;
  routes: string[];
  novelIds: string[];
}

export interface CentralErrorDashboardResponse {
  generatedAt: string;
  range: NonNullable<CentralErrorQueryFilters["range"]>;
  kpis: {
    totalEvents: number;
    openEvents: number;
    fatalAnd5xxEvents: number;
    uniqueFingerprints: number;
    openFingerprints: number;
    resolvedEvents: number;
    last24hEvents: number;
  };
  facets: {
    sources: string[];
    categories: string[];
    modules: string[];
    novelIds: string[];
    httpStatuses: number[];
  };
  groups: CentralErrorIssueGroup[];
  events: CentralErrorRecord[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
  };
}

interface ActiveRequestErrorContext {
  requestId: string;
  startedAt: number;
  method: string;
  route: string;
  url: string;
  query: Record<string, unknown>;
  body: unknown;
  userAgent?: string;
  referer?: string;
  ip?: string;
  userEmail?: string;
  novelId?: string;
  capturedRecordId?: string;
  capturedError?: unknown;
  capturedContext?: Record<string, unknown>;
}

const requestErrorContextStorage = new AsyncLocalStorage<ActiveRequestErrorContext>();

const MAX_IN_MEMORY_ERRORS = 10_000;
const S3_ERROR_REPO_KEY = "_system/central-error-repository.json";
const MAX_STRING_CHARS = 8_000;
const MAX_STACK_CHARS = 20_000;
const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 60;
const MAX_OBJECT_KEYS = 80;

const SENSITIVE_KEY_RE =
  /^(?:authorization|cookie|set-cookie|x-api-key|api[_-]?key|secret|client[_-]?secret|access[_-]?token|refresh[_-]?token|id[_-]?token|token|password|passwd|passcode|private[_-]?key|credential|credentials|aws[_-]?secret)$/i;

const SECRET_VALUE_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  { re: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: "Bearer [REDACTED]" },
  { re: /\bAIza[0-9A-Za-z\-_]{25,}\b/g, replacement: "[REDACTED_GOOGLE_KEY]" },
  { re: /\bsk-[A-Za-z0-9\-_]{20,}\b/g, replacement: "[REDACTED_API_KEY]" },
  { re: /\bghp_[A-Za-z0-9]{20,}\b/g, replacement: "[REDACTED_GH_TOKEN]" },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, replacement: "[REDACTED_AWS_KEY]" },
  {
    re: /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]{200,}/g,
    replacement: "[base64 image data omitted]",
  },
];

function isVitestEnvironment(): boolean {
  return process.env.VITEST === "true" || Boolean(process.env.VITEST_WORKER_ID);
}

function resolveLocalLogFilePath(): string {
  const preferredDir = path.join(process.cwd(), ".runtime-data");
  try {
    fs.mkdirSync(preferredDir, { recursive: true });
    return path.join(preferredDir, "central-error-repository.jsonl");
  } catch {
    return path.join(os.tmpdir(), "novel-navigator-central-error-repository.jsonl");
  }
}

const LOCAL_LOG_FILE_PATH = resolveLocalLogFilePath();

const recordsInMemory: CentralErrorRecord[] = [];
const recordsById = new Map<string, CentralErrorRecord>();
let localHydrated = false;
let sqlTableReady = false;
let sqlHydrationPromise: Promise<void> | null = null;
let s3HydrationPromise: Promise<void> | null = null;
let s3SyncTimer: NodeJS.Timeout | null = null;
let s3Config: {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
} | null = null;

// In-memory rate limiter for client ingestion (30 error reports / 60s / IP)
const clientIngestRateMap = new Map<string, { count: number; windowStart: number }>();

export function configureCentralErrorS3Persistence(config: {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
}): void {
  s3Config = config;
}

export function resetCentralErrorRepositoryForTests(): void {
  recordsInMemory.length = 0;
  recordsById.clear();
  clientIngestRateMap.clear();
  localHydrated = false;
  sqlTableReady = false;
  sqlHydrationPromise = null;
  s3HydrationPromise = null;
  if (s3SyncTimer) {
    clearTimeout(s3SyncTimer);
    s3SyncTimer = null;
  }
}

export function redactSensitiveString(input: string, maxLength = MAX_STRING_CHARS): string {
  let out = String(input ?? "");
  for (const { re, replacement } of SECRET_VALUE_PATTERNS) {
    out = out.replace(re, replacement);
  }
  // Catch raw large base64 blobs (e.g., base64 image field without data: prefix)
  if (out.length > 512 && /^[A-Za-z0-9+/=\s]+$/.test(out.slice(0, 512))) {
    return `[base64 payload omitted: ${out.length} chars]`;
  }
  if (out.length > maxLength) {
    return `${out.slice(0, maxLength)}… [truncated ${out.length - maxLength} chars]`;
  }
  return out;
}

export function sanitizeValueForErrorLog(
  value: unknown,
  depth = 0,
  seen?: WeakSet<object>,
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "boolean" || typeof value === "number") {
    return Number.isFinite(value as number) || typeof value === "boolean" ? value : String(value);
  }
  if (typeof value === "string") {
    return redactSensitiveString(value);
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : String(value);
  }
  if (Buffer.isBuffer(value)) {
    return `[Buffer omitted: ${value.length} bytes]`;
  }
  if (depth >= MAX_DEPTH) {
    return "[Max depth reached]";
  }

  const tracker = seen ?? new WeakSet<object>();
  if (typeof value === "object") {
    if (tracker.has(value as object)) {
      return "[Circular]";
    }
    tracker.add(value as object);
  }

  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_ITEMS).map((item) =>
      sanitizeValueForErrorLog(item, depth + 1, tracker),
    );
    if (value.length > MAX_ARRAY_ITEMS) {
      sliced.push(`[+${value.length - MAX_ARRAY_ITEMS} more items]`);
    }
    return sliced;
  }

  if (value instanceof Error) {
    const errObj = value as Error & {
      code?: unknown;
      syscall?: unknown;
      errno?: unknown;
      status?: unknown;
      statusCode?: unknown;
    };
    return {
      name: errObj.name,
      message: redactSensitiveString(errObj.message || String(errObj)),
      ...(errObj.code !== undefined ? { code: String(errObj.code) } : {}),
      ...(errObj.syscall !== undefined ? { syscall: String(errObj.syscall) } : {}),
      ...(errObj.errno !== undefined ? { errno: errObj.errno } : {}),
      ...(typeof errObj.status === "number" ? { status: errObj.status } : {}),
      ...(typeof errObj.statusCode === "number" ? { statusCode: errObj.statusCode } : {}),
      ...(errObj.stack ? { stack: redactSensitiveString(errObj.stack, MAX_STACK_CHARS) } : {}),
    };
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [key, val] of entries) {
      if (count >= MAX_OBJECT_KEYS) {
        out.__truncatedKeys = `+${entries.length - MAX_OBJECT_KEYS} keys omitted`;
        break;
      }
      count += 1;
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = "[REDACTED]";
        continue;
      }
      if (/^(?:base64|imageBase64|audioBase64|dataUrl|imageDataUrl|rawBuffer)$/i.test(key)) {
        if (typeof val === "string") {
          out[key] = `[binary/base64 omitted: ${val.length} chars]`;
        } else {
          out[key] = "[binary omitted]";
        }
        continue;
      }
      out[key] = sanitizeValueForErrorLog(val, depth + 1, tracker);
    }
    return out;
  }

  return redactSensitiveString(String(value));
}

function sanitizeRecordObject(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const sanitized = sanitizeValueForErrorLog(input, 0);
  if (sanitized && typeof sanitized === "object" && !Array.isArray(sanitized)) {
    const obj = sanitized as Record<string, unknown>;
    return Object.keys(obj).length > 0 ? obj : undefined;
  }
  return undefined;
}

export function extractErrorDetails(err: unknown): {
  errorName?: string;
  message?: string;
  errorCode?: string;
  syscall?: string;
  httpStatus?: number;
  stack?: string;
  causeChain?: SerializedErrorCause[];
  extraFields?: Record<string, unknown>;
} {
  if (!err) return {};
  if (typeof err === "string") {
    return { message: redactSensitiveString(err) };
  }
  if (typeof err !== "object") {
    return { message: redactSensitiveString(String(err)) };
  }

  const e = err as Record<string, unknown>;
  const errorName =
    typeof e.name === "string" && e.name.trim() ? e.name.trim().slice(0, 120) : undefined;
  const message =
    typeof e.message === "string" && e.message.trim()
      ? redactSensitiveString(e.message.trim())
      : undefined;
  const errorCode =
    e.code !== undefined && e.code !== null && String(e.code).trim()
      ? String(e.code).trim().slice(0, 80)
      : undefined;
  const syscall =
    typeof e.syscall === "string" && e.syscall.trim() ? e.syscall.trim().slice(0, 80) : undefined;
  const metadata = e.$metadata as Record<string, unknown> | undefined;
  const rawStatus =
    typeof e.status === "number"
      ? e.status
      : typeof e.statusCode === "number"
        ? e.statusCode
        : typeof metadata?.httpStatusCode === "number"
          ? metadata.httpStatusCode
          : undefined;
  const httpStatus =
    typeof rawStatus === "number" && rawStatus >= 100 && rawStatus <= 599
      ? Math.trunc(rawStatus)
      : undefined;
  const stack =
    typeof e.stack === "string" && e.stack.trim()
      ? redactSensitiveString(e.stack.trim(), MAX_STACK_CHARS)
      : undefined;

  // Walk cause chain up to 5 levels deep
  const causeChain: SerializedErrorCause[] = [];
  let cursor: unknown = e.cause;
  const visited = new Set<unknown>([err]);
  while (cursor && typeof cursor === "object" && !visited.has(cursor) && causeChain.length < 5) {
    visited.add(cursor);
    const c = cursor as Record<string, unknown>;
    causeChain.push({
      name: typeof c.name === "string" ? c.name : "Error",
      message: redactSensitiveString(
        typeof c.message === "string" ? c.message : String(cursor),
        2_000,
      ),
      ...(c.code !== undefined ? { code: String(c.code) } : {}),
      ...(typeof c.syscall === "string" ? { syscall: c.syscall } : {}),
      ...(typeof c.stack === "string"
        ? { stack: redactSensitiveString(c.stack, 4_000) }
        : {}),
    });
    cursor = c.cause;
  }

  // Capture any extra enumerable fields (e.g. details, finishReason, blockReason, path, errno)
  const extraFields: Record<string, unknown> = {};
  const skip = new Set(["name", "message", "stack", "cause", "code", "syscall", "status", "statusCode"]);
  for (const [k, v] of Object.entries(e)) {
    if (skip.has(k) || v === undefined) continue;
    extraFields[k] = sanitizeValueForErrorLog(v, 1);
  }

  return {
    errorName,
    message,
    errorCode,
    syscall,
    httpStatus,
    stack,
    causeChain: causeChain.length > 0 ? causeChain : undefined,
    extraFields: Object.keys(extraFields).length > 0 ? extraFields : undefined,
  };
}

export function inferErrorCategory(params: {
  explicitCategory?: string;
  message: string;
  errorCode?: string;
  httpStatus?: number;
  source: CentralErrorSource;
}): string {
  if (params.explicitCategory && params.explicitCategory.trim()) {
    return params.explicitCategory.trim().slice(0, 80);
  }
  const msg = params.message;
  const code = params.errorCode || "";
  if (
    /\bENOENT\b|\bspawn\s+\S+|\bEACCES\b|\bENOSPC\b|\bEROFS\b|command\s+not\s+found|cannot\s+find\s+module/i.test(
      `${code} ${msg}`,
    )
  ) {
    return "server_runtime_dependency";
  }
  if (
    params.httpStatus === 401 ||
    params.httpStatus === 403 ||
    /unauthorized|forbidden|permission\s*denied|admin\s*privileges|invalid\s*token/i.test(msg)
  ) {
    return "auth_or_permission";
  }
  if (
    params.httpStatus === 429 ||
    /quota|rate\s*limit|resource[_\s-]?exhausted|too\s*many\s*requests/i.test(msg)
  ) {
    return "quota_or_rate_limit";
  }
  if (
    /53300|57P0|postgres|neon|database|sql|relation\s+"[^"]+"\s+does\s+not\s+exist/i.test(
      `${code} ${msg}`,
    )
  ) {
    return "database_error";
  }
  if (/NoSuchKey|AccessDenied|S3|bucket/i.test(`${code} ${msg}`)) {
    return "storage_s3_error";
  }
  if (/safety|blocked|prohibited|content\s*filter|did\s*not\s*return\s*(?:an?\s*)?(?:image|layer)/i.test(msg)) {
    return "ai_generation_content";
  }
  if (/timeout|timed?\s*out|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch\s*failed|network\s*error/i.test(`${code} ${msg}`)) {
    return "network_or_timeout";
  }
  if (params.source === "client" && /TypeError|ReferenceError|RangeError|ChunkLoadError|Minified React/i.test(msg)) {
    return "client_runtime_exception";
  }
  if (params.httpStatus && params.httpStatus >= 500) {
    return "server_internal_error";
  }
  if (params.httpStatus && params.httpStatus >= 400) {
    return "request_validation_error";
  }
  return "application_error";
}

function normalizeMessageForFingerprint(raw: string): string {
  return raw
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b(?:req|err|imp|beat|ev)_[a-z0-9_-]{4,}\b/gi, "<id>")
    .replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g, "<ts>")
    .replace(/\b\d{4,}\b/g, "<num>")
    .replace(/\/tmp\/[^\s'"]+/g, "<tmpfile>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function extractTopStackFrame(stack?: string): string {
  if (!stack) return "";
  const lines = stack.split(/\r?\n/).map((l) => l.trim());
  for (const line of lines) {
    if (
      line.startsWith("at ") &&
      !line.includes("node_modules") &&
      !line.includes("node:internal") &&
      !line.includes("centralErrorRepository")
    ) {
      return line.replace(/:\d+:\d+\)?$/, "").slice(0, 140);
    }
  }
  return "";
}

export function computeErrorFingerprint(parts: {
  source: CentralErrorSource;
  module: string;
  route?: string;
  errorName?: string;
  errorCode?: string;
  httpStatus?: number;
  message: string;
  stack?: string;
}): string {
  const normalizedRoute = (parts.route || "")
    .replace(/\/[a-z0-9-]{20,}/gi, "/:id")
    .replace(/\/\d+\b/g, "/:n")
    .split("?")[0];
  const topFrame = extractTopStackFrame(parts.stack);
  const sig = [
    parts.source,
    parts.module.toLowerCase(),
    normalizedRoute,
    parts.errorName || "",
    parts.errorCode || "",
    parts.httpStatus ? String(parts.httpStatus) : "",
    topFrame,
    normalizeMessageForFingerprint(parts.message),
  ].join("|");
  return `fp_${crypto.createHash("sha256").update(sig).digest("hex").slice(0, 16)}`;
}

function inferModuleFromRoute(route?: string, fallback = "General"): string {
  if (!route) return fallback;
  const p = route.toLowerCase();
  if (p.includes("/nano-banana-layers")) return "Nano Banana Layering";
  if (p.includes("/generate-image") || p.includes("/distill-visual-prompt") || p.includes("/animate-cover")) {
    return "Image Generation";
  }
  if (p.includes("/analyze-background-transitions") || p.includes("/craft-beat-visual-prompt")) {
    return "Storyboard Harness";
  }
  if (p.includes("/s3/")) return "Asset Storage (S3)";
  if (p.includes("/import")) return "Book Import Pipeline";
  if (p.includes("/tts/") || p.includes("/elevenlabs")) return "Audio / TTS";
  if (p.includes("/chat") || p.includes("/companion") || p.includes("/vocabulary")) return "Reader AI";
  if (p.includes("/library-search") || p.includes("/related-")) return "Library Search";
  if (p.includes("/admin/")) return "Admin API";
  if (p.includes("/user/")) return "User Data";
  return fallback;
}

function extractNovelIdFromRequest(req: Request): string | undefined {
  const candidates = [
    req.body?.novelId,
    req.body?.bookId,
    req.query?.novelId,
    req.params?.novelId,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim() && /^[a-z0-9_-]{1,100}$/i.test(c.trim())) {
      return c.trim();
    }
  }
  // Try extracting from s3Key / baseS3Key like "novels/the-castle/..."
  const keyCandidate =
    typeof req.body?.baseS3Key === "string"
      ? req.body.baseS3Key
      : typeof req.body?.key === "string"
        ? req.body.key
        : typeof req.query?.key === "string"
          ? req.query.key
          : "";
  const match = keyCandidate.match(/^novels\/([a-z0-9-]+)\//i);
  return match ? match[1] : undefined;
}

function buildNodeEnvironment(): CentralErrorEnvironment {
  let memoryRssMb: number | undefined;
  try {
    memoryRssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
  } catch {
    // ignore
  }
  return {
    runtime: "node",
    nodeVersion: process.version,
    platform: `${process.platform}/${process.arch}`,
    revision: process.env.K_REVISION || process.env.NODE_ENV || "dev",
    memoryRssMb,
  };
}

function addRecordToMemory(record: CentralErrorRecord): void {
  const existing = recordsById.get(record.id);
  if (existing) {
    Object.assign(existing, record);
    return;
  }
  recordsById.set(record.id, record);
  recordsInMemory.push(record);
  if (recordsInMemory.length > MAX_IN_MEMORY_ERRORS) {
    const removed = recordsInMemory.splice(0, recordsInMemory.length - MAX_IN_MEMORY_ERRORS);
    for (const item of removed) {
      recordsById.delete(item.id);
    }
  }
}

function hydrateFromLocalFileSync(): void {
  if (localHydrated) return;
  localHydrated = true;
  if (isVitestEnvironment()) return;
  try {
    if (!fs.existsSync(LOCAL_LOG_FILE_PATH)) return;
    const raw = fs.readFileSync(LOCAL_LOG_FILE_PATH, "utf8");
    if (!raw.trim()) return;
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as CentralErrorRecord;
        if (parsed && typeof parsed.id === "string" && typeof parsed.timestamp === "string") {
          addRecordToMemory(parsed);
        }
      } catch {
        // Ignore malformed trailing line
      }
    }
    recordsInMemory.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  } catch (err) {
    console.warn("[CentralErrorRepo] Failed to read local JSONL:", err);
  }
}

function appendRecordToLocalFile(record: CentralErrorRecord): void {
  if (isVitestEnvironment()) return;
  try {
    fs.mkdirSync(path.dirname(LOCAL_LOG_FILE_PATH), { recursive: true });
    fs.appendFileSync(LOCAL_LOG_FILE_PATH, `${JSON.stringify(record)}\n`, "utf8");
  } catch (err) {
    console.warn("[CentralErrorRepo] Could not append to local JSONL:", err);
  }
}

function rewriteLocalFileSnapshot(): void {
  if (isVitestEnvironment()) return;
  try {
    fs.mkdirSync(path.dirname(LOCAL_LOG_FILE_PATH), { recursive: true });
    const payload = recordsInMemory.map((r) => JSON.stringify(r)).join("\n");
    fs.writeFileSync(LOCAL_LOG_FILE_PATH, payload ? `${payload}\n` : "", "utf8");
  } catch (err) {
    console.warn("[CentralErrorRepo] Could not rewrite local JSONL snapshot:", err);
  }
}

async function ensureSqlErrorTable(): Promise<boolean> {
  if (!isSqlConfigured()) return false;
  if (sqlTableReady) return true;
  try {
    await queryWithRetry(
      `CREATE TABLE IF NOT EXISTS central_error_events (
        id TEXT PRIMARY KEY,
        fingerprint TEXT NOT NULL,
        timestamp TIMESTAMPTZ NOT NULL,
        source TEXT NOT NULL,
        severity TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        category TEXT NOT NULL,
        module TEXT NOT NULL,
        message TEXT NOT NULL,
        http_status INTEGER,
        request_id TEXT,
        novel_id TEXT,
        user_email TEXT,
        payload_json JSONB NOT NULL,
        resolved_at TIMESTAMPTZ,
        resolved_by TEXT,
        resolution_note TEXT
      )`,
      [],
      2,
    );
    await queryWithRetry(
      `CREATE INDEX IF NOT EXISTS central_error_events_ts_idx ON central_error_events (timestamp DESC)`,
      [],
      1,
    );
    await queryWithRetry(
      `CREATE INDEX IF NOT EXISTS central_error_events_fp_idx ON central_error_events (fingerprint)`,
      [],
      1,
    );
    await queryWithRetry(
      `CREATE INDEX IF NOT EXISTS central_error_events_status_idx ON central_error_events (status)`,
      [],
      1,
    );
    sqlTableReady = true;
    return true;
  } catch (err) {
    console.warn(
      "[CentralErrorRepo] Could not bootstrap PostgreSQL table:",
      (err as Error)?.message || err,
    );
    return false;
  }
}

async function persistRecordToSql(record: CentralErrorRecord): Promise<void> {
  if (isVitestEnvironment() || !isSqlConfigured()) return;
  try {
    const ready = await ensureSqlErrorTable();
    if (!ready) return;
    await queryWithRetry(
      `INSERT INTO central_error_events (
        id, fingerprint, timestamp, source, severity, status, category, module,
        message, http_status, request_id, novel_id, user_email, payload_json,
        resolved_at, resolved_by, resolution_note
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, $13, $14::jsonb,
        $15, $16, $17
      ) ON CONFLICT (id) DO UPDATE SET
        status = EXCLUDED.status,
        payload_json = EXCLUDED.payload_json,
        resolved_at = EXCLUDED.resolved_at,
        resolved_by = EXCLUDED.resolved_by,
        resolution_note = EXCLUDED.resolution_note`,
      [
        record.id,
        record.fingerprint,
        record.timestamp,
        record.source,
        record.severity,
        record.status,
        record.category,
        record.module,
        record.message,
        record.httpStatus ?? null,
        record.requestId ?? null,
        record.novelId ?? null,
        record.userEmail ?? null,
        JSON.stringify(record),
        record.resolvedAt ?? null,
        record.resolvedBy ?? null,
        record.resolutionNote ?? null,
      ],
      1,
    );
  } catch (err) {
    console.warn(
      "[CentralErrorRepo] SQL write failed (retained in local/S3 store):",
      (err as Error)?.message || err,
    );
  }
}

async function hydrateFromSqlOnce(): Promise<void> {
  if (isVitestEnvironment() || !isSqlConfigured()) return;
  if (sqlHydrationPromise) return sqlHydrationPromise;
  sqlHydrationPromise = (async () => {
    try {
      const ready = await ensureSqlErrorTable();
      if (!ready) return;
      const result = await queryWithRetry<{
        payload_json: CentralErrorRecord | string;
        status: CentralErrorStatus;
        resolved_at: Date | string | null;
        resolved_by: string | null;
        resolution_note: string | null;
      }>(
        `SELECT payload_json, status, resolved_at, resolved_by, resolution_note
         FROM central_error_events
         ORDER BY timestamp DESC
         LIMIT $1`,
        [MAX_IN_MEMORY_ERRORS],
        2,
      );
      for (const row of result.rows) {
        const parsed =
          typeof row.payload_json === "string"
            ? (JSON.parse(row.payload_json) as CentralErrorRecord)
            : row.payload_json;
        if (!parsed || typeof parsed.id !== "string") continue;
        parsed.status = row.status || parsed.status || "open";
        if (row.resolved_at) {
          parsed.resolvedAt =
            row.resolved_at instanceof Date
              ? row.resolved_at.toISOString()
              : new Date(row.resolved_at).toISOString();
        }
        if (row.resolved_by) parsed.resolvedBy = row.resolved_by;
        if (row.resolution_note) parsed.resolutionNote = row.resolution_note;
        addRecordToMemory(parsed);
      }
      recordsInMemory.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    } catch (err) {
      console.warn(
        "[CentralErrorRepo] SQL hydration failed:",
        (err as Error)?.message || err,
      );
    }
  })();
  return sqlHydrationPromise;
}

async function hydrateFromS3Once(): Promise<void> {
  if (isVitestEnvironment() || !s3Config) return;
  if (s3HydrationPromise) return s3HydrationPromise;
  s3HydrationPromise = (async () => {
    try {
      const client = s3Config?.getS3Client();
      const bucket = s3Config?.getS3Bucket();
      if (!client || !bucket) return;
      const resp = await client.send(
        new GetObjectCommand({ Bucket: bucket, Key: S3_ERROR_REPO_KEY }),
      );
      if (!resp.Body) return;
      const chunks: Buffer[] = [];
      for await (const chunk of resp.Body as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
      }
      const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        events?: CentralErrorRecord[];
      };
      if (Array.isArray(parsed?.events)) {
        for (const ev of parsed.events) {
          if (ev && typeof ev.id === "string" && typeof ev.timestamp === "string") {
            addRecordToMemory(ev);
          }
        }
        recordsInMemory.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      }
    } catch (err: any) {
      if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
        console.warn("[CentralErrorRepo] S3 hydration warning:", err?.message || err);
      }
    }
  })();
  return s3HydrationPromise;
}

function scheduleS3Backup(): void {
  if (isVitestEnvironment() || !s3Config) return;
  if (s3SyncTimer) return;
  s3SyncTimer = setTimeout(() => {
    s3SyncTimer = null;
    void flushCentralErrorsToS3();
  }, 4_000);
}

export async function flushCentralErrorsToS3(): Promise<void> {
  if (isVitestEnvironment() || !s3Config) return;
  const client = s3Config.getS3Client();
  const bucket = s3Config.getS3Bucket();
  if (!client || !bucket) return;
  try {
    // Keep up to the newest 4,000 events in S3 snapshot so object stays compact
    const snapshotEvents = recordsInMemory.slice(-4_000);
    const body = Buffer.from(
      JSON.stringify({
        version: 1,
        updatedAt: new Date().toISOString(),
        events: snapshotEvents,
      }),
      "utf8",
    );
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: S3_ERROR_REPO_KEY,
        Body: body,
        ContentType: "application/json; charset=utf-8",
        CacheControl: "no-cache",
      }),
    );
  } catch (err: any) {
    console.warn("[CentralErrorRepo] S3 sync warning:", err?.message || err);
  }
}

export async function ensureCentralErrorRepoHydrated(): Promise<void> {
  hydrateFromLocalFileSync();
  await Promise.allSettled([hydrateFromSqlOnce(), hydrateFromS3Once()]);
}

/**
 * Primary entry point to record an error with full diagnostic context into the
 * central repository (in-memory + local JSONL + PostgreSQL/Neon + S3 snapshot).
 */
export function recordCentralError(input: RecordCentralErrorInput): CentralErrorRecord {
  hydrateFromLocalFileSync();
  const activeReq = requestErrorContextStorage.getStore();
  const extracted = extractErrorDetails(input.error);

  const message = redactSensitiveString(
    (
      input.message ||
      extracted.message ||
      (typeof input.error === "string" ? input.error : "") ||
      "Unknown application error"
    ).trim() || "Unknown application error",
  );

  const errorName = input.errorName || extracted.errorName;
  const errorCode = input.errorCode || extracted.errorCode;
  const syscall = input.syscall || extracted.syscall;
  const httpStatus = input.httpStatus ?? extracted.httpStatus;
  const stack = input.stack
    ? redactSensitiveString(input.stack, MAX_STACK_CHARS)
    : extracted.stack;
  const componentStack = input.componentStack
    ? redactSensitiveString(input.componentStack, MAX_STACK_CHARS)
    : undefined;
  const causeChain = input.causeChain ?? extracted.causeChain;

  const route = input.request?.route || activeReq?.route;
  const moduleName = (
    input.module?.trim() ||
    inferModuleFromRoute(route, input.source === "client" ? "Client UI" : "Server")
  ).slice(0, 100);

  const category = inferErrorCategory({
    explicitCategory: input.category,
    message,
    errorCode,
    httpStatus,
    source: input.source,
  });

  const severity: CentralErrorSeverity =
    input.severity ||
    (input.source === "process" ||
    category === "server_runtime_dependency" ||
    (typeof httpStatus === "number" && httpStatus >= 500)
      ? "fatal"
      : "error");

  const requestSnapshot: CentralErrorRequestSnapshot | undefined =
    input.request || activeReq
      ? {
          method: input.request?.method || activeReq?.method,
          route: input.request?.route || activeReq?.route,
          url: redactSensitiveString(input.request?.url || activeReq?.url || "", 1_500) || undefined,
          query: sanitizeRecordObject(
            (input.request?.query || activeReq?.query) as Record<string, unknown> | undefined,
          ),
          body:
            input.request?.body !== undefined
              ? sanitizeValueForErrorLog(input.request.body)
              : activeReq?.body,
          responseBody:
            input.request?.responseBody !== undefined
              ? sanitizeValueForErrorLog(input.request.responseBody)
              : undefined,
          durationMs:
            input.request?.durationMs ??
            (activeReq ? Math.max(0, Date.now() - activeReq.startedAt) : undefined),
          userAgent: redactSensitiveString(
            input.request?.userAgent || activeReq?.userAgent || "",
            400,
          ) || undefined,
          referer: redactSensitiveString(
            input.request?.referer || activeReq?.referer || "",
            600,
          ) || undefined,
          ip: input.request?.ip || activeReq?.ip,
        }
      : undefined;

  const mergedContext = sanitizeRecordObject({
    ...(activeReq?.capturedContext || {}),
    ...(extracted.extraFields ? { errorDetails: extracted.extraFields } : {}),
    ...(input.context || {}),
  });

  const breadcrumbs: ErrorBreadcrumb[] | undefined = Array.isArray(input.breadcrumbs)
    ? input.breadcrumbs.slice(-30).map((b) => ({
        timestamp:
          typeof b?.timestamp === "string" && b.timestamp ? b.timestamp : new Date().toISOString(),
        type:
          b?.type === "navigation" ||
          b?.type === "api" ||
          b?.type === "ui" ||
          b?.type === "harness" ||
          b?.type === "console" ||
          b?.type === "system"
            ? b.type
            : "system",
        message: redactSensitiveString(String(b?.message || ""), 600),
        level: b?.level === "warn" || b?.level === "error" ? b.level : "info",
        ...(b?.data ? { data: sanitizeRecordObject(b.data) } : {}),
      }))
    : undefined;

  const envBase: CentralErrorEnvironment =
    input.source === "client" || input.source === "storyboard-harness"
      ? {
          runtime: "browser",
          ...(input.environment || {}),
        }
      : {
          ...buildNodeEnvironment(),
          ...(input.environment || {}),
          runtime: "node",
        };

  const fingerprint = computeErrorFingerprint({
    source: input.source,
    module: moduleName,
    route: requestSnapshot?.route,
    errorName,
    errorCode,
    httpStatus,
    message,
    stack,
  });

  const record: CentralErrorRecord = {
    id: `err_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
    fingerprint,
    timestamp: new Date().toISOString(),
    source: input.source,
    severity,
    status: "open",
    category,
    module: moduleName,
    message,
    ...(errorName ? { errorName } : {}),
    ...(errorCode ? { errorCode } : {}),
    ...(syscall ? { syscall } : {}),
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(stack ? { stack } : {}),
    ...(componentStack ? { componentStack } : {}),
    ...(causeChain ? { causeChain } : {}),
    requestId: input.requestId || activeReq?.requestId,
    ...(input.sessionId ? { sessionId: input.sessionId.slice(0, 120) } : {}),
    novelId: input.novelId || activeReq?.novelId,
    userEmail: input.userEmail || activeReq?.userEmail,
    ...(requestSnapshot ? { request: requestSnapshot } : {}),
    ...(mergedContext ? { context: mergedContext } : {}),
    ...(breadcrumbs && breadcrumbs.length > 0 ? { breadcrumbs } : {}),
    environment: envBase,
  };

  addRecordToMemory(record);
  appendRecordToLocalFile(record);
  void persistRecordToSql(record);
  scheduleS3Backup();

  if (activeReq && !activeReq.capturedRecordId && input.source === "server") {
    activeReq.capturedRecordId = record.id;
  }

  return record;
}

/**
 * Call inside any Express route `catch (err)` block to attach the full Error stack,
 * code, syscall, cause chain, and route-specific domain context to the active request
 * so the central repository never loses a single detail.
 */
export function captureRouteError(
  err: unknown,
  options?: {
    module?: string;
    category?: string;
    httpStatus?: number;
    novelId?: string;
    context?: Record<string, unknown>;
  },
): CentralErrorRecord {
  const activeReq = requestErrorContextStorage.getStore();
  if (activeReq) {
    activeReq.capturedError = err;
    if (options?.context) {
      activeReq.capturedContext = {
        ...(activeReq.capturedContext || {}),
        ...options.context,
      };
    }
    if (options?.novelId && !activeReq.novelId) {
      activeReq.novelId = options.novelId;
    }
  }
  return recordCentralError({
    source: "server",
    error: err,
    module: options?.module,
    category: options?.category,
    httpStatus: options?.httpStatus ?? 500,
    novelId: options?.novelId,
    context: options?.context,
  });
}

function shouldAutoCaptureHttpResponse(route: string, status: number): boolean {
  if (status < 400) return false;
  // Never recurse on the error logging endpoints themselves
  if (route.startsWith("/api/error-logs")) return false;
  // Always capture every 5xx server failure!
  if (status >= 500) return true;
  // Skip expected benign 404s on optional asset/file existence lookups
  if (
    status === 404 &&
    (route.startsWith("/api/s3/get") ||
      route.startsWith("/api/s3/exists") ||
      route.startsWith("/api/s3/list") ||
      route.startsWith("/api/catalog/"))
  ) {
    return false;
  }
  // Skip noisy unauthenticated 401 probes on quota/user status if guest
  if (status === 401 && route.startsWith("/api/user/")) {
    return false;
  }
  return true;
}

/**
 * Global `/api` middleware that assigns a correlation `X-Request-Id`, preserves
 * a sanitized request snapshot in AsyncLocalStorage, and automatically captures
 * any 4xx/5xx API failure that wasn't already recorded by `captureRouteError`.
 */
export function centralErrorRequestMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incomingReqId =
    typeof req.headers["x-request-id"] === "string" &&
    /^[a-zA-Z0-9._-]{4,80}$/.test(req.headers["x-request-id"].trim())
      ? req.headers["x-request-id"].trim()
      : "";
  const requestId =
    incomingReqId || `req_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;

  res.setHeader("X-Request-Id", requestId);

  const authUser = (req as Request & { authUser?: { email?: string } }).authUser;
  const fullPath = req.originalUrl?.split("?")[0] || req.path || "/";

  const activeCtx: ActiveRequestErrorContext = {
    requestId,
    startedAt: Date.now(),
    method: req.method,
    route: fullPath,
    url: req.originalUrl || req.url || fullPath,
    query: (sanitizeValueForErrorLog(req.query || {}) as Record<string, unknown>) || {},
    body: req.body !== undefined ? sanitizeValueForErrorLog(req.body) : undefined,
    userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
    referer: typeof req.headers.referer === "string" ? req.headers.referer : undefined,
    ip: req.ip,
    userEmail: authUser?.email,
    novelId: extractNovelIdFromRequest(req),
  };

  let capturedResponsePayload: unknown;
  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 400) {
      capturedResponsePayload = body;
    }
    return origJson(body);
  }) as typeof res.json;

  res.on("finish", () => {
    const status = res.statusCode;
    // Update userEmail/novelId if auth middleware attached it later in the pipeline
    const lateAuth = (req as Request & { authUser?: { email?: string } }).authUser;
    if (lateAuth?.email && !activeCtx.userEmail) {
      activeCtx.userEmail = lateAuth.email;
    }
    if (!activeCtx.novelId) {
      activeCtx.novelId = extractNovelIdFromRequest(req);
    }

    if (!shouldAutoCaptureHttpResponse(activeCtx.route, status)) {
      return;
    }

    // If `captureRouteError` already recorded this request's error, enrich it with final status & response body
    if (activeCtx.capturedRecordId) {
      const existing = recordsById.get(activeCtx.capturedRecordId);
      if (existing) {
        existing.httpStatus = status;
        if (existing.request) {
          existing.request.durationMs = Math.max(0, Date.now() - activeCtx.startedAt);
          if (capturedResponsePayload !== undefined) {
            existing.request.responseBody = sanitizeValueForErrorLog(capturedResponsePayload);
          }
        }
        if (activeCtx.userEmail && !existing.userEmail) {
          existing.userEmail = activeCtx.userEmail;
        }
        void persistRecordToSql(existing);
        scheduleS3Backup();
      }
      return;
    }

    const respObj =
      capturedResponsePayload && typeof capturedResponsePayload === "object"
        ? (capturedResponsePayload as Record<string, unknown>)
        : undefined;
    const responseMessage =
      (typeof respObj?.error === "string" && respObj.error) ||
      (typeof respObj?.message === "string" && respObj.message) ||
      `HTTP ${status} on ${activeCtx.method} ${activeCtx.route}`;

    requestErrorContextStorage.run(activeCtx, () => {
      recordCentralError({
        source: "server",
        severity: status >= 500 ? "fatal" : status === 429 ? "warn" : "error",
        message: responseMessage,
        error: activeCtx.capturedError,
        httpStatus: status,
        request: {
          method: activeCtx.method,
          route: activeCtx.route,
          url: activeCtx.url,
          query: activeCtx.query,
          body: activeCtx.body,
          responseBody: capturedResponsePayload,
          durationMs: Math.max(0, Date.now() - activeCtx.startedAt),
          userAgent: activeCtx.userAgent,
          referer: activeCtx.referer,
          ip: activeCtx.ip,
        },
      });
    });
  });

  requestErrorContextStorage.run(activeCtx, () => {
    next();
  });
}

/**
 * Terminal Express error handler for `/api` routes — records full stack + request context
 * before sending the JSON 500 response.
 */
export function centralErrorExpressErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const extracted = extractErrorDetails(err);
  const status =
    extracted.httpStatus && extracted.httpStatus >= 400 && extracted.httpStatus <= 599
      ? extracted.httpStatus
      : 500;
  const record = captureRouteError(err, { httpStatus: status });
  if (res.headersSent) return;
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json({
    error: record.message || "Internal server error.",
    errorId: record.id,
    requestId: record.requestId,
  });
}

export function getActiveRequestId(): string | undefined {
  return requestErrorContextStorage.getStore()?.requestId;
}

function getRangeCutoffMs(range: NonNullable<CentralErrorQueryFilters["range"]>): number {
  const now = Date.now();
  switch (range) {
    case "1h":
      return now - 60 * 60 * 1000;
    case "24h":
      return now - 24 * 60 * 60 * 1000;
    case "7d":
      return now - 7 * 24 * 60 * 60 * 1000;
    case "30d":
      return now - 30 * 24 * 60 * 60 * 1000;
    case "all":
    default:
      return 0;
  }
}

export async function queryCentralErrorDashboard(
  filters: CentralErrorQueryFilters = {},
): Promise<CentralErrorDashboardResponse> {
  await ensureCentralErrorRepoHydrated();

  const range = filters.range || "7d";
  const cutoffMs = getRangeCutoffMs(range);
  const nowMs = Date.now();
  const last24hCutoff = nowMs - 24 * 60 * 60 * 1000;

  const sourcesSet = new Set<string>();
  const categoriesSet = new Set<string>();
  const modulesSet = new Set<string>();
  const novelIdsSet = new Set<string>();
  const httpStatusesSet = new Set<number>();

  const inRange: CentralErrorRecord[] = [];
  let last24hEvents = 0;

  for (const rec of recordsInMemory) {
    sourcesSet.add(rec.source);
    categoriesSet.add(rec.category);
    modulesSet.add(rec.module);
    if (rec.novelId) novelIdsSet.add(rec.novelId);
    if (typeof rec.httpStatus === "number") httpStatusesSet.add(rec.httpStatus);

    const tsMs = Date.parse(rec.timestamp);
    if (tsMs >= last24hCutoff) last24hEvents += 1;
    if (cutoffMs > 0 && tsMs < cutoffMs) continue;
    inRange.push(rec);
  }

  const searchLower = (filters.search || "").trim().toLowerCase();
  const filtered = inRange
    .filter((rec) => {
      if (filters.status && filters.status !== "all" && rec.status !== filters.status) {
        return false;
      }
      if (filters.severity && filters.severity !== "all" && rec.severity !== filters.severity) {
        return false;
      }
      if (filters.source && filters.source !== "all" && rec.source !== filters.source) {
        return false;
      }
      if (filters.category && filters.category !== "all" && rec.category !== filters.category) {
        return false;
      }
      if (filters.novelId && filters.novelId !== "all" && rec.novelId !== filters.novelId) {
        return false;
      }
      if (filters.fingerprint && rec.fingerprint !== filters.fingerprint) {
        return false;
      }
      if (filters.httpStatus && filters.httpStatus !== "all") {
        if (filters.httpStatus === "5xx") {
          if (!rec.httpStatus || rec.httpStatus < 500) return false;
        } else if (filters.httpStatus === "4xx") {
          if (!rec.httpStatus || rec.httpStatus < 400 || rec.httpStatus >= 500) return false;
        } else if (String(rec.httpStatus ?? "") !== filters.httpStatus) {
          return false;
        }
      }
      if (searchLower) {
        const haystack = [
          rec.id,
          rec.fingerprint,
          rec.requestId || "",
          rec.message,
          rec.errorName || "",
          rec.errorCode || "",
          rec.syscall || "",
          rec.module,
          rec.category,
          rec.novelId || "",
          rec.request?.route || "",
          rec.stack || "",
          rec.context ? JSON.stringify(rec.context) : "",
        ]
          .join("\n")
          .toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      return true;
    })
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  // Build deduplicated fingerprint issue groups
  const groupMap = new Map<string, CentralErrorIssueGroup>();
  let openEvents = 0;
  let fatalAnd5xxEvents = 0;
  let resolvedEvents = 0;

  for (const rec of filtered) {
    if (rec.status === "open" || rec.status === "investigating") openEvents += 1;
    if (rec.status === "resolved") resolvedEvents += 1;
    if (rec.severity === "fatal" || (rec.httpStatus && rec.httpStatus >= 500)) {
      fatalAnd5xxEvents += 1;
    }

    const existing = groupMap.get(rec.fingerprint);
    if (!existing) {
      groupMap.set(rec.fingerprint, {
        fingerprint: rec.fingerprint,
        count: 1,
        openCount: rec.status === "open" || rec.status === "investigating" ? 1 : 0,
        firstSeen: rec.timestamp,
        lastSeen: rec.timestamp,
        latestId: rec.id,
        source: rec.source,
        severity: rec.severity,
        status: rec.status,
        category: rec.category,
        module: rec.module,
        message: rec.message,
        errorName: rec.errorName,
        errorCode: rec.errorCode,
        httpStatus: rec.httpStatus,
        routes: rec.request?.route ? [rec.request.route] : [],
        novelIds: rec.novelId ? [rec.novelId] : [],
      });
    } else {
      existing.count += 1;
      if (rec.status === "open" || rec.status === "investigating") {
        existing.openCount += 1;
        if (existing.status === "resolved" || existing.status === "ignored") {
          existing.status = rec.status;
        }
      }
      if (rec.timestamp < existing.firstSeen) existing.firstSeen = rec.timestamp;
      if (rec.timestamp > existing.lastSeen) {
        existing.lastSeen = rec.timestamp;
        existing.latestId = rec.id;
      }
      if (rec.request?.route && !existing.routes.includes(rec.request.route)) {
        existing.routes.push(rec.request.route);
      }
      if (rec.novelId && !existing.novelIds.includes(rec.novelId)) {
        existing.novelIds.push(rec.novelId);
      }
    }
  }

  const groups = Array.from(groupMap.values()).sort((a, b) =>
    b.lastSeen.localeCompare(a.lastSeen),
  );
  const openFingerprints = groups.filter((g) => g.openCount > 0).length;

  const limit = Math.min(Math.max(Number(filters.limit) || 50, 1), 250);
  const offset = Math.max(Number(filters.offset) || 0, 0);
  const pageEvents = filtered.slice(offset, offset + limit);

  return {
    generatedAt: new Date().toISOString(),
    range,
    kpis: {
      totalEvents: filtered.length,
      openEvents,
      fatalAnd5xxEvents,
      uniqueFingerprints: groups.length,
      openFingerprints,
      resolvedEvents,
      last24hEvents,
    },
    facets: {
      sources: Array.from(sourcesSet).sort(),
      categories: Array.from(categoriesSet).sort(),
      modules: Array.from(modulesSet).sort(),
      novelIds: Array.from(novelIdsSet).sort(),
      httpStatuses: Array.from(httpStatusesSet).sort((a, b) => a - b),
    },
    groups,
    events: pageEvents,
    pagination: {
      total: filtered.length,
      limit,
      offset,
    },
  };
}

export async function getCentralErrorById(id: string): Promise<{
  record: CentralErrorRecord;
  relatedCount: number;
  relatedRequestRecords: CentralErrorRecord[];
  bugfixMarkdown: string;
} | null> {
  await ensureCentralErrorRepoHydrated();
  const record = recordsById.get(id);
  if (!record) return null;
  const related = recordsInMemory.filter((r) => r.fingerprint === record.fingerprint);
  const relatedRequestRecords = record.requestId
    ? recordsInMemory.filter((r) => r.requestId === record.requestId && r.id !== record.id)
    : [];
  return {
    record,
    relatedCount: related.length,
    relatedRequestRecords,
    bugfixMarkdown: formatErrorAsBugfixMarkdown(record, {
      occurrenceCount: related.length,
      correlatedRecords: relatedRequestRecords,
    }),
  };
}

export async function updateCentralErrorStatus(params: {
  id: string;
  status: CentralErrorStatus;
  resolutionNote?: string;
  resolvedBy?: string;
  applyToFingerprint?: boolean;
}): Promise<{ updatedCount: number; record: CentralErrorRecord } | null> {
  await ensureCentralErrorRepoHydrated();
  const target = recordsById.get(params.id);
  if (!target) return null;

  const targets = params.applyToFingerprint
    ? recordsInMemory.filter((r) => r.fingerprint === target.fingerprint)
    : [target];

  const nowIso = new Date().toISOString();
  const cleanNote =
    typeof params.resolutionNote === "string"
      ? redactSensitiveString(params.resolutionNote.trim(), 2_000)
      : undefined;

  for (const rec of targets) {
    rec.status = params.status;
    if (params.status === "resolved" || params.status === "ignored") {
      rec.resolvedAt = nowIso;
      if (params.resolvedBy) rec.resolvedBy = params.resolvedBy;
    } else {
      delete rec.resolvedAt;
      delete rec.resolvedBy;
    }
    if (cleanNote !== undefined) {
      rec.resolutionNote = cleanNote || undefined;
    }
    void persistRecordToSql(rec);
  }

  rewriteLocalFileSnapshot();
  scheduleS3Backup();

  return { updatedCount: targets.length, record: target };
}

export async function batchUpdateCentralErrorStatus(params: {
  ids?: string[];
  fingerprints?: string[];
  status: CentralErrorStatus;
  resolutionNote?: string;
  resolvedBy?: string;
  applyToFingerprint?: boolean;
}): Promise<{ updatedCount: number; matchedFingerprints: number }> {
  await ensureCentralErrorRepoHydrated();

  const idSet = new Set(
    (params.ids || []).filter((id): id is string => typeof id === "string" && id.trim().length > 0),
  );
  const fpSet = new Set(
    (params.fingerprints || []).filter(
      (fp): fp is string => typeof fp === "string" && fp.trim().length > 0,
    ),
  );

  if (params.applyToFingerprint && idSet.size > 0) {
    for (const id of idSet) {
      const rec = recordsById.get(id);
      if (rec?.fingerprint) fpSet.add(rec.fingerprint);
    }
  }

  const targetsMap = new Map<string, CentralErrorRecord>();
  for (const id of idSet) {
    const rec = recordsById.get(id);
    if (rec) targetsMap.set(rec.id, rec);
  }
  if (fpSet.size > 0) {
    for (const rec of recordsInMemory) {
      if (fpSet.has(rec.fingerprint)) {
        targetsMap.set(rec.id, rec);
      }
    }
  }

  const targets = Array.from(targetsMap.values());
  if (targets.length === 0) {
    return { updatedCount: 0, matchedFingerprints: 0 };
  }

  const nowIso = new Date().toISOString();
  const cleanNote =
    typeof params.resolutionNote === "string"
      ? redactSensitiveString(params.resolutionNote.trim(), 2_000)
      : undefined;
  const touchedFingerprints = new Set<string>();

  for (const rec of targets) {
    touchedFingerprints.add(rec.fingerprint);
    rec.status = params.status;
    if (params.status === "resolved" || params.status === "ignored") {
      rec.resolvedAt = nowIso;
      if (params.resolvedBy) rec.resolvedBy = params.resolvedBy;
    } else {
      delete rec.resolvedAt;
      delete rec.resolvedBy;
    }
    if (cleanNote !== undefined && cleanNote.length > 0) {
      rec.resolutionNote = cleanNote;
    } else if (cleanNote === "" && (params.status === "open" || params.status === "investigating")) {
      delete rec.resolutionNote;
    }
    void persistRecordToSql(rec);
  }

  rewriteLocalFileSnapshot();
  scheduleS3Backup();

  return {
    updatedCount: targets.length,
    matchedFingerprints: touchedFingerprints.size,
  };
}

export async function pruneCentralErrors(
  scope: "resolved" | "ignored" | "all",
): Promise<{ removedCount: number; remainingCount: number }> {
  await ensureCentralErrorRepoHydrated();
  const before = recordsInMemory.length;
  const kept: CentralErrorRecord[] = [];
  for (const rec of recordsInMemory) {
    const remove =
      scope === "all" ||
      (scope === "resolved" && rec.status === "resolved") ||
      (scope === "ignored" && (rec.status === "ignored" || rec.status === "resolved"));
    if (remove) {
      recordsById.delete(rec.id);
    } else {
      kept.push(rec);
    }
  }
  recordsInMemory.length = 0;
  recordsInMemory.push(...kept);
  rewriteLocalFileSnapshot();

  if (!isVitestEnvironment() && isSqlConfigured()) {
    try {
      const ready = await ensureSqlErrorTable();
      if (ready) {
        if (scope === "all") {
          await queryWithRetry(`DELETE FROM central_error_events`, [], 2);
        } else if (scope === "resolved") {
          await queryWithRetry(
            `DELETE FROM central_error_events WHERE status = 'resolved'`,
            [],
            2,
          );
        } else {
          await queryWithRetry(
            `DELETE FROM central_error_events WHERE status IN ('resolved', 'ignored')`,
            [],
            2,
          );
        }
      }
    } catch (err) {
      console.warn("[CentralErrorRepo] SQL prune warning:", (err as Error)?.message || err);
    }
  }

  await flushCentralErrorsToS3();
  return { removedCount: before - kept.length, remainingCount: kept.length };
}

/**
 * Generates a structured, copy-paste-ready Markdown bugfix brief containing
 * the complete error signature, stack trace, cause chain, sanitized request payload,
 * domain context, pre-crash breadcrumbs, and environment info.
 */
export function formatErrorAsBugfixMarkdown(
  record: CentralErrorRecord,
  options?: {
    occurrenceCount?: number;
    correlatedRecords?: CentralErrorRecord[];
  },
): string {
  const lines: string[] = [];
  lines.push(`# Bugfix Diagnostic Report: ${record.errorName || record.category}`);
  lines.push("");
  lines.push(`- **Error ID**: \`${record.id}\``);
  lines.push(`- **Fingerprint**: \`${record.fingerprint}\`${options?.occurrenceCount ? ` (${options.occurrenceCount} occurrences)` : ""}`);
  lines.push(`- **Timestamp**: ${record.timestamp}`);
  lines.push(`- **Source / Module**: \`${record.source}\` · ${record.module}`);
  lines.push(`- **Severity / Status**: \`${record.severity}\` / \`${record.status}\``);
  lines.push(`- **Category**: \`${record.category}\``);
  if (record.httpStatus !== undefined) lines.push(`- **HTTP Status**: \`${record.httpStatus}\``);
  if (record.errorCode) lines.push(`- **Error Code**: \`${record.errorCode}\``);
  if (record.syscall) lines.push(`- **Syscall**: \`${record.syscall}\``);
  if (record.requestId) lines.push(`- **Request ID**: \`${record.requestId}\``);
  if (record.novelId) lines.push(`- **Book / Novel ID**: \`${record.novelId}\``);
  if (record.userEmail) lines.push(`- **User**: ${record.userEmail}`);
  if (record.resolutionNote) lines.push(`- **Resolution Note**: ${record.resolutionNote}`);

  lines.push("");
  lines.push("## Error Message");
  lines.push("```text");
  lines.push(record.message);
  lines.push("```");

  if (record.stack) {
    lines.push("");
    lines.push("## Stack Trace");
    lines.push("```text");
    lines.push(record.stack);
    lines.push("```");
  }

  if (record.componentStack) {
    lines.push("");
    lines.push("## React Component Stack");
    lines.push("```text");
    lines.push(record.componentStack);
    lines.push("```");
  }

  if (record.causeChain && record.causeChain.length > 0) {
    lines.push("");
    lines.push("## Underlying Cause Chain");
    for (let i = 0; i < record.causeChain.length; i++) {
      const c = record.causeChain[i];
      lines.push(`### Cause #${i + 1}: ${c.name}${c.code ? ` (${c.code})` : ""}`);
      lines.push("```text");
      lines.push(c.message);
      if (c.stack) lines.push(c.stack);
      lines.push("```");
    }
  }

  if (record.request) {
    lines.push("");
    lines.push("## HTTP Request Snapshot (Sanitized)");
    lines.push("```json");
    lines.push(JSON.stringify(record.request, null, 2));
    lines.push("```");
  }

  if (record.context && Object.keys(record.context).length > 0) {
    lines.push("");
    lines.push("## Domain & Execution Context");
    lines.push("```json");
    lines.push(JSON.stringify(record.context, null, 2));
    lines.push("```");
  }

  if (record.breadcrumbs && record.breadcrumbs.length > 0) {
    lines.push("");
    lines.push("## Pre-Crash Breadcrumbs");
    for (const b of record.breadcrumbs) {
      lines.push(
        `- [${b.timestamp}] (${b.type}/${b.level || "info"}) ${b.message}${b.data ? ` — \`${JSON.stringify(b.data)}\`` : ""}`,
      );
    }
  }

  if (record.environment) {
    lines.push("");
    lines.push("## Runtime Environment");
    lines.push("```json");
    lines.push(JSON.stringify(record.environment, null, 2));
    lines.push("```");
  }

  if (options?.correlatedRecords && options.correlatedRecords.length > 0) {
    lines.push("");
    lines.push(`## Correlated Events (Same Request ID \`${record.requestId}\`)`);
    for (const corr of options.correlatedRecords) {
      lines.push(`- \`${corr.id}\` (${corr.source} · ${corr.module}): ${corr.message}`);
      if (corr.stack) {
        lines.push("```text");
        lines.push(corr.stack);
        lines.push("```");
      }
    }
  }

  return lines.join("\n");
}

function checkClientIngestRateLimit(ipKey: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const maxPerWindow = 40;
  const entry = clientIngestRateMap.get(ipKey);
  if (!entry || now - entry.windowStart >= windowMs) {
    clientIngestRateMap.set(ipKey, { count: 1, windowStart: now });
    // Periodically clean old buckets
    if (clientIngestRateMap.size > 500) {
      for (const [k, v] of clientIngestRateMap.entries()) {
        if (now - v.windowStart >= windowMs) clientIngestRateMap.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= maxPerWindow) return false;
  entry.count += 1;
  return true;
}

const VALID_CLIENT_SOURCES = new Set<CentralErrorSource>([
  "client",
  "storyboard-harness",
  "import-pipeline",
]);

const VALID_SEVERITIES = new Set<CentralErrorSeverity>(["fatal", "error", "warn"]);
const VALID_STATUSES = new Set<CentralErrorStatus>([
  "open",
  "investigating",
  "resolved",
  "ignored",
]);

/**
 * Registers public rate-limited client error ingestion (`POST /api/error-logs/client`)
 * and admin-protected Central Error Repository inspection, triage, export, and pruning routes.
 *
 * IMPORTANT: Must be registered AFTER `requireAdminMiddleware` on `/api/admin`.
 */
export function registerCentralErrorRepositoryRoutes(app: Express): void {
  // Client error ingestion (rate-limited, redacted, bounded — works for both signed-in and guest crashes)
  app.post("/api/error-logs/client", (req, res) => {
    const ipKey = String(req.ip || req.socket?.remoteAddress || "unknown");
    if (!checkClientIngestRateLimit(ipKey)) {
      return res.status(429).json({ error: "Error reporting rate limit exceeded." });
    }

    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ error: "Invalid error report payload." });
    }

    const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
    if (!rawMessage) {
      return res.status(400).json({ error: "Error message is required." });
    }

    const source: CentralErrorSource = VALID_CLIENT_SOURCES.has(body.source)
      ? body.source
      : "client";
    const severity: CentralErrorSeverity | undefined = VALID_SEVERITIES.has(body.severity)
      ? body.severity
      : undefined;
    const httpStatus =
      typeof body.httpStatus === "number" && body.httpStatus >= 100 && body.httpStatus <= 599
        ? Math.trunc(body.httpStatus)
        : undefined;

    const authUser = (req as Request & { authUser?: { email?: string } }).authUser;

    const record = recordCentralError({
      source,
      severity,
      category: typeof body.category === "string" ? body.category : undefined,
      module: typeof body.module === "string" ? body.module : undefined,
      message: rawMessage,
      errorName: typeof body.errorName === "string" ? body.errorName : undefined,
      errorCode: typeof body.errorCode === "string" ? body.errorCode : undefined,
      httpStatus,
      stack: typeof body.stack === "string" ? body.stack : undefined,
      componentStack: typeof body.componentStack === "string" ? body.componentStack : undefined,
      requestId: typeof body.requestId === "string" ? body.requestId.slice(0, 80) : undefined,
      sessionId: typeof body.sessionId === "string" ? body.sessionId.slice(0, 120) : undefined,
      novelId:
        typeof body.novelId === "string" && /^[a-z0-9_-]{1,100}$/i.test(body.novelId.trim())
          ? body.novelId.trim()
          : undefined,
      userEmail: authUser?.email,
      request:
        body.request && typeof body.request === "object"
          ? {
              method: typeof body.request.method === "string" ? body.request.method.slice(0, 16) : undefined,
              route: typeof body.request.route === "string" ? body.request.route.slice(0, 500) : undefined,
              url: typeof body.request.url === "string" ? body.request.url.slice(0, 1500) : undefined,
              durationMs:
                typeof body.request.durationMs === "number" && Number.isFinite(body.request.durationMs)
                  ? Math.max(0, Math.round(body.request.durationMs))
                  : undefined,
              body: body.request.body,
              responseBody: body.request.responseBody,
              userAgent:
                typeof req.headers["user-agent"] === "string"
                  ? req.headers["user-agent"]
                  : undefined,
            }
          : {
              url: typeof body.appUrl === "string" ? body.appUrl.slice(0, 1500) : undefined,
              userAgent:
                typeof req.headers["user-agent"] === "string"
                  ? req.headers["user-agent"]
                  : undefined,
            },
      context:
        body.context && typeof body.context === "object" && !Array.isArray(body.context)
          ? (body.context as Record<string, unknown>)
          : undefined,
      breadcrumbs: Array.isArray(body.breadcrumbs) ? body.breadcrumbs : undefined,
      environment: {
        runtime: "browser",
        appUrl: typeof body.appUrl === "string" ? body.appUrl.slice(0, 1000) : undefined,
        userAgent:
          typeof req.headers["user-agent"] === "string"
            ? req.headers["user-agent"].slice(0, 400)
            : undefined,
        viewport: typeof body.viewport === "string" ? body.viewport.slice(0, 60) : undefined,
        language: typeof body.language === "string" ? body.language.slice(0, 40) : undefined,
        online: typeof body.online === "boolean" ? body.online : undefined,
      },
    });

    res.status(201).json({
      ok: true,
      id: record.id,
      fingerprint: record.fingerprint,
    });
  });

  // Admin: Query central error repository (grouped issues + chronological stream + KPIs)
  app.get("/api/admin/error-logs", async (req, res) => {
    try {
      const q = req.query || {};
      const str = (k: string) =>
        typeof q[k] === "string" ? String(q[k]).trim().slice(0, 200) : undefined;
      const rawRange = str("range");
      const range: CentralErrorQueryFilters["range"] =
        rawRange === "1h" ||
        rawRange === "24h" ||
        rawRange === "7d" ||
        rawRange === "30d" ||
        rawRange === "all"
          ? rawRange
          : "7d";
      const rawStatus = str("status");
      const status =
        rawStatus && (rawStatus === "all" || VALID_STATUSES.has(rawStatus as CentralErrorStatus))
          ? (rawStatus as CentralErrorStatus | "all")
          : "all";
      const rawSeverity = str("severity");
      const severity =
        rawSeverity &&
        (rawSeverity === "all" || VALID_SEVERITIES.has(rawSeverity as CentralErrorSeverity))
          ? (rawSeverity as CentralErrorSeverity | "all")
          : "all";

      const result = await queryCentralErrorDashboard({
        range,
        status,
        severity,
        source: (str("source") as CentralErrorSource | "all") || "all",
        category: str("category"),
        novelId: str("novelId"),
        httpStatus: str("httpStatus"),
        fingerprint: str("fingerprint"),
        search: str("search"),
        limit: Number.parseInt(str("limit") || "50", 10),
        offset: Number.parseInt(str("offset") || "0", 10),
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load central error logs." });
    }
  });

  // Admin: Export filtered errors as structured JSON or Markdown bugfix bundle
  app.get("/api/admin/error-logs/export", async (req, res) => {
    try {
      const q = req.query || {};
      const str = (k: string) =>
        typeof q[k] === "string" ? String(q[k]).trim().slice(0, 200) : undefined;
      const format = str("format") === "md" ? "md" : "json";
      const dashboard = await queryCentralErrorDashboard({
        range: (str("range") as CentralErrorQueryFilters["range"]) || "7d",
        status: (str("status") as CentralErrorStatus | "all") || "all",
        severity: (str("severity") as CentralErrorSeverity | "all") || "all",
        source: (str("source") as CentralErrorSource | "all") || "all",
        category: str("category"),
        novelId: str("novelId"),
        httpStatus: str("httpStatus"),
        fingerprint: str("fingerprint"),
        search: str("search"),
        limit: 250,
        offset: 0,
      });

      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      if (format === "md") {
        const md = [
          `# Central Error Repository Export (${dashboard.generatedAt})`,
          `- Matching events: ${dashboard.kpis.totalEvents} (${dashboard.kpis.uniqueFingerprints} unique issues, ${dashboard.kpis.openEvents} open)`,
          "",
          ...dashboard.events.map((ev) => formatErrorAsBugfixMarkdown(ev)),
        ].join("\n\n---\n\n");
        res.setHeader("Content-Type", "text/markdown; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="error-bugfix-bundle-${stamp}.md"`,
        );
        return res.send(md);
      }

      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="central-error-logs-${stamp}.json"`,
      );
      return res.send(JSON.stringify(dashboard, null, 2));
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to export error logs." });
    }
  });

  // Admin: Get full detail + bugfix Markdown + correlated request events for a single error
  app.get("/api/admin/error-logs/:id", async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!/^err_[a-z0-9_]{6,64}$/.test(id)) {
      return res.status(400).json({ error: "Invalid error ID." });
    }
    const detail = await getCentralErrorById(id);
    if (!detail) {
      return res.status(404).json({ error: "Error record not found." });
    }
    res.json(detail);
  });

  // Admin: Batch update triage status & optional note across multiple selected issues/events
  app.post("/api/admin/error-logs/batch-status", async (req, res) => {
    const status = req.body?.status;
    if (!VALID_STATUSES.has(status)) {
      return res
        .status(400)
        .json({ error: "Status must be one of: open, investigating, resolved, ignored." });
    }
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const rawFingerprints: unknown[] = Array.isArray(req.body?.fingerprints)
      ? req.body.fingerprints
      : [];
    const ids = Array.from(
      new Set(
        rawIds
          .map((v) => (typeof v === "string" ? v.trim() : ""))
          .filter((id) => /^err_[a-z0-9_]{6,64}$/.test(id)),
      ),
    ).slice(0, 500);
    const fingerprints = Array.from(
      new Set(
        rawFingerprints
          .map((v) => (typeof v === "string" ? v.trim() : ""))
          .filter((fp) => /^fp_[a-z0-9_]{6,64}$/.test(fp)),
      ),
    ).slice(0, 500);

    if (ids.length === 0 && fingerprints.length === 0) {
      return res
        .status(400)
        .json({ error: "Select at least one valid error ID or issue fingerprint." });
    }

    const authUser = (req as Request & { authUser?: { email?: string } }).authUser;
    const result = await batchUpdateCentralErrorStatus({
      ids,
      fingerprints,
      status,
      resolutionNote:
        typeof req.body?.resolutionNote === "string" ? req.body.resolutionNote : undefined,
      resolvedBy: authUser?.email,
      applyToFingerprint: Boolean(req.body?.applyToFingerprint),
    });
    res.json({ ok: true, ...result });
  });

  // Admin: Update triage status & resolution note (optionally across all occurrences of fingerprint)
  app.patch("/api/admin/error-logs/:id", async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!/^err_[a-z0-9_]{6,64}$/.test(id)) {
      return res.status(400).json({ error: "Invalid error ID." });
    }
    const status = req.body?.status;
    if (!VALID_STATUSES.has(status)) {
      return res
        .status(400)
        .json({ error: "Status must be one of: open, investigating, resolved, ignored." });
    }
    const authUser = (req as Request & { authUser?: { email?: string } }).authUser;
    const updated = await updateCentralErrorStatus({
      id,
      status,
      resolutionNote:
        typeof req.body?.resolutionNote === "string" ? req.body.resolutionNote : undefined,
      resolvedBy: authUser?.email,
      applyToFingerprint: Boolean(req.body?.applyToFingerprint),
    });
    if (!updated) {
      return res.status(404).json({ error: "Error record not found." });
    }
    res.json({ ok: true, ...updated });
  });

  // Admin: Prune resolved/ignored/all error records
  app.delete("/api/admin/error-logs", async (req, res) => {
    const rawScope = typeof req.query.scope === "string" ? req.query.scope.trim() : "resolved";
    const scope =
      rawScope === "all" || rawScope === "ignored" || rawScope === "resolved"
        ? rawScope
        : "resolved";
    const result = await pruneCentralErrors(scope);
    res.json({ ok: true, scope, ...result });
  });
}
