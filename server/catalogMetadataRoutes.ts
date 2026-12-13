import type { Express } from "express";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import type { GoogleGenAI } from "@google/genai";
import { requireAdminMiddleware } from "./authAndQuota.ts";
import {
  loadImportedCatalogNovelsFromS3,
  loadImportedCatalogRecordsFromS3,
  patchImportedCatalogManifestBasicMetadata,
  patchImportedCatalogManifestOriginalPageLengths,
  patchImportedCatalogManifestTranslators,
  patchImportedCatalogManifestWorkAuthorityIds,
  type BookBasicMetadataPatch,
  type ImportedCatalogManifestDeps,
} from "./importedCatalogManifest.ts";
import {
  bulkUpsertReimportQueueInS3,
  getArchivedBookIdsSet,
} from "./reimportAndArchiveStore.ts";
import { detectTranslatorsForCatalog } from "./translatorDetector.ts";
import { backfillOriginalPageLengthsForCatalog } from "./originalPageLengthLookup.ts";
import { resolveWorkAuthorityIdsForCatalog } from "./workAuthorityResolver.ts";
import {
  loadCatalogBundleFromS3,
  withCatalogBundleWriteLock,
  writeCatalogBundleToS3,
  type CatalogStoreDeps,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  type WorkAuthorityIds,
} from "../src/lib/workAuthorityId.ts";
import { readS3BodyBuffer } from "./s3JsonStore.ts";
import type { NovelMetadata } from "../src/types.ts";

const SAFE_NOVEL_ID_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export interface ValidatedBasicBookMetadataPatch extends BookBasicMetadataPatch {
  premiseProvided: boolean;
}

export function validateBasicBookMetadataPatch(rawBody: unknown):
  | { ok: true; patch: ValidatedBasicBookMetadataPatch }
  | { ok: false; error: string; message: string } {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return {
      ok: false,
      error: "INVALID_METADATA_PAYLOAD",
      message: "Request body must be a JSON object.",
    };
  }

  const body = rawBody as Record<string, unknown>;
  const patch: ValidatedBasicBookMetadataPatch = { premiseProvided: false };
  let fieldCount = 0;

  const sanitizeSingleLine = (val: string): string =>
    val.replace(CONTROL_CHARS_RE, "").replace(/\s+/g, " ").trim();

  const sanitizeMultiLine = (val: string): string =>
    val
      .replace(/\r\n?/g, "\n")
      .replace(CONTROL_CHARS_RE, "")
      .trim();

  if (body.title !== undefined) {
    if (typeof body.title !== "string") {
      return { ok: false, error: "INVALID_TITLE", message: "Title must be a string." };
    }
    const clean = sanitizeSingleLine(body.title);
    if (!clean) {
      return { ok: false, error: "INVALID_TITLE", message: "Title cannot be empty." };
    }
    if (clean.length > 240) {
      return {
        ok: false,
        error: "INVALID_TITLE",
        message: "Title must be 240 characters or fewer.",
      };
    }
    patch.title = clean;
    fieldCount += 1;
  }

  if (body.author !== undefined) {
    if (typeof body.author !== "string") {
      return { ok: false, error: "INVALID_AUTHOR", message: "Author must be a string." };
    }
    const clean = sanitizeSingleLine(body.author);
    if (!clean) {
      return { ok: false, error: "INVALID_AUTHOR", message: "Author cannot be empty." };
    }
    if (clean.length > 200) {
      return {
        ok: false,
        error: "INVALID_AUTHOR",
        message: "Author must be 200 characters or fewer.",
      };
    }
    patch.author = clean;
    fieldCount += 1;
  }

  if (body.year !== undefined || body.publicationDate !== undefined) {
    const rawYear = body.year !== undefined ? body.year : body.publicationDate;
    if (typeof rawYear !== "string" && typeof rawYear !== "number") {
      return {
        ok: false,
        error: "INVALID_YEAR",
        message: "Publication date must be a string or year number.",
      };
    }
    const clean = sanitizeSingleLine(String(rawYear));
    if (!clean) {
      return {
        ok: false,
        error: "INVALID_YEAR",
        message: "Publication date cannot be empty.",
      };
    }
    if (clean.length > 60) {
      return {
        ok: false,
        error: "INVALID_YEAR",
        message: "Publication date must be 60 characters or fewer.",
      };
    }
    patch.year = clean;
    fieldCount += 1;
  }

  if (body.description !== undefined) {
    if (typeof body.description !== "string") {
      return {
        ok: false,
        error: "INVALID_DESCRIPTION",
        message: "Description must be a string.",
      };
    }
    const clean = sanitizeMultiLine(body.description);
    if (clean.length > 2500) {
      return {
        ok: false,
        error: "INVALID_DESCRIPTION",
        message: "Description must be 2,500 characters or fewer.",
      };
    }
    patch.description = clean;
    fieldCount += 1;
  }

  const rawPremise =
    body.premise !== undefined ? body.premise : body.shortOverview;
  if (rawPremise !== undefined) {
    if (rawPremise !== null && typeof rawPremise !== "string") {
      return {
        ok: false,
        error: "INVALID_PREMISE",
        message: "Premise must be a string.",
      };
    }
    const clean = typeof rawPremise === "string" ? sanitizeSingleLine(rawPremise) : "";
    if (clean.length > 400) {
      return {
        ok: false,
        error: "INVALID_PREMISE",
        message: "Premise must be 400 characters or fewer.",
      };
    }
    patch.shortOverview = clean;
    patch.premiseProvided = true;
    fieldCount += 1;
  }

  if (fieldCount === 0) {
    return {
      ok: false,
      error: "EMPTY_METADATA_PATCH",
      message:
        "Provide at least one field to update (title, author, year, description, or premise).",
    };
  }

  return { ok: true, patch };
}

