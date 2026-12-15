import fs from "fs";
import path from "path";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import {
  CopyObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { GoogleGenAI } from "@google/genai";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import {
  getImportedNovelFromNeon,
  updateImportedNovelCoverInNeon,
} from "../src/db/importStore.ts";
import {
  loadCatalogBundleFromS3,
  updateMultipleNovelCoversInS3Catalog,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  NANO_BANANA_2_IMAGE_MODEL,
  generateGeminiImageWithFallback,
} from "./geminiImageHelper.ts";
import { resolveSafeLocalS3Path } from "./localS3Emulator.ts";
import {
  archiveLiveAssetVersion,
  createArchiveStorageBackend,
} from "./stageImageArchive.ts";
import {
  DEFAULT_COVER_AUDIT_S3_KEY,
  type CoverAuditReport,
} from "./coverAuditHelper.ts";

const execFileAsync = promisify(execFile);

export const COVER_REGEN_JOB_S3_KEY = "metadata/cover-regeneration-job.json";
export const COVER_ORIGINALS_PREFIX = "covers/_originals/";
export const COVER_REGEN_MODEL = NANO_BANANA_2_IMAGE_MODEL;

export interface CoverRegenJobDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticMediaDir: string;
  withGeminiRetry: <T>(operation: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  hydrateCoreCatalogTables: (payload: CoreCatalogBundlePayload) => void;
  invalidateS3CoverCache: (keyPrefix: string) => void;
  invalidateServerCatalogManifestCache: () => void;
}

export type CoverRegenItemStatus = "pending" | "in_progress" | "completed" | "failed";

export interface CoverRegenItemState {
  novelId: string;
  slug: string;
  title: string;
  author: string;
  displayAuthor: string;
  reason: "missing_both" | "missing_title_only" | "missing_author_only" | "manual";
  status: CoverRegenItemStatus;
  attempts: number;
  originalBackupKey?: string;
  originalThumbBackupKey?: string;
  archivedVersionId?: string;
  coverUrl?: string;
  fullSizeBytes?: number;
  thumbSizeBytes?: number;
  promptAttempt?: "primary" | "rewritten" | "fallback";
  updatedAt: string;
  completedAt?: string;
  error?: string;
}

export type CoverRegenJobStatus =
  | "idle"
  | "running"
  | "paused"
  | "completed"
  | "completed_with_errors";

export interface CoverRegenJobState {
  schemaVersion: 1;
  jobId: string;
  status: CoverRegenJobStatus;
  model: string;
  sourceAuditS3Key: string;
  stateS3Key: string;
  originalsPrefix: string;
  createdAt: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  lastHeartbeatAt: string;
  concurrency: number;
  totalTargets: number;
  completedCount: number;
  failedCount: number;
  pendingCount: number;
  inProgressCount: number;
  targetOrder: string[];
  items: Record<string, CoverRegenItemState>;
}

export interface StartCoverRegenJobOptions {
  auditS3Key?: string;
  stateS3Key?: string;
  concurrency?: number;
  reset?: boolean;
  retryFailed?: boolean;
  maxCount?: number;
  novelIds?: string[];
  waitForCompletion?: boolean;
}

export interface CoverRegenJobSummary {
  jobId: string;
  status: CoverRegenJobStatus;
  runningInProcess: boolean;
  stopRequested: boolean;
  model: string;
  stateS3Key: string;
  originalsPrefix: string;
  createdAt: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  lastHeartbeatAt: string;
  concurrency: number;
  totalTargets: number;
  completedCount: number;
  failedCount: number;
  pendingCount: number;
  inProgressCount: number;
  percentComplete: number;
  recentCompleted: Array<{
    novelId: string;
    title: string;
    coverUrl?: string;
    originalBackupKey?: string;
    completedAt?: string;
  }>;
  failedItems: Array<{
    novelId: string;
    title: string;
    attempts: number;
    error?: string;
  }>;
}

// Process-level singleton coordinator so restarts/duplicate start calls remain safe
let activeJobState: CoverRegenJobState | null = null;
let activeJobPromise: Promise<CoverRegenJobState> | null = null;
let stopRequested = false;
let stateWriteChain: Promise<void> = Promise.resolve();

function extractCoverSlug(novelId: string, coverImage?: string): string {
  const raw = String(coverImage || "").trim();
  const match = raw.match(/\/images\/covers\/(?:thumbs\/)?([a-z0-9._-]+)\.(?:jpg|jpeg|png|webp)/i);
  if (match && match[1]) return match[1];
  return novelId;
}

export function cleanDisplayAuthorForCover(rawAuthor: string): string {
  const raw = String(rawAuthor || "").trim();
  if (!raw) return "";

  // "Anonymous (ed. Andrew Lang)" -> "Edited by Andrew Lang"
  const anonEdMatch = /^anonymous\s*\(\s*(?:ed\.|edited by)\s*([^)]+)\s*\)$/i.exec(raw);
  if (anonEdMatch && anonEdMatch[1]?.trim()) {
    return `Edited by ${anonEdMatch[1].trim()}`;
  }

  // "Anonymous (King James Version)" -> "King James Version"
  const anonParen = /^anonymous\s*\(([^)]+)\)$/i.exec(raw);
  if (anonParen && anonParen[1]?.trim()) {
    return anonParen[1].trim();
  }

  // "Qoheleth (King Solomon, trad.)" -> "King Solomon"
  if (/^qoheleth\s*\(king solomon/i.test(raw)) {
    return "King Solomon";
  }

  // Strip parenthetical translator/editor/tradition notes:
  // e.g. "Ovid (trans. Henry T. Riley)" -> "Ovid", "Gautama Buddha (trad.)" -> "Gautama Buddha"
  let cleaned = raw
    .replace(/\s*\((?:trans\.|translated by|ed\.|edited by)[^)]*\)/gi, "")
    .replace(/\s*\(\s*trad\.?\s*\)/gi, "")
    .trim();

  // "Mrs. Charles E. Cowman (Lettie B. Cowman)" -> "Mrs. Charles E. Cowman"
  cleaned = cleaned.replace(/\s*\([^)]*cowman[^)]*\)/gi, "").trim();

  return cleaned || raw;
}

