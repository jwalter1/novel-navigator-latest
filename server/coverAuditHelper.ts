import fs from "fs";
import path from "path";
import { GetObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import {
  loadCatalogBundleFromS3,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import { resolveSafeLocalS3Path } from "./localS3Emulator.ts";

export const COVER_AUDIT_MODEL = "gemini-4-hydrogen";
export const DEFAULT_COVER_AUDIT_S3_KEY = "metadata/cover-title-author-audit.json";

export interface CoverAuditDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticMediaDir: string;
  withGeminiRetry: <T>(operation: () => Promise<T>, maxAttempts?: number) => Promise<T>;
  hydrateCoreCatalogTables: (payload: CoreCatalogBundlePayload) => void;
}

export interface CoverAuditItemResult {
  novelId: string;
  title: string;
  author: string;
  coverImage: string;
  hasTitle: boolean;
  hasAuthor: boolean;
  detectedTitleText: string;
  detectedAuthorText: string;
  status: "complete" | "missing_both" | "missing_title_only" | "missing_author_only" | "error";
  error?: string;
}

export interface CoverAuditSummary {
  totalCatalogBooks: number;
  auditedCount: number;
  completeCount: number;
  missingBothCount: number;
  missingTitleOnlyCount: number;
  missingAuthorOnlyCount: number;
  missingAnyCount: number;
  errorCount: number;
}

export interface CoverAuditReport {
  generatedAt: string;
  model: string;
  s3Key: string;
  summary: CoverAuditSummary;
  missingBoth: Array<{
    novelId: string;
    title: string;
    author: string;
    coverImage: string;
  }>;
  missingTitleOnly: Array<{
    novelId: string;
    title: string;
    author: string;
    coverImage: string;
    detectedAuthorText: string;
  }>;
  missingAuthorOnly: Array<{
    novelId: string;
    title: string;
    author: string;
    coverImage: string;
    detectedTitleText: string;
  }>;
  errors: Array<{
    novelId: string;
    title: string;
    author: string;
    error: string;
  }>;
  allResults: CoverAuditItemResult[];
}

export interface RunCoverAuditOptions {
  batchSize?: number;
  concurrency?: number;
  s3Key?: string;
  novelIds?: string[];
}

function extractCoverSlug(novelId: string, coverImage?: string): string {
  const raw = String(coverImage || "").trim();
  const match = raw.match(/\/images\/covers\/(?:thumbs\/)?([a-z0-9._-]+)\.(?:jpg|jpeg|png|webp)/i);
  if (match && match[1]) return match[1];
  return novelId;
}

async function readCoverBuffer(
  novelId: string,
  coverImage: string,
  deps: Pick<CoverAuditDeps, "getS3Client" | "getS3Bucket" | "staticMediaDir">,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const slug = extractCoverSlug(novelId, coverImage);
  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  // Fetch authoritative live full cover from S3 first (440x616 makes small serif author text crisp and unambiguous)
  if (s3 && bucket) {
    for (const key of [`covers/${slug}.jpg`, `covers/thumbs/${slug}.jpg`]) {
      try {
        const resp = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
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
            return { buffer: buf, mimeType };
          }
        }
      } catch {
        // Try next candidate key
      }
    }
  }

  // Fallback to local static-media cover
  const localStaticFull = path.join(deps.staticMediaDir, "images", "covers", `${slug}.jpg`);
  if (fs.existsSync(localStaticFull)) {
    const buf = await fs.promises.readFile(localStaticFull);
    if (buf.length > 0) {
      return { buffer: buf, mimeType: "image/jpeg" };
    }
  }

  const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
  for (const key of [`covers/${slug}.jpg`, `covers/thumbs/${slug}.jpg`]) {
    const localS3Path = resolveSafeLocalS3Path(s3LocalDir, key);
    if (localS3Path && fs.existsSync(localS3Path)) {
      const buf = await fs.promises.readFile(localS3Path);
      if (buf.length > 0) {
        return { buffer: buf, mimeType: "image/jpeg" };
      }
    }
  }

  throw new Error(`Cover image not found in S3 or local storage for "${novelId}" (slug: ${slug}).`);
}

interface BatchCoverInput {
  novelId: string;
  title: string;
  author: string;
  coverImage: string;
  buffer: Buffer;
  mimeType: string;
}