export interface CatalogMetadataRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticCatalogDeps: CatalogStoreDeps;
  neonStore?: ImportedCatalogManifestDeps["neonStore"];
}

export interface ShortAdaptationMatch {
  novelId: string;
  title: string;
  unabridgedBookPages: number;
  originalPageLength: number;
  ratioPct: number;
  targetPages: number;
  reason: string;
}

export interface ShortAdaptationExcluded {
  novelId: string;
  title: string;
  unabridgedBookPages: number;
  originalPageLength: number;
  ratioPct: number;
}

/**
 * Pure helper classifying adapted novels whose unabridged page count is below
 * `maxRatio` of the original book's page length.
 */
export function classifyShortAdaptations(
  activeNovels: NovelMetadata[],
  pageCountsById: Record<string, { abridgedBookPages?: number; unabridgedBookPages?: number }>,
  maxRatio: number,
): {
  adaptedWithOriginalCount: number;
  matched: ShortAdaptationMatch[];
  excludedOverThreshold: ShortAdaptationExcluded[];
  missingUnabridgedCount: string[];
} {
  const thresholdPct = Math.round(maxRatio * 100);
  const adaptedWithOriginal = activeNovels.filter(
    (n) =>
      typeof n.originalPageLength === "number" &&
      Number.isFinite(n.originalPageLength) &&
      n.originalPageLength > 0,
  );

  const matched: ShortAdaptationMatch[] = [];
  const excludedOverThreshold: ShortAdaptationExcluded[] = [];
  const missingUnabridgedCount: string[] = [];

  for (const novel of adaptedWithOriginal) {
    const origPages = Math.round(novel.originalPageLength as number);
    const unabridgedPages = pageCountsById[novel.id]?.unabridgedBookPages;
    if (
      typeof unabridgedPages !== "number" ||
      !Number.isFinite(unabridgedPages) ||
      unabridgedPages <= 0
    ) {
      missingUnabridgedCount.push(novel.id);
      continue;
    }
    const ratio = unabridgedPages / origPages;
    const ratioPct = Number((ratio * 100).toFixed(1));
    if (ratio < maxRatio) {
      const targetPages = Math.max(1, Math.round(origPages * 0.5));
      matched.push({
        novelId: novel.id,
        title: novel.title,
        unabridgedBookPages: unabridgedPages,
        originalPageLength: origPages,
        ratioPct,
        targetPages,
        reason: `Unabridged adaptation is ${unabridgedPages} pp. vs. ${origPages} original pp. (${ratioPct}% < ${thresholdPct}%; 50% target ~${targetPages} pp.).`,
      });
    } else {
      excludedOverThreshold.push({
        novelId: novel.id,
        title: novel.title,
        unabridgedBookPages: unabridgedPages,
        originalPageLength: origPages,
        ratioPct,
      });
    }
  }

  matched.sort((a, b) => a.ratioPct - b.ratioPct || a.title.localeCompare(b.title));
  excludedOverThreshold.sort((a, b) => a.ratioPct - b.ratioPct);

  return {
    adaptedWithOriginalCount: adaptedWithOriginal.length,
    matched,
    excludedOverThreshold,
    missingUnabridgedCount,
  };
}

