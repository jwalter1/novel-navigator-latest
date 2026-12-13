import type { S3Client } from "@aws-sdk/client-s3";
import {
  REIMPORT_CANDIDATE_SEEDS,
  type ReimportCandidateSeed,
  type ReimportSeverity,
} from "../src/data/reimportQueueSeed.ts";
import {
  canonicalizeBookTitle,
  extractAuthorSurname,
} from "../src/lib/bookSearchDedupe.ts";
import type { ImportBookMode } from "../src/lib/importCostEstimator.ts";
import {
  isImportNeonReady,
  loadArchivedBooksStateFromNeon,
  loadReimportQueueStateFromNeon,
  saveArchivedBooksStateInNeon,
  saveReimportQueueStateInNeon,
  withPostgresDistributedLock,
  type NeonArchivedBooksState,
  type NeonReimportQueueState,
} from "../src/db/importStore.ts";
import { normalizeBookMode } from "./importSourceFetcher.ts";
import type { HeadlessErrorCategory } from "./headlessImportWorker.ts";
import {
  createAsyncWriteLock,
  readS3JsonObject,
  writeS3JsonObject,
} from "./s3JsonStore.ts";

export const REIMPORT_QUEUE_S3_KEY = "metadata/reimport_queue.json";
export const REIMPORT_QUEUE_TTL_MS = 60_000;
export const ARCHIVED_BOOKS_S3_KEY = "metadata/archived_books.json";
export const ARCHIVED_BOOKS_TTL_MS = 60_000;
export const SAFE_NOVEL_ID_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;

export interface ReimportAndArchiveNeonStore {
  isImportNeonReady: () => boolean;
  loadReimportQueueStateFromNeon: () => Promise<NeonReimportQueueState | null>;
  saveReimportQueueStateInNeon: (state: NeonReimportQueueState) => Promise<unknown>;
  loadArchivedBooksStateFromNeon: () => Promise<NeonArchivedBooksState | null>;
  saveArchivedBooksStateInNeon: (state: NeonArchivedBooksState) => Promise<unknown>;
}

const DEFAULT_NEON_STORE: ReimportAndArchiveNeonStore = {
  isImportNeonReady,
  loadReimportQueueStateFromNeon,
  saveReimportQueueStateInNeon,
  loadArchivedBooksStateFromNeon,
  saveArchivedBooksStateInNeon,
};

export interface ReimportAndArchiveDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  neonStore?: ReimportAndArchiveNeonStore;
}

export interface ReimportQueueCustomEntry {
  novelId: string;
  severity: ReimportSeverity;
  category: ReimportCandidateSeed["category"] | "Manual Reimport" | "Short Adaptation" | "Error";
  reason: string;
  recommendedBookMode?: ImportBookMode;
  title?: string;
  author?: string;
  year?: string;
  sourceUrl?: string;
  queueItemId?: string;
  errorCategory?: HeadlessErrorCategory;
  addedAt: string;
}

export interface ReimportQueueState {
  version: number;
  updatedAt: string;
  customItems: ReimportQueueCustomEntry[];
  dismissedIds: string[];
  completedIds: Record<string, string>;
}

export interface ArchivedBooksState {
  version: 1;
  updatedAt: string;
  archivedIds: string[];
  archivedAt: Record<string, string>;
}

export interface ReimportQueueBulkEntryInput {
  novelId: string;
  severity?: ReimportSeverity;
  category?: ReimportQueueCustomEntry["category"];
  reason: string;
  recommendedBookMode?: ImportBookMode;
  title?: string;
  author?: string;
  year?: string;
  sourceUrl?: string;
  queueItemId?: string;
  errorCategory?: HeadlessErrorCategory;
}

export interface ReimportQueueBulkUpsertResult {
  totalRequested: number;
  newlyAddedCount: number;
  updatedExistingCount: number;
  invalidCount: number;
  totalCustomItems: number;
  totalPendingItems: number;
  updatedAt: string;
}

