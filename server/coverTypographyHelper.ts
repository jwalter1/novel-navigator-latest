import fs from "fs";
import path from "path";
import { execFile } from "child_process";
import { promisify } from "util";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { GoogleGenAI, Type } from "@google/genai";
import {
  getImportedNovelFromNeon,
  updateImportedNovelCoverInNeon,
} from "../src/db/importStore.ts";
import {
  getServerCatalogNovelById,
  loadCatalogBundleFromS3,
  updateNovelCoverInS3Catalog,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  extractGeminiImageResult,
  NANO_BANANA_2_IMAGE_MODEL,
} from "./geminiImageHelper.ts";
import { resolveSafeLocalS3Path } from "./localS3Emulator.ts";
import {
  archiveLiveAssetVersion,
  createArchiveStorageBackend,
} from "./stageImageArchive.ts";

const execFileAsync = promisify(execFile);

export interface CoverTypographyDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticMediaDir: string;
  withGeminiRetry: <T>(operation: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  hydrateCoreCatalogTables: (payload: CoreCatalogBundlePayload) => void;
  invalidateS3CoverCache: (keyPrefix: string) => void;
  invalidateServerCatalogManifestCache: () => void;
}

export interface AddCoverTitleAuthorParams {
  novelId: string;
  titleOverride?: string;
  authorOverride?: string;
  customInstruction?: string;
}

export interface AddCoverTitleAuthorResult {
  novelId: string;
  title: string;
  author: string;
  coverUrl: string;
  model: string;
  archivedPreviousVersion: boolean;
  fullSizeBytes: number;
  thumbSizeBytes: number;
}

function cleanDisplayAuthor(rawAuthor: string): string {
  let clean = rawAuthor.trim();
  // Remove parenthetical translator credits like "(trans. Henry Wadsworth Longfellow)"
  clean = clean.replace(/\s*\((?:trans\.|translated by|ed\.|edited by)[^)]*\)/gi, "").trim();
  // Handle "Anonymous (King James Version)" -> "King James Version"
  const anonParen = /^anonymous\s*\(([^)]+)\)$/i.exec(clean);
  if (anonParen && anonParen[1]?.trim()) {
    return anonParen[1].trim();
  }
  return clean;
}

async function loadCurrentCoverBuffer(
  novelId: string,
  deps: Pick<CoverTypographyDeps, "getS3Client" | "getS3Bucket" | "staticMediaDir">,
): Promise<{ buffer: Buffer; mimeType: string; source: string }> {
  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  const liveKey = `covers/${novelId}.jpg`;

  if (s3 && bucket) {
    try {
      const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: liveKey }));
      if (resp.Body) {
        const chunks: Buffer[] = [];
        for await (const chunk of resp.Body as any) {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        const buf = Buffer.concat(chunks);
        if (buf.length > 0) {
          const mimeType =
            resp.ContentType && /^image\/(jpeg|jpg|png|webp)$/i.test(resp.ContentType)
              ? resp.ContentType.toLowerCase()
              : "image/jpeg";
          return { buffer: buf, mimeType, source: `s3:${liveKey}` };
        }
      }
    } catch {
      // Fall back to local files
    }
  }

  const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
  const localS3Path = resolveSafeLocalS3Path(s3LocalDir, liveKey);
  if (localS3Path && fs.existsSync(localS3Path)) {
    const buf = await fs.promises.readFile(localS3Path);
    if (buf.length > 0) {
      return { buffer: buf, mimeType: "image/jpeg", source: `s3_local:${liveKey}` };
    }
  }

  const staticPath = path.join(deps.staticMediaDir, "images", "covers", `${novelId}.jpg`);
  if (fs.existsSync(staticPath)) {
    const buf = await fs.promises.readFile(staticPath);
    if (buf.length > 0) {
      return { buffer: buf, mimeType: "image/jpeg", source: `static:${staticPath}` };
    }
  }

  throw new Error(`Existing cover image not found for "${novelId}".`);
}