interface GeminiAuditEntry {
  novelId: string;
  hasTitle: boolean;
  hasAuthor: boolean;
  detectedTitleText?: string;
  detectedAuthorText?: string;
}

async function auditCoverBatchWithGemini(
  batch: BatchCoverInput[],
  deps: Pick<CoverAuditDeps, "getGenAI" | "withGeminiRetry">,
): Promise<Map<string, GeminiAuditEntry>> {
  const gAI = deps.getGenAI();
  if (!gAI) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [
    {
      text: [
        `Inspect each book cover image below and determine whether the book's TITLE text and AUTHOR/ATTRIBUTION text are visibly printed on the cover artwork.`,
        `Rules:`,
        `- hasTitle: true ONLY if the book title (or a clear shortened/subtitle form of the title) is visibly written as text on the cover image itself. False if the cover is pure artwork with no title text.`,
        `- hasAuthor: true ONLY if the author name (or credited attribution/translator/tradition matching the expected author, e.g., "Homer", "King James Version", "Ancient Vedic Sages", "Brothers Grimm") is visibly written as text on the cover image itself. False if no author/attribution text appears on the cover.`,
        `- Be strict and accurate: look carefully at the top, middle, and bottom of each cover for faint, dark, gold, or small-caps serif lettering.`,
        `- Return exactly one JSON object per cover using the exact novelId provided.`,
      ].join("\n"),
    },
  ];

  for (let i = 0; i < batch.length; i++) {
    const item = batch[i];
    parts.push({
      text: `Cover ${i + 1}: novelId="${item.novelId}" | Expected Title: "${item.title}" | Expected Author: "${item.author}"`,
    });
    parts.push({
      inlineData: {
        mimeType: item.mimeType,
        data: item.buffer.toString("base64"),
      },
    });
  }

  const response = await deps.withGeminiRetry(
    () =>
      gAI.models.generateContent({
        model: COVER_AUDIT_MODEL,
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                novelId: {
                  type: Type.STRING,
                  description: "Exact novelId from the prompt for this cover.",
                },
                hasTitle: {
                  type: Type.BOOLEAN,
                  description: "True if the book title text is visibly printed on the cover.",
                },
                hasAuthor: {
                  type: Type.BOOLEAN,
                  description: "True if the author or attribution text is visibly printed on the cover.",
                },
                detectedTitleText: {
                  type: Type.STRING,
                  description: "Title text visibly read on the cover, or empty string if none.",
                },
                detectedAuthorText: {
                  type: Type.STRING,
                  description: "Author/attribution text visibly read on the cover, or empty string if none.",
                },
              },
              required: ["novelId", "hasTitle", "hasAuthor"],
            },
          },
        },
      }),
    3,
  );

  const rawText = (response.text || "[]").trim();
  const parsed = JSON.parse(rawText) as GeminiAuditEntry[];
  const byId = new Map<string, GeminiAuditEntry>();
  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      if (entry && typeof entry.novelId === "string") {
        byId.set(entry.novelId.trim(), entry);
      }
    }
  }
  return byId;
}

