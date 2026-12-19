import type { Express, Request } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import type { GoogleGenAI } from "@google/genai";
import type { NovelMetadata } from "../src/types.ts";
import { isSqlConfigured, isTooManyConnectionsError } from "../src/db/index.ts";
import {
  getSearchIndexStatus,
  searchLibraryPassages,
  warmLibrarySearchPool,
} from "../src/db/librarySearch.ts";
import { translateSearchQueryToEnglish } from "./searchQueryTranslation.ts";
import {
  getReindexJobSnapshot,
  runCatalogReindex,
} from "../src/db/catalogIndexer.ts";
import {
  getEmbeddingJobSnapshot,
  requestStopEmbeddingJob,
  runPassageEmbeddingBackfill,
} from "../src/db/semanticSearch.ts";
import { getOrCreateUser } from "../src/db/users.ts";
import {
  requireAdminSqlAuth,
  type AuthRequest,
} from "../src/middleware/auth.ts";
import { loadImportedCatalogNovelsFromS3 } from "./importedCatalogManifest.ts";
import { getArchivedBookIdsSet } from "./reimportAndArchiveStore.ts";
import {
  buildFallbackRelatedBooks,
  getOrGenerateRelatedBooks,
} from "./geminiRelatedBooks.ts";
import {
  ensureServerCatalogHydrated,
  loadCatalogBundleFromS3,
  type CoreCatalogBundlePayload,
  type ThematicCatalogBundlePayload,
} from "./catalogStore.ts";
import {
  clearApiCostLedger,
  exportCostEventsCsv,
  getCostDashboardSummary,
  type CostDashboardFilters,
} from "./apiCostTracker.ts";
import {
  blockIfUnauthorizedAdaptation,
  canAccessAdaptations,
  getAdaptationNovelIdsSet,
} from "./adaptationAccess.ts";

export function parseCostFiltersFromQuery(req: Request): CostDashboardFilters {
  const q = req.query || {};
  const str = (key: string) =>
    typeof q[key] === "string" ? String(q[key]).trim().slice(0, 120) : undefined;
  const rawRange = str("range");
  const range: CostDashboardFilters["range"] =
    rawRange === "1h" ||
    rawRange === "24h" ||
    rawRange === "7d" ||
    rawRange === "30d" ||
    rawRange === "all" ||
    rawRange === "custom"
      ? rawRange
      : "30d";
  const limitVal = Number.parseInt(str("limit") || "25", 10);
  const offsetVal = Number.parseInt(str("offset") || "0", 10);
  return {
    range,
    startTime: str("startTime"),
    endTime: str("endTime"),
    ledgerStartTime: str("ledgerStartTime"),
    ledgerEndTime: str("ledgerEndTime"),
    provider: str("provider"),
    module: str("module"),
    model: str("model"),
    callType: str("callType"),
    status: str("status"),
    novelId: str("novelId"),
    search: str("search"),
    limit: Number.isFinite(limitVal) ? limitVal : 25,
    offset: Number.isFinite(offsetVal) ? offsetVal : 0,
  };
}

export interface SearchAndCostRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  staticCatalogDeps: {
    getS3Client: () => S3Client | null;
    getS3Bucket: () => string | undefined;
    onCoreCatalogLoaded: (payload: CoreCatalogBundlePayload) => void;
    onThematicCatalogLoaded: (payload: ThematicCatalogBundlePayload) => void;
  };
}

/**
 * Registers library search, related novels, admin search-index jobs, and
 * admin API cost dashboard routes.
 *
 * IMPORTANT: Must be registered AFTER `requireAdminMiddleware` on `/api/admin`
 * and `enforceApiQuota` on `/api/related-novels/:novelId/regenerate`.
 */
