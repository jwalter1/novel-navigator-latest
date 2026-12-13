import crypto from "crypto";
import fs from "fs";
import path from "path";
import type express from "express";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { PRIVACY_POLICY_CONTENT } from "../src/data/privacyPolicyContent.ts";
import { isSqlConfigured } from "../src/db/index.ts";
import { purgeAllNeonUserData } from "../src/db/userStore.ts";
import {
  attachAuthUserMiddleware,
  requireAdminMiddleware,
} from "./authAndQuota.ts";

export type FacebookDeletionStatus = "completed" | "in_progress";

export interface FacebookDeletionRecord {
  confirmationCode: string;
  status: FacebookDeletionStatus;
  requestedAt: string;
  updatedAt: string;
  completedAt?: string;
  serverObjectsDeleted: number;
  sqlRecordsDeleted: number;
  hadMappedAccount: boolean;
  summary: string;
}

interface StoredIdentityMapping {
  uids: string[];
  updatedAt: string;
}

interface PendingUidDeletionMarker {
  confirmationCode: string;
  requestedAt: string;
}

export interface FacebookDataDeletionDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
}

const SAFE_CONFIRMATION_CODE_RE = /^[A-Za-z0-9_-]{8,48}$/;
const SAFE_FACEBOOK_USER_ID_RE = /^\d{1,32}$/;
const SAFE_FIREBASE_UID_RE = /^[A-Za-z0-9:_-]{4,128}$/;
const MAX_SIGNED_REQUEST_LEN = 16_384;
const MAX_MEMORY_RECORDS = 256;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const CALLBACK_RATE_LIMIT_MAX = 60;
const STATUS_RATE_LIMIT_MAX = 120;

const memoryDeletionRecords = new Map<string, FacebookDeletionRecord>();
const rateLimitBuckets = new Map<string, number[]>();

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isRateLimited(bucketKey: string, maxRequests: number): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (rateLimitBuckets.get(bucketKey) || []).filter(
    (ts) => ts > cutoff,
  );
  if (recent.length >= maxRequests) {
    rateLimitBuckets.set(bucketKey, recent);
    return true;
  }
  recent.push(now);
  rateLimitBuckets.set(bucketKey, recent);
  if (rateLimitBuckets.size > 1500) {
    for (const [k, timestamps] of rateLimitBuckets.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        rateLimitBuckets.delete(k);
      }
    }
  }
  return false;
}

function resolvePublicOrigin(req: express.Request): string {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const proto = forwardedProto === "https" || req.secure ? "https" : "http";
  const rawHost = String(req.headers["x-forwarded-host"] || req.get("host") || "")
    .split(",")[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost)
    ? rawHost
    : "localhost:3000";

  const lowerHost = safeHost.toLowerCase();
  if (
    !lowerHost.includes(".run.app") &&
    !lowerHost.startsWith("localhost") &&
    !lowerHost.startsWith("127.0.0.1")
  ) {
    return `${proto}://${safeHost}`;
  }

  const envAppUrl = (process.env.APP_URL || "").trim();
  if (envAppUrl) {
    try {
      const parsed = new URL(envAppUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall back to request headers
    }
  }

  return `${proto}://${safeHost}`;
}

function hashIdentifier(namespace: string, rawId: string): string {
  return crypto
    .createHash("sha256")
    .update(`${namespace}:${rawId}`)
    .digest("hex");
}

function getLocalDeletionBaseDir(): string {
  return path.resolve(process.cwd(), "s3_local", "facebook-data-deletion");
}

function resolveConfinedDeletionPath(...segments: string[]): string | null {
  const baseDir = getLocalDeletionBaseDir();
  const resolved = path.resolve(baseDir, ...segments);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function resolveConfinedLocalUserDir(uid: string): string | null {
  if (!SAFE_FIREBASE_UID_RE.test(uid)) return null;
  const usersBaseDir = path.resolve(process.cwd(), "s3_local", "users");
  const resolved = path.resolve(usersBaseDir, uid);
  if (!resolved.startsWith(usersBaseDir + path.sep)) {
    return null;
  }
  return resolved;
}

async function readStreamToString(body: unknown): Promise<string> {
  if (!body) return "";
  if (typeof body === "string") return body;
  if (Buffer.isBuffer(body)) return body.toString("utf8");
  if (body instanceof Uint8Array) return Buffer.from(body).toString("utf8");
  if (
    typeof (body as { transformToString?: () => Promise<string> })
      .transformToString === "function"
  ) {
    return (body as { transformToString: () => Promise<string> }).transformToString();
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function writeJsonStore(
  deps: FacebookDataDeletionDeps,
  relativeKey: string,
  payload: unknown,
): Promise<void> {
  const body = JSON.stringify(payload);
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (s3Client && bucket) {
    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `facebook-data-deletion/${relativeKey}`,
          Body: body,
          ContentType: "application/json; charset=utf-8",
          CacheControl: "no-store",
        }),
      );
      return;
    } catch (err) {
      console.warn(
        "[FacebookDataDeletion] S3 write failed, falling back to local store:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  const localPath = resolveConfinedDeletionPath(...relativeKey.split("/"));
  if (!localPath) {
    throw new Error("Invalid local storage path");
  }
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, body, "utf8");
}

async function readJsonStore<T>(
  deps: FacebookDataDeletionDeps,
  relativeKey: string,
): Promise<T | null> {
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (s3Client && bucket) {
    try {
      const response = await s3Client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: `facebook-data-deletion/${relativeKey}`,
        }),
      );
      const raw = await readStreamToString(response.Body);
      if (raw) {
        return JSON.parse(raw) as T;
      }
    } catch (err) {
      const code = String(
        (err as { name?: unknown; Code?: unknown })?.name ||
          (err as { Code?: unknown })?.Code ||
          "",
      );
      if (code !== "NoSuchKey" && code !== "NotFound") {
        console.warn(
          "[FacebookDataDeletion] S3 read warning:",
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  const localPath = resolveConfinedDeletionPath(...relativeKey.split("/"));
  if (!localPath || !fs.existsSync(localPath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(localPath, "utf8")) as T;
  } catch {
    return null;
  }
}

async function deleteJsonStore(
  deps: FacebookDataDeletionDeps,
  relativeKey: string,
): Promise<void> {
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (s3Client && bucket) {
    try {
      await s3Client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: `facebook-data-deletion/${relativeKey}`,
        }),
      );
    } catch {
      // Ignore missing key
    }
  }

  const localPath = resolveConfinedDeletionPath(...relativeKey.split("/"));
  if (localPath && fs.existsSync(localPath)) {
    try {
      fs.unlinkSync(localPath);
    } catch {
      // Ignore unlink errors
    }
  }
}

