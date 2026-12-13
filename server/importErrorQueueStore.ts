import type { Express, Request, Response } from "express";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  isImportNeonReady,
  loadImportErrorQueueFromNeon,
  saveImportErrorQueueInNeon,
} from "../src/db/importStore.ts";
import { requireAdminMiddleware } from "./authAndQuota.ts";
import type {
  ImportErrorKind,
  ImportErrorQueueEntry,
  ImportErrorQueueState,
  ImportErrorQueueStatus,
} from "./importHarness.ts";
import {
  createAsyncWriteLock,
  readS3JsonObject,
  writeS3JsonObject,
} from "./s3JsonStore.ts";

export const IMPORT_ERROR_QUEUE_S3_KEY = "metadata/import_error_queue.json";
export const IMPORT_ERROR_QUEUE_TTL_MS = 15_000;
export const IMPORT_ERROR_QUEUE_MAX_ENTRIES = 600;

export const SAFE_ERROR_ID_RE = /^err_[a-z0-9_]{6,64}$/;
const SAFE_JOB_ID_RE = /^imp_[a-z0-9_]{6,48}$/;
const SAFE_NOVEL_ID_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;

export interface ImportErrorQueueNeonStore {
  isImportNeonReady: () => boolean;
  loadImportErrorQueueFromNeon: <T = any>(
    maxEntries?: number,
  ) => Promise<{ exists: boolean; updatedAt: string; entries: T[] }>;
  saveImportErrorQueueInNeon: <
    T extends {
      id: string;
      jobId?: string;
      novelId?: string;
      status: string;
      kind: string;
      code: string;
      message: string;
      createdAt?: number;
      updatedAt?: number;
    },
  >(
    entries: T[],
  ) => Promise<void>;
}

const DEFAULT_NEON_STORE: ImportErrorQueueNeonStore = {
  isImportNeonReady,
  loadImportErrorQueueFromNeon,
  saveImportErrorQueueInNeon,
};

export interface ImportErrorQueueDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  neonStore?: ImportErrorQueueNeonStore;
}

export type ImportErrorQueueClearScope = "resolved" | "dismissed" | "all" | "job";

let importErrorQueueCache: { state: ImportErrorQueueState; expiresAt: number } | null = null;
let neonErrorQueueMigratedFromS3 = false;
const importErrorQueueLock = createAsyncWriteLock();

export function withImportErrorQueueWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  return importErrorQueueLock.withLock(fn);
}

export function resetImportErrorQueueStateForTests(): void {
  importErrorQueueCache = null;
  neonErrorQueueMigratedFromS3 = false;
  importErrorQueueLock.resetForTests();
}

function defaultImportErrorQueueState(): ImportErrorQueueState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: [],
  };
}

function hasBackingStore(deps: ImportErrorQueueDeps): boolean {
  const neon = deps.neonStore || DEFAULT_NEON_STORE;
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  return neon.isImportNeonReady() || Boolean(client && bucket);
}