export function registerSearchAndCostRoutes(
  app: Express,
  deps: SearchAndCostRoutesDeps,
) {
  const { getGenAI, getS3Client, getS3Bucket, staticCatalogDeps } = deps;

  // Library-wide PostgreSQL full-text search: explicit user-triggered warm-up ping
  app.post("/api/library-search/warm", async (_req, res) => {
    if (!isSqlConfigured()) {
      return res.status(503).json({ error: "Library search is not available." });
    }
    try {
      await warmLibrarySearchPool();
      return res.json({ ok: true });
    } catch {
      return res
        .status(503)
        .json({ error: "Search service is waking up. Please retry shortly." });
    }
  });

  // Library-wide PostgreSQL full-text search across all indexed books
  app.get("/api/library-search", async (req, res) => {
    if (!isSqlConfigured()) {
      return res.status(503).json({ error: "Library search is not available." });
    }

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q.length < 2) {
      return res
        .status(400)
        .json({ error: "Please enter at least 2 characters to search." });
    }
    if (q.length > 200) {
      return res
        .status(400)
        .json({ error: "Search query must be 200 characters or fewer." });
    }

    const novelId =
      typeof req.query.novelId === "string" && req.query.novelId.trim()
        ? req.query.novelId.trim()
        : undefined;
    if (novelId && !/^[a-z0-9-]+$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid book filter." });
    }

    const author =
      typeof req.query.author === "string" && req.query.author.trim()
        ? req.query.author.trim().slice(0, 120)
        : undefined;

    const rawScope =
      typeof req.query.scope === "string"
        ? req.query.scope.trim().toLowerCase()
        : "all";
    const scope =
      rawScope === "characters" ||
      rawScope === "chapters" ||
      rawScope === "scenes" ||
      rawScope === "text"
        ? rawScope
        : "all";

    const rawMode =
      typeof req.query.mode === "string"
        ? req.query.mode.trim().toLowerCase()
        : "keyword";
    const mode =
      rawMode === "hybrid" || rawMode === "semantic" ? "hybrid" : "keyword";
    const skipAutoCorrect =
      req.query.exact === "1" || req.query.exact === "true";
    const lang =
      typeof req.query.lang === "string"
        ? req.query.lang.trim().toLowerCase().slice(0, 8)
        : "";

    const rawLimit =
      typeof req.query.limit === "string" ? Number(req.query.limit) : 24;
    const rawOffset =
      typeof req.query.offset === "string" ? Number(req.query.offset) : 0;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 50)
      : 24;
    const offset = Number.isFinite(rawOffset)
      ? Math.max(Math.trunc(rawOffset), 0)
      : 0;

    try {
      const isAdmin = canAccessAdaptations(req);
      const [archivedSet, adaptationSet] = await Promise.all([
        getArchivedBookIdsSet({
          getS3Client,
          getS3Bucket,
        }),
        isAdmin
          ? Promise.resolve(new Set<string>())
          : getAdaptationNovelIdsSet({
              getS3Client,
              getS3Bucket,
              staticCatalogDeps,
            }),
      ]);
      const hiddenSet = new Set<string>(archivedSet);
      for (const id of adaptationSet) hiddenSet.add(id);

      if (novelId && hiddenSet.has(novelId)) {
        res.setHeader("Cache-Control", "private, max-age=30");
        res.setHeader("Vary", "Authorization");
        return res.json({
          query: q,
          effectiveQuery: q,
          mode,
          scope,
          didYouMean: null,
          autoCorrectedFrom: null,
          expandedTerms: [],
          semanticUsed: false,
          characters: [],
          totalCharacters: 0,
          hasMoreCharacters: false,
          chapters: [],
          totalChapters: 0,
          hasMoreChapters: false,
          scenes: [],
          totalScenes: 0,
          hasMoreScenes: false,
          matches: [],
          totalMatches: 0,
          totalCapped: false,
          hasMore: false,
          limit,
          offset,
          indexedBookCount: 0,
          durationMs: 0,
        });
      }
      const translatedQuery = !skipAutoCorrect
        ? await translateSearchQueryToEnglish({
            query: q,
            lang,
            getGenAI,
          })
        : null;

      let usedTranslatedQuery = Boolean(translatedQuery);
      let result = await searchLibraryPassages({
        query: translatedQuery || q,
        mode,
        scope,
        novelId,
        author,
        limit,
        offset,
        skipAutoCorrect,
      });

      // If surface-translated query returned zero matches, fall back to raw query
      // so verbatim original-language passages (e.g. Hebrew/Greek/French) still match.
      if (
        usedTranslatedQuery &&
        result.characters.length === 0 &&
        result.chapters.length === 0 &&
        result.scenes.length === 0 &&
        result.matches.length === 0
      ) {
        const rawResult = await searchLibraryPassages({
          query: q,
          mode,
          scope,
          novelId,
          author,
          limit,
          offset,
          skipAutoCorrect,
        });
        if (
          rawResult.characters.length > 0 ||
          rawResult.chapters.length > 0 ||
          rawResult.scenes.length > 0 ||
          rawResult.matches.length > 0
        ) {
          result = rawResult;
          usedTranslatedQuery = false;
        }
      }
      if (hiddenSet.size > 0) {
        const filteredChars = result.characters.filter(
          (c) => !hiddenSet.has(c.novelId),
        );
        const filteredChapters = result.chapters.filter(
          (c) => !hiddenSet.has(c.novelId),
        );
        const filteredScenes = result.scenes.filter(
          (s) => !hiddenSet.has(s.novelId),
        );
        const filteredMatches = result.matches.filter(
          (m) => !hiddenSet.has(m.novelId),
        );
        const removedChars = result.characters.length - filteredChars.length;
        const removedChapters =
          result.chapters.length - filteredChapters.length;
        const removedScenes = result.scenes.length - filteredScenes.length;
        const removedMatches = result.matches.length - filteredMatches.length;
        result.characters = filteredChars;
        result.totalCharacters = Math.max(
          filteredChars.length,
          result.totalCharacters - removedChars,
        );
        result.chapters = filteredChapters;
        result.totalChapters = Math.max(
          filteredChapters.length,
          result.totalChapters - removedChapters,
        );
        result.scenes = filteredScenes;
        result.totalScenes = Math.max(
          filteredScenes.length,
          result.totalScenes - removedScenes,
        );
        result.matches = filteredMatches;
        result.totalMatches = Math.max(
          filteredMatches.length,
          result.totalMatches - removedMatches,
        );
      }
      res.setHeader("Cache-Control", "private, max-age=30");
      res.setHeader("Vary", "Authorization");
      return res.json({
        ...result,
        query: q,
        translatedFromQuery: usedTranslatedQuery ? q : null,
        translatedQuery: usedTranslatedQuery ? translatedQuery : null,
      });
    } catch (err) {
      if (isTooManyConnectionsError(err)) {
        return res.status(503).json({
          error:
            "Search service is busy right now. Please try again in a few seconds.",
        });
      }
      return res
        .status(500)
        .json({ error: "Search failed. Please try again." });
    }
  });

  const loadMergedCatalogNovelsForRelated = async (): Promise<
    NovelMetadata[]
  > => {
    const manifestDeps = {
      getS3Client,
      getS3Bucket,
    };
    const [coreEntry, importedNovels, archivedIds] = await Promise.all([
      loadCatalogBundleFromS3("core", staticCatalogDeps).catch(() => null),
      loadImportedCatalogNovelsFromS3(manifestDeps).catch(
        () => [] as NovelMetadata[],
      ),
      getArchivedBookIdsSet(manifestDeps).catch(() => new Set<string>()),
    ]);

    const combinedById = new Map<string, NovelMetadata>();
    const coreList = coreEntry?.payload?.novelsMetadata || [];
    for (const n of coreList) {
      if (n && !archivedIds.has(n.id)) {
        combinedById.set(n.id, n);
      }
    }
    for (const n of importedNovels) {
      if (!n || archivedIds.has(n.id)) continue;
      const existing = combinedById.get(n.id);
      combinedById.set(
        n.id,
        existing
          ? { ...existing, ...n, homepage: n.homepage || existing.homepage }
          : n,
      );
    }
    return Array.from(combinedById.values());
  };

  const relatedBooksDeps = {
    getS3Client,
    getS3Bucket,
    getGenAI,
    getAllCatalogNovels: loadMergedCatalogNovelsForRelated,
  };

  // Public: Gemini-curated related imported + unimported books, cached in S3 until regenerated
  app.get("/api/related-novels/:novelId", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!novelId || novelId.length > 100 || !/^[a-z0-9-]+$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid novel ID." });
    }
    const adaptationDeps = {
      getS3Client,
      getS3Bucket,
      staticCatalogDeps,
    };
    const { blocked } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      adaptationDeps,
    );
    if (blocked) return;
    try {
      const { result, cached } = await getOrGenerateRelatedBooks(
        novelId,
        relatedBooksDeps,
        { forceRegenerate: false },
      );
      let imported = result.imported;
      if (!canAccessAdaptations(req) && Array.isArray(imported) && imported.length > 0) {
        const adaptationIds = await getAdaptationNovelIdsSet(adaptationDeps);
        imported = imported.filter((item) => !adaptationIds.has(item.novelId));
      }
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Vary", "Authorization");
      return res.json({
        novelId: result.novelId,
        generatedAt: result.generatedAt,
        cached,
        imported,
        unimported: result.unimported,
      });
    } catch (err: any) {
      const message = err?.message || "Failed to load related books.";
      if (/not found/i.test(message)) {
        return res.status(404).json({ error: message });
      }
      console.warn(
        `[RelatedBooks] GET Gemini fallback triggered for ${novelId}:`,
        message,
      );
      try {
        const allNovels = await loadMergedCatalogNovelsForRelated();
        const fallback = buildFallbackRelatedBooks(novelId, allNovels);
        let imported = fallback.imported;
        if (!canAccessAdaptations(req) && Array.isArray(imported) && imported.length > 0) {
          const adaptationIds = await getAdaptationNovelIdsSet(adaptationDeps);
          imported = imported.filter((item) => !adaptationIds.has(item.novelId));
        }
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Vary", "Authorization");
        return res.json({
          novelId: fallback.novelId,
          generatedAt: fallback.generatedAt,
          cached: false,
          fallback: true,
          imported,
          unimported: fallback.unimported,
        });
      } catch (fallbackErr: any) {
        const fbMsg = fallbackErr?.message || message;
        if (/not found/i.test(fbMsg)) {
          return res.status(404).json({ error: fbMsg });
        }
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Vary", "Authorization");
        return res.json({
          novelId,
          generatedAt: new Date().toISOString(),
          cached: false,
          fallback: true,
          imported: [],
          unimported: [],
        });
      }
    }
  });

  // Regenerate Gemini-curated related imported + unimported books and overwrite the S3 cache
  app.post("/api/related-novels/:novelId/regenerate", async (req, res) => {
    const novelId = String(req.params.novelId || "").trim();
    if (!novelId || novelId.length > 100 || !/^[a-z0-9-]+$/i.test(novelId)) {
      return res.status(400).json({ error: "Invalid novel ID." });
    }
    const adaptationDeps = {
      getS3Client,
      getS3Bucket,
      staticCatalogDeps,
    };
    const { blocked } = await blockIfUnauthorizedAdaptation(
      req,
      res,
      novelId,
      adaptationDeps,
    );
    if (blocked) return;
    try {
      const { result } = await getOrGenerateRelatedBooks(
        novelId,
        relatedBooksDeps,
        { forceRegenerate: true },
      );
      let imported = result.imported;
      if (!canAccessAdaptations(req) && Array.isArray(imported) && imported.length > 0) {
        const adaptationIds = await getAdaptationNovelIdsSet(adaptationDeps);
        imported = imported.filter((item) => !adaptationIds.has(item.novelId));
      }
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Vary", "Authorization");
      return res.json({
        novelId: result.novelId,
        generatedAt: result.generatedAt,
        cached: false,
        regenerated: true,
        imported,
        unimported: result.unimported,
      });
    } catch (err: any) {
      const message = err?.message || "Failed to regenerate related books.";
      const status = /not found/i.test(message) ? 404 : 502;
      console.error(`[RelatedBooks] Regenerate failed for ${novelId}:`, message);
      return res.status(status).json({ error: message });
    }
  });

  // Admin: inspect library full-text search index coverage & background job progress
  app.get(
    "/api/admin/search-index/status",
    requireAdminSqlAuth,
    async (req: AuthRequest, res) => {
      try {
        if (req.user) {
          await getOrCreateUser(req.user.uid, req.user.email || "");
        }
        const status = await getSearchIndexStatus();
        return res.json({
          status,
          job: getReindexJobSnapshot(),
          embeddingJob: getEmbeddingJobSnapshot(),
        });
      } catch {
        return res
          .status(500)
          .json({ error: "Failed to load search index status." });
      }
    },
  );

  // Admin: start or stop resumable full passage-level semantic embedding backfill
  app.post(
    "/api/admin/search-index/embed",
    requireAdminSqlAuth,
    async (req: AuthRequest, res) => {
      if (!isSqlConfigured()) {
        return res
          .status(503)
          .json({ error: "Search database is not configured." });
      }
      try {
        if (req.user) {
          await getOrCreateUser(req.user.uid, req.user.email || "");
        }
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const action = (body as { action?: unknown }).action;
        if (action === "stop") {
          requestStopEmbeddingJob();
          return res.json({
            stopping: true,
            embeddingJob: getEmbeddingJobSnapshot(),
          });
        }

        const rawIds = (body as { novelIds?: unknown }).novelIds;
        let novelIds: string[] | undefined;
        if (Array.isArray(rawIds)) {
          novelIds = rawIds
            .filter(
              (v): v is string =>
                typeof v === "string" && /^[a-z0-9-]+$/i.test(v),
            )
            .slice(0, 600);
        }
        const rawMaxBooks = Number((body as { maxBooks?: unknown }).maxBooks);
        const maxBooks =
          Number.isFinite(rawMaxBooks) && rawMaxBooks > 0
            ? Math.min(rawMaxBooks, 600)
            : 600;

        const currentJob = getEmbeddingJobSnapshot();
        if (!currentJob.running) {
          void runPassageEmbeddingBackfill({
            novelIds,
            maxBooks,
            batchSize: 100,
          }).catch((err) => {
            console.error("[Embeddings] Background backfill failed:", err);
          });
        }
        return res.status(202).json({
          started: !currentJob.running,
          embeddingJob: getEmbeddingJobSnapshot(),
        });
      } catch {
        return res
          .status(500)
          .json({ error: "Failed to start semantic embedding backfill." });
      }
    },
  );

  // Admin: trigger background indexing of missing or specified books into SQL
  app.post(
    "/api/admin/search-index/reindex",
    requireAdminSqlAuth,
    async (req: AuthRequest, res) => {
      if (!isSqlConfigured()) {
        return res
          .status(503)
          .json({ error: "Search database is not configured." });
      }
      try {
        if (req.user) {
          await getOrCreateUser(req.user.uid, req.user.email || "");
        }
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const force = Boolean((body as { force?: unknown }).force);
        const rawIds = (body as { novelIds?: unknown }).novelIds;
        let novelIds: string[] | undefined;
        if (Array.isArray(rawIds)) {
          novelIds = rawIds
            .filter(
              (v): v is string =>
                typeof v === "string" && /^[a-z0-9-]+$/i.test(v),
            )
            .slice(0, 600);
        }

        const currentJob = getReindexJobSnapshot();
        if (!currentJob.running) {
          void ensureServerCatalogHydrated(staticCatalogDeps)
            .catch(() => {})
            .then(() => runCatalogReindex({ novelIds, force, concurrency: 3 }))
            .catch((err) => {
              console.error("[SearchIndex] Background reindex failed:", err);
            });
        }
        return res.status(202).json({
          started: !currentJob.running,
          job: getReindexJobSnapshot(),
        });
      } catch {
        return res.status(500).json({ error: "Failed to start search reindex." });
      }
    },
  );

  // Admin: API Cost & Token Usage Dashboard endpoints
  app.get("/api/admin/cost-dashboard/summary", async (req, res) => {
    try {
      const filters = parseCostFiltersFromQuery(req);
      const summary = await getCostDashboardSummary(filters);
      return res.json(summary);
    } catch (err: any) {
      console.error("[CostDashboard] Failed to compute summary:", err);
      return res.status(500).json({
        error: "Failed to load API cost dashboard summary",
        message: err?.message || "Unexpected error",
      });
    }
  });

  app.get("/api/admin/cost-dashboard/export.csv", async (req, res) => {
    try {
      const filters = parseCostFiltersFromQuery(req);
      const csv = await exportCostEventsCsv(filters);
      const dateSlug = new Date().toISOString().slice(0, 10);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="api-cost-ledger-${dateSlug}.csv"`,
      );
      return res.send(csv);
    } catch (err: any) {
      console.error("[CostDashboard] Failed to export CSV:", err);
      return res.status(500).json({ error: "Failed to export API cost CSV" });
    }
  });

  app.post("/api/admin/cost-dashboard/clear", async (_req, res) => {
    try {
      const result = await clearApiCostLedger();
      return res.json({ success: true, ...result });
    } catch (err: any) {
      console.error("[CostDashboard] Failed to clear ledger:", err);
      return res
        .status(500)
        .json({ error: "Failed to clear API cost ledger" });
    }
  });

  return { relatedBooksDeps };
}