function buildCoverTypographyPrompt(
  title: string,
  author: string,
  customInstruction?: string,
): string {
  const hasAuthor = Boolean(author.trim());
  if (customInstruction && customInstruction.trim()) {
    return customInstruction.trim();
  }
  const lines = [
    `Edit this existing classic book cover illustration ONLY to add refined, museum-grade book cover typography displaying the title and author.`,
    ``,
    `EXACT TEXT TO RENDER (spell every character and accent mark with 100% precision):`,
    `- Book Title: "${title}"`,
    hasAuthor ? `- Author Name: "${author}"` : `- Do not add any author line.`,
    ``,
    `STRICT ARTWORK PRESERVATION RULES:`,
    `- Preserve the existing cover illustration faithfully—keep the exact same scene, subjects, composition, faces, brushwork, lighting, color palette, and 3:4 portrait framing. Do NOT redraw, replace, or crop the artwork.`,
    `- Place the title prominently in the open upper area (or cleanest atmospheric negative space) and the author name cleanly balanced in the lower area (or neatly below the title where composition allows), never obscuring faces or the main focal subject.`,
    `- Style the typography to match fine hardcover classic literature editions: timeless engraved or serif display lettering with harmonious color (warm ivory, antique gold leaf, cream parchment, or deep ink depending on the background luminance), subtle organic tonal contrast behind the letters for effortless legibility even at thumbnail size, and refined kerning/hierarchy (title large and commanding, author smaller in dignified tracked capitals or small caps).`,
    `- Render the title EXACTLY ONCE and the author name EXACTLY ONCE—never duplicate either name anywhere else on the cover. Do NOT add subtitles, translator names, publisher logos, series badges, borders that alter the art, or any extra text.`,
  ];
  return lines.join("\n");
}