function recomputeCounters(state: CoverRegenJobState): void {
  let completed = 0;
  let failed = 0;
  let pending = 0;
  let inProgress = 0;
  for (const id of state.targetOrder) {
    const item = state.items[id];
    if (!item) continue;
    if (item.status === "completed") completed += 1;
    else if (item.status === "failed") failed += 1;
    else if (item.status === "in_progress") inProgress += 1;
    else pending += 1;
  }
  state.totalTargets = state.targetOrder.length;
  state.completedCount = completed;
  state.failedCount = failed;
  state.pendingCount = pending;
  state.inProgressCount = inProgress;
  state.updatedAt = new Date().toISOString();
  state.lastHeartbeatAt = state.updatedAt;
}

export function summarizeCoverRegenJob(state: CoverRegenJobState): CoverRegenJobSummary {
  recomputeCounters(state);
  const completedItems = state.targetOrder
    .map((id) => state.items[id])
    .filter((item): item is CoverRegenItemState => Boolean(item && item.status === "completed"))
    .sort((a, b) => (b.completedAt || "").localeCompare(a.completedAt || ""));

  const failedItems = state.targetOrder
    .map((id) => state.items[id])
    .filter((item): item is CoverRegenItemState => Boolean(item && item.status === "failed"))
    .map((item) => ({
      novelId: item.novelId,
      title: item.title,
      attempts: item.attempts,
      error: item.error,
    }));

  const percentComplete =
    state.totalTargets > 0
      ? Number(((state.completedCount / state.totalTargets) * 100).toFixed(1))
      : 100;

  return {
    jobId: state.jobId,
    status: state.status,
    runningInProcess: Boolean(activeJobPromise),
    stopRequested,
    model: state.model,
    stateS3Key: state.stateS3Key,
    originalsPrefix: state.originalsPrefix,
    createdAt: state.createdAt,
    startedAt: state.startedAt,
    updatedAt: state.updatedAt,
    finishedAt: state.finishedAt,
    lastHeartbeatAt: state.lastHeartbeatAt,
    concurrency: state.concurrency,
    totalTargets: state.totalTargets,
    completedCount: state.completedCount,
    failedCount: state.failedCount,
    pendingCount: state.pendingCount,
    inProgressCount: state.inProgressCount,
    percentComplete,
    recentCompleted: completedItems.slice(0, 10).map((item) => ({
      novelId: item.novelId,
      title: item.title,
      coverUrl: item.coverUrl,
      originalBackupKey: item.originalBackupKey,
      completedAt: item.completedAt,
    })),
    failedItems,
  };
}

async function readJsonFromS3OrLocal<T>(
  key: string,
  deps: Pick<CoverRegenJobDeps, "getS3Client" | "getS3Bucket">,
): Promise<T | null> {
  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3 && bucket) {
    try {
      const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (resp.Body) {
        const chunks: Buffer[] = [];
        for await (const chunk of resp.Body as any) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        const raw = Buffer.concat(chunks).toString("utf8");
        return JSON.parse(raw) as T;
      }
    } catch (err: any) {
      const code = err?.name || err?.Code || err?.$metadata?.httpStatusCode;
      if (code === "NoSuchKey" || code === "NotFound" || code === 404) {
        return null;
      }
      throw err;
    }
  }

  const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
  const localPath = resolveSafeLocalS3Path(s3LocalDir, key);
  if (localPath && fs.existsSync(localPath)) {
    const raw = await fs.promises.readFile(localPath, "utf8");
    return JSON.parse(raw) as T;
  }
  return null;
}