export async function loadImportErrorQueueFromS3(
  deps: ImportErrorQueueDeps,
  forceRefresh = false,
): Promise<ImportErrorQueueState> {
  if (!forceRefresh && importErrorQueueCache && importErrorQueueCache.expiresAt > Date.now()) {
    return importErrorQueueCache.state;
  }

  const neon = deps.neonStore || DEFAULT_NEON_STORE;
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  let state = defaultImportErrorQueueState();

  if (neon.isImportNeonReady()) {
    try {
      const neonState = await neon.loadImportErrorQueueFromNeon<ImportErrorQueueEntry>(
        IMPORT_ERROR_QUEUE_MAX_ENTRIES,
      );
      if (neonState.exists || neonErrorQueueMigratedFromS3 || !client || !bucket) {
        neonErrorQueueMigratedFromS3 = true;
        state = {
          version: 1,
          updatedAt: neonState.updatedAt,
          entries: neonState.entries,
        };
        importErrorQueueCache = { state, expiresAt: Date.now() + IMPORT_ERROR_QUEUE_TTL_MS };
        return state;
      }
    } catch (err: any) {
      console.warn("[ImportErrorQueue] Neon read warning:", err?.message || err);
    }
  }

  if (client && bucket) {
    const parsed = await readS3JsonObject<Partial<ImportErrorQueueState>>(
      client,
      bucket,
      IMPORT_ERROR_QUEUE_S3_KEY,
    );
    if (parsed && Array.isArray(parsed.entries)) {
      state = {
        version: 1,
        updatedAt:
          typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        entries: parsed.entries.filter(
          (e): e is ImportErrorQueueEntry =>
            Boolean(
              e &&
                typeof e.id === "string" &&
                typeof e.code === "string" &&
                typeof e.message === "string",
            ),
        ),
      };
      if (neon.isImportNeonReady() && state.entries.length > 0) {
        await neon
          .saveImportErrorQueueInNeon(
            state.entries.map((e) => ({
              ...e,
              createdAt: Date.parse(e.createdAt || "") || Date.now(),
              updatedAt: Date.parse(e.updatedAt || e.createdAt || "") || Date.now(),
            })),
          )
          .catch(() => {});
      }
    }
    if (neon.isImportNeonReady()) {
      neonErrorQueueMigratedFromS3 = true;
    }
  }

  importErrorQueueCache = { state, expiresAt: Date.now() + IMPORT_ERROR_QUEUE_TTL_MS };
  return state;
}

async function saveImportErrorQueueToS3(
  deps: ImportErrorQueueDeps,
  entries: ImportErrorQueueEntry[],
): Promise<ImportErrorQueueState> {
  // Prioritize retaining open entries first, then newest resolved/dismissed up to cap
  const openEntries = entries.filter((e) => e.status === "open");
  const closedEntries = entries.filter((e) => e.status !== "open");
  const trimmed = [...openEntries, ...closedEntries].slice(0, IMPORT_ERROR_QUEUE_MAX_ENTRIES);
  const next: ImportErrorQueueState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: trimmed,
  };

  const neon = deps.neonStore || DEFAULT_NEON_STORE;
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();

  if (neon.isImportNeonReady()) {
    await neon.saveImportErrorQueueInNeon(
      trimmed.map((e) => ({
        ...e,
        createdAt: Date.parse(e.createdAt || "") || Date.now(),
        updatedAt: Date.parse(e.updatedAt || e.createdAt || "") || Date.now(),
      })),
    );
    neonErrorQueueMigratedFromS3 = true;
  } else if (client && bucket) {
    await writeS3JsonObject(client, bucket, IMPORT_ERROR_QUEUE_S3_KEY, next);
  }

  importErrorQueueCache = { state: next, expiresAt: Date.now() + IMPORT_ERROR_QUEUE_TTL_MS };
  return next;
}

export async function enqueueImportErrorsToS3(
  deps: ImportErrorQueueDeps,
  newEntries: ImportErrorQueueEntry[],
  options?: { resolvePriorMatchingKindForJob?: { jobId: string; kind: ImportErrorKind } },
): Promise<void> {
  if (!hasBackingStore(deps)) return;
  if (newEntries.length === 0 && !options?.resolvePriorMatchingKindForJob) return;

  await withImportErrorQueueWriteLock(async () => {
    try {
      const state = await loadImportErrorQueueFromS3(deps, true);
      const nowIso = new Date().toISOString();
      let entries = state.entries.map((entry) => {
        if (
          options?.resolvePriorMatchingKindForJob &&
          entry.jobId === options.resolvePriorMatchingKindForJob.jobId &&
          entry.kind === options.resolvePriorMatchingKindForJob.kind &&
          entry.status === "open"
        ) {
          return {
            ...entry,
            status: "resolved" as const,
            updatedAt: nowIso,
            resolvedAt: nowIso,
          };
        }
        return entry;
      });
      if (newEntries.length > 0) {
        entries = [...newEntries, ...entries];
      }
      await saveImportErrorQueueToS3(deps, entries);
    } catch (qErr: any) {
      console.warn("[ImportErrorQueue] Failed to update error queue:", qErr?.message || qErr);
    }
  });
}