export function registerCatalogMetadataRoutes(
  app: Express,
  deps: CatalogMetadataRoutesDeps,
) {
  const { getGenAI, getS3Client, getS3Bucket, staticCatalogDeps, neonStore } = deps;
  const manifestDeps: ImportedCatalogManifestDeps = {
    getS3Client,
    getS3Bucket,
    ...(neonStore ? { neonStore } : {}),
  };

  const runCatalogTranslatorBackfill = async (options?: {
    dryRun?: boolean;
    overwriteExisting?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = getS3Bucket();
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to backfill book translators.");
    }
    const gAI = getGenAI();
    if (!gAI) {
      throw new Error("GEMINI_API_KEY is required to backfill book translators.");
    }

    const dryRun = Boolean(options?.dryRun);
    const overwriteExisting = Boolean(options?.overwriteExisting);

    const coreEntry = await loadCatalogBundleFromS3("core", staticCatalogDeps, true);
    const manifestDeps = { getS3Client, getS3Bucket };
    const importedNovels = await loadImportedCatalogNovelsFromS3(manifestDeps, true).catch(
      () => [] as NovelMetadata[],
    );

    const combinedById = new Map<string, NovelMetadata>();
    for (const n of coreEntry.payload.novelsMetadata) {
      combinedById.set(n.id, n);
    }
    for (const n of importedNovels) {
      const existing = combinedById.get(n.id);
      combinedById.set(
        n.id,
        existing ? { ...existing, ...n, homepage: n.homepage || existing.homepage } : n,
      );
    }

    const allNovels = Array.from(combinedById.values());
    const detection = await detectTranslatorsForCatalog({
      novels: allNovels,
      s3Client: client,
      bucket,
      gAI,
      overwriteExisting,
    });

    const translatorsById = new Map<string, string>();
    const bySource: Record<string, number> = {};
    for (const [novelId, info] of detection.updates.entries()) {
      translatorsById.set(novelId, info.translatedBy);
      bySource[info.source] = (bySource[info.source] || 0) + 1;
    }

    let updatedCoreCount = 0;
    let updatedImportedCount = 0;

    if (!dryRun && translatorsById.size > 0) {
      const nextCoreNovels = coreEntry.payload.novelsMetadata.map((item) => {
        const translator = translatorsById.get(item.id);
        if (!translator || (!overwriteExisting && item.translatedBy === translator)) {
          return item;
        }
        updatedCoreCount += 1;
        return { ...item, translatedBy: translator };
      });

      if (updatedCoreCount > 0) {
        const nextCore: CoreCatalogBundlePayload = {
          ...coreEntry.payload,
          version: new Date().toISOString(),
          novelsMetadata: nextCoreNovels,
        };
        await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
      }

      updatedImportedCount = await patchImportedCatalogManifestTranslators(
        manifestDeps,
        translatorsById,
      );
    }

    return {
      success: true,
      dryRun,
      totalBooks: allNovels.length,
      translatedBookCount: detection.translatedBookCount,
      englishOriginalCount: detection.englishOriginalCount,
      detectedCount: detection.updates.size,
      updatedCoreCount,
      updatedImportedCount,
      bySource,
      sampleUpdates: Array.from(detection.updates.values()).slice(0, 40),
      unresolvedTranslated: detection.unresolvedTranslated,
    };
  };

  app.post(
    "/api/admin/catalog/backfill-translators",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runCatalogTranslatorBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Catalog] Translator backfill failed:", err);
        res.status(500).json({
          error: "TRANSLATOR_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill translators.",
        });
      }
    },
  );

  const runCatalogOriginalPageLengthBackfill = async (options?: {
    dryRun?: boolean;
    overwriteExisting?: boolean;
    concurrency?: number;
    limit?: number;
    onlyNovelIds?: string[];
    geminiBatchSize?: number;
    skipGeminiFallback?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = getS3Bucket();
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to backfill original page lengths.");
    }
    const gAI = getGenAI();

    const dryRun = Boolean(options?.dryRun);
    const overwriteExisting = Boolean(options?.overwriteExisting);

    const coreEntry = await loadCatalogBundleFromS3("core", staticCatalogDeps, true);
    const manifestDeps = { getS3Client, getS3Bucket };
    const importedNovels = await loadImportedCatalogNovelsFromS3(manifestDeps, true).catch(
      () => [] as NovelMetadata[],
    );

    const combinedById = new Map<string, NovelMetadata>();
    for (const n of coreEntry.payload.novelsMetadata) {
      combinedById.set(n.id, n);
    }
    for (const n of importedNovels) {
      const existing = combinedById.get(n.id);
      combinedById.set(
        n.id,
        existing ? { ...existing, ...n, homepage: n.homepage || existing.homepage } : n,
      );
    }

    const allNovels = Array.from(combinedById.values());
    const report = await backfillOriginalPageLengthsForCatalog({
      novels: allNovels,
      s3Client: client,
      bucket,
      gAI,
      overwriteExisting,
      concurrency: options?.concurrency,
      limit: options?.limit,
      onlyNovelIds: options?.onlyNovelIds,
      geminiBatchSize: options?.geminiBatchSize,
      skipGeminiFallback: options?.skipGeminiFallback,
    });

    const pageLengthsById = new Map<string, number>();
    for (const [novelId, info] of report.updates.entries()) {
      pageLengthsById.set(novelId, info.originalPageLength);
    }

    let updatedCoreCount = 0;
    let updatedImportedCount = 0;

    if (!dryRun && pageLengthsById.size > 0) {
      const nextCoreNovels = coreEntry.payload.novelsMetadata.map((item) => {
        const nextLen = pageLengthsById.get(item.id);
        if (!nextLen || (!overwriteExisting && item.originalPageLength === nextLen)) {
          return item;
        }
        updatedCoreCount += 1;
        return { ...item, originalPageLength: nextLen };
      });

      if (updatedCoreCount > 0) {
        const nextCore: CoreCatalogBundlePayload = {
          ...coreEntry.payload,
          version: new Date().toISOString(),
          novelsMetadata: nextCoreNovels,
        };
        await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
      }

      updatedImportedCount = await patchImportedCatalogManifestOriginalPageLengths(
        manifestDeps,
        pageLengthsById,
      );
    }

    return {
      success: !report.fatalError,
      dryRun,
      totalBooks: report.totalBooks,
      adaptedBookCount: report.adaptedBookCount,
      alreadyHadCount: report.alreadyHadCount,
      attemptedCount: report.attemptedCount,
      resolvedCount: report.resolvedCount,
      freePassResolvedCount: report.freePassResolvedCount,
      geminiBatchResolvedCount: report.geminiBatchResolvedCount,
      geminiBatchCallsMade: report.geminiBatchCallsMade,
      bySource: report.bySource,
      updatedCoreCount,
      updatedImportedCount,
      sampleUpdates: Array.from(report.updates.values()).slice(0, 40),
      unresolved: report.unresolved,
      ...(report.fatalError ? { fatalError: report.fatalError } : {}),
    };
  };

  app.post(
    "/api/admin/catalog/backfill-original-page-length",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runCatalogOriginalPageLengthBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
          concurrency:
            typeof req.body?.concurrency === "number" ? req.body.concurrency : undefined,
          limit: typeof req.body?.limit === "number" ? req.body.limit : undefined,
          onlyNovelIds: Array.isArray(req.body?.onlyNovelIds)
            ? req.body.onlyNovelIds
            : undefined,
          geminiBatchSize:
            typeof req.body?.geminiBatchSize === "number" ? req.body.geminiBatchSize : undefined,
          skipGeminiFallback: Boolean(req.body?.skipGeminiFallback),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Catalog] Original page length backfill failed:", err);
        res.status(500).json({
          error: "ORIGINAL_PAGE_LENGTH_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill original page lengths.",
        });
      }
    },
  );

  const runEnqueueShortAdaptationsToReimportQueue = async (options?: {
    maxRatio?: number;
    dryRun?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = getS3Bucket();
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to update the reimport queue.");
    }

    const maxRatio =
      typeof options?.maxRatio === "number" &&
      Number.isFinite(options.maxRatio) &&
      options.maxRatio > 0 &&
      options.maxRatio <= 1
        ? options.maxRatio
        : 0.2;
    const thresholdPct = Math.round(maxRatio * 100);
    const dryRun = Boolean(options?.dryRun);

    const s3Deps = { getS3Client, getS3Bucket };

    const [coreEntry, manifestRecords, archivedIds] = await Promise.all([
      loadCatalogBundleFromS3("core", staticCatalogDeps, true),
      loadImportedCatalogRecordsFromS3(s3Deps, true).catch(() => []),
      getArchivedBookIdsSet(s3Deps).catch(() => new Set<string>()),
    ]);

    const novelsById = new Map<string, NovelMetadata>();
    const pageCountsById: Record<string, { abridgedBookPages?: number; unabridgedBookPages?: number }> = {
      ...(coreEntry.payload.novelPageCounts || {}),
    };

    for (const novel of coreEntry.payload.novelsMetadata || []) {
      novelsById.set(novel.id, novel);
    }
    for (const rec of manifestRecords) {
      const meta = rec?.metadata;
      if (!meta?.id) continue;
      const existing = novelsById.get(meta.id);
      novelsById.set(
        meta.id,
        existing ? { ...existing, ...meta, homepage: meta.homepage || existing.homepage } : meta,
      );
      if (rec.pageCounts) {
        pageCountsById[meta.id] = {
          ...(pageCountsById[meta.id] || {}),
          ...rec.pageCounts,
        };
      }
    }

    const activeNovels = Array.from(novelsById.values()).filter((n) => !archivedIds.has(n.id));
    const {
      adaptedWithOriginalCount,
      matched,
      excludedOverThreshold,
      missingUnabridgedCount,
    } = classifyShortAdaptations(activeNovels, pageCountsById, maxRatio);

    const upsertResult = dryRun
      ? null
      : await bulkUpsertReimportQueueInS3(
          s3Deps,
          matched.map((m) => ({
            novelId: m.novelId,
            severity: "standard" as const,
            category: "Short Adaptation" as const,
            reason: m.reason,
            recommendedBookMode: "editorial_adaptation" as const,
          })),
          { preserveHigherSeverity: true },
        );

    return {
      success: true,
      dryRun,
      thresholdPct,
      totalActiveBooks: activeNovels.length,
      totalAdaptedWithOriginalPages: adaptedWithOriginalCount,
      matchedCount: matched.length,
      excludedOverThresholdCount: excludedOverThreshold.length,
      missingUnabridgedCount: missingUnabridgedCount.length,
      upsertResult,
      excludedOverThreshold,
      sampleMatchedLowest: matched.slice(0, 10),
      sampleMatchedHighest: matched.slice(-10),
    };
  };

  app.post(
    "/api/admin/reimport-queue/enqueue-short-adaptations",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runEnqueueShortAdaptationsToReimportQueue({
          maxRatio: typeof req.body?.maxRatio === "number" ? req.body.maxRatio : undefined,
          dryRun: Boolean(req.body?.dryRun),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[ReimportQueue] Short adaptation bulk enqueue failed:", err);
        res.status(500).json({
          error: "SHORT_ADAPTATION_REIMPORT_ENQUEUE_FAILED",
          message: err?.message || "Failed to enqueue short adaptations into the reimport queue.",
        });
      }
    },
  );

  const runCatalogWorkAuthorityBackfill = async (options?: {
    dryRun?: boolean;
    overwriteExisting?: boolean;
  }) => {
    const client = getS3Client();
    const bucket = getS3Bucket();
    if (!client || !bucket) {
      throw new Error("Real AWS S3 credentials are required to backfill book work authority IDs.");
    }

    const dryRun = Boolean(options?.dryRun);
    const overwriteExisting = Boolean(options?.overwriteExisting);

    const coreEntry = await loadCatalogBundleFromS3("core", staticCatalogDeps, true);
    const manifestDeps = { getS3Client, getS3Bucket };
    const importedNovels = await loadImportedCatalogNovelsFromS3(manifestDeps, true).catch(
      () => [] as NovelMetadata[],
    );

    const combinedById = new Map<string, NovelMetadata>();
    for (const n of coreEntry.payload.novelsMetadata) {
      combinedById.set(n.id, n);
    }
    for (const n of importedNovels) {
      const existing = combinedById.get(n.id);
      combinedById.set(
        n.id,
        existing
          ? {
              ...existing,
              ...n,
              homepage: n.homepage || existing.homepage,
              wikipediaUrl: n.wikipediaUrl || existing.wikipediaUrl,
              wikidataId: n.wikidataId || existing.wikidataId,
              openLibraryWorkId: n.openLibraryWorkId || existing.openLibraryWorkId,
            }
          : n,
      );
    }

    const allNovels = Array.from(combinedById.values());
    const resolution = await resolveWorkAuthorityIdsForCatalog(allNovels, {
      overwriteExisting,
    });

    const authorityIdsByNovelId = new Map<string, WorkAuthorityIds>();
    const bySource: Record<string, number> = {};
    for (const [novelId, info] of resolution.updates.entries()) {
      authorityIdsByNovelId.set(novelId, {
        ...(info.wikidataId ? { wikidataId: info.wikidataId } : {}),
        ...(info.openLibraryWorkId ? { openLibraryWorkId: info.openLibraryWorkId } : {}),
      });
      for (const src of info.sources) {
        bySource[src] = (bySource[src] || 0) + 1;
      }
    }

    let updatedCoreCount = 0;
    let updatedImportedCount = 0;

    if (!dryRun && authorityIdsByNovelId.size > 0) {
      const nextCoreNovels = coreEntry.payload.novelsMetadata.map((item) => {
        const incoming = authorityIdsByNovelId.get(item.id);
        if (!incoming) return item;
        const nextWikidataId =
          normalizeWikidataId(incoming.wikidataId) ??
          normalizeWikidataId(item.wikidataId);
        const nextOpenLibraryWorkId =
          normalizeOpenLibraryWorkId(incoming.openLibraryWorkId) ??
          normalizeOpenLibraryWorkId(item.openLibraryWorkId);
        const wikiChanged = Boolean(
          nextWikidataId && nextWikidataId !== item.wikidataId,
        );
        const olChanged = Boolean(
          nextOpenLibraryWorkId &&
            nextOpenLibraryWorkId !== item.openLibraryWorkId,
        );
        if (!wikiChanged && !olChanged) return item;
        updatedCoreCount += 1;
        return {
          ...item,
          ...(nextWikidataId ? { wikidataId: nextWikidataId } : {}),
          ...(nextOpenLibraryWorkId
            ? { openLibraryWorkId: nextOpenLibraryWorkId }
            : {}),
        };
      });

      if (updatedCoreCount > 0) {
        const nextCore: CoreCatalogBundlePayload = {
          ...coreEntry.payload,
          version: new Date().toISOString(),
          novelsMetadata: nextCoreNovels,
        };
        await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
      }

      updatedImportedCount = await patchImportedCatalogManifestWorkAuthorityIds(
        manifestDeps,
        authorityIdsByNovelId,
      );
    }

    return {
      success: true,
      dryRun,
      totalBooks: allNovels.length,
      resolvedCount: resolution.resolvedCount,
      withWikidataCount: resolution.withWikidataCount,
      withOpenLibraryCount: resolution.withOpenLibraryCount,
      withBothCount: resolution.withBothCount,
      detectedUpdateCount: resolution.updates.size,
      updatedCoreCount,
      updatedImportedCount,
      bySource,
      sampleUpdates: Array.from(resolution.updates.values()).slice(0, 40),
      unresolvedCount: resolution.unresolved.length,
      unresolvedSample: resolution.unresolved.slice(0, 40),
    };
  };

  app.post(
    "/api/admin/catalog/backfill-work-ids",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await runCatalogWorkAuthorityBackfill({
          dryRun: Boolean(req.body?.dryRun),
          overwriteExisting: Boolean(req.body?.overwriteExisting),
        });
        res.json(result);
      } catch (err: any) {
        console.error("[Catalog] Work authority ID backfill failed:", err);
        res.status(500).json({
          error: "WORK_AUTHORITY_BACKFILL_FAILED",
          message: err?.message || "Failed to backfill work authority IDs.",
        });
      }
    },
  );

  const syncPerNovelMetadataJsonIfPresent = async (
    novelId: string,
    patch: ValidatedBasicBookMetadataPatch,
  ): Promise<boolean> => {
    const s3 = getS3Client();
    const bucket = getS3Bucket();
    if (!s3 || !bucket) return false;
    const key = `novels/${novelId}/metadata.json`;
    try {
      const existingResp = await s3.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      if (!existingResp.Body) return false;
      const buf = await readS3BodyBuffer(existingResp.Body);
      const parsed = JSON.parse(buf.toString("utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return false;
      }
      const nextObj = {
        ...parsed,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.author !== undefined ? { author: patch.author } : {}),
        ...(patch.year !== undefined ? { year: patch.year } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
      };
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: JSON.stringify(nextObj, null, 2),
          ContentType: "application/json; charset=utf-8",
        }),
      );
      return true;
    } catch (err: any) {
      if (
        err?.name === "NoSuchKey" ||
        err?.Code === "NoSuchKey" ||
        err?.$metadata?.httpStatusCode === 404
      ) {
        return false;
      }
      console.warn(
        `[Catalog] Non-fatal warning updating novels/${novelId}/metadata.json:`,
        err?.message || err,
      );
      return false;
    }
  };

  app.get(
    "/api/admin/catalog/novels/:novelId/metadata",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const novelId = String(req.params.novelId || "").trim();
        if (!SAFE_NOVEL_ID_RE.test(novelId)) {
          return res.status(400).json({
            error: "INVALID_NOVEL_ID",
            message: "Invalid book identifier.",
          });
        }

        const [coreEntry, importedRecords] = await Promise.all([
          loadCatalogBundleFromS3("core", staticCatalogDeps, false).catch(() => null),
          loadImportedCatalogRecordsFromS3(manifestDeps, false).catch(() => []),
        ]);

        const coreMeta = coreEntry?.payload.novelsMetadata.find((n) => n.id === novelId);
        const importedRec = importedRecords.find((r) => r.id === novelId);

        if (!coreMeta && !importedRec) {
          return res.status(404).json({
            error: "NOVEL_NOT_FOUND",
            message: `Book "${novelId}" was not found in the catalog.`,
          });
        }

        const mergedMetadata: NovelMetadata = {
          ...(coreMeta || ({} as NovelMetadata)),
          ...(importedRec?.metadata || ({} as NovelMetadata)),
          id: novelId,
        };
        const premise =
          importedRec?.shortOverview?.trim() ||
          coreEntry?.payload.novelShortOverviews?.[novelId]?.trim() ||
          "";

        return res.json({
          novelId,
          metadata: mergedMetadata,
          premise,
          sources: {
            inCore: Boolean(coreMeta),
            inImported: Boolean(importedRec),
          },
        });
      } catch (err: any) {
        console.error("[Catalog] Failed to fetch book metadata:", err);
        return res.status(500).json({
          error: "FETCH_BOOK_METADATA_FAILED",
          message: err?.message || "Failed to load book metadata.",
        });
      }
    },
  );

  app.patch(
    "/api/admin/catalog/novels/:novelId/metadata",
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const novelId = String(req.params.novelId || "").trim();
        if (!SAFE_NOVEL_ID_RE.test(novelId)) {
          return res.status(400).json({
            error: "INVALID_NOVEL_ID",
            message: "Invalid book identifier.",
          });
        }

        const validation = validateBasicBookMetadataPatch(req.body);
        if (validation.ok === false) {
          return res.status(400).json({
            error: validation.error,
            message: validation.message,
          });
        }

        const { patch } = validation;
        let updatedCore = false;
        let coreUpdatedMeta: NovelMetadata | undefined;
        let corePremise = "";

        // 1. Update Imported Catalog Manifest (Neon / S3 manifest.json) if present
        const importedResult = await patchImportedCatalogManifestBasicMetadata(
          manifestDeps,
          novelId,
          patch,
        );
        const updatedImported = importedResult.updated;

        // 2. Update Core Catalog Bundle (novelsMetadata + novelShortOverviews) under write lock
        const s3 = getS3Client();
        const bucket = getS3Bucket();
        if (s3 && bucket) {
          await withCatalogBundleWriteLock("core", async () => {
            const coreEntry = await loadCatalogBundleFromS3(
              "core",
              staticCatalogDeps,
              true,
            ).catch(() => null);
            if (!coreEntry) return;

            let coreChanged = false;
            const nextNovels = coreEntry.payload.novelsMetadata.map((item) => {
              if (item.id !== novelId) return item;
              coreChanged = true;
              const nextItem: NovelMetadata = {
                ...item,
                ...(patch.title !== undefined ? { title: patch.title } : {}),
                ...(patch.author !== undefined ? { author: patch.author } : {}),
                ...(patch.year !== undefined ? { year: patch.year } : {}),
                ...(patch.description !== undefined
                  ? { description: patch.description }
                  : {}),
              };
              coreUpdatedMeta = nextItem;
              return nextItem;
            });

            const nextShortOverviews: Record<string, string> = {
              ...(coreEntry.payload.novelShortOverviews || {}),
            };
            if (patch.premiseProvided && (coreChanged || updatedImported || Object.prototype.hasOwnProperty.call(nextShortOverviews, novelId))) {
              if (patch.shortOverview && patch.shortOverview.trim()) {
                nextShortOverviews[novelId] = patch.shortOverview.trim();
              } else {
                delete nextShortOverviews[novelId];
              }
              coreChanged = true;
            }
            corePremise = nextShortOverviews[novelId] || "";

            if (coreChanged) {
              const nextCore: CoreCatalogBundlePayload = {
                ...coreEntry.payload,
                version: new Date().toISOString(),
                novelsMetadata: nextNovels,
                novelShortOverviews: nextShortOverviews,
              };
              await writeCatalogBundleToS3("core", nextCore, staticCatalogDeps);
              updatedCore = true;
            }
          });
        }

        if (!updatedCore && !updatedImported) {
          return res.status(404).json({
            error: "NOVEL_NOT_FOUND",
            message: `Book "${novelId}" was not found in the catalog.`,
          });
        }

        // 3. Best-effort sync of per-novel S3 metadata.json if it exists
        const updatedNovelMetadataFile = await syncPerNovelMetadataJsonIfPresent(
          novelId,
          patch,
        );

        const mergedMetadata: NovelMetadata = {
          ...(coreUpdatedMeta || ({} as NovelMetadata)),
          ...(importedResult.record?.metadata || ({} as NovelMetadata)),
          id: novelId,
        };
        const finalPremise = patch.premiseProvided
          ? patch.shortOverview || ""
          : importedResult.record?.shortOverview?.trim() || corePremise || "";

        return res.json({
          success: true,
          novelId,
          metadata: mergedMetadata,
          premise: finalPremise,
          updatedCore,
          updatedImported,
          updatedNovelMetadataFile,
        });
      } catch (err: any) {
        console.error("[Catalog] Failed to update book metadata:", err);
        return res.status(500).json({
          error: "UPDATE_BOOK_METADATA_FAILED",
          message: err?.message || "Failed to update book metadata.",
        });
      }
    },
  );

  return {
    runCatalogTranslatorBackfill,
    runCatalogOriginalPageLengthBackfill,
    runEnqueueShortAdaptationsToReimportQueue,
    runCatalogWorkAuthorityBackfill,
  };
}
