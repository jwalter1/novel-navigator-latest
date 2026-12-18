import crypto from "crypto";
import type { Express, Request, Response } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  REIMPORT_CANDIDATE_SEEDS,
  type ReimportSeverity,
} from "../src/data/reimportQueueSeed.ts";
import {
  canonicalizeBookTitle,
  deduplicateBookCandidates,
} from "../src/lib/bookSearchDedupe.ts";
import type { ImportedCatalogRecord } from "../src/lib/dynamicCatalog.ts";
import type { ImportBookMode } from "../src/lib/importCostEstimator.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
} from "../src/lib/workAuthorityId.ts";
import {
  batchDeleteImportQueueItemsFromNeon,
  batchUpsertImportQueueItemsInNeon,
  bulkUpsertImportedNovelsInNeon,
  deleteImportQueueItemFromNeon,
  getDeletedImportQueueIdsFromNeon,
  getImportQueueItemFromNeon,
  hasAnyImportQueueItemsInNeon,
  isImportNeonReady,
  isImportQueueIdDeletedInNeon,
  listImportQueueItemsFromNeon,
  upsertImportQueueItemInNeon,
  type NeonImportQueueRow,
} from "../src/db/importStore.ts";
import {
  requireAdminMiddleware,
  requireVerifiedAuthMiddleware,
} from "./authAndQuota.ts";
import type { HeadlessErrorCategory } from "./headlessImportWorker.ts";
import {
  invalidateServerCatalogManifestCache,
  loadCatalogManifestFromS3,
  upsertCatalogManifestRecord,
  type ImportedCatalogManifestDeps,
  type ImportedCatalogManifestNeonStore,
} from "./importedCatalogManifest.ts";
import {
  appendAdaptationMediaSigToUrl,
  canAccessAdaptations,
  invalidateAdaptationNovelIdsCache,
  isAdaptationMetadata,
} from "./adaptationAccess.ts";
import {
  archiveBookInS3,
  batchRemoveReimportQueueEntries,
  bulkUpsertReimportQueueInS3,
  dismissReimportQueueEntry,
  loadArchivedBooksStateFromS3,
  loadReimportQueueStateFromS3,
  SAFE_NOVEL_ID_RE,
  unarchiveBookInS3,
  upsertSingleReimportQueueEntry,
  type ReimportAndArchiveNeonStore,
} from "./reimportAndArchiveStore.ts";

export interface ImportQueueNeonStore {
  isImportNeonReady: () => boolean;
  listImportQueueItemsFromNeon: (limitCount?: number) => Promise<NeonImportQueueRow[]>;
  getImportQueueItemFromNeon: (id: string) => Promise<NeonImportQueueRow | null>;
  upsertImportQueueItemInNeon: (item: NeonImportQueueRow) => Promise<NeonImportQueueRow>;
  batchUpsertImportQueueItemsInNeon: (items: NeonImportQueueRow[]) => Promise<NeonImportQueueRow[]>;
  deleteImportQueueItemFromNeon: (id: string) => Promise<boolean>;
  batchDeleteImportQueueItemsFromNeon: (ids: string[]) => Promise<string[]>;
  hasAnyImportQueueItemsInNeon: () => Promise<boolean>;
  isImportQueueIdDeletedInNeon: (id: string) => Promise<boolean>;
  getDeletedImportQueueIdsFromNeon: (ids: string[]) => Promise<Set<string>>;
}

export interface ImportQueueRoutesDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  neonStore?: ReimportAndArchiveNeonStore;
  manifestNeonStore?: ImportedCatalogManifestNeonStore;
  importQueueNeonStore?: ImportQueueNeonStore;
}