export async function resolveJobErrorsInS3(
  deps: ImportErrorQueueDeps,
  jobId: string,
  kinds?: ImportErrorKind[],
): Promise<void> {
  if (!hasBackingStore(deps)) return;

  await withImportErrorQueueWriteLock(async () => {
    try {
      const state = await loadImportErrorQueueFromS3(deps, true);
      const nowIso = new Date().toISOString();
      let changed = false;
      const entries = state.entries.map((entry) => {
        if (
          entry.jobId === jobId &&
          entry.status === "open" &&
          (!kinds || kinds.includes(entry.kind))
        ) {
          changed = true;
          return {
            ...entry,
            status: "resolved" as const,
            updatedAt: nowIso,
            resolvedAt: nowIso,
          };
        }
        return entry;
      });
      if (changed) {
        await saveImportErrorQueueToS3(deps, entries);
      }
    } catch (qErr: any) {
      console.warn("[ImportErrorQueue] Failed to resolve job errors:", qErr?.message || qErr);
    }
  });
}

export async function updateImportErrorStatusInS3(
  deps: ImportErrorQueueDeps,
  errorId: string,
  nextStatus: ImportErrorQueueStatus,
): Promise<{ found: ImportErrorQueueEntry | null }> {
  return withImportErrorQueueWriteLock(async () => {
    const state = await loadImportErrorQueueFromS3(deps, true);
    const nowIso = new Date().toISOString();
    let found: ImportErrorQueueEntry | null = null;
    const nextEntries = state.entries.map((entry) => {
      if (entry.id !== errorId) return entry;
      found = {
        ...entry,
        status: nextStatus,
        updatedAt: nowIso,
        resolvedAt: nextStatus === "open" ? null : nowIso,
      };
      return found;
    });
    if (!found) {
      return { found: null };
    }
    await saveImportErrorQueueToS3(deps, nextEntries);
    return { found };
  });
}

export async function clearImportErrorQueueInS3(
  deps: ImportErrorQueueDeps,
  scope: ImportErrorQueueClearScope,
  jobId?: string,
): Promise<{ removedCount: number; remainingCount: number }> {
  return withImportErrorQueueWriteLock(async () => {
    const state = await loadImportErrorQueueFromS3(deps, true);
    const beforeCount = state.entries.length;
    const remaining = state.entries.filter((entry) => {
      if (scope === "all") return false;
      if (scope === "resolved") return entry.status !== "resolved" && entry.status !== "dismissed";
      if (scope === "dismissed") return entry.status !== "dismissed";
      if (scope === "job") return entry.jobId !== jobId;
      return true;
    });
    await saveImportErrorQueueToS3(deps, remaining);
    return {
      removedCount: beforeCount - remaining.length,
      remainingCount: remaining.length,
    };
  });
}