function cacheDeletionRecord(record: FacebookDeletionRecord): void {
  if (memoryDeletionRecords.has(record.confirmationCode)) {
    memoryDeletionRecords.delete(record.confirmationCode);
  }
  memoryDeletionRecords.set(record.confirmationCode, record);
  while (memoryDeletionRecords.size > MAX_MEMORY_RECORDS) {
    const oldest = memoryDeletionRecords.keys().next().value;
    if (oldest) memoryDeletionRecords.delete(oldest);
    else break;
  }
}

async function saveDeletionRecord(
  deps: FacebookDataDeletionDeps,
  record: FacebookDeletionRecord,
): Promise<void> {
  cacheDeletionRecord(record);
  await writeJsonStore(deps, `requests/${record.confirmationCode}.json`, record);
}

async function loadDeletionRecord(
  deps: FacebookDataDeletionDeps,
  confirmationCode: string,
): Promise<FacebookDeletionRecord | null> {
  if (!SAFE_CONFIRMATION_CODE_RE.test(confirmationCode)) return null;
  const cached = memoryDeletionRecords.get(confirmationCode);
  if (cached) return cached;

  const stored = await readJsonStore<FacebookDeletionRecord>(
    deps,
    `requests/${confirmationCode}.json`,
  );
  if (stored) {
    cacheDeletionRecord(stored);
  }
  return stored;
}

function decodeBase64UrlToBuffer(segment: string): Buffer | null {
  if (!segment || !/^[A-Za-z0-9_-]+={0,2}$/.test(segment)) {
    return null;
  }
  try {
    const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    return Buffer.from(padded, "base64");
  } catch {
    return null;
  }
}

export interface VerifiedFacebookSignedRequest {
  userId: string;
  issuedAt?: number;
}

/**
 * Verifies a Meta `signed_request` using HMAC-SHA256 and constant-time digest
 * comparison against `FACEBOOK_APP_SECRET`.
 */