function persistJobState(
  state: CoverRegenJobState,
  deps: Pick<CoverRegenJobDeps, "getS3Client" | "getS3Bucket">,
): Promise<void> {
  recomputeCounters(state);
  const snapshot = JSON.stringify(state, null, 2);
  const key = state.stateS3Key;

  const nextWrite = stateWriteChain.then(async () => {
    const buf = Buffer.from(snapshot, "utf8");
    const s3 = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (s3 && bucket) {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buf,
          ContentType: "application/json; charset=utf-8",
          CacheControl: "no-cache",
        }),
      );
      return;
    }

    const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
    const localOut = resolveSafeLocalS3Path(s3LocalDir, key);
    if (localOut) {
      fs.mkdirSync(path.dirname(localOut), { recursive: true });
      await fs.promises.writeFile(localOut, buf);
    }
  });

  stateWriteChain = nextWrite.catch((err) => {
    console.error("[Cover Regen Job] Failed to persist job state:", err);
  });
  return nextWrite;
}

async function s3ObjectExists(
  s3: S3Client,
  bucket: string,
  key: string,
): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

function encodeCopySource(bucket: string, key: string): string {
  const encodedKey = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${bucket}/${encodedKey}`;
}

/**
 * Preserves an immutable backup of the original cover (and thumbnail) under
 * `covers/_originals/<slug>.jpg` (only written once so restarts never overwrite the original)
 * AND records a snapshot in the app's standard `_archive` version history.
 */
async function preserveOriginalCover(
  slug: string,
  title: string,
  displayAuthor: string,
  deps: Pick<CoverRegenJobDeps, "getS3Client" | "getS3Bucket" | "staticMediaDir">,
): Promise<{
  originalBackupKey?: string;
  originalThumbBackupKey?: string;
  archivedVersionId?: string;
}> {
  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  const liveKey = `covers/${slug}.jpg`;
  const liveThumbKey = `covers/thumbs/${slug}.jpg`;
  const backupKey = `${COVER_ORIGINALS_PREFIX}${slug}.jpg`;
  const backupThumbKey = `${COVER_ORIGINALS_PREFIX}thumbs/${slug}.jpg`;

  let originalBackupKey: string | undefined;
  let originalThumbBackupKey: string | undefined;

  if (s3 && bucket) {
    // 1. Immutable backup of full original cover under covers/_originals/<slug>.jpg
    const alreadyBackedUp = await s3ObjectExists(s3, bucket, backupKey);
    if (alreadyBackedUp) {
      originalBackupKey = backupKey;
    } else if (await s3ObjectExists(s3, bucket, liveKey)) {
      await s3.send(
        new CopyObjectCommand({
          Bucket: bucket,
          CopySource: encodeCopySource(bucket, liveKey),
          Key: backupKey,
          ContentType: "image/jpeg",
          MetadataDirective: "COPY",
        }),
      );
      originalBackupKey = backupKey;
    }

    // 2. Immutable backup of original thumbnail under covers/_originals/thumbs/<slug>.jpg
    const thumbAlreadyBackedUp = await s3ObjectExists(s3, bucket, backupThumbKey);
    if (thumbAlreadyBackedUp) {
      originalThumbBackupKey = backupThumbKey;
    } else if (await s3ObjectExists(s3, bucket, liveThumbKey)) {
      await s3.send(
        new CopyObjectCommand({
          Bucket: bucket,
          CopySource: encodeCopySource(bucket, liveThumbKey),
          Key: backupThumbKey,
          ContentType: "image/jpeg",
          MetadataDirective: "COPY",
        }),
      );
      originalThumbBackupKey = backupThumbKey;
    }
  } else {
    // Local fallback
    const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
    const localSrc =
      resolveSafeLocalS3Path(s3LocalDir, liveKey) ||
      path.join(deps.staticMediaDir, "images", "covers", `${slug}.jpg`);
    const localDst = resolveSafeLocalS3Path(s3LocalDir, backupKey);
    if (localDst) {
      if (fs.existsSync(localDst)) {
        originalBackupKey = backupKey;
      } else if (localSrc && fs.existsSync(localSrc)) {
        fs.mkdirSync(path.dirname(localDst), { recursive: true });
        await fs.promises.copyFile(localSrc, localDst);
        originalBackupKey = backupKey;
      }
    }
  }

  // 3. Also archive in the standard stage/cover version history manifest so Restore UI works
  let archivedVersionId: string | undefined;
  try {
    const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
    const archiveBackend = createArchiveStorageBackend({
      getS3Client: deps.getS3Client,
      getS3Bucket: deps.getS3Bucket,
      s3LocalDir,
    });
    const archiveRes = await archiveLiveAssetVersion(archiveBackend, {
      liveKey,
      reason: "bulk-cover-regeneration-with-title-author",
      extraMetadata: {
        model: COVER_REGEN_MODEL,
        provider: "gemini",
        prompt: `Regenerate cover for "${title}"${displayAuthor ? ` by ${displayAuthor}` : ""} with integrated title & author typography`,
      },
    });
    archivedVersionId = archiveRes.version?.versionId;
  } catch (archErr: any) {
    console.warn(
      `[Cover Regen Job] Non-fatal version archive warning for ${slug}:`,
      archErr?.message || archErr,
    );
  }

  return { originalBackupKey, originalThumbBackupKey, archivedVersionId };
}

export function cleanDisplayTitleForCover(rawTitle: string): string {
  const title = String(rawTitle || "").trim();
  if (title.length <= 50) return title;
  // For very long nonfiction subtitles (e.g. "The Courage to Be Disliked: How to Free Yourself..."),
  // print the crisp primary title before the colon/semicolon so cover lettering stays iconic and typo-free.
  const colonIdx = title.indexOf(":");
  if (colonIdx >= 6 && colonIdx <= 48) {
    return title.slice(0, colonIdx).trim();
  }
  const semiIdx = title.indexOf(";");
  if (semiIdx >= 6 && semiIdx <= 48) {
    return title.slice(0, semiIdx).trim();
  }
  return title;
}

function buildTypographyRequirementsBlock(title: string, displayAuthor: string): string {
  const coverTitle = cleanDisplayTitleForCover(title);
  const hasAuthor = Boolean(displayAuthor.trim());
  const colonIdx = coverTitle.indexOf(":");
  const titleInstruction =
    colonIdx > 0 && coverTitle.length > 28
      ? `- Book Title (large display serif at top): "${coverTitle.slice(0, colonIdx).trim()}" with smaller subtitle directly beneath it: "${coverTitle.slice(colonIdx + 1).trim()}"`
      : `- Book Title (large display serif at top): "${coverTitle}"`;

  return [
    `REQUIRED COVER TYPOGRAPHY (spell every word, letter, and accent mark with 100% precision):`,
    titleInstruction,
    hasAuthor
      ? `- Author Name (smaller tracked small-caps serif at bottom): "${displayAuthor}"`
      : `- Do not add any author line.`,
    `- SINGLE UNAMBIGUOUS PLACEMENT: Put the Book Title cleanly in the upper 22% of the painting, and put the Author Name ONLY ONCE cleanly near the bottom edge (bottom 12%) of the painting. NEVER repeat the author name under the title, and NEVER repeat the title twice.`,
    `- SEAMLESS FULL-BLEED ARTWORK: The continuous oil/painterly illustration MUST extend seamlessly all the way to all four edges (top, bottom, left, right). NEVER add a solid white header band, blank top bar, letterbox strip, boxed title panel, or border frame. Set the luminous serif lettering (antique gold leaf, warm ivory, or deep ink depending on background darkness) directly over a naturally quiet, atmospheric sky or dark shaded background region of the continuous artwork.`,
    `- Do NOT add any extra subtitles, publisher logos, series badges, review blurbs, barcodes, or watermarks.`,
    `- Flat edge-to-edge 3:4 portrait front-cover art only (NOT a 3D book mockup, NOT lying on a desk, NO visible spine or pages).`,
  ].join("\n");
}

function buildPrimaryRegenerateCoverPrompt(params: {
  title: string;
  displayAuthor: string;
  year?: string;
  genre?: string | string[];
  description?: string;
  stylePrompt?: string;
  coverPrompt?: string;
}): string {
  const style = sanitizeVisualPrompt(
    params.stylePrompt?.trim() ||
      "museum-quality classic fine-art oil painting and literary book illustration, rich atmospheric lighting, timeless painterly brushwork",
  );

  const rawVisualDirection = params.coverPrompt?.trim()
    ? `Visual scene inspiration: ${params.coverPrompt.trim().replace(/\b(?:no|zero|without)\s+(?:text|words|letters|typography|titles?)\b[^.,;]*[.,;]?/gi, "").trim()}`
    : `Depict an evocative, iconic fine-art scene capturing the central atmosphere, setting, and enduring themes of this classic work${params.year ? ` (${params.year})` : ""}.${params.description ? ` Context: ${params.description.slice(0, 320)}` : ""}`;

  // Sanitize ONLY the visual scene description so trademarked visual terms stay safe
  // while the REQUIRED COVER TYPOGRAPHY block renders the exact verbatim Title and Author.
  const safeVisualDirection = sanitizeVisualPrompt(rawVisualDirection);

  return [
    `Create a seamless full-bleed collector's-edition fine-art front book cover illustration.`,
    safeVisualDirection,
    `Artistic medium & style: ${style}.`,
    buildTypographyRequirementsBlock(params.title, params.displayAuthor),
  ].join("\n\n");
}