export function registerImportErrorQueueRoutes(
  app: Express,
  deps: ImportErrorQueueDeps,
): void {
  // Admin: Fetch persisted S3 Import Error Queue for debugging & repair triage
  app.get(
    "/api/import/error-queue",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      if (!hasBackingStore(deps)) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const forceRefresh = req.query.refresh === "1";
        const statusFilter = String(req.query.status || "open").trim().toLowerCase();
        const kindFilter = String(req.query.kind || "all").trim().toLowerCase();
        const jobIdFilter = String(req.query.jobId || "").trim();
        const novelIdFilter = String(req.query.novelId || "").trim();
        const limitRaw = Number(req.query.limit || 200);
        const limit = Number.isFinite(limitRaw)
          ? Math.max(1, Math.min(500, Math.floor(limitRaw)))
          : 200;

        if (jobIdFilter && !SAFE_JOB_ID_RE.test(jobIdFilter)) {
          return res.status(400).json({ success: false, error: "Invalid jobId filter" });
        }
        if (novelIdFilter && !SAFE_NOVEL_ID_RE.test(novelIdFilter)) {
          return res.status(400).json({ success: false, error: "Invalid novelId filter" });
        }

        const state = await loadImportErrorQueueFromS3(deps, forceRefresh);
        const allEntries = state.entries || [];
        const counts = {
          total: allEntries.length,
          open: allEntries.filter((e) => e.status === "open").length,
          openErrors: allEntries.filter((e) => e.status === "open" && e.severity === "error").length,
          validationOpen: allEntries.filter((e) => e.status === "open" && e.kind === "validation").length,
          stageOpen: allEntries.filter((e) => e.status === "open" && e.kind !== "validation").length,
          resolved: allEntries.filter((e) => e.status === "resolved").length,
          dismissed: allEntries.filter((e) => e.status === "dismissed").length,
        };

        const filtered = allEntries
          .filter((entry) => {
            if (statusFilter !== "all" && entry.status !== statusFilter) return false;
            if (kindFilter !== "all" && entry.kind !== kindFilter) return false;
            if (jobIdFilter && entry.jobId !== jobIdFilter) return false;
            if (novelIdFilter && entry.novelId !== novelIdFilter) return false;
            return true;
          })
          .slice(0, limit);

        return res.json({
          success: true,
          s3Key: IMPORT_ERROR_QUEUE_S3_KEY,
          updatedAt: state.updatedAt,
          counts,
          entries: filtered,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to load import error queue",
        });
      }
    },
  );

  // Admin: Update status of an Import Error Queue entry ("open" | "resolved" | "dismissed")
  app.post(
    "/api/import/error-queue/:errorId/status",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const errorId = String(req.params.errorId || "").trim();
      if (!SAFE_ERROR_ID_RE.test(errorId)) {
        return res.status(400).json({ success: false, error: "Invalid error entry ID" });
      }
      const nextStatus = String(req.body?.status || "").trim().toLowerCase();
      if (nextStatus !== "open" && nextStatus !== "resolved" && nextStatus !== "dismissed") {
        return res.status(400).json({
          success: false,
          error: 'Status must be "open", "resolved", or "dismissed".',
        });
      }
      if (!hasBackingStore(deps)) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const result = await updateImportErrorStatusInS3(
          deps,
          errorId,
          nextStatus as ImportErrorQueueStatus,
        );
        if (!result.found) {
          return res.status(404).json({ success: false, error: "Error queue entry not found" });
        }
        return res.json({ success: true, entry: result.found });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to update error queue entry",
        });
      }
    },
  );

  // Admin: Clear resolved/dismissed/job/all entries from the S3 Import Error Queue
  app.post(
    "/api/import/error-queue/clear",
    requireAdminMiddleware,
    async (req: Request, res: Response) => {
      const scope = String(req.body?.scope || "resolved").trim().toLowerCase();
      const jobId = typeof req.body?.jobId === "string" ? req.body.jobId.trim() : "";
      if (scope !== "resolved" && scope !== "dismissed" && scope !== "all" && scope !== "job") {
        return res.status(400).json({
          success: false,
          error: 'Scope must be "resolved", "dismissed", "job", or "all".',
        });
      }
      if (scope === "job" && !SAFE_JOB_ID_RE.test(jobId)) {
        return res.status(400).json({ success: false, error: "Valid jobId required for job scope" });
      }
      if (!hasBackingStore(deps)) {
        return res.status(503).json({ success: false, error: "S3 not configured" });
      }
      try {
        const result = await clearImportErrorQueueInS3(
          deps,
          scope as ImportErrorQueueClearScope,
          jobId,
        );
        return res.json({
          success: true,
          removedCount: result.removedCount,
          remainingCount: result.remainingCount,
        });
      } catch (err: any) {
        return res.status(500).json({
          success: false,
          error: err?.message || "Failed to clear import error queue",
        });
      }
    },
  );
}