export async function runCoverTitleAuthorAudit(
  deps: CoverAuditDeps,
  options: RunCoverAuditOptions = {},
): Promise<CoverAuditReport> {
  const gAI = deps.getGenAI();
  if (!gAI) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }

  const batchSize = Math.max(1, Math.min(12, Math.floor(options.batchSize ?? 8)));
  const concurrency = Math.max(1, Math.min(8, Math.floor(options.concurrency ?? 6)));
  const s3Key = (options.s3Key || DEFAULT_COVER_AUDIT_S3_KEY).trim().replace(/^\/+/, "");

  const catalogDeps = {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
    onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => {
      deps.hydrateCoreCatalogTables(payload);
    },
  };

  const coreEntry = await loadCatalogBundleFromS3("core", catalogDeps, false);
  const allNovels = coreEntry.payload.novelsMetadata || [];
  const filterSet =
    Array.isArray(options.novelIds) && options.novelIds.length > 0
      ? new Set(options.novelIds.map((id) => id.trim()).filter(Boolean))
      : null;

  const targetNovels = filterSet
    ? allNovels.filter((n) => filterSet.has(n.id))
    : allNovels;

  console.log(
    `[Cover Audit] Starting Gemini Flash (${COVER_AUDIT_MODEL}) title/author audit for ${targetNovels.length} covers (batchSize=${batchSize}, concurrency=${concurrency})...`,
  );

  const resultsByNovelId = new Map<string, CoverAuditItemResult>();

  // Prepare batches of novel metadata
  const metadataBatches: Array<typeof targetNovels> = [];
  for (let i = 0; i < targetNovels.length; i += batchSize) {
    metadataBatches.push(targetNovels.slice(i, i + batchSize));
  }

  let nextBatchIdx = 0;
  let completedBatches = 0;

  const processBatch = async (metaBatch: typeof targetNovels) => {
    const loaded: BatchCoverInput[] = [];

    await Promise.all(
      metaBatch.map(async (novel) => {
        try {
          const { buffer, mimeType } = await readCoverBuffer(
            novel.id,
            novel.coverImage || "",
            deps,
          );
          loaded.push({
            novelId: novel.id,
            title: novel.title,
            author: novel.author,
            coverImage: novel.coverImage || `/images/covers/${novel.id}.jpg`,
            buffer,
            mimeType,
          });
        } catch (err: any) {
          resultsByNovelId.set(novel.id, {
            novelId: novel.id,
            title: novel.title,
            author: novel.author,
            coverImage: novel.coverImage || "",
            hasTitle: false,
            hasAuthor: false,
            detectedTitleText: "",
            detectedAuthorText: "",
            status: "error",
            error: err?.message || "Failed to load cover image.",
          });
        }
      }),
    );

    if (loaded.length === 0) return;

    // Preserve deterministic order inside the batch
    const orderIndex = new Map(metaBatch.map((n, idx) => [n.id, idx]));
    loaded.sort((a, b) => (orderIndex.get(a.novelId) ?? 0) - (orderIndex.get(b.novelId) ?? 0));

    let auditMap: Map<string, GeminiAuditEntry>;
    try {
      auditMap = await auditCoverBatchWithGemini(loaded, deps);
    } catch (batchErr: any) {
      // Fallback: retry each cover individually if a batch fails JSON/model parsing
      console.warn(
        `[Cover Audit] Batch of ${loaded.length} failed (${batchErr?.message || batchErr}); retrying individually...`,
      );
      auditMap = new Map();
      for (const item of loaded) {
        try {
          const single = await auditCoverBatchWithGemini([item], deps);
          for (const [k, v] of single.entries()) auditMap.set(k, v);
        } catch (singleErr: any) {
          resultsByNovelId.set(item.novelId, {
            novelId: item.novelId,
            title: item.title,
            author: item.author,
            coverImage: item.coverImage,
            hasTitle: false,
            hasAuthor: false,
            detectedTitleText: "",
            detectedAuthorText: "",
            status: "error",
            error: singleErr?.message || "Gemini audit failed for cover.",
          });
        }
      }
    }

    // Retry any individual cover omitted by the batch response
    const missingFromBatch = loaded.filter(
      (item) => !auditMap.has(item.novelId) && !resultsByNovelId.has(item.novelId),
    );
    for (const item of missingFromBatch) {
      try {
        const single = await auditCoverBatchWithGemini([item], deps);
        for (const [k, v] of single.entries()) auditMap.set(k, v);
      } catch (singleErr: any) {
        resultsByNovelId.set(item.novelId, {
          novelId: item.novelId,
          title: item.title,
          author: item.author,
          coverImage: item.coverImage,
          hasTitle: false,
          hasAuthor: false,
          detectedTitleText: "",
          detectedAuthorText: "",
          status: "error",
          error: singleErr?.message || "Gemini omitted cover and single retry failed.",
        });
      }
    }

    for (const item of loaded) {
      if (resultsByNovelId.has(item.novelId)) continue;
      const hit = auditMap.get(item.novelId);
      if (!hit) {
        resultsByNovelId.set(item.novelId, {
          novelId: item.novelId,
          title: item.title,
          author: item.author,
          coverImage: item.coverImage,
          hasTitle: false,
          hasAuthor: false,
          detectedTitleText: "",
          detectedAuthorText: "",
          status: "error",
          error: "Cover missing from model response.",
        });
        continue;
      }
      const hasTitle = Boolean(hit.hasTitle);
      const hasAuthor = Boolean(hit.hasAuthor);
      const status: CoverAuditItemResult["status"] =
        hasTitle && hasAuthor
          ? "complete"
          : !hasTitle && !hasAuthor
            ? "missing_both"
            : !hasTitle
              ? "missing_title_only"
              : "missing_author_only";

      resultsByNovelId.set(item.novelId, {
        novelId: item.novelId,
        title: item.title,
        author: item.author,
        coverImage: item.coverImage,
        hasTitle,
        hasAuthor,
        detectedTitleText: String(hit.detectedTitleText || "").trim(),
        detectedAuthorText: String(hit.detectedAuthorText || "").trim(),
        status,
      });
    }
  };

  const runWorker = async () => {
    while (true) {
      const idx = nextBatchIdx++;
      if (idx >= metadataBatches.length) return;
      await processBatch(metadataBatches[idx]);
      completedBatches += 1;
      if (completedBatches % 10 === 0 || completedBatches === metadataBatches.length) {
        console.log(
          `[Cover Audit] Progress: ${completedBatches}/${metadataBatches.length} batches (${resultsByNovelId.size}/${targetNovels.length} covers)`,
        );
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, metadataBatches.length) }, () => runWorker()),
  );

  // Assemble deterministic catalog-ordered results
  const allResults: CoverAuditItemResult[] = targetNovels.map((novel) => {
    const existing = resultsByNovelId.get(novel.id);
    if (existing) return existing;
    return {
      novelId: novel.id,
      title: novel.title,
      author: novel.author,
      coverImage: novel.coverImage || "",
      hasTitle: false,
      hasAuthor: false,
      detectedTitleText: "",
      detectedAuthorText: "",
      status: "error",
      error: "Audit result missing.",
    };
  });

  const missingBoth = allResults
    .filter((r) => r.status === "missing_both")
    .map(({ novelId, title, author, coverImage }) => ({
      novelId,
      title,
      author,
      coverImage,
    }));

  const missingTitleOnly = allResults
    .filter((r) => r.status === "missing_title_only")
    .map(({ novelId, title, author, coverImage, detectedAuthorText }) => ({
      novelId,
      title,
      author,
      coverImage,
      detectedAuthorText,
    }));

  const missingAuthorOnly = allResults
    .filter((r) => r.status === "missing_author_only")
    .map(({ novelId, title, author, coverImage, detectedTitleText }) => ({
      novelId,
      title,
      author,
      coverImage,
      detectedTitleText,
    }));

  const errors = allResults
    .filter((r) => r.status === "error")
    .map(({ novelId, title, author, error }) => ({
      novelId,
      title,
      author,
      error: error || "Unknown error",
    }));

  const completeCount = allResults.filter((r) => r.status === "complete").length;
  const summary: CoverAuditSummary = {
    totalCatalogBooks: allNovels.length,
    auditedCount: allResults.length,
    completeCount,
    missingBothCount: missingBoth.length,
    missingTitleOnlyCount: missingTitleOnly.length,
    missingAuthorOnlyCount: missingAuthorOnly.length,
    missingAnyCount: missingBoth.length + missingTitleOnly.length + missingAuthorOnly.length,
    errorCount: errors.length,
  };

  const report: CoverAuditReport = {
    generatedAt: new Date().toISOString(),
    model: COVER_AUDIT_MODEL,
    s3Key,
    summary,
    missingBoth,
    missingTitleOnly,
    missingAuthorOnly,
    errors,
    allResults,
  };

  // Persist JSON report to S3 (or local S3 emulator fallback)
  const payloadBuf = Buffer.from(JSON.stringify(report, null, 2), "utf8");
  const s3 = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3 && bucket) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: s3Key,
        Body: payloadBuf,
        ContentType: "application/json; charset=utf-8",
        CacheControl: "no-cache",
      }),
    );
    console.log(
      `[Cover Audit] Saved audit report to s3://${bucket}/${s3Key} (${payloadBuf.length}B).`,
    );
  } else {
    const s3LocalDir = path.resolve(path.join(process.cwd(), "s3_local"));
    const localOut = resolveSafeLocalS3Path(s3LocalDir, s3Key);
    if (localOut) {
      fs.mkdirSync(path.dirname(localOut), { recursive: true });
      await fs.promises.writeFile(localOut, payloadBuf);
      console.log(`[Cover Audit] Saved audit report locally to ${localOut} (${payloadBuf.length}B).`);
    }
  }

  return report;
}