async function regenerateSingleCover(
  item: CoverRegenItemState,
  novelMeta: {
    title?: string;
    author?: string;
    year?: string;
    genre?: string | string[];
    description?: string;
    stylePrompt?: string;
    coverPrompt?: string;
  } | undefined,
  deps: CoverRegenJobDeps,
): Promise<{
  originalBackupKey?: string;
  originalThumbBackupKey?: string;
  archivedVersionId?: string;
  coverUrl: string;
  fullSizeBytes: number;
  thumbSizeBytes: number;
  promptAttempt: "primary" | "rewritten" | "fallback";
}> {
  const gAI = deps.getGenAI();
  if (!gAI) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const title = item.title;
  const displayAuthor = item.displayAuthor;
  const slug = item.slug;

  // 1. Preserve original cover BEFORE generating/overwriting anything
  const backup = await preserveOriginalCover(slug, title, displayAuthor, deps);

  // 2. Build prompt with integrated title + author typography and generate via Nano Banana 2
  const style =
    novelMeta?.stylePrompt?.trim() ||
    "museum-quality classic fine-art oil painting, atmospheric lighting, rich painterly brushwork";
  const primaryPrompt = buildPrimaryRegenerateCoverPrompt({
    title,
    displayAuthor,
    year: novelMeta?.year,
    genre: novelMeta?.genre,
    description: novelMeta?.description,
    stylePrompt: novelMeta?.stylePrompt,
    coverPrompt: novelMeta?.coverPrompt,
  });

  const typographyBlock = buildTypographyRequirementsBlock(title, displayAuthor);

  const genreText = Array.isArray(novelMeta?.genre)
    ? novelMeta.genre.join(", ")
    : novelMeta?.genre || "Classic Literature";

  const generated = await generateGeminiImageWithFallback({
    gAI,
    prompt: primaryPrompt,
    aspectRatio: "3:4",
    model: COVER_REGEN_MODEL,
    logPrefix: `[Cover Regen:${item.novelId}]`,
    skipPromptSanitizer: true,
    runImageCall: (fn) => deps.withGeminiRetry(fn, 3),
    runRewriteCall: (fn) => deps.withGeminiRetry(fn, 2),
    buildRewritePrompt: () => `You are an art director designing a seamless edge-to-edge museum-grade collector's edition book cover.
Write ONE concise prompt (80-120 words) for a full-bleed flat 3:4 front book cover illustration.
CRITICAL RULES:
- Describe completely original, tasteful, poetic painterly visual imagery (landscape, architecture, symbolic objects, atmospheric lighting, classic oil/gouache/woodcut brushwork) extending continuously to all four edges with NO white header bar, NO blank bands, and NO borders.
- Avoid any graphic violence, explicit content, real-world actor likenesses, movie studio designs, or copyrighted visual trademarks.
- MUST include exact, prominent classic serif book-cover typography set directly over the continuous artwork:
  Title at top (once): "${cleanDisplayTitleForCover(title)}"
  ${displayAuthor ? `Author at bottom (once, never repeated): "${displayAuthor}"` : "No author line."}
- Flat edge-to-edge 3:4 front cover (no 3D book mockup, no extra text).
- Output ONLY the final image prompt.

Book: "${title}"${displayAuthor ? ` by ${displayAuthor}` : ""}${novelMeta?.year ? ` (${novelMeta.year})` : ""}
Genre: ${genreText}
Style: ${sanitizeVisualPrompt(style)}
Synopsis: ${sanitizeVisualPrompt((novelMeta?.description || "").slice(0, 350))}`,
    buildFinalFallbackPrompt: () =>
      `A museum-quality collector's-edition flat 3:4 front book cover illustration in ${style}, featuring an evocative atmospheric twilight landscape with symbolic golden light, rich painterly canvas texture, and generous clean sky space.\n\n${typographyBlock}`,
  });

  // 3. Optimize progressive JPEG (440x616) + crisp thumbnail (180x270) via ImageMagick
  const rawBuffer = Buffer.from(generated.base64, "base64");
  const coversDir = path.join(deps.staticMediaDir, "images", "covers");
  const thumbsDir = path.join(coversDir, "thumbs");
  fs.mkdirSync(thumbsDir, { recursive: true });
  const tmpInPath = path.join(coversDir, `.tmp-regen-${slug}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.img`);
  const localJpgPath = path.join(coversDir, `${slug}.jpg`);
  const localThumbPath = path.join(thumbsDir, `${slug}.jpg`);
  const coverVersion = Date.now();
  const coverUrl = `/images/covers/${slug}.jpg?v=${coverVersion}`;

  try {
    await fs.promises.writeFile(tmpInPath, rawBuffer);
    await execFileAsync("convert", [
      tmpInPath,
      "-resize",
      "440x616>",
      "-strip",
      "-sampling-factor",
      "4:2:0",
      "-interlace",
      "Plane",
      "-quality",
      "84",
      localJpgPath,
    ]);
    await execFileAsync("convert", [
      localJpgPath,
      "-resize",
      "180x270>",
      "-strip",
      "-sampling-factor",
      "4:2:0",
      "-interlace",
      "Plane",
      "-quality",
      "78",
      localThumbPath,
    ]);
  } catch (optErr) {
    console.warn(
      `[Cover Regen:${item.novelId}] ImageMagick optimize failed, writing raw fallback:`,
      optErr,
    );
    await fs.promises.writeFile(localJpgPath, rawBuffer);
  } finally {
    try {
      if (fs.existsSync(tmpInPath)) await fs.promises.unlink(tmpInPath);
    } catch {
      // Ignore cleanup errors
    }
  }

  const fullBuf = await fs.promises.readFile(localJpgPath);
  const thumbBuf = fs.existsSync(localThumbPath)
    ? await fs.promises.readFile(localThumbPath)
    : fullBuf;

  // 4. Upload regenerated cover & thumbnail to S3 and invalidate caches
  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3 && bucket) {
    await Promise.all([
      s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `covers/${slug}.jpg`,
          Body: fullBuf,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=2592000",
        }),
      ),
      s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `covers/thumbs/${slug}.jpg`,
          Body: thumbBuf,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=2592000",
        }),
      ),
    ]);
    deps.invalidateS3CoverCache(`covers/${slug}`);
    deps.invalidateS3CoverCache(`covers/thumbs/${slug}`);
  }

  // Non-fatal Neon cover URL sync if imported novel exists there
  updateImportedNovelCoverInNeon(item.novelId, coverUrl)
    .then((updated) => {
      if (updated) deps.invalidateServerCatalogManifestCache();
    })
    .catch(() => {});

  return {
    originalBackupKey: backup.originalBackupKey,
    originalThumbBackupKey: backup.originalThumbBackupKey,
    archivedVersionId: backup.archivedVersionId,
    coverUrl,
    fullSizeBytes: fullBuf.length,
    thumbSizeBytes: thumbBuf.length,
    promptAttempt: generated.attempt,
  };
}