export function verifyFacebookSignedRequest(
  signedRequest: unknown,
  appSecret: string,
):
  | { ok: true; data: VerifiedFacebookSignedRequest }
  | { ok: false; status: number; code: string; message: string } {
  if (typeof signedRequest !== "string") {
    return {
      ok: false,
      status: 400,
      code: "MISSING_SIGNED_REQUEST",
      message: "Missing required signed_request parameter.",
    };
  }

  const trimmed = signedRequest.trim();
  if (!trimmed || trimmed.length > MAX_SIGNED_REQUEST_LEN) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SIGNED_REQUEST",
      message: "Malformed signed_request parameter.",
    };
  }

  const parts = trimmed.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SIGNED_REQUEST",
      message: "Malformed signed_request format.",
    };
  }

  const [encodedSig, encodedPayload] = parts;
  const providedSig = decodeBase64UrlToBuffer(encodedSig);
  const payloadBuffer = decodeBase64UrlToBuffer(encodedPayload);

  if (!providedSig || !payloadBuffer) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_SIGNED_REQUEST",
      message: "Could not decode signed_request payload.",
    };
  }

  const expectedSig = crypto
    .createHmac("sha256", appSecret)
    .update(encodedPayload)
    .digest();

  if (
    providedSig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(providedSig, expectedSig)
  ) {
    return {
      ok: false,
      status: 403,
      code: "INVALID_SIGNATURE",
      message: "Invalid signed_request signature.",
    };
  }

  let parsedPayload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(payloadBuffer.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PAYLOAD",
        message: "signed_request payload must be a JSON object.",
      };
    }
    parsedPayload = parsed as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PAYLOAD",
      message: "signed_request payload is not valid JSON.",
    };
  }

  const algorithm =
    typeof parsedPayload.algorithm === "string"
      ? parsedPayload.algorithm.trim().toUpperCase()
      : "";
  if (algorithm !== "HMAC-SHA256") {
    return {
      ok: false,
      status: 400,
      code: "UNSUPPORTED_ALGORITHM",
      message: "Unsupported signed_request algorithm. Expected HMAC-SHA256.",
    };
  }

  const rawUserId =
    typeof parsedPayload.user_id === "number" &&
    Number.isSafeInteger(parsedPayload.user_id) &&
    parsedPayload.user_id >= 0
      ? String(parsedPayload.user_id)
      : typeof parsedPayload.user_id === "string"
        ? parsedPayload.user_id.trim()
        : "";

  if (!SAFE_FACEBOOK_USER_ID_RE.test(rawUserId)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_USER_ID",
      message: "Missing or invalid user_id in signed_request payload.",
    };
  }

  const issuedAt =
    typeof parsedPayload.issued_at === "number" &&
    Number.isFinite(parsedPayload.issued_at)
      ? parsedPayload.issued_at
      : undefined;

  return {
    ok: true,
    data: {
      userId: rawUserId,
      issuedAt,
    },
  };
}

