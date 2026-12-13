import type { Express } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import type { GoogleGenAI } from "@google/genai";
import { requireAdminMiddleware } from "./authAndQuota.ts";
import {
  loadImportedCatalogNovelsFromS3,
  loadImportedCatalogRecordsFromS3,
  patchImportedCatalogManifestOriginalPageLengths,
  patchImportedCatalogManifestTranslators,
  patchImportedCatalogManifestWorkAuthorityIds,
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
  writeCatalogBundleToS3,
  type CatalogStoreDeps,
  type CoreCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  type WorkAuthorityIds,
} from "../src/lib/workAuthorityId.ts";
import type { NovelMetadata } from "../src/types.ts";

export interface CatalogMetadataRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticCatalogDeps: CatalogStoreDeps;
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
  const { getGenAI, getS3Client, getS3Bucket, staticCatalogDeps } = deps;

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

  return {
    runCatalogTranslatorBackfill,
    runCatalogOriginalPageLengthBackfill,
    runEnqueueShortAdaptationsToReimportQueue,
    runCatalogWorkAuthorityBackfill,
  };
}