export async function getCoverRegenerationJobStatus(
  deps: Pick<CoverRegenJobDeps, "getS3Client" | "getS3Bucket">,
  stateS3Key = COVER_REGEN_JOB_S3_KEY,
): Promise<{ exists: boolean; summary?: CoverRegenJobSummary; state?: CoverRegenJobState }> {
  if (activeJobState && activeJobState.stateS3Key === stateS3Key) {
    return {
      exists: true,
      summary: summarizeCoverRegenJob(activeJobState),
      state: activeJobState,
    };
  }
  const saved = await readJsonFromS3OrLocal<CoverRegenJobState>(stateS3Key, deps);
  if (!saved) {
    return { exists: false };
  }
  return {
    exists: true,
    summary: summarizeCoverRegenJob(saved),
    state: saved,
  };
}

export function stopCoverRegenerationJob(): {
  wasRunning: boolean;
  stopRequested: boolean;
  summary?: CoverRegenJobSummary;
} {
  if (!activeJobPromise || !activeJobState) {
    return { wasRunning: false, stopRequested: false };
  }
  stopRequested = true;
  return {
    wasRunning: true,
    stopRequested: true,
    summary: summarizeCoverRegenJob(activeJobState),
  };
}

export async function startCoverRegenerationJob(
  deps: CoverRegenJobDeps,
  options: StartCoverRegenJobOptions = {},
): Promise<{
  started: boolean;
  alreadyRunning: boolean;
  resumed: boolean;
  summary: CoverRegenJobSummary;
}> {
  const gAI = deps.getGenAI();
  if (!gAI) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  // If already running in this process, return live snapshot instead of double-starting
  if (activeJobPromise && activeJobState) {
    if (options.waitForCompletion) {
      await activeJobPromise;
    }
    return {
      started: false,
      alreadyRunning: true,
      resumed: false,
      summary: summarizeCoverRegenJob(activeJobState),
    };
  }

  const auditS3Key = (options.auditS3Key || DEFAULT_COVER_AUDIT_S3_KEY).trim().replace(/^\/+/, "");
  const stateS3Key = (options.stateS3Key || COVER_REGEN_JOB_S3_KEY).trim().replace(/^\/+/, "");
  const concurrency = Math.max(1, Math.min(6, Math.floor(options.concurrency ?? 4)));
  const retryFailed = options.retryFailed !== false;
  const reset = Boolean(options.reset);
  const maxCount =
    typeof options.maxCount === "number" && Number.isFinite(options.maxCount) && options.maxCount > 0
      ? Math.floor(options.maxCount)
      : undefined;

  const catalogDeps = {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
    onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
      deps.hydrateCoreCatalogTables(payload);
    },
  };

  // Load live catalog metadata for rich prompts & slugs
  const coreEntry = await loadCatalogBundleFromS3("core", catalogDeps, false);
  const novelMetaById = new Map(
    (coreEntry.payload.novelsMetadata || []).map((n) => [n.id, n]),
  );

  // Try resuming from persisted S3 job state unless reset=true
  let state: CoverRegenJobState | null = null;
  let resumed = false;
  if (!reset) {
    state = await readJsonFromS3OrLocal<CoverRegenJobState>(stateS3Key, deps);
    if (state && Array.isArray(state.targetOrder) && state.items) {
      resumed = true;
      // Recover any stale in_progress items left by a prior crash/restart
      const now = new Date().toISOString();
      for (const id of state.targetOrder) {
        const item = state.items[id];
        if (!item) continue;
        if (item.status === "in_progress") {
          item.status = "pending";
          item.updatedAt = now;
        } else if (retryFailed && item.status === "failed") {
          item.status = "pending";
          item.error = undefined;
          item.updatedAt = now;
        }
      }
      state.concurrency = concurrency;
      state.status = "running";
      state.finishedAt = undefined;
      state.updatedAt = now;
      state.lastHeartbeatAt = now;
    }
  }

  // Initialize fresh job state from S3 audit report (or explicit novelIds)
  if (!state) {
    const now = new Date().toISOString();
    const targetEntries: Array<{
      novelId: string;
      title: string;
      author: string;
      coverImage: string;
      reason: CoverRegenItemState["reason"];
    }> = [];

    if (Array.isArray(options.novelIds) && options.novelIds.length > 0) {
      const seen = new Set<string>();
      for (const rawId of options.novelIds) {
        const id = rawId.trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const meta = novelMetaById.get(id);
        targetEntries.push({
          novelId: id,
          title: meta?.title || id.replace(/-/g, " "),
          author: meta?.author || "",
          coverImage: meta?.coverImage || `/images/covers/${id}.jpg`,
          reason: "manual",
        });
      }
    } else {
      const auditReport = await readJsonFromS3OrLocal<CoverAuditReport>(auditS3Key, deps);
      if (!auditReport) {
        throw new Error(
          `Cover audit report not found at S3 key "${auditS3Key}". Run the Gemini Flash cover audit first.`,
        );
      }
      const seen = new Set<string>();
      const pushEntry = (
        entry: { novelId: string; title: string; author: string; coverImage: string },
        reason: CoverRegenItemState["reason"],
      ) => {
        if (!entry?.novelId || seen.has(entry.novelId)) return;
        seen.add(entry.novelId);
        targetEntries.push({
          novelId: entry.novelId,
          title: entry.title,
          author: entry.author,
          coverImage: entry.coverImage,
          reason,
        });
      };

      for (const e of auditReport.missingAuthorOnly || []) pushEntry(e, "missing_author_only");
      for (const e of auditReport.missingTitleOnly || []) pushEntry(e, "missing_title_only");
      for (const e of auditReport.missingBoth || []) pushEntry(e, "missing_both");
    }

    const items: Record<string, CoverRegenItemState> = {};
    const targetOrder: string[] = [];
    for (const entry of targetEntries) {
      const meta = novelMetaById.get(entry.novelId);
      const slug = extractCoverSlug(entry.novelId, meta?.coverImage || entry.coverImage);
      const author = meta?.author || entry.author || "";
      targetOrder.push(entry.novelId);
      items[entry.novelId] = {
        novelId: entry.novelId,
        slug,
        title: meta?.title || entry.title,
        author,
        displayAuthor: cleanDisplayAuthorForCover(author),
        reason: entry.reason,
        status: "pending",
        attempts: 0,
        updatedAt: now,
      };
    }

    state = {
      schemaVersion: 1,
      jobId: `cover-regen-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      status: "running",
      model: COVER_REGEN_MODEL,
      sourceAuditS3Key: auditS3Key,
      stateS3Key,
      originalsPrefix: COVER_ORIGINALS_PREFIX,
      createdAt: now,
      startedAt: now,
      updatedAt: now,
      lastHeartbeatAt: now,
      concurrency,
      totalTargets: targetOrder.length,
      completedCount: 0,
      failedCount: 0,
      pendingCount: targetOrder.length,
      inProgressCount: 0,
      targetOrder,
      items,
    };
  }

  recomputeCounters(state);

  // If nothing pending remains, mark completed immediately
  const pendingIdsAll = state.targetOrder.filter((id) => state!.items[id]?.status === "pending");
  if (pendingIdsAll.length === 0) {
    state.status = state.failedCount > 0 ? "completed_with_errors" : "completed";
    state.finishedAt = state.finishedAt || new Date().toISOString();
    await persistJobState(state, deps);
    return {
      started: false,
      alreadyRunning: false,
      resumed,
      summary: summarizeCoverRegenJob(state),
    };
  }

  const workQueue = maxCount ? pendingIdsAll.slice(0, maxCount) : pendingIdsAll;
  stopRequested = false;
  activeJobState = state;
  await persistJobState(state, deps);

  console.log(
    `[Cover Regen Job] ${resumed ? "Resuming" : "Starting"} job ${state.jobId}: ${workQueue.length} to process now (${state.completedCount}/${state.totalTargets} already completed, concurrency=${concurrency}).`,
  );

  // Buffered S3 catalog updates flushed every 4 covers and on completion/stop
  let pendingCatalogCoverUpdates: Record<string, string> = {};
  let catalogFlushChain: Promise<void> = Promise.resolve();

  const flushCatalogUpdates = (force = false): Promise<void> => {
    const count = Object.keys(pendingCatalogCoverUpdates).length;
    if (count === 0 || (!force && count < 4)) {
      return catalogFlushChain;
    }
    const batchToFlush = pendingCatalogCoverUpdates;
    pendingCatalogCoverUpdates = {};
    catalogFlushChain = catalogFlushChain
      .then(async () => {
        const res = await updateMultipleNovelCoversInS3Catalog(batchToFlush, catalogDeps);
        console.log(
          `[Cover Regen Job] Flushed ${res.updatedCount} updated cover URLs to S3 core-catalog.json.gz.`,
        );
      })
      .catch((err) => {
        console.error("[Cover Regen Job] Failed to flush cover URLs to S3 catalog:", err);
        // Re-queue failed flush entries so the next flush retries them
        pendingCatalogCoverUpdates = { ...batchToFlush, ...pendingCatalogCoverUpdates };
      });
    return catalogFlushChain;
  };

  let cursor = 0;

  const runLoop = async (): Promise<CoverRegenJobState> => {
    const currentState = state!;
    try {
      const worker = async () => {
        while (!stopRequested) {
          const idx = cursor++;
          if (idx >= workQueue.length) return;
          const novelId = workQueue[idx];
          const item = currentState.items[novelId];
          if (!item || item.status !== "pending") continue;

          item.status = "in_progress";
          item.attempts += 1;
          item.error = undefined;
          item.updatedAt = new Date().toISOString();

          try {
            let meta = novelMetaById.get(novelId);
            if (!meta) {
              const neon = await getImportedNovelFromNeon(novelId).catch(() => null);
              meta = neon?.metadata;
            }
            const result = await regenerateSingleCover(item, meta, deps);
            const doneAt = new Date().toISOString();
            item.status = "completed";
            item.originalBackupKey = result.originalBackupKey || item.originalBackupKey;
            item.originalThumbBackupKey =
              result.originalThumbBackupKey || item.originalThumbBackupKey;
            item.archivedVersionId = result.archivedVersionId || item.archivedVersionId;
            item.coverUrl = result.coverUrl;
            item.fullSizeBytes = result.fullSizeBytes;
            item.thumbSizeBytes = result.thumbSizeBytes;
            item.promptAttempt = result.promptAttempt;
            item.completedAt = doneAt;
            item.updatedAt = doneAt;
            item.error = undefined;

            pendingCatalogCoverUpdates[novelId] = result.coverUrl;
            void flushCatalogUpdates(false);
            await persistJobState(currentState, deps);

            console.log(
              `[Cover Regen Job] Completed ${currentState.completedCount}/${currentState.totalTargets}: "${item.title}" (${novelId}) [${result.promptAttempt}, ${result.fullSizeBytes}B, backup=${item.originalBackupKey || "none"}]`,
            );
          } catch (err: any) {
            item.status = "failed";
            item.error = String(err?.message || err || "Unknown cover regeneration error").slice(
              0,
              500,
            );
            item.updatedAt = new Date().toISOString();
            await persistJobState(currentState, deps);
            console.error(
              `[Cover Regen Job] Failed "${item.title}" (${novelId}): ${item.error}`,
            );
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, workQueue.length) }, () => worker()),
      );

      // Flush any remaining catalog URL updates
      await flushCatalogUpdates(true);

      recomputeCounters(currentState);
      if (stopRequested || currentState.pendingCount > 0) {
        currentState.status = "paused";
      } else if (currentState.failedCount > 0) {
        currentState.status = "completed_with_errors";
        currentState.finishedAt = new Date().toISOString();
      } else {
        currentState.status = "completed";
        currentState.finishedAt = new Date().toISOString();
      }

      await persistJobState(currentState, deps);
      console.log(
        `[Cover Regen Job] Job ${currentState.jobId} finished pass with status="${currentState.status}" (${currentState.completedCount}/${currentState.totalTargets} completed, ${currentState.failedCount} failed, ${currentState.pendingCount} pending).`,
      );
      return currentState;
    } finally {
      activeJobPromise = null;
      stopRequested = false;
    }
  };

  activeJobPromise = runLoop();
  if (options.waitForCompletion) {
    await activeJobPromise;
  }

  return {
    started: true,
    alreadyRunning: false,
    resumed,
    summary: summarizeCoverRegenJob(state),
  };
}