export async function addTitleAndAuthorToNovelCover(
  params: AddCoverTitleAuthorParams,
  deps: CoverTypographyDeps,
): Promise<AddCoverTitleAuthorResult> {
  const novelId = String(params.novelId || "").trim();
  if (!novelId || !/^[a-z0-9][a-z0-9-]{0,120}$/.test(novelId)) {
    throw new Error("Missing or invalid novelId.");
  }

  const gAI = deps.getGenAI();
  if (!gAI) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const catalogDeps = {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
    onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
      deps.hydrateCoreCatalogTables(payload);
    },
  };

  const coreMeta = await getServerCatalogNovelById(novelId, catalogDeps);
  const neonRecord = coreMeta
    ? null
    : await getImportedNovelFromNeon(novelId).catch(() => null);
  const novelMeta = coreMeta || neonRecord?.metadata;

  const title = (params.titleOverride || novelMeta?.title || novelId.replace(/-/g, " ")).trim();
  const author = (
    params.authorOverride !== undefined
      ? params.authorOverride
      : cleanDisplayAuthor(novelMeta?.author || "")
  ).trim();

  // 1. Load existing cover artwork
  const existingCover = await loadCurrentCoverBuffer(novelId, deps);
  const prompt = buildCoverTypographyPrompt(title, author, params.customInstruction);

  console.log(
    `[Cover Typography] Editing cover for "${novelId}" (${title} — ${author}) via ${NANO_BANANA_2_IMAGE_MODEL} from ${existingCover.source}...`,
  );

  // 2. Edit existing cover with Nano Banana 2 (gemini-3.1-flash-lite-image)
  const response = await deps.withGeminiRetry(
    () =>
      gAI.models.generateContent({
        model: NANO_BANANA_2_IMAGE_MODEL,
        contents: {
          parts: [
            {
              inlineData: {
                data: existingCover.buffer.toString("base64"),
                mimeType: existingCover.mimeType,
              },
            },
            {
              text: prompt,
            },
          ],
        },
        config: {
          imageConfig: {
            aspectRatio: "3:4",
          },
        },
      }),
    3,
  );

  const extracted = extractGeminiImageResult(response);
  if (!extracted.base64) {
    throw new Error(
      `Nano Banana 2 did not return an edited cover image for "${novelId}" (${extracted.finishReason || extracted.blockReason || extracted.refusalText || "empty response"}).`,
    );
  }

  // 3. Archive the original cover in S3 version history before overwriting
  const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
  const archiveBackend = createArchiveStorageBackend({
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
    s3LocalDir,
  });

  let archivedPreviousVersion = false;
  try {
    const archiveRes = await archiveLiveAssetVersion(archiveBackend, {
      liveKey: `covers/${novelId}.jpg`,
      reason: "nano-banana-2-add-title-author",
      extraMetadata: {
        model: NANO_BANANA_2_IMAGE_MODEL,
        provider: "gemini",
        prompt: `Add title "${title}" and author "${author}" typography`,
      },
    });
    archivedPreviousVersion = Boolean(archiveRes.archived);
  } catch (archErr: any) {
    console.warn(
      `[Cover Typography] Non-fatal archive warning for ${novelId}:`,
      archErr?.message || archErr,
    );
  }

  // 4. Optimize progressive JPEG + thumbnail using ImageMagick
  const rawBuffer = Buffer.from(extracted.base64, "base64");
  const coversDir = path.join(deps.staticMediaDir, "images", "covers");
  const thumbsDir = path.join(coversDir, "thumbs");
  fs.mkdirSync(thumbsDir, { recursive: true });
  const tmpInPath = path.join(coversDir, `.tmp-typo-${novelId}-${Date.now()}.img`);
  const localJpgPath = path.join(coversDir, `${novelId}.jpg`);
  const localThumbPath = path.join(thumbsDir, `${novelId}.jpg`);
  const coverVersion = Date.now();
  const coverUrl = `/images/covers/${novelId}.jpg?v=${coverVersion}`;

  try {
    fs.writeFileSync(tmpInPath, rawBuffer);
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
      `[Cover Typography] ImageMagick optimize failed for ${novelId}, writing raw buffer fallback:`,
      optErr,
    );
    fs.writeFileSync(localJpgPath, rawBuffer);
  } finally {
    try {
      if (fs.existsSync(tmpInPath)) fs.unlinkSync(tmpInPath);
    } catch {
      // Ignore cleanup errors
    }
  }

  const fullBuf = fs.readFileSync(localJpgPath);
  const thumbBuf = fs.existsSync(localThumbPath) ? fs.readFileSync(localThumbPath) : fullBuf;

  // 5. Upload edited cover & thumbnail to S3 and invalidate caches
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (client && bucket) {
    await Promise.all([
      client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `covers/${novelId}.jpg`,
          Body: fullBuf,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=2592000",
        }),
      ),
      client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: `covers/thumbs/${novelId}.jpg`,
          Body: thumbBuf,
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=2592000",
        }),
      ),
    ]);
    deps.invalidateS3CoverCache(`covers/${novelId}`);
    deps.invalidateS3CoverCache(`covers/thumbs/${novelId}`);
  }

  // 6. Update cache-busted coverImage URL in S3 core-catalog.json.gz (and Neon if present)
  try {
    const [, neonUpdated] = await Promise.all([
      updateNovelCoverInS3Catalog(novelId, coverUrl, catalogDeps),
      updateImportedNovelCoverInNeon(novelId, coverUrl).catch(() => false),
    ]);
    if (neonUpdated) {
      deps.invalidateServerCatalogManifestCache();
    }
  } catch (catalogErr: any) {
    console.warn(
      `[Cover Typography] Failed to persist coverUrl in catalog for ${novelId}:`,
      catalogErr?.message || catalogErr,
    );
  }

  console.log(
    `[Cover Typography] Updated cover for "${novelId}" (${fullBuf.length}B full, ${thumbBuf.length}B thumb, archived=${archivedPreviousVersion}).`,
  );

  return {
    novelId,
    title,
    author,
    coverUrl,
    model: NANO_BANANA_2_IMAGE_MODEL,
    archivedPreviousVersion,
    fullSizeBytes: fullBuf.length,
    thumbSizeBytes: thumbBuf.length,
  };
}

export interface CoverTypographyAuditItem {
  id: string;
  title: string;
  author: string;
  hasTitle: boolean;
  hasAuthor: boolean;
  visibleText: string;
  error?: string;
}

export interface CoverTypographyAuditResult {
  model: string;
  totalCatalogNovels: number;
  totalScanned: number;
  bothPresentCount: number;
  missingBothCount: number;
  missingTitleOnlyCount: number;
  missingAuthorOnlyCount: number;
  errorCount: number;
  missingBoth: CoverTypographyAuditItem[];
  missingTitleOnly: CoverTypographyAuditItem[];
  missingAuthorOnly: CoverTypographyAuditItem[];
  errors: CoverTypographyAuditItem[];
  inputTokens: number;
  outputTokens: number;
}

const COVER_AUDIT_VISION_MODEL = "gemini-3.5-flash-lite";