const REIMPORT_SEVERITY_RANK: Record<ReimportSeverity, number> = {
  critical: 0,
  high: 1,
  standard: 2,
};

const GENERIC_MANUAL_REIMPORT_REASON =
  "Queued manually for clean reimport under the latest architecture.";

let reimportQueueCache: { state: ReimportQueueState; expiresAt: number } | null = null;
let archivedBooksCache: { state: ArchivedBooksState; expiresAt: number } | null = null;
let neonReimportQueueMigratedFromS3 = false;
let neonArchivedBooksMigratedFromS3 = false;
const reimportQueueLock = createAsyncWriteLock();
const archivedBooksLock = createAsyncWriteLock();

export function resetReimportAndArchiveStateForTests(): void {
  reimportQueueCache = null;
  archivedBooksCache = null;
  neonReimportQueueMigratedFromS3 = false;
  neonArchivedBooksMigratedFromS3 = false;
  reimportQueueLock.resetForTests();
  archivedBooksLock.resetForTests();
}

export function withReimportQueueWriteLock<T>(
  fn: () => Promise<T>,
  useDistributedLock = false,
): Promise<T> {
  return reimportQueueLock.withLock(() =>
    useDistributedLock ? withPostgresDistributedLock("reimport_queue_write", fn) : fn(),
  );
}

export function withArchivedBooksWriteLock<T>(
  fn: () => Promise<T>,
  useDistributedLock = false,
): Promise<T> {
  return archivedBooksLock.withLock(() =>
    useDistributedLock ? withPostgresDistributedLock("archived_books_write", fn) : fn(),
  );
}

function defaultReimportQueueState(): ReimportQueueState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    customItems: [],
    dismissedIds: [],
    completedIds: {},
  };
}

function defaultArchivedBooksState(): ArchivedBooksState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    archivedIds: [],
    archivedAt: {},
  };
}

export async function loadReimportQueueStateFromS3(
  deps: ReimportAndArchiveDeps,
  forceRefresh = false,
): Promise<ReimportQueueState> {
  if (!forceRefresh && reimportQueueCache && reimportQueueCache.expiresAt > Date.now()) {
    return reimportQueueCache.state;
  }
  const neon = deps.neonStore || DEFAULT_NEON_STORE;
  const client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (neon.isImportNeonReady()) {
    try {
      const fromNeon = await neon.loadReimportQueueStateFromNeon();
      if (fromNeon || neonReimportQueueMigratedFromS3 || !client || !bucket) {
        neonReimportQueueMigratedFromS3 = true;
        const normalized: ReimportQueueState = fromNeon
          ? {
              version: 1,
              updatedAt: fromNeon.updatedAt,
              customItems: fromNeon.customItems.filter(
                (item): item is ReimportQueueCustomEntry =>
                  Boolean(item && typeof item.novelId === "string" && SAFE_NOVEL_ID_RE.test(item.novelId)),
              ),
              dismissedIds: fromNeon.dismissedIds.filter(
                (id): id is string => typeof id === "string" && SAFE_NOVEL_ID_RE.test(id),
              ),
              completedIds: fromNeon.completedIds || {},
            }
          : defaultReimportQueueState();
        reimportQueueCache = { state: normalized, expiresAt: Date.now() + REIMPORT_QUEUE_TTL_MS };
        return normalized;
      }
    } catch (err: any) {
      console.warn("[ReimportQueue] Neon read warning:", err?.message || err);
    }
  }
  let state = defaultReimportQueueState();
  if (client && bucket) {
    const parsed = await readS3JsonObject<Partial<ReimportQueueState>>(
      client,
      bucket,
      REIMPORT_QUEUE_S3_KEY,
    );
    if (parsed && typeof parsed === "object") {
      state = {
        version: 1,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        customItems: Array.isArray(parsed.customItems)
          ? parsed.customItems.filter(
              (item): item is ReimportQueueCustomEntry =>
                Boolean(item && typeof item.novelId === "string" && SAFE_NOVEL_ID_RE.test(item.novelId)),
            )
          : [],
        dismissedIds: Array.isArray(parsed.dismissedIds)
          ? parsed.dismissedIds.filter((id): id is string => typeof id === "string" && SAFE_NOVEL_ID_RE.test(id))
          : [],
        completedIds:
          parsed.completedIds && typeof parsed.completedIds === "object" && !Array.isArray(parsed.completedIds)
            ? Object.fromEntries(
                Object.entries(parsed.completedIds).filter(
                  ([k, v]) => SAFE_NOVEL_ID_RE.test(k) && typeof v === "string",
                ),
              )
            : {},
      };
      if (neon.isImportNeonReady()) {
        await neon.saveReimportQueueStateInNeon(state).catch(() => {});
      }
    }
    if (neon.isImportNeonReady()) {
      neonReimportQueueMigratedFromS3 = true;
    }
  }
  reimportQueueCache = { state, expiresAt: Date.now() + REIMPORT_QUEUE_TTL_MS };
  return state;
}