const SAFE_QUEUE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function sanitizeIncomingImportQueueItem(
  raw: any,
  authUser: { uid: string; isAdmin: boolean },
  existing?: NeonImportQueueRow | null,
  allowPreserveOwnerForMigration = false,
): NeonImportQueueRow | null {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim();
  if (!SAFE_QUEUE_ID_RE.test(id)) return null;
  const title = String(raw.title || "").trim().slice(0, 240);
  const author = String(raw.author || "").trim().slice(0, 180);
  if (!title || !author) return null;

  const priority: NeonImportQueueRow["priority"] =
    raw.priority === "high" || raw.priority === "low" ? raw.priority : "normal";
  let status: NeonImportQueueRow["status"] =
    raw.status === "in_progress" ||
    raw.status === "reimport" ||
    raw.status === "imported" ||
    raw.status === "archived"
      ? raw.status
      : "queued";
  if (!existing && !authUser.isAdmin) {
    status = "queued";
  }

  const sourceUrlRaw = typeof raw.sourceUrl === "string" ? raw.sourceUrl.trim().slice(0, 600) : "";
  const sourceUrl =
    sourceUrlRaw && /^https?:\/\/.+/.test(sourceUrlRaw) ? sourceUrlRaw : undefined;

  const year = typeof raw.year === "string" && raw.year.trim() ? raw.year.trim().slice(0, 40) : undefined;
  const genre = typeof raw.genre === "string" && raw.genre.trim() ? raw.genre.trim().slice(0, 80) : undefined;
  const notes = typeof raw.notes === "string" && raw.notes.trim() ? raw.notes.trim().slice(0, 1500) : undefined;
  const importedNovelIdRaw = typeof raw.importedNovelId === "string" ? raw.importedNovelId.trim() : "";
  const importedNovelId =
    importedNovelIdRaw && SAFE_QUEUE_ID_RE.test(importedNovelIdRaw)
      ? importedNovelIdRaw
      : undefined;
  const wikidataId = normalizeWikidataId(raw.wikidataId) || undefined;
  const openLibraryWorkId = normalizeOpenLibraryWorkId(raw.openLibraryWorkId) || undefined;

  const now = Date.now();
  const createdAt = existing
    ? existing.createdAt
    : typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) && raw.createdAt > 0
      ? Math.floor(raw.createdAt)
      : now;
  const updatedAt = Math.max(
    createdAt,
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
      ? Math.floor(raw.updatedAt)
      : now,
  );

  const isTerminal = status === "imported" || status === "archived";
  const pinned = isTerminal ? false : Boolean(raw.pinned);
  const pinnedAt = pinned
    ? typeof raw.pinnedAt === "number" && Number.isFinite(raw.pinnedAt) && raw.pinnedAt > 0
      ? Math.floor(raw.pinnedAt)
      : now
    : undefined;

  const createdByUid = existing
    ? existing.createdByUid
    : allowPreserveOwnerForMigration &&
        authUser.isAdmin &&
        typeof raw.createdByUid === "string" &&
        raw.createdByUid.trim().length > 0 &&
        raw.createdByUid.trim() !== "local"
      ? raw.createdByUid.trim().slice(0, 128)
      : authUser.uid;

  return {
    id,
    title,
    author,
    ...(year ? { year } : {}),
    ...(genre ? { genre } : {}),
    priority,
    status,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(notes ? { notes } : {}),
    createdByUid,
    ...(importedNovelId ? { importedNovelId } : {}),
    ...(wikidataId ? { wikidataId } : {}),
    ...(openLibraryWorkId ? { openLibraryWorkId } : {}),
    ...(pinned ? { pinned: true, pinnedAt } : {}),
    createdAt,
    updatedAt,
  };
}

function canUserUpdateQueueItem(
  existing: NeonImportQueueRow,
  next: NeonImportQueueRow,
  authUser: { uid: string; isAdmin: boolean },
): boolean {
  if (authUser.isAdmin) return true;
  if (existing.createdByUid !== authUser.uid) return false;
  if (existing.status !== "imported" && existing.status !== "archived") {
    return next.status === "queued" || next.status === "in_progress";
  }
  // Non-admin owner may only toggle archived <-> imported on their own imported/archived item
  const onlyStatusChanged =
    existing.title === next.title &&
    existing.author === next.author &&
    existing.priority === next.priority &&
    (existing.year || "") === (next.year || "") &&
    (existing.genre || "") === (next.genre || "") &&
    (existing.notes || "") === (next.notes || "") &&
    (existing.sourceUrl || "") === (next.sourceUrl || "") &&
    (existing.importedNovelId || "") === (next.importedNovelId || "");
  if (!onlyStatusChanged) return false;
  return (
    (existing.status === "imported" && next.status === "archived") ||
    (existing.status === "archived" && next.status === "imported")
  );
}

/**
 * Registers dynamic imported catalog, Neon import queue, archived books,
 * reimport queue, and Open Library quick search endpoints.
 *
 * IMPORTANT: Must be registered AFTER `attachAuthUserMiddleware` and
 * `requireAdminMiddleware` on `/api/admin`. Uses inline `requireAdminMiddleware`
 * and `requireVerifiedAuthMiddleware` guards for mutating routes.
 */