async function loadCoverThumbBufferForAudit(
  slug: string,
  deps: Pick<CoverTypographyDeps, "getS3Client" | "getS3Bucket" | "staticMediaDir">,
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  // Prefer local static-media thumb if freshly written
  const localThumbPath = path.join(deps.staticMediaDir, "images", "covers", "thumbs", `${slug}.jpg`);
  if (fs.existsSync(localThumbPath)) {
    const buf = await fs.promises.readFile(localThumbPath);
    if (buf.length > 0) return { buffer: buf, mimeType: "image/jpeg" };
  }

  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3 && bucket) {
    for (const key of [`covers/thumbs/${slug}.jpg`, `covers/${slug}.jpg`]) {
      try {
        const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (resp.Body) {
          const chunks: Buffer[] = [];
          for await (const chunk of resp.Body as any) {
            chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
          }
          const buf = Buffer.concat(chunks);
          if (buf.length > 0) {
            return { buffer: buf, mimeType: resp.ContentType || "image/jpeg" };
          }
        }
      } catch {
        // Try next key
      }
    }
  }

  const localFullPath = path.join(deps.staticMediaDir, "images", "covers", `${slug}.jpg`);
  if (fs.existsSync(localFullPath)) {
    const buf = await fs.promises.readFile(localFullPath);
    if (buf.length > 0) return { buffer: buf, mimeType: "image/jpeg" };
  }

  return null;
}