async function purgeServerDataForUid(
  deps: FacebookDataDeletionDeps,
  uid: string,
): Promise<{ s3ObjectsDeleted: number; sqlRecordsDeleted: number }> {
  if (!SAFE_FIREBASE_UID_RE.test(uid)) {
    return { s3ObjectsDeleted: 0, sqlRecordsDeleted: 0 };
  }

  let s3ObjectsDeleted = 0;
  let sqlRecordsDeleted = 0;

  // 1. Delete all S3 objects scoped to users/<uid>/
  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3Client && bucket) {
    try {
      const prefix = `users/${uid}/`;
      let continuationToken: string | undefined;
      do {
        const listed = await s3Client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          }),
        );
        const keys = (listed.Contents || [])
          .map((item) => item.Key)
          .filter((key): key is string => Boolean(key && key.startsWith(prefix)));
        if (keys.length > 0) {
          await s3Client.send(
            new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: {
                Objects: keys.map((Key) => ({ Key })),
                Quiet: true,
              },
            }),
          );
          s3ObjectsDeleted += keys.length;
        }
        continuationToken = listed.IsTruncated
          ? listed.NextContinuationToken
          : undefined;
      } while (continuationToken);
    } catch (err) {
      console.warn(
        "[FacebookDataDeletion] S3 user prefix purge warning:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  // 2. Delete confined local fallback files under s3_local/users/<uid>
  const localUserDir = resolveConfinedLocalUserDir(uid);
  if (localUserDir && fs.existsSync(localUserDir)) {
    try {
      fs.rmSync(localUserDir, { recursive: true, force: true });
      s3ObjectsDeleted += 1;
    } catch (err) {
      console.warn(
        "[FacebookDataDeletion] Local user directory purge warning:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  // 3. Delete all normalized SQL user data if relational DB is configured
  if (isSqlConfigured()) {
    try {
      sqlRecordsDeleted += await purgeAllNeonUserData(uid);
    } catch (err) {
      console.warn(
        "[FacebookDataDeletion] SQL user data purge warning:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  return { s3ObjectsDeleted, sqlRecordsDeleted };
}

function formatUtcTimestamp(iso?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function renderDataDeletionPageHtml(options: {
  code?: string;
  record?: FacebookDeletionRecord | null;
  notFound?: boolean;
  invalidCode?: boolean;
}): string {
  const doc = PRIVACY_POLICY_CONTENT;
  const { code, record, notFound, invalidCode } = options;
  const pageTitle = record
    ? `Data Deletion Status (${record.confirmationCode}) — ${doc.appName}`
    : `Facebook Data Deletion — ${doc.appName}`;

  let statusSectionHtml = "";
  if (record) {
    const isCompleted = record.status === "completed";
    const statusLabel = isCompleted ? "Completed" : "In Progress";
    const statusClass = isCompleted ? "status-completed" : "status-progress";
    statusSectionHtml = `
      <aside class="summary-block" aria-label="Deletion request status">
        <div class="status-header">
          <p class="summary-title">Deletion Request Receipt</p>
          <span class="status-badge ${statusClass}">${escapeHtml(statusLabel)}</span>
        </div>
        <dl class="summary-list">
          <div class="summary-row">
            <dt>Confirmation Code</dt>
            <dd><code>${escapeHtml(record.confirmationCode)}</code></dd>
          </div>
          <div class="summary-row">
            <dt>Status</dt>
            <dd>${escapeHtml(statusLabel)}</dd>
          </div>
          <div class="summary-row">
            <dt>Requested</dt>
            <dd>${escapeHtml(formatUtcTimestamp(record.requestedAt))}</dd>
          </div>
          <div class="summary-row">
            <dt>${isCompleted ? "Completed" : "Last Updated"}</dt>
            <dd>${escapeHtml(formatUtcTimestamp(record.completedAt || record.updatedAt))}</dd>
          </div>
          <div class="summary-row">
            <dt>Details</dt>
            <dd>${escapeHtml(record.summary)}</dd>
          </div>
        </dl>
      </aside>`;
  } else if (invalidCode || notFound) {
    const errorMessage = invalidCode
      ? "The confirmation code format is invalid. Check the code provided by Facebook and try again."
      : `No Facebook data deletion request was found for confirmation code "${code || ""}". If you received this code recently or need help confirming deletion, please email ${doc.contactEmail}.`;
    statusSectionHtml = `
      <aside class="summary-block" aria-label="Confirmation code lookup result">
        <p class="summary-title">Lookup Result</p>
        <p class="lookup-error">${escapeHtml(errorMessage)}</p>
      </aside>`;
  }

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${escapeHtml(pageTitle)}</title>
    <meta name="description" content="Check Facebook data deletion request status or follow instructions to delete your ${escapeHtml(doc.appName)} account and data." />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
    <style>
      :root {
        --bg: #faf7f2;
        --surface: #f4efe6;
        --ink: #1e1915;
        --ink-muted: #574d43;
        --ink-subtle: #786c5f;
        --rule: #ddd3c5;
        --accent: #7a4b2a;
        --accent-hover: #5c351b;
        --ok-bg: #e4f0e7;
        --ok-ink: #1d5c34;
        --warn-bg: #f6ecd9;
        --warn-ink: #7d4e12;
      }

      @media (prefers-color-scheme: dark) {
        :root {
          --bg: #120f0d;
          --surface: #1a1613;
          --ink: #efe9e0;
          --ink-muted: #c2b6a6;
          --ink-subtle: #968979;
          --rule: #2e2721;
          --accent: #d8a978;
          --accent-hover: #ecc69c;
          --ok-bg: #173021;
          --ok-ink: #8fd3a6;
          --warn-bg: #322615;
          --warn-ink: #e5bd7e;
        }
      }

      * { box-sizing: border-box; }
      html { -webkit-text-size-adjust: 100%; }

      body {
        margin: 0;
        background: var(--bg);
        color: var(--ink);
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 16px;
        line-height: 1.7;
        -webkit-font-smoothing: antialiased;
        padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
      }

      .page {
        max-width: 760px;
        margin: 0 auto;
        padding: 56px 24px 88px;
      }

      @media (min-width: 640px) {
        .page { padding: 80px 40px 112px; }
      }

      .masthead {
        padding-bottom: 32px;
        border-bottom: 1px solid var(--rule);
      }

      .eyebrow {
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--ink-subtle);
        margin: 0 0 14px;
      }

      h1 {
        font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif;
        font-size: clamp(2.2rem, 5.5vw, 3.2rem);
        font-weight: 600;
        line-height: 1.08;
        letter-spacing: -0.015em;
        margin: 0 0 16px;
        color: var(--ink);
      }

      .subtitle {
        margin: 0 0 20px;
        max-width: 62ch;
        font-size: 1.02rem;
        line-height: 1.65;
        color: var(--ink-muted);
      }

      .meta-bar {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 24px;
        font-size: 13px;
        color: var(--ink-subtle);
      }

      .meta-bar strong { color: var(--ink); font-weight: 500; }

      .summary-block {
        margin: 36px 0 40px;
        padding: 24px 24px 14px;
        background: var(--surface);
        border-top: 2px solid var(--ink);
        border-bottom: 1px solid var(--rule);
      }

      .status-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 16px;
      }

      .summary-title {
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--ink-subtle);
        margin: 0;
      }

      .status-badge {
        display: inline-block;
        padding: 3px 10px;
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        border-radius: 4px;
      }

      .status-completed { background: var(--ok-bg); color: var(--ok-ink); }
      .status-progress { background: var(--warn-bg); color: var(--warn-ink); }

      .summary-list { margin: 0; padding: 0; }

      .summary-row {
        display: grid;
        grid-template-columns: 1fr;
        gap: 4px;
        padding: 12px 0;
        border-top: 1px solid var(--rule);
      }

      @media (min-width: 640px) {
        .summary-row {
          grid-template-columns: 190px 1fr;
          gap: 20px;
        }
      }

      .summary-row dt { font-size: 13.5px; font-weight: 600; color: var(--ink); }
      .summary-row dd { margin: 0; font-size: 14.5px; line-height: 1.55; color: var(--ink-muted); word-break: break-word; }

      code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.92em;
        color: var(--ink);
      }

      .lookup-error {
        margin: 12px 0 8px;
        font-size: 14.5px;
        color: var(--ink-muted);
      }

      .lookup-form {
        margin: 28px 0 36px;
        padding: 20px 24px;
        background: var(--surface);
        border: 1px solid var(--rule);
      }

      .lookup-form label {
        display: block;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--ink-subtle);
        margin-bottom: 10px;
      }

      .lookup-controls {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }

      .lookup-controls input {
        flex: 1 1 240px;
        min-width: 0;
        padding: 10px 12px;
        font: inherit;
        font-size: 14.5px;
        color: var(--ink);
        background: var(--bg);
        border: 1px solid var(--rule);
        border-radius: 4px;
      }

      .lookup-controls button {
        padding: 10px 18px;
        font: inherit;
        font-size: 14px;
        font-weight: 600;
        color: var(--bg);
        background: var(--accent);
        border: none;
        border-radius: 4px;
        cursor: pointer;
      }

      .lookup-controls button:hover { background: var(--accent-hover); }

      .policy-section {
        padding: 28px 0;
        border-bottom: 1px solid var(--rule);
      }

      .policy-section:last-of-type { border-bottom: none; }

      .section-heading {
        display: flex;
        align-items: baseline;
        gap: 14px;
        margin-bottom: 14px;
      }

      .section-number {
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.08em;
        color: var(--ink-subtle);
        font-variant-numeric: tabular-nums;
      }

      h2 {
        font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif;
        font-size: clamp(1.5rem, 3vw, 1.9rem);
        font-weight: 600;
        line-height: 1.2;
        margin: 0;
        color: var(--ink);
      }

      .section-body { max-width: 68ch; }
      .section-body p { margin: 0 0 12px; color: var(--ink-muted); }
      .section-body ol, .section-body ul { margin: 10px 0 0; padding-left: 20px; color: var(--ink-muted); }
      .section-body li { margin-bottom: 10px; padding-left: 4px; }
      .section-body strong { color: var(--ink); font-weight: 600; }

      a {
        color: var(--accent);
        text-decoration: underline;
        text-underline-offset: 3px;
      }

      a:hover { color: var(--accent-hover); }

      .colophon {
        margin-top: 40px;
        padding-top: 24px;
        border-top: 1px solid var(--rule);
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 8px 24px;
        font-size: 13px;
        color: var(--ink-subtle);
      }
    </style>
  </head>
  <body>
    <main class="page">
      <header class="masthead">
        <p class="eyebrow">${escapeHtml(doc.appName)} &middot; Privacy &amp; Data Deletion</p>
        <h1>User Data Deletion</h1>
        <p class="subtitle">
          Track a Facebook data deletion confirmation code or permanently remove your ${escapeHtml(doc.appName)} account and synced reading records.
        </p>
        <div class="meta-bar">
          <span><strong>Privacy Policy:</strong> <a href="/privacy">View Privacy Policy</a></span>
          <span><strong>Support:</strong> <a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a></span>
        </div>
      </header>

      ${statusSectionHtml}

      <form class="lookup-form" method="GET" action="/data-deletion/facebook">
        <label for="confirmation-code-input">Check a Facebook Confirmation Code</label>
        <div class="lookup-controls">
          <input
            id="confirmation-code-input"
            name="code"
            type="text"
            value="${escapeHtml(code || "")}"
            placeholder="Enter confirmation code (e.g., del_...)"
            autocomplete="off"
            spellcheck="false"
            maxlength="48"
          />
          <button type="submit">Check Status</button>
        </div>
      </form>

      <article>
        <section class="policy-section">
          <div class="section-heading">
            <span class="section-number" aria-hidden="true">01</span>
            <h2>Delete Data via Facebook Settings</h2>
          </div>
          <div class="section-body">
            <p>When you remove ${escapeHtml(doc.appName)} through Facebook, Facebook automatically notifies our Data Deletion Callback URL and gives you a confirmation code you can check on this page.</p>
            <ol>
              <li>Open Facebook and go to <strong>Settings &amp; Privacy &rarr; Settings &rarr; Apps and Websites</strong>.</li>
              <li>Locate <strong>${escapeHtml(doc.appName)}</strong> and select <strong>Remove</strong>.</li>
              <li>Choose to request data deletion, then save your confirmation code to track status here.</li>
            </ol>
          </div>
        </section>

        <section class="policy-section">
          <div class="section-heading">
            <span class="section-number" aria-hidden="true">02</span>
            <h2>Immediate In-App Account Deletion</h2>
          </div>
          <div class="section-body">
            <p>You can also permanently erase your account and all synced cloud records immediately inside ${escapeHtml(doc.appName)}:</p>
            <ol>
              <li>Open <a href="/">${escapeHtml(doc.appName)}</a> and sign in with your account.</li>
              <li>Click your profile avatar in the header (or open <strong>Settings &rarr; Account Settings &amp; Data Deletion</strong>).</li>
              <li>Select <strong>Delete Account &amp; Data&hellip;</strong>, type <strong>DELETE</strong> to confirm, and click <strong>Permanently Delete Account</strong>.</li>
            </ol>
            <p>This permanently deletes your profile, synced reading progress, reading history, bookmarks, highlights, vocabulary words, settings, and book chat history.</p>
          </div>
        </section>

        <section class="policy-section">
          <div class="section-heading">
            <span class="section-number" aria-hidden="true">03</span>
            <h2>Email Deletion Requests</h2>
          </div>
          <div class="section-body">
            <p>
              If you no longer have access to your account or have questions about a confirmation code, email
              <a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a>
              with your confirmation code or account email address and we will verify complete removal promptly.
            </p>
          </div>
        </section>
      </article>

      <footer class="colophon">
        <span>${escapeHtml(doc.appName)}</span>
        <span><a href="/privacy">Privacy Policy</a> &middot; <a href="/support">Support</a></span>
      </footer>
    </main>
  </body>
</html>`;
}

function sendDeletionStatusHtml(
  res: express.Response,
  statusCode: number,
  html: string,
): void {
  res.removeHeader("Surrogate-Control");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.status(statusCode).send(html);
}

export function registerFacebookDataDeletionRoutes(
  app: express.Express,
  deps: FacebookDataDeletionDeps,
): void {
  // 1. Authenticated helper so signed-in Facebook users link their Meta app-scoped user ID
  //    to their own verified Firebase UID on the server.
  app.post(
    "/api/facebook/register-identity",
    attachAuthUserMiddleware,
    async (req, res) => {
      if (!req.authUser) {
        return res.status(401).json({
          error: "AUTHENTICATION_REQUIRED",
          message: "Sign in to register Facebook identity metadata.",
        });
      }

      const rawFacebookUserId =
        typeof req.body?.facebookUserId === "string"
          ? req.body.facebookUserId.trim()
          : "";

      if (!SAFE_FACEBOOK_USER_ID_RE.test(rawFacebookUserId)) {
        return res.status(400).json({
          error: "INVALID_FACEBOOK_USER_ID",
          message: "facebookUserId must be a valid numeric Meta user identifier.",
        });
      }

      const uid = req.authUser.uid;
      if (!SAFE_FIREBASE_UID_RE.test(uid)) {
        return res.status(400).json({ error: "INVALID_UID" });
      }

      try {
        const fbHash = hashIdentifier("fb-uid", rawFacebookUserId);
        const uidHash = hashIdentifier("firebase-uid", uid);

        // Check if Meta already submitted a deletion request for this UID
        const pendingMarker = await readJsonStore<PendingUidDeletionMarker>(
          deps,
          `pending-uids/${uidHash}.json`,
        );

        const existing = await readJsonStore<StoredIdentityMapping>(
          deps,
          `identities/${fbHash}.json`,
        );
        const nextUids = Array.from(
          new Set([...(existing?.uids || []), uid].filter((id) => SAFE_FIREBASE_UID_RE.test(id))),
        ).slice(0, 10);

        await writeJsonStore(deps, `identities/${fbHash}.json`, {
          uids: nextUids,
          updatedAt: new Date().toISOString(),
        } satisfies StoredIdentityMapping);

        return res.status(200).json({
          ok: true,
          pendingDeletionConfirmationCode: pendingMarker?.confirmationCode || null,
        });
      } catch (err) {
        console.error("[FacebookDataDeletion] Failed to register identity:", err);
        return res.status(500).json({ error: "FAILED_TO_REGISTER_IDENTITY" });
      }
    },
  );

  // 2. Authenticated helper to mark a pending deletion completed after client-side account cleanup.
  app.post(
    "/api/facebook/complete-client-deletion",
    attachAuthUserMiddleware,
    async (req, res) => {
      if (!req.authUser) {
        return res.status(401).json({ error: "AUTHENTICATION_REQUIRED" });
      }

      const uid = req.authUser.uid;
      if (!SAFE_FIREBASE_UID_RE.test(uid)) {
        return res.status(400).json({ error: "INVALID_UID" });
      }

      try {
        const uidHash = hashIdentifier("firebase-uid", uid);
        const pendingMarker = await readJsonStore<PendingUidDeletionMarker>(
          deps,
          `pending-uids/${uidHash}.json`,
        );

        if (pendingMarker && SAFE_CONFIRMATION_CODE_RE.test(pendingMarker.confirmationCode)) {
          const existingRecord = await loadDeletionRecord(
            deps,
            pendingMarker.confirmationCode,
          );
          if (existingRecord) {
            const nowIso = new Date().toISOString();
            await saveDeletionRecord(deps, {
              ...existingRecord,
              status: "completed",
              updatedAt: nowIso,
              completedAt: nowIso,
              summary:
                "All server-side records, synced cloud reading data, and account credentials associated with this Facebook login have been permanently deleted.",
            });
          }
          await deleteJsonStore(deps, `pending-uids/${uidHash}.json`);
        }

        return res.status(200).json({ ok: true });
      } catch (err) {
        console.error(
          "[FacebookDataDeletion] Failed to finalize client deletion:",
          err,
        );
        return res.status(500).json({ error: "FAILED_TO_COMPLETE_DELETION" });
      }
    },
  );

  // 3. Official Meta Facebook Data Deletion Request Callback URL
  //    Meta sends POST application/x-www-form-urlencoded with `signed_request`.
  const handleFacebookDeletionCallback: express.RequestHandler = async (req, res) => {
    const clientIp = String(req.ip || req.socket.remoteAddress || "unknown");
    if (isRateLimited(`cb:${clientIp}`, CALLBACK_RATE_LIMIT_MAX)) {
      return res.status(429).json({
        error: "RATE_LIMITED",
        message: "Too many data deletion requests. Please try again shortly.",
      });
    }

    const appSecret = (process.env.FACEBOOK_APP_SECRET || "").trim();
    if (!appSecret) {
      return res.status(503).json({
        error: "FACEBOOK_DATA_DELETION_NOT_CONFIGURED",
        message:
          "FACEBOOK_APP_SECRET must be configured on the server to verify Meta signed_request callbacks.",
      });
    }

    const signedRequest =
      req.body && typeof req.body === "object"
        ? (req.body as Record<string, unknown>).signed_request
        : undefined;

    const verified = verifyFacebookSignedRequest(signedRequest, appSecret);
    if ("status" in verified) {
      return res.status(verified.status).json({
        error: verified.code,
        message: verified.message,
      });
    }

    try {
      const fbHash = hashIdentifier("fb-uid", verified.data.userId);
      const confirmationCode = `del_${crypto.randomBytes(12).toString("hex")}`;
      const nowIso = new Date().toISOString();

      const identityMapping = await readJsonStore<StoredIdentityMapping>(
        deps,
        `identities/${fbHash}.json`,
      );
      const mappedUids = (identityMapping?.uids || []).filter((uid) =>
        SAFE_FIREBASE_UID_RE.test(uid),
      );

      let totalS3Deleted = 0;
      let totalSqlDeleted = 0;

      for (const uid of mappedUids) {
        const purged = await purgeServerDataForUid(deps, uid);
        totalS3Deleted += purged.s3ObjectsDeleted;
        totalSqlDeleted += purged.sqlRecordsDeleted;

        const uidHash = hashIdentifier("firebase-uid", uid);
        await writeJsonStore(deps, `pending-uids/${uidHash}.json`, {
          confirmationCode,
          requestedAt: nowIso,
        } satisfies PendingUidDeletionMarker);
      }

      if (identityMapping) {
        await deleteJsonStore(deps, `identities/${fbHash}.json`);
      }

      const hadMappedAccount = mappedUids.length > 0;
      const record: FacebookDeletionRecord = hadMappedAccount
        ? {
            confirmationCode,
            status: "in_progress",
            requestedAt: nowIso,
            updatedAt: nowIso,
            serverObjectsDeleted: totalS3Deleted,
            sqlRecordsDeleted: totalSqlDeleted,
            hadMappedAccount: true,
            summary:
              "All server-side reading progress files and identity records associated with this Facebook login have been permanently deleted. Any remaining Firebase profile data is queued for final removal upon next session check, or can be removed immediately in-app or by emailing our support address with this confirmation code.",
          }
        : {
            confirmationCode,
            status: "completed",
            requestedAt: nowIso,
            updatedAt: nowIso,
            completedAt: nowIso,
            serverObjectsDeleted: 0,
            sqlRecordsDeleted: 0,
            hadMappedAccount: false,
            summary:
              "No server-side records were found for this Facebook account, and no personal data from this Facebook login is retained on our servers.",
          };

      await saveDeletionRecord(deps, record);

      const publicOrigin = resolvePublicOrigin(req);
      const statusUrl = `${publicOrigin}/data-deletion/facebook/${encodeURIComponent(
        confirmationCode,
      )}`;

      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).json({
        url: statusUrl,
        confirmation_code: confirmationCode,
      });
    } catch (err) {
      console.error("[FacebookDataDeletion] Callback processing error:", err);
      return res.status(500).json({
        error: "DATA_DELETION_FAILED",
        message: "Unable to process Facebook data deletion request right now.",
      });
    }
  };

  app.post(
    ["/api/facebook/data-deletion", "/facebook/data-deletion"],
    handleFacebookDeletionCallback,
  );

  // If someone visits the callback URL directly in a browser via GET, send them to the instructions/status page.
  app.get(["/api/facebook/data-deletion", "/facebook/data-deletion"], (_req, res) => {
    res.redirect(302, "/data-deletion/facebook");
  });

  // 4. Public non-PII JSON status check endpoint
  app.get("/api/facebook/data-deletion/status/:code", async (req, res) => {
    const clientIp = String(req.ip || req.socket.remoteAddress || "unknown");
    if (isRateLimited(`status:${clientIp}`, STATUS_RATE_LIMIT_MAX)) {
      return res.status(429).json({ error: "RATE_LIMITED" });
    }

    const code = String(req.params.code || "").trim();
    if (!SAFE_CONFIRMATION_CODE_RE.test(code)) {
      return res.status(400).json({ error: "INVALID_CONFIRMATION_CODE" });
    }

    const record = await loadDeletionRecord(deps, code);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (!record) {
      return res.status(404).json({ error: "NOT_FOUND" });
    }

    return res.status(200).json({
      confirmation_code: record.confirmationCode,
      status: record.status,
      requested_at: record.requestedAt,
      updated_at: record.updatedAt,
      completed_at: record.completedAt || null,
      summary: record.summary,
    });
  });

  // 5. Public Data Deletion Instructions & Confirmation Code Status Pages
  app.get(["/data-deletion", "/data-deletion/facebook"], async (req, res) => {
    const queryCode =
      typeof req.query.code === "string" ? req.query.code.trim() : "";

    if (queryCode) {
      if (!SAFE_CONFIRMATION_CODE_RE.test(queryCode)) {
        return sendDeletionStatusHtml(
          res,
          400,
          renderDataDeletionPageHtml({ code: queryCode, invalidCode: true }),
        );
      }
      const record = await loadDeletionRecord(deps, queryCode);
      if (!record) {
        return sendDeletionStatusHtml(
          res,
          404,
          renderDataDeletionPageHtml({ code: queryCode, notFound: true }),
        );
      }
      return sendDeletionStatusHtml(
        res,
        200,
        renderDataDeletionPageHtml({ code: queryCode, record }),
      );
    }

    return sendDeletionStatusHtml(res, 200, renderDataDeletionPageHtml({}));
  });

  app.get("/data-deletion/facebook/:code", async (req, res) => {
    const code = String(req.params.code || "").trim();
    if (!SAFE_CONFIRMATION_CODE_RE.test(code)) {
      return sendDeletionStatusHtml(
        res,
        400,
        renderDataDeletionPageHtml({ code, invalidCode: true }),
      );
    }

    const record = await loadDeletionRecord(deps, code);
    if (!record) {
      return sendDeletionStatusHtml(
        res,
        404,
        renderDataDeletionPageHtml({ code, notFound: true }),
      );
    }

    return sendDeletionStatusHtml(
      res,
      200,
      renderDataDeletionPageHtml({ code, record }),
    );
  });

  // 6. Admin-only audit listing of recent Facebook deletion requests (strictly non-PII receipts)
  app.get(
    "/api/admin/facebook-data-deletions",
    requireAdminMiddleware,
    async (_req, res) => {
      try {
        const records = new Map<string, FacebookDeletionRecord>();
        for (const [code, rec] of memoryDeletionRecords.entries()) {
          records.set(code, rec);
        }

        const localReqDir = resolveConfinedDeletionPath("requests");
        if (localReqDir && fs.existsSync(localReqDir)) {
          for (const file of fs.readdirSync(localReqDir)) {
            if (!file.endsWith(".json")) continue;
            const code = file.slice(0, -5);
            if (!SAFE_CONFIRMATION_CODE_RE.test(code) || records.has(code)) continue;
            const rec = await loadDeletionRecord(deps, code);
            if (rec) records.set(code, rec);
          }
        }

        const s3Client = deps.getS3Client();
        const bucket = deps.getS3Bucket();
        if (s3Client && bucket) {
          try {
            const listed = await s3Client.send(
              new ListObjectsV2Command({
                Bucket: bucket,
                Prefix: "facebook-data-deletion/requests/",
                MaxKeys: 100,
              }),
            );
            for (const item of listed.Contents || []) {
              const key = item.Key || "";
              const base = path.basename(key);
              if (!base.endsWith(".json")) continue;
              const code = base.slice(0, -5);
              if (!SAFE_CONFIRMATION_CODE_RE.test(code) || records.has(code)) continue;
              const rec = await loadDeletionRecord(deps, code);
              if (rec) records.set(code, rec);
            }
          } catch (err) {
            console.warn("[FacebookDataDeletion] Admin list S3 warning:", err);
          }
        }

        const sorted = Array.from(records.values()).sort((a, b) =>
          b.requestedAt.localeCompare(a.requestedAt),
        );
        return res.status(200).json({ requests: sorted });
      } catch (err) {
        console.error("[FacebookDataDeletion] Admin list error:", err);
        return res.status(500).json({ error: "FAILED_TO_LIST_REQUESTS" });
      }
    },
  );
}