export function registerImportCatalogAndQueueRoutes(
  app: Express,
  deps: ImportQueueRoutesDeps,
) {
  const manifestDeps: ImportedCatalogManifestDeps = {
    getS3Client: deps.getS3Client,
    getS3Bucket: deps.getS3Bucket,
    neonStore: deps.manifestNeonStore,
  };
  const queueNeon: ImportQueueNeonStore = deps.importQueueNeonStore ?? {
    isImportNeonReady,
    listImportQueueItemsFromNeon,
    getImportQueueItemFromNeon,
    upsertImportQueueItemInNeon,
    batchUpsertImportQueueItemsInNeon,
    deleteImportQueueItemFromNeon,
    batchDeleteImportQueueItemsFromNeon,
    hasAnyImportQueueItemsInNeon,
    isImportQueueIdDeletedInNeon,
    getDeletedImportQueueIdsFromNeon,
  };

  const prepareImportedRecordsForCaller = (
    records: ImportedCatalogRecord[],
    isAdmin: boolean,
  ): ImportedCatalogRecord[] => {
    if (!isAdmin) {
      return records.filter((rec) => !isAdaptationMetadata(rec?.metadata));
    }
    return records.map((rec) => {
      if (!isAdaptationMetadata(rec?.metadata) || !rec?.metadata?.coverImage) {
        return rec;
      }
      const signed = appendAdaptationMediaSigToUrl(rec.metadata.coverImage);
      if (signed === rec.metadata.coverImage) return rec;
      return {
        ...rec,
        metadata: {
          ...rec.metadata,
          coverImage: signed,
        },
      };
    });
  };

  // Fast server-cached dynamic catalog manifest (Neon primary + ETag + in-memory cache)
  app.get("/api/catalog/imported", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const isAdmin = canAccessAdaptations(req);
      const manifest = await loadCatalogManifestFromS3(manifestDeps, force);
      const records = prepareImportedRecordsForCaller(manifest.payload.records, isAdmin);
      const bodyStr = JSON.stringify({
        ...manifest.payload,
        records,
      });
      const etag = `"${crypto
        .createHash("sha1")
        .update(`${isAdmin ? "adm" : "pub"}|${manifest.etag}|${records.length}`)
        .digest("hex")
        .slice(0, 20)}"`;
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Cache-Control",
        force ? "no-store" : "private, max-age=0, must-revalidate",
      );
      res.setHeader("Vary", "Authorization");
      res.setHeader("ETag", etag);
      if (!force && req.headers["if-none-match"] === etag) {
        return res.status(304).end();
      }
      return res.status(200).send(bodyStr);
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load dynamic catalog manifest",
      });
    }
  });

  // Admin: Upsert a single imported catalog record into Neon `imported_novels`
  app.post("/api/catalog/imported", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const raw = req.body?.record ?? req.body;
      if (!raw || typeof raw !== "object" || !raw.metadata || typeof raw.metadata !== "object") {
        return res.status(400).json({ success: false, error: "Valid catalog record required." });
      }
      const novelId = String(raw.id || raw.metadata.id || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ success: false, error: "Invalid novelId." });
      }
      const nowIso = new Date().toISOString();
      const record: ImportedCatalogRecord = {
        id: novelId,
        metadata: {
          ...raw.metadata,
          id: novelId,
          title: String(raw.metadata.title || novelId).slice(0, 240),
          author: String(raw.metadata.author || "Unknown Author").slice(0, 180),
          year: String(raw.metadata.year || "").slice(0, 40),
          description: String(raw.metadata.description || "").slice(0, 2000),
          coverImage: String(raw.metadata.coverImage || "").slice(0, 600),
          accentColor: String(raw.metadata.accentColor || "#5c4d3c").slice(0, 40),
        },
        storageMode: raw.storageMode === "firestore" ? "firestore" : "s3",
        ...(typeof raw.shortOverview === "string" && raw.shortOverview.trim()
          ? { shortOverview: raw.shortOverview.trim().slice(0, 300) }
          : {}),
        ...(raw.pageCounts && typeof raw.pageCounts === "object"
          ? { pageCounts: raw.pageCounts }
          : {}),
        ...(typeof raw.dataVersion === "string" && raw.dataVersion.trim()
          ? { dataVersion: raw.dataVersion.trim().slice(0, 64) }
          : {}),
        ...(typeof raw.greatestBooksScore === "number"
          ? { greatestBooksScore: Math.round(raw.greatestBooksScore) }
          : {}),
        ...(typeof raw.greatestAuthorScore === "number"
          ? { greatestAuthorScore: Math.round(raw.greatestAuthorScore) }
          : {}),
        ...(typeof raw.characterCount === "number"
          ? { characterCount: Math.round(raw.characterCount) }
          : {}),
        ...(typeof raw.chapterCount === "number"
          ? { chapterCount: Math.round(raw.chapterCount) }
          : {}),
        ...(typeof raw.abridgedChapterCount === "number"
          ? { abridgedChapterCount: Math.round(raw.abridgedChapterCount) }
          : {}),
        ...(typeof raw.wordCount === "number" ? { wordCount: Math.round(raw.wordCount) } : {}),
        importedByUid: req.authUser?.uid || (typeof raw.importedByUid === "string" ? raw.importedByUid : undefined),
        createdAt: typeof raw.createdAt === "string" ? raw.createdAt : nowIso,
        updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : nowIso,
      };
      await upsertCatalogManifestRecord(manifestDeps, record);
      invalidateAdaptationNovelIdsCache();
      return res.json({ success: true, record });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to save imported catalog record",
      });
    }
  });

  // Admin: One-time migration endpoint to import legacy Firestore `imported_novels` records into Neon
  app.post(
    "/api/catalog/imported/migrate",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const rawRecords: unknown[] = Array.isArray(req.body?.records) ? req.body.records : [];
        const valid: ImportedCatalogRecord[] = [];
        const nowIso = new Date().toISOString();
        for (const raw of rawRecords.slice(0, 2000)) {
          if (!raw || typeof raw !== "object") continue;
          const r = raw as any;
          if (!r.metadata || typeof r.metadata !== "object") continue;
          const id = String(r.id || r.metadata.id || "").trim();
          if (!SAFE_NOVEL_ID_RE.test(id)) continue;
          valid.push({
            id,
            metadata: {
              ...r.metadata,
              id,
              title: String(r.metadata.title || id).slice(0, 240),
              author: String(r.metadata.author || "Unknown Author").slice(0, 180),
              year: String(r.metadata.year || "").slice(0, 40),
              description: String(r.metadata.description || "").slice(0, 2000),
              coverImage: String(r.metadata.coverImage || "").slice(0, 600),
              accentColor: String(r.metadata.accentColor || "#5c4d3c").slice(0, 40),
            },
            storageMode: r.storageMode === "firestore" ? "firestore" : "s3",
            ...(typeof r.shortOverview === "string" ? { shortOverview: r.shortOverview.slice(0, 300) } : {}),
            ...(r.pageCounts && typeof r.pageCounts === "object" ? { pageCounts: r.pageCounts } : {}),
            ...(typeof r.dataVersion === "string" ? { dataVersion: r.dataVersion.slice(0, 64) } : {}),
            ...(typeof r.greatestBooksScore === "number" ? { greatestBooksScore: Math.round(r.greatestBooksScore) } : {}),
            ...(typeof r.greatestAuthorScore === "number" ? { greatestAuthorScore: Math.round(r.greatestAuthorScore) } : {}),
            ...(typeof r.characterCount === "number" ? { characterCount: Math.round(r.characterCount) } : {}),
            ...(typeof r.chapterCount === "number" ? { chapterCount: Math.round(r.chapterCount) } : {}),
            ...(typeof r.abridgedChapterCount === "number" ? { abridgedChapterCount: Math.round(r.abridgedChapterCount) } : {}),
            ...(typeof r.wordCount === "number" ? { wordCount: Math.round(r.wordCount) } : {}),
            ...(typeof r.importedByUid === "string" ? { importedByUid: r.importedByUid.slice(0, 128) } : {}),
            createdAt: typeof r.createdAt === "string" ? r.createdAt : nowIso,
            updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : nowIso,
          });
        }
        const migratedCount = await bulkUpsertImportedNovelsInNeon(valid);
        invalidateServerCatalogManifestCache();
        return res.json({ success: true, migratedCount });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to migrate imported catalog records to Neon",
        });
      }
    },
  );

  // ============================================================================
  // Neon-Backed Import Queue REST API
  // ============================================================================

  app.get("/api/import-queue", async (_req: Request, res: Response) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      if (!queueNeon.isImportNeonReady()) {
        return res.json({ success: true, backend: "unconfigured", items: [] });
      }
      const items = await queueNeon.listImportQueueItemsFromNeon(2500);
      return res.json({ success: true, backend: "neon", items });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load import queue from Neon",
      });
    }
  });

  app.post(
    "/api/import-queue",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!queueNeon.isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const raw = req.body?.item ?? req.body;
        const id = String(raw?.id || "").trim();
        if (!SAFE_QUEUE_ID_RE.test(id)) {
          return res.status(400).json({ success: false, error: "Invalid queue item ID." });
        }
        const existing = await queueNeon.getImportQueueItemFromNeon(id);
        if (!existing && (await queueNeon.isImportQueueIdDeletedInNeon(id))) {
          return res.json({ success: true, skippedDeleted: true, item: null });
        }
        const sanitized = sanitizeIncomingImportQueueItem(raw, authUser, existing, false);
        if (!sanitized) {
          return res.status(400).json({ success: false, error: "Valid title and author are required." });
        }
        if (existing && !canUserUpdateQueueItem(existing, sanitized, authUser)) {
          return res.status(403).json({
            success: false,
            error: "You do not have permission to modify this queued book.",
          });
        }
        const saved = await queueNeon.upsertImportQueueItemInNeon(sanitized);
        return res.json({ success: true, item: saved });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to save import queue item",
        });
      }
    },
  );

  app.post(
    "/api/import-queue/batch",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!queueNeon.isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
        if (rawItems.length === 0) {
          return res.json({ success: true, items: [] });
        }
        const slice = rawItems.slice(0, 500);
        const candidateIds = Array.from(
          new Set(
            slice
              .map((raw) => String((raw as any)?.id || "").trim())
              .filter((id) => SAFE_QUEUE_ID_RE.test(id)),
          ),
        );
        const deletedIds = await queueNeon.getDeletedImportQueueIdsFromNeon(candidateIds);
        const toSave: NeonImportQueueRow[] = [];
        for (const raw of slice) {
          const id = String((raw as any)?.id || "").trim();
          if (!SAFE_QUEUE_ID_RE.test(id)) continue;
          const existing = await queueNeon.getImportQueueItemFromNeon(id);
          if (!existing && deletedIds.has(id)) continue;
          const sanitized = sanitizeIncomingImportQueueItem(raw, authUser, existing, false);
          if (!sanitized) continue;
          if (existing && !canUserUpdateQueueItem(existing, sanitized, authUser)) continue;
          toSave.push(sanitized);
        }
        const saved = await queueNeon.batchUpsertImportQueueItemsInNeon(toSave);
        return res.json({ success: true, items: saved });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to save import queue batch",
        });
      }
    },
  );

  app.patch(
    "/api/import-queue/:id",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!queueNeon.isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const id = String(req.params.id || "").trim();
        if (!SAFE_QUEUE_ID_RE.test(id)) {
          return res.status(400).json({ success: false, error: "Invalid queue item ID." });
        }
        const existing = await queueNeon.getImportQueueItemFromNeon(id);
        if (!existing) {
          return res.status(404).json({ success: false, error: "Queue item not found." });
        }
        const patch = req.body?.item ?? req.body ?? {};
        const mergedRaw = {
          ...existing,
          ...patch,
          id,
          createdAt: existing.createdAt,
          createdByUid: existing.createdByUid,
        };
        const sanitized = sanitizeIncomingImportQueueItem(mergedRaw, authUser, existing, false);
        if (!sanitized) {
          return res.status(400).json({ success: false, error: "Invalid update payload." });
        }
        if (!canUserUpdateQueueItem(existing, sanitized, authUser)) {
          return res.status(403).json({
            success: false,
            error: "You do not have permission to update this queued book.",
          });
        }
        const saved = await queueNeon.upsertImportQueueItemInNeon(sanitized);
        return res.json({ success: true, item: saved });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to update import queue item",
        });
      }
    },
  );

  app.delete(
    "/api/import-queue/:id",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!queueNeon.isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const id = String(req.params.id || "").trim();
        if (!SAFE_QUEUE_ID_RE.test(id)) {
          return res.status(400).json({ success: false, error: "Invalid queue item ID." });
        }
        const existing = await queueNeon.getImportQueueItemFromNeon(id);
        if (!existing) {
          if (authUser.isAdmin) {
            await queueNeon.deleteImportQueueItemFromNeon(id);
          }
          return res.json({ success: true, deleted: false, id });
        }
        if (!authUser.isAdmin && existing.createdByUid !== authUser.uid) {
          return res.status(403).json({
            success: false,
            error: "You do not have permission to delete this queued book.",
          });
        }
        const deleted = await queueNeon.deleteImportQueueItemFromNeon(id);
        return res.json({ success: true, deleted, id });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to delete import queue item",
        });
      }
    },
  );

  app.post(
    "/api/import-queue/batch-delete",
    requireVerifiedAuthMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!queueNeon.isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        const authUser = req.authUser!;
        const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const ids: string[] = Array.from(
          new Set(
            rawIds
              .map((v) => String(v || "").trim())
              .filter((id) => SAFE_QUEUE_ID_RE.test(id)),
          ),
        ).slice(0, 500);
        if (ids.length === 0) {
          return res.json({ success: true, removedIds: [] });
        }
        let allowedIds = ids;
        if (!authUser.isAdmin) {
          const permitted: string[] = [];
          for (const id of ids) {
            const existing = await queueNeon.getImportQueueItemFromNeon(id);
            if (!existing) continue;
            if (existing.createdByUid !== authUser.uid) {
              return res.status(403).json({
                success: false,
                error: "You do not have permission to remove one or more selected queued books.",
              });
            }
            permitted.push(id);
          }
          allowedIds = permitted;
        }
        const removedIds = await queueNeon.batchDeleteImportQueueItemsFromNeon(allowedIds);
        return res.json({ success: true, removedIds });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to batch-delete import queue items",
        });
      }
    },
  );

  // Admin: One-time migration endpoint to import legacy Firestore `importQueue` items into Neon
  app.post(
    "/api/import-queue/migrate",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      try {
        if (!queueNeon.isImportNeonReady()) {
          return res.status(503).json({ success: false, error: "Neon database is not configured." });
        }
        // Once Neon holds any import queue rows, the one-time Firestore -> Neon migration
        // has already completed — never allow older clients or cached apps to resurrect
        // deleted Firestore queue documents back into Neon.
        if (await queueNeon.hasAnyImportQueueItemsInNeon()) {
          return res.json({ success: true, migratedCount: 0, alreadyMigrated: true });
        }
        const authUser = req.authUser!;
        const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
        const slice = rawItems.slice(0, 2000);
        const candidateIds = Array.from(
          new Set(
            slice
              .map((raw) => String((raw as any)?.id || "").trim())
              .filter((id) => SAFE_QUEUE_ID_RE.test(id)),
          ),
        );
        const deletedIds = await queueNeon.getDeletedImportQueueIdsFromNeon(candidateIds);
        const valid: NeonImportQueueRow[] = [];
        for (const raw of slice) {
          const id = String((raw as any)?.id || "").trim();
          if (deletedIds.has(id)) continue;
          const sanitized = sanitizeIncomingImportQueueItem(raw, authUser, null, true);
          if (sanitized) valid.push(sanitized);
        }
        const saved = await queueNeon.batchUpsertImportQueueItemsInNeon(valid);
        return res.json({ success: true, migratedCount: saved.length });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to migrate import queue items to Neon",
        });
      }
    },
  );

  // Bundled startup catalog payload: imported catalog manifest + archived book IDs in 1 round trip
  app.get("/api/catalog/bootstrap", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const isAdmin = canAccessAdaptations(req);
      const [manifest, archivedState] = await Promise.all([
        loadCatalogManifestFromS3(manifestDeps, force),
        loadArchivedBooksStateFromS3(deps, force),
      ]);
      const records = prepareImportedRecordsForCaller(manifest.payload.records, isAdmin);
      const etagSource = `${isAdmin ? "adm" : "pub"}|${manifest.etag}|${records.length}|${archivedState.updatedAt}|${archivedState.archivedIds.join(",")}`;
      const etag = `"${crypto.createHash("sha1").update(etagSource).digest("hex").slice(0, 20)}"`;
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Cache-Control",
        force ? "no-store" : "private, max-age=0, must-revalidate",
      );
      res.setHeader("Vary", "Authorization");
      res.setHeader("ETag", etag);
      if (!force && req.headers["if-none-match"] === etag) {
        return res.status(304).end();
      }
      return res.status(200).json({
        success: true,
        manifestVersion: manifest.payload.version,
        manifestUpdatedAt: manifest.payload.updatedAt,
        records,
        archivedUpdatedAt: archivedState.updatedAt,
        archivedIds: archivedState.archivedIds,
        archivedAt: archivedState.archivedAt,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load catalog bootstrap bundle",
      });
    }
  });

  // Public fast server-cached list of archived library books (hides books from catalog/search without deleting data)
  app.get("/api/catalog/archived", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const state = await loadArchivedBooksStateFromS3(deps, force);
      const etag = `"${crypto
        .createHash("sha1")
        .update(`${state.updatedAt}|${state.archivedIds.join(",")}`)
        .digest("hex")
        .slice(0, 20)}"`;
      res.removeHeader("Pragma");
      res.removeHeader("Expires");
      res.removeHeader("Surrogate-Control");
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      res.setHeader("ETag", etag);
      if (!force && req.headers["if-none-match"] === etag) {
        return res.status(304).end();
      }
      return res.json({
        success: true,
        updatedAt: state.updatedAt,
        archivedIds: state.archivedIds,
        archivedAt: state.archivedAt,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load archived books list",
      });
    }
  });

  // Admin: Archive a book atomically under serialized write lock
  app.post("/api/catalog/archived", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const rawId = String(req.body?.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(rawId)) {
        return res.status(400).json({ success: false, error: "Invalid novelId." });
      }
      const saved = await archiveBookInS3(deps, rawId);
      return res.json({
        success: true,
        novelId: rawId,
        archivedIds: saved.archivedIds,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to archive book",
      });
    }
  });

  // Admin: Restore (unarchive) a book atomically under serialized write lock
  app.delete(
    "/api/catalog/archived/:novelId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ success: false, error: "Invalid book ID" });
      }
      try {
        const saved = await unarchiveBookInS3(deps, novelId);
        return res.json({
          success: true,
          novelId,
          archivedIds: saved.archivedIds,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to restore archived book",
        });
      }
    },
  );

  // Public read of the Reimport Queue (seeded audit list + custom admin additions - dismissed/completed)
  app.get("/api/import-queue/reimport", async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === "1";
      const state = await loadReimportQueueStateFromS3(deps, force);
      const dismissedSet = new Set(state.dismissedIds);
      const completedMap = state.completedIds || {};

      const mergedById = new Map<
        string,
        {
          novelId: string;
          severity: ReimportSeverity;
          category: string;
          reason: string;
          recommendedBookMode?: ImportBookMode;
          title?: string;
          author?: string;
          year?: string;
          sourceUrl?: string;
          queueItemId?: string;
          errorCategory?: HeadlessErrorCategory;
          isCustom: boolean;
          reimportedAt: string | null;
        }
      >();

      for (const seed of REIMPORT_CANDIDATE_SEEDS) {
        if (dismissedSet.has(seed.novelId)) continue;
        mergedById.set(seed.novelId, {
          novelId: seed.novelId,
          severity: seed.severity,
          category: seed.category,
          reason: seed.reason,
          recommendedBookMode: seed.recommendedBookMode,
          isCustom: false,
          reimportedAt: completedMap[seed.novelId] || null,
        });
      }

      for (const custom of state.customItems) {
        if (dismissedSet.has(custom.novelId)) continue;
        mergedById.set(custom.novelId, {
          novelId: custom.novelId,
          severity: custom.severity,
          category: custom.category,
          reason: custom.reason,
          recommendedBookMode: custom.recommendedBookMode,
          ...(custom.title ? { title: custom.title } : {}),
          ...(custom.author ? { author: custom.author } : {}),
          ...(custom.year ? { year: custom.year } : {}),
          ...(custom.sourceUrl ? { sourceUrl: custom.sourceUrl } : {}),
          ...(custom.queueItemId ? { queueItemId: custom.queueItemId } : {}),
          ...(custom.errorCategory ? { errorCategory: custom.errorCategory } : {}),
          isCustom: true,
          reimportedAt: completedMap[custom.novelId] || null,
        });
      }

      const items = Array.from(mergedById.values());
      return res.json({
        success: true,
        updatedAt: state.updatedAt,
        items,
        completedIds: completedMap,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to load reimport queue",
      });
    }
  });

  // Admin: Add (or restore) an existing library book to the Reimport Queue atomically under write lock
  app.post("/api/import-queue/reimport", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const rawId = String(req.body?.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(rawId)) {
        return res.status(400).json({ success: false, error: "Invalid novelId." });
      }
      await upsertSingleReimportQueueEntry(deps, {
        novelId: rawId,
        severity: req.body?.severity,
        reason: req.body?.reason,
        recommendedBookMode: req.body?.recommendedBookMode,
      });
      return res.json({ success: true, novelId: rawId });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to add book to reimport queue",
      });
    }
  });

  // Admin: Bulk add/update books in the Reimport Queue atomically
  app.post("/api/import-queue/reimport/bulk", requireAdminMiddleware, async (req: Request, res: Response) => {
    try {
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      if (rawItems.length === 0) {
        return res.status(400).json({ success: false, error: "items array is required." });
      }
      const result = await bulkUpsertReimportQueueInS3(deps, rawItems, {
        preserveHigherSeverity: req.body?.preserveHigherSeverity !== false,
      });
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed to bulk update reimport queue",
      });
    }
  });

  // Admin: Dismiss / remove a book from the Reimport Queue atomically under write lock
  app.delete(
    "/api/import-queue/reimport/:novelId",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const novelId = String(req.params.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        return res.status(400).json({ success: false, error: "Invalid book ID" });
      }
      try {
        await dismissReimportQueueEntry(deps, novelId);
        return res.json({ success: true, novelId });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to remove book from reimport queue",
        });
      }
    },
  );

  // Admin: Batch dismiss / remove multiple books from the Reimport Queue atomically
  app.post(
    "/api/import-queue/reimport/batch-remove",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const rawIds: unknown[] = Array.isArray(req.body?.novelIds) ? req.body.novelIds : [];
      const novelIds: string[] = Array.from(
        new Set<string>(
          rawIds
            .map((id) => String(id || "").trim())
            .filter((id) => SAFE_NOVEL_ID_RE.test(id)),
        ),
      );
      if (novelIds.length === 0) {
        return res.status(400).json({ success: false, error: "novelIds array is required." });
      }
      try {
        await batchRemoveReimportQueueEntries(deps, novelIds);
        return res.json({ success: true, removedCount: novelIds.length, novelIds });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to batch remove books from reimport queue",
        });
      }
    },
  );

  // Public: Fast book title/author lookup for the Import Queue "Add Book" search picker
  app.get("/api/import-queue/book-search", async (req: Request, res: Response) => {
    try {
      const q = String(req.query.q || "").trim().slice(0, 140);
      if (q.length < 2) {
        return res.json({ success: true, results: [] });
      }

      const olRes = await fetch(
        `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=key,title,author_name,first_publish_year,subject,id_project_gutenberg,edition_count&limit=30`,
        {
          signal: AbortSignal.timeout(7000),
          headers: {
            "User-Agent": "VisualLibraryImportQueue/1.0",
            Accept: "application/json",
          },
        },
      );
      if (!olRes.ok) {
        return res.json({ success: true, results: [] });
      }

      const data = (await olRes.json()) as {
        docs?: Array<{
          key?: string;
          title?: string;
          author_name?: string[];
          first_publish_year?: number;
          subject?: string[];
          id_project_gutenberg?: string[];
          edition_count?: number;
        }>;
      };

      const inferGenre = (subjects: string[] | undefined): string => {
        if (!Array.isArray(subjects) || subjects.length === 0) return "";
        const joined = subjects.slice(0, 20).join(" | ").toLowerCase();
        if (/\bscience fiction\b|\bsci-fi\b|\bspace opera\b/.test(joined)) return "Science Fiction";
        if (/\bdystopi/.test(joined)) return "Dystopian";
        if (/\bfantasy\b|\bmagic\b|\bmythical\b/.test(joined)) return "Fantasy";
        if (/\bgothic\b|\bhorror\b|\bvampire\b|\bghost/.test(joined)) return "Gothic Fiction";
        if (/\bdetective\b|\bmystery\b|\bcrime\b|\bmurder\b/.test(joined)) return "Mystery";
        if (/\bphilosophy\b|\bethics\b|\bmetaphysics\b|\bstoic/.test(joined)) return "Philosophy";
        if (/\bpolitical\b|\bgovernment\b|\beconomics\b/.test(joined)) return "Political Science";
        if (/\bhistory\b|\bbiography\b|\bessays\b|\bmemoir\b|\bnonfiction\b|\bscience\b/.test(joined)) {
          return /\bhistorical fiction\b/.test(joined) ? "Historical Fiction" : "Nonfiction";
        }
        if (/\bhistorical fiction\b/.test(joined)) return "Historical Fiction";
        if (/\bsatire\b|\bhumorous\b/.test(joined)) return "Satire";
        if (/\btragedy\b/.test(joined)) return "Tragedy";
        if (/\bdrama\b|\bplays\b/.test(joined)) return "Drama";
        if (/\bromance\b|\blove stories\b/.test(joined)) return "Romance";
        if (/\badventure\b|\bsea stories\b|\bvoyages\b/.test(joined)) return "Adventure";
        if (/\bpoetry\b|\bpoems\b/.test(joined)) return "Poetry";
        if (/\bmythology\b/.test(joined)) return "Mythology";
        if (/\bfolklore\b|\bfairy tales\b/.test(joined)) return "Folklore";
        if (/\bcoming of age\b|\bbildungsroman\b/.test(joined)) return "Coming-of-Age";
        if (/\bpsychological\b/.test(joined)) return "Psychological Fiction";
        if (/\bfiction\b|\bnovels?\b/.test(joined)) return "Literary Fiction";
        return "";
      };

      const rawCandidates: Array<{
        id: string;
        title: string;
        author: string;
        year?: string;
        genre?: string;
        sourceUrl?: string;
        editionCount: number;
      }> = [];

      for (const doc of data.docs || []) {
        const title = String(doc.title || "").replace(/\s+/g, " ").trim();
        const author = String(doc.author_name?.[0] || "").replace(/\s+/g, " ").trim();
        if (!title || !author || title.length > 220) continue;

        const rawYear = doc.first_publish_year;
        const year =
          typeof rawYear === "number" && Number.isFinite(rawYear) && rawYear !== 0
            ? rawYear < 0
              ? `${Math.abs(rawYear)} BCE`
              : String(rawYear)
            : undefined;

        const pgId = Array.isArray(doc.id_project_gutenberg)
          ? doc.id_project_gutenberg.find((id) => /^\d+$/.test(String(id)))
          : undefined;
        const sourceUrl = pgId
          ? `https://www.gutenberg.org/cache/epub/${pgId}/pg${pgId}.txt`
          : undefined;

        const genre = inferGenre(doc.subject) || undefined;
        const canonicalKey = canonicalizeBookTitle(title, author).key;
        rawCandidates.push({
          id: doc.key || `ol-${rawCandidates.length}-${canonicalKey.slice(0, 24)}`,
          title,
          author,
          year,
          genre,
          sourceUrl,
          editionCount:
            typeof doc.edition_count === "number" && Number.isFinite(doc.edition_count)
              ? doc.edition_count
              : 0,
        });
      }

      const results = deduplicateBookCandidates(rawCandidates, {
        query: q,
        maxResults: 12,
      }).map(({ editionCount: _editionCount, ...rest }) => rest);

      return res.json({ success: true, results });
    } catch {
      return res.json({ success: true, results: [] });
    }
  });
}