export async function auditLibraryCoversTypography(
  deps: CoverTypographyDeps,
  options?: { limit?: number },
): Promise<CoverTypographyAuditResult> {
  const gAI = deps.getGenAI();
  if (!gAI) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const catalogDeps = {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
    onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
      deps.hydrateCoreCatalogTables(payload);
    },
  };

  const coreEntry = await loadCatalogBundleFromS3("core", catalogDeps, false);
  const allNovels = coreEntry.payload.novelsMetadata || [];
  const limit =
    options?.limit && options.limit > 0 ? Math.min(allNovels.length, options.limit) : allNovels.length;
  const targetNovels = allNovels.slice(0, limit);

  const BATCH_SIZE = 8;
  const CONCURRENCY = 6;
  const batches: Array<typeof targetNovels> = [];
  for (let i = 0; i < targetNovels.length; i += BATCH_SIZE) {
    batches.push(targetNovels.slice(i, i + BATCH_SIZE));
  }

  const resultsById = new Map<string, CoverTypographyAuditItem>();
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let batchCursor = 0;

  const processBatch = async (batch: typeof targetNovels) => {
    const loadedItems: Array<{
      id: string;
      title: string;
      author: string;
      buffer: Buffer;
      mimeType: string;
    }> = [];

    await Promise.all(
      batch.map(async (novel) => {
        const slug = String(novel.coverImage || "")
          .replace(/^\/images\/covers\//, "")
          .replace(/\?.*$/, "")
          .replace(/\.[^.]+$/, "")
          .trim() || novel.id;
        const img = await loadCoverThumbBufferForAudit(slug, deps);
        if (!img) {
          resultsById.set(novel.id, {
            id: novel.id,
            title: novel.title,
            author: novel.author,
            hasTitle: false,
            hasAuthor: false,
            visibleText: "",
            error: "Cover image not found",
          });
          return;
        }
        loadedItems.push({
          id: novel.id,
          title: novel.title,
          author: cleanDisplayAuthor(novel.author || ""),
          buffer: img.buffer,
          mimeType: img.mimeType,
        });
      }),
    );

    if (loadedItems.length === 0) return;

    const parts: any[] = [
      {
        text: [
          `You are inspecting ${loadedItems.length} book cover images.`,
          `For EACH book cover below, carefully check whether printed text displaying the book's TITLE and/or AUTHOR NAME actually appears ON the cover image itself.`,
          `Rules:`,
          `- hasTitle = true ONLY if readable title lettering (matching or clearly representing the expected book title) is visibly printed on the cover image.`,
          `- hasAuthor = true ONLY if readable author/attribution lettering (e.g. author's name, surname, or "King James Version" / "Ancient Vedic Sages" / etc.) is visibly printed on the cover image.`,
          `- If the cover is purely artwork/illustration with NO visible text at all, set BOTH hasTitle=false and hasAuthor=false and visibleText="".`,
          `- Ignore tiny unreadable smudges or painterly texture; only count deliberate cover typography.`,
          `- Return one entry for EVERY id listed below.`,
        ].join("\n"),
      },
    ];

    loadedItems.forEach((item, idx) => {
      parts.push({
        text: `\nCover #${idx + 1} | id="${item.id}" | Expected Title="${item.title}" | Expected Author="${item.author}"`,
      });
      parts.push({
        inlineData: {
          mimeType: item.mimeType,
          data: item.buffer.toString("base64"),
        },
      });
    });

    try {
      const response = await deps.withGeminiRetry(
        () =>
          gAI.models.generateContent({
            model: COVER_AUDIT_VISION_MODEL,
            contents: { parts },
            config: {
              responseMimeType: "application/json",
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    hasTitle: { type: Type.BOOLEAN },
                    hasAuthor: { type: Type.BOOLEAN },
                    visibleText: { type: Type.STRING },
                  },
                  required: ["id", "hasTitle", "hasAuthor", "visibleText"],
                },
              },
            },
          }),
        3,
      );

      totalInputTokens += Number(response.usageMetadata?.promptTokenCount || 0);
      totalOutputTokens += Number(response.usageMetadata?.candidatesTokenCount || 0);

      const parsed = JSON.parse((response.text || "[]").trim()) as Array<{
        id: string;
        hasTitle: boolean;
        hasAuthor: boolean;
        visibleText: string;
      }>;
      const parsedMap = new Map(parsed.map((p) => [p.id, p]));

      for (const item of loadedItems) {
        const hit = parsedMap.get(item.id);
        if (hit) {
          resultsById.set(item.id, {
            id: item.id,
            title: item.title,
            author: item.author,
            hasTitle: Boolean(hit.hasTitle),
            hasAuthor: Boolean(hit.hasAuthor),
            visibleText: String(hit.visibleText || "").trim(),
          });
        } else {
          resultsById.set(item.id, {
            id: item.id,
            title: item.title,
            author: item.author,
            hasTitle: false,
            hasAuthor: false,
            visibleText: "",
            error: "Omitted from vision model response",
          });
        }
      }
    } catch (err: any) {
      for (const item of loadedItems) {
        resultsById.set(item.id, {
          id: item.id,
          title: item.title,
          author: item.author,
          hasTitle: false,
          hasAuthor: false,
          visibleText: "",
          error: err?.message || "Vision audit batch failed",
        });
      }
    }
  };

  console.log(
    `[Cover Audit] Scanning ${targetNovels.length} book covers across ${batches.length} batches via ${COVER_AUDIT_VISION_MODEL}...`,
  );

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, batches.length) }, async () => {
      while (batchCursor < batches.length) {
        const idx = batchCursor++;
        await processBatch(batches[idx]);
      }
    }),
  );

  const orderedResults = targetNovels
    .map((n) => resultsById.get(n.id))
    .filter((r): r is CoverTypographyAuditItem => Boolean(r));

  const errors = orderedResults.filter((r) => Boolean(r.error));
  const valid = orderedResults.filter((r) => !r.error);
  const bothPresent = valid.filter((r) => r.hasTitle && r.hasAuthor);
  const missingBoth = valid.filter((r) => !r.hasTitle && !r.hasAuthor);
  const missingTitleOnly = valid.filter((r) => !r.hasTitle && r.hasAuthor);
  const missingAuthorOnly = valid.filter((r) => r.hasTitle && !r.hasAuthor);

  console.log(
    `[Cover Audit] Completed: scanned=${valid.length}/${targetNovels.length}, both=${bothPresent.length}, missingBoth=${missingBoth.length}, missingTitleOnly=${missingTitleOnly.length}, missingAuthorOnly=${missingAuthorOnly.length}, errors=${errors.length}, tokens=${totalInputTokens}in/${totalOutputTokens}out`,
  );

  return {
    model: COVER_AUDIT_VISION_MODEL,
    totalCatalogNovels: allNovels.length,
    totalScanned: valid.length,
    bothPresentCount: bothPresent.length,
    missingBothCount: missingBoth.length,
    missingTitleOnlyCount: missingTitleOnly.length,
    missingAuthorOnlyCount: missingAuthorOnly.length,
    errorCount: errors.length,
    missingBoth,
    missingTitleOnly,
    missingAuthorOnly,
    errors,
    inputTokens: totalInputTokens,
    outputTokens: totalOutputTokens,
  };
}