async function saveReimportQueueStateToS3(
  deps: ReimportAndArchiveDeps,
  state: ReimportQueueState,
): Promise<ReimportQueueState> {
  const neon = deps.neonStore || DEFAULT_NEON_STORE;
  const next: ReimportQueueState = {
    ...state,
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  if (neon.isImportNeonReady()) {
    await neon.saveReimportQueueStateInNeon(next);
    neonReimportQueueMigratedFromS3 = true;
  } else {
    const client = deps.getS3Client();
    const bucket = deps.getS3Bucket();
    if (client && bucket) {
      await writeS3JsonObject(client, bucket, REIMPORT_QUEUE_S3_KEY, next);
    }
  }
  reimportQueueCache = { state: next, expiresAt: Date.now() + REIMPORT_QUEUE_TTL_MS };
  return next;
}

export async function loadArchivedBooksStateFromS3(
  s3Deps: ReimportAndArchiveDeps,
  forceRefresh = false,
): Promise<ArchivedBooksState> {
  if (!forceRefresh && archivedBooksCache && archivedBooksCache.expiresAt > Date.now()) {
    return archivedBooksCache.state;
  }
  const neon = s3Deps.neonStore || DEFAULT_NEON_STORE;
  const client = s3Deps.getS3Client();
  const bucket = s3Deps.getS3Bucket();
  if (neon.isImportNeonReady()) {
    try {
      const fromNeon = await neon.loadArchivedBooksStateFromNeon();
      if (fromNeon || neonArchivedBooksMigratedFromS3 || !client || !bucket) {
        neonArchivedBooksMigratedFromS3 = true;
        const normalized = fromNeon ?? defaultArchivedBooksState();
        archivedBooksCache = { state: normalized, expiresAt: Date.now() + ARCHIVED_BOOKS_TTL_MS };
        return normalized;
      }
    } catch (err: any) {
      console.warn("[ArchivedBooks] Neon read warning:", err?.message || err);
    }
  }
  let state = defaultArchivedBooksState();
  if (client && bucket) {
    const parsed = await readS3JsonObject<Partial<ArchivedBooksState>>(
      client,
      bucket,
      ARCHIVED_BOOKS_S3_KEY,
    );
    if (parsed && typeof parsed === "object") {
      const archivedIds = Array.isArray(parsed.archivedIds)
        ? Array.from(
            new Set(
              parsed.archivedIds.filter(
                (id): id is string => typeof id === "string" && SAFE_NOVEL_ID_RE.test(id),
              ),
            ),
          )
        : [];
      const archivedAt =
        parsed.archivedAt && typeof parsed.archivedAt === "object" && !Array.isArray(parsed.archivedAt)
          ? Object.fromEntries(
              Object.entries(parsed.archivedAt).filter(
                ([k, v]) => SAFE_NOVEL_ID_RE.test(k) && typeof v === "string",
              ),
            )
          : {};
      state = {
        version: 1,
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
        archivedIds,
        archivedAt,
      };
      if (neon.isImportNeonReady() && state.archivedIds.length > 0) {
        await neon.saveArchivedBooksStateInNeon(state).catch(() => {});
      }
    }
    if (neon.isImportNeonReady()) {
      neonArchivedBooksMigratedFromS3 = true;
    }
  }
  archivedBooksCache = { state, expiresAt: Date.now() + ARCHIVED_BOOKS_TTL_MS };
  return state;
}

async function saveArchivedBooksStateToS3(
  s3Deps: ReimportAndArchiveDeps,
  state: ArchivedBooksState,
): Promise<ArchivedBooksState> {
  const neon = s3Deps.neonStore || DEFAULT_NEON_STORE;
  const next: ArchivedBooksState = {
    version: 1,
    updatedAt: new Date().toISOString(),
    archivedIds: Array.from(
      new Set(state.archivedIds.filter((id) => SAFE_NOVEL_ID_RE.test(id))),
    ),
    archivedAt: state.archivedAt,
  };
  if (neon.isImportNeonReady()) {
    await neon.saveArchivedBooksStateInNeon(next);
    neonArchivedBooksMigratedFromS3 = true;
  } else {
    const client = s3Deps.getS3Client();
    const bucket = s3Deps.getS3Bucket();
    if (client && bucket) {
      await writeS3JsonObject(client, bucket, ARCHIVED_BOOKS_S3_KEY, next);
    }
  }
  archivedBooksCache = { state: next, expiresAt: Date.now() + ARCHIVED_BOOKS_TTL_MS };
  return next;
}

export async function getArchivedBookIdsSet(
  s3Deps: ReimportAndArchiveDeps,
): Promise<Set<string>> {
  try {
    const state = await loadArchivedBooksStateFromS3(s3Deps, false);
    return new Set(state.archivedIds);
  } catch {
    return new Set();
  }
}

export async function archiveBookInS3(
  deps: ReimportAndArchiveDeps,
  novelId: string,
): Promise<ArchivedBooksState> {
  if (!SAFE_NOVEL_ID_RE.test(novelId)) {
    throw new Error("Invalid novelId.");
  }
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withArchivedBooksWriteLock(async () => {
    const state = await loadArchivedBooksStateFromS3(deps, true);
    const archivedIds = Array.from(new Set([...state.archivedIds, novelId]));
    const archivedAt = {
      ...state.archivedAt,
      [novelId]: state.archivedAt[novelId] || new Date().toISOString(),
    };
    return saveArchivedBooksStateToS3(deps, {
      ...state,
      archivedIds,
      archivedAt,
    });
  }, useDistLock);
}

export async function unarchiveBookInS3(
  deps: ReimportAndArchiveDeps,
  novelId: string,
): Promise<ArchivedBooksState> {
  if (!SAFE_NOVEL_ID_RE.test(novelId)) {
    throw new Error("Invalid book ID");
  }
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withArchivedBooksWriteLock(async () => {
    const state = await loadArchivedBooksStateFromS3(deps, true);
    const archivedIds = state.archivedIds.filter((id) => id !== novelId);
    const archivedAt = { ...state.archivedAt };
    delete archivedAt[novelId];
    return saveArchivedBooksStateToS3(deps, {
      ...state,
      archivedIds,
      archivedAt,
    });
  }, useDistLock);
}

export async function markReimportCompletedInS3(
  deps: ReimportAndArchiveDeps,
  novelId: string,
  matchHints?: { queueItemId?: string | null; title?: string | null },
): Promise<void> {
  if (!SAFE_NOVEL_ID_RE.test(novelId)) return;
  const targetQueueId = matchHints?.queueItemId?.trim() || "";
  const targetNormTitle = (matchHints?.title || "").trim().toLowerCase();
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withReimportQueueWriteLock(async () => {
    try {
      const state = await loadReimportQueueStateFromS3(deps, true);
      const next: ReimportQueueState = {
        ...state,
        customItems: state.customItems.filter((item) => {
          if (item.novelId === novelId) return false;
          if (targetQueueId && item.queueItemId && item.queueItemId === targetQueueId) return false;
          if (
            targetNormTitle &&
            item.category === "Error" &&
            item.title &&
            item.title.trim().toLowerCase() === targetNormTitle
          ) {
            return false;
          }
          return true;
        }),
        dismissedIds: state.dismissedIds.filter((id) => id !== novelId),
        completedIds: {
          ...state.completedIds,
          [novelId]: new Date().toISOString(),
        },
      };
      await saveReimportQueueStateToS3(deps, next);
    } catch (err: any) {
      console.warn(`[ReimportQueue] Failed to mark "${novelId}" as completed:`, err?.message || err);
    }
  }, useDistLock);
}

export async function upsertSingleReimportQueueEntry(
  deps: ReimportAndArchiveDeps,
  input: {
    novelId: string;
    severity?: string;
    reason?: string;
    recommendedBookMode?: ImportBookMode | string;
  },
): Promise<ReimportQueueState> {
  const rawId = String(input.novelId || "").trim();
  if (!SAFE_NOVEL_ID_RE.test(rawId)) {
    throw new Error("Invalid novelId.");
  }
  const rawSeverity = String(input.severity || "standard").trim();
  const severity: ReimportSeverity =
    rawSeverity === "critical" || rawSeverity === "high" ? rawSeverity : "standard";
  const hasExplicitReason = typeof input.reason === "string" && input.reason.trim().length > 0;
  const reason = hasExplicitReason
    ? String(input.reason).trim().slice(0, 400)
    : GENERIC_MANUAL_REIMPORT_REASON;
  const recommendedBookMode = input.recommendedBookMode
    ? normalizeBookMode(input.recommendedBookMode)
    : undefined;

  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withReimportQueueWriteLock(async () => {
    const state = await loadReimportQueueStateFromS3(deps, true);
    const nextDismissed = state.dismissedIds.filter((id) => id !== rawId);
    const nextCompleted = { ...state.completedIds };
    delete nextCompleted[rawId];

    const isSeeded = REIMPORT_CANDIDATE_SEEDS.some((s) => s.novelId === rawId);
    const filteredCustom = state.customItems.filter((item) => item.novelId !== rawId);
    const nextCustom = isSeeded && !hasExplicitReason
      ? filteredCustom
      : [
          ...filteredCustom,
          {
            novelId: rawId,
            severity,
            category: "Manual Reimport" as const,
            reason,
            ...(recommendedBookMode ? { recommendedBookMode } : {}),
            addedAt: new Date().toISOString(),
          },
        ];

    return saveReimportQueueStateToS3(deps, {
      ...state,
      customItems: nextCustom,
      dismissedIds: nextDismissed,
      completedIds: nextCompleted,
    });
  }, useDistLock);
}

export async function dismissReimportQueueEntry(
  deps: ReimportAndArchiveDeps,
  novelId: string,
): Promise<ReimportQueueState> {
  const cleanId = String(novelId || "").trim();
  if (!SAFE_NOVEL_ID_RE.test(cleanId)) {
    throw new Error("Invalid book ID");
  }
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withReimportQueueWriteLock(async () => {
    const state = await loadReimportQueueStateFromS3(deps, true);
    const isSeeded = REIMPORT_CANDIDATE_SEEDS.some((s) => s.novelId === cleanId);
    const nextCustom = state.customItems.filter((item) => item.novelId !== cleanId);
    const nextDismissed = isSeeded
      ? Array.from(new Set([...state.dismissedIds, cleanId]))
      : state.dismissedIds.filter((id) => id !== cleanId);

    return saveReimportQueueStateToS3(deps, {
      ...state,
      customItems: nextCustom,
      dismissedIds: nextDismissed,
    });
  }, useDistLock);
}

export async function batchRemoveReimportQueueEntries(
  deps: ReimportAndArchiveDeps,
  novelIds: string[],
): Promise<ReimportQueueState> {
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withReimportQueueWriteLock(async () => {
    const state = await loadReimportQueueStateFromS3(deps, true);
    const removeSet = new Set(novelIds);
    const seededSet = new Set(REIMPORT_CANDIDATE_SEEDS.map((s) => s.novelId));
    const nextCustom = state.customItems.filter((item) => !removeSet.has(item.novelId));
    const dismissedSet = new Set(state.dismissedIds);
    for (const id of novelIds) {
      if (seededSet.has(id)) {
        dismissedSet.add(id);
      } else {
        dismissedSet.delete(id);
      }
    }
    return saveReimportQueueStateToS3(deps, {
      ...state,
      customItems: nextCustom,
      dismissedIds: Array.from(dismissedSet),
    });
  }, useDistLock);
}

export async function archiveMatchingReimportEntriesInS3(
  deps: ReimportAndArchiveDeps,
  books: Array<{
    novelId?: string;
    queueItemId?: string;
    title: string;
    author: string;
  }>,
): Promise<number> {
  const placeholderAuthors = new Set([
    "",
    "unknown",
    "unknown author",
    "anonymous",
    "public domain",
    "wikisource",
    "wikisource public domain",
    "project gutenberg",
    "internet archive",
    "standard ebooks",
  ]);
  const isPlaceholderAuthor = (raw?: string | null): boolean =>
    placeholderAuthors.has(
      String(raw || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " "),
    );

  const doesCandidateMatchAnyBook = (candidate: {
    novelId?: string | null;
    queueItemId?: string | null;
    title?: string | null;
    author?: string | null;
  }): boolean => {
    const candNovelId =
      candidate.novelId && candidate.novelId !== "hugo-and-nebula-masters"
        ? candidate.novelId.trim()
        : "";
    const candQueueId = String(candidate.queueItemId || "").trim();
    const candTitle = String(candidate.title || "").trim();
    const candAuthor = String(candidate.author || "").trim();
    const candTitleNorm = candTitle.toLowerCase().replace(/\s+/g, " ");
    const candAuthorNorm = candAuthor.toLowerCase().replace(/\s+/g, " ");
    const candCanon = candTitle ? canonicalizeBookTitle(candTitle, candAuthor).key : "";
    const candSurname = extractAuthorSurname(candAuthor);

    for (const book of books) {
      if (book.novelId && candNovelId && book.novelId === candNovelId) return true;
      if (book.queueItemId && candQueueId && book.queueItemId === candQueueId) return true;
      if (!candTitleNorm) continue;

      const bookTitleNorm = book.title.toLowerCase().replace(/\s+/g, " ");
      const bookAuthorNorm = book.author.toLowerCase().replace(/\s+/g, " ");
      const bookCanon = canonicalizeBookTitle(book.title, book.author).key;
      const bookSurname = extractAuthorSurname(book.author);

      const titleMatches =
        candTitleNorm === bookTitleNorm ||
        Boolean(candCanon && bookCanon && candCanon === bookCanon);
      if (!titleMatches) continue;

      if (
        candAuthorNorm === bookAuthorNorm ||
        isPlaceholderAuthor(candAuthor) ||
        isPlaceholderAuthor(book.author) ||
        (candSurname && bookSurname && candSurname === bookSurname)
      ) {
        return true;
      }
    }
    return false;
  };

  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withReimportQueueWriteLock(async () => {
    let archivedReimportEntries = 0;
    const state = await loadReimportQueueStateFromS3(deps, true);
    const completedMap = state.completedIds || {};
    const dismissedSet = new Set(state.dismissedIds);
    const seededSet = new Set(REIMPORT_CANDIDATE_SEEDS.map((s) => s.novelId));
    const novelIdSet = new Set(
      books.map((b) => b.novelId).filter((id): id is string => Boolean(id)),
    );

    let reimportChanged = false;
    const nextCustom = state.customItems.filter((item) => {
      const isPending = !completedMap[item.novelId] && !dismissedSet.has(item.novelId);
      const matches = doesCandidateMatchAnyBook({
        novelId: item.novelId,
        queueItemId: item.queueItemId,
        title: item.title,
        author: item.author,
      });
      if (!matches) return true;
      if (isPending) {
        archivedReimportEntries += 1;
      }
      if (seededSet.has(item.novelId)) {
        dismissedSet.add(item.novelId);
      }
      reimportChanged = true;
      return false;
    });

    for (const seed of REIMPORT_CANDIDATE_SEEDS) {
      if (dismissedSet.has(seed.novelId) || completedMap[seed.novelId]) continue;
      if (novelIdSet.has(seed.novelId)) {
        dismissedSet.add(seed.novelId);
        archivedReimportEntries += 1;
        reimportChanged = true;
      }
    }

    if (reimportChanged) {
      await saveReimportQueueStateToS3(deps, {
        ...state,
        customItems: nextCustom,
        dismissedIds: Array.from(dismissedSet),
      });
    }
    return archivedReimportEntries;
  }, useDistLock);
}

export async function bulkUpsertReimportQueueInS3(
  deps: ReimportAndArchiveDeps,
  entries: ReimportQueueBulkEntryInput[],
  options?: { preserveHigherSeverity?: boolean },
): Promise<ReimportQueueBulkUpsertResult> {
  const preserveHigherSeverity = options?.preserveHigherSeverity !== false;
  const useDistLock = !deps.neonStore && isImportNeonReady();
  return withReimportQueueWriteLock(async () => {
    const state = await loadReimportQueueStateFromS3(deps, true);
    const seedById = new Map(REIMPORT_CANDIDATE_SEEDS.map((s) => [s.novelId, s]));
    const dismissedSet = new Set(state.dismissedIds);
    const nextCompleted: Record<string, string> = { ...state.completedIds };
    const customById = new Map<string, ReimportQueueCustomEntry>(
      state.customItems.map((item) => [item.novelId, item]),
    );

    const existingPendingIds = new Set<string>();
    for (const seed of REIMPORT_CANDIDATE_SEEDS) {
      if (!dismissedSet.has(seed.novelId) && !state.completedIds[seed.novelId]) {
        existingPendingIds.add(seed.novelId);
      }
    }
    for (const custom of state.customItems) {
      if (!dismissedSet.has(custom.novelId) && !state.completedIds[custom.novelId]) {
        existingPendingIds.add(custom.novelId);
      }
    }

    const nowIso = new Date().toISOString();
    let newlyAddedCount = 0;
    let updatedExistingCount = 0;
    let invalidCount = 0;

    for (const raw of entries) {
      const novelId = String(raw?.novelId || "").trim();
      if (!SAFE_NOVEL_ID_RE.test(novelId)) {
        invalidCount += 1;
        continue;
      }

      const requestedSeverity: ReimportSeverity =
        raw.severity === "critical" || raw.severity === "high" ? raw.severity : "standard";
      const requestedCategory: ReimportQueueCustomEntry["category"] =
        raw.category || "Manual Reimport";
      const requestedReason = String(raw.reason || "").trim().slice(0, 400);
      const requestedMode = raw.recommendedBookMode
        ? normalizeBookMode(raw.recommendedBookMode)
        : undefined;

      const existingCustom = customById.get(novelId);
      const existingSeed = seedById.get(novelId);
      const wasActivePending = existingPendingIds.has(novelId);

      let finalSeverity = requestedSeverity;
      if (preserveHigherSeverity && wasActivePending) {
        const existingSev = existingCustom?.severity ?? existingSeed?.severity;
        if (existingSev && REIMPORT_SEVERITY_RANK[existingSev] < REIMPORT_SEVERITY_RANK[finalSeverity]) {
          finalSeverity = existingSev;
        }
      }

      let finalReason = requestedReason || GENERIC_MANUAL_REIMPORT_REASON;
      if (wasActivePending) {
        const existingReason = (existingCustom?.reason || existingSeed?.reason || "").trim();
        const isGeneric =
          !existingReason ||
          existingReason === GENERIC_MANUAL_REIMPORT_REASON ||
          existingReason.includes("Unabridged adaptation is ");
        if (!isGeneric && requestedReason && !existingReason.includes(requestedReason)) {
          finalReason = `${existingReason} · ${requestedReason}`.slice(0, 400);
        }
      }

      dismissedSet.delete(novelId);
      delete nextCompleted[novelId];

      const cleanTitle =
        typeof raw.title === "string" && raw.title.trim()
          ? raw.title.trim().slice(0, 240)
          : existingCustom?.title;
      const cleanAuthor =
        typeof raw.author === "string" && raw.author.trim()
          ? raw.author.trim().slice(0, 180)
          : existingCustom?.author;
      const cleanYear =
        typeof raw.year === "string" && raw.year.trim()
          ? raw.year.trim().slice(0, 40)
          : existingCustom?.year;
      const cleanSourceUrl =
        typeof raw.sourceUrl === "string" && /^https?:\/\/.+/.test(raw.sourceUrl.trim())
          ? raw.sourceUrl.trim().slice(0, 600)
          : existingCustom?.sourceUrl;
      const cleanQueueItemId =
        typeof raw.queueItemId === "string" && raw.queueItemId.trim()
          ? raw.queueItemId.trim().slice(0, 128)
          : existingCustom?.queueItemId;
      const cleanErrorCategory: HeadlessErrorCategory | undefined =
        raw.errorCategory === "source_not_found" || raw.errorCategory === "in_process_error"
          ? raw.errorCategory
          : existingCustom?.errorCategory;

      customById.set(novelId, {
        novelId,
        severity: finalSeverity,
        category: requestedCategory,
        reason: finalReason,
        ...(requestedMode
          ? { recommendedBookMode: requestedMode }
          : existingCustom?.recommendedBookMode
            ? { recommendedBookMode: existingCustom.recommendedBookMode }
            : existingSeed?.recommendedBookMode
              ? { recommendedBookMode: existingSeed.recommendedBookMode }
              : {}),
        ...(cleanTitle ? { title: cleanTitle } : {}),
        ...(cleanAuthor ? { author: cleanAuthor } : {}),
        ...(cleanYear ? { year: cleanYear } : {}),
        ...(cleanSourceUrl ? { sourceUrl: cleanSourceUrl } : {}),
        ...(cleanQueueItemId ? { queueItemId: cleanQueueItemId } : {}),
        ...(cleanErrorCategory ? { errorCategory: cleanErrorCategory } : {}),
        addedAt: nowIso,
      });

      if (wasActivePending) {
        updatedExistingCount += 1;
      } else {
        newlyAddedCount += 1;
        existingPendingIds.add(novelId);
      }
    }

    const nextState = await saveReimportQueueStateToS3(deps, {
      ...state,
      customItems: Array.from(customById.values()),
      dismissedIds: Array.from(dismissedSet),
      completedIds: nextCompleted,
    });

    const finalPendingIds = new Set<string>();
    const finalDismissed = new Set(nextState.dismissedIds);
    for (const seed of REIMPORT_CANDIDATE_SEEDS) {
      if (!finalDismissed.has(seed.novelId) && !nextState.completedIds[seed.novelId]) {
        finalPendingIds.add(seed.novelId);
      }
    }
    for (const custom of nextState.customItems) {
      if (!finalDismissed.has(custom.novelId) && !nextState.completedIds[custom.novelId]) {
        finalPendingIds.add(custom.novelId);
      }
    }

    return {
      totalRequested: entries.length,
      newlyAddedCount,
      updatedExistingCount,
      invalidCount,
      totalCustomItems: nextState.customItems.length,
      totalPendingItems: finalPendingIds.size,
      updatedAt: nextState.updatedAt,
    };
  }, useDistLock);
}
