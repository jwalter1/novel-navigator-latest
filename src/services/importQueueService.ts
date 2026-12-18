import {
  auth,
  getLegacyFirestoreForMigration,
  type User,
} from '../firebase';
import { apiFetch } from '../lib/apiAuthFetch';
import { NovelMetadata } from '../types';
import { lookupGreatestBooksEntry } from '../data/greatestBooksScores';
import { NOVELS_METADATA } from '../data/novels/metadata';
import { REMOVED_IMPORT_QUEUE_IDS } from '../data/curatedImportQueueSeed';
import { HUGO_NEBULA_AND_REQUESTED_ADDITIONS } from '../data/requestedImportQueueAdditions';
import {
  ensureAuxiliaryCatalogLoaded,
  ensureCoreCatalogLoaded,
} from '../lib/catalogDataLoader';
import { normalizeBookComparisonKey } from '../lib/bookComparisonKey';
import {
  cleanImportQueueNote,
  isMeaningfulImportQueueNote,
} from '../data/novelShortOverviews';
import {
  WorkAuthorityIds,
  extractWorkAuthorityIds,
  hasWorkAuthorityId,
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  workAuthorityIdsConflict,
  workAuthorityIdsMatch,
} from '../lib/workAuthorityId';

export { normalizeBookComparisonKey };

let permanentlyRemovedIdsCache: Set<string> = new Set(REMOVED_IMPORT_QUEUE_IDS);
let permanentlyRemovedIdsLength = REMOVED_IMPORT_QUEUE_IDS.length;

function isPermanentlyRemovedId(id: string): boolean {
  if (permanentlyRemovedIdsLength !== REMOVED_IMPORT_QUEUE_IDS.length) {
    permanentlyRemovedIdsCache = new Set<string>(REMOVED_IMPORT_QUEUE_IDS);
    permanentlyRemovedIdsLength = REMOVED_IMPORT_QUEUE_IDS.length;
  }
  return permanentlyRemovedIdsCache.has(id);
}
const inFlightCloudDeletes = new Set<string>();

const CURATED_IMPORT_QUEUE_SEED_VERSION = 'top20_2026_12_v1';

export type ImportQueueStatus = 'queued' | 'in_progress' | 'reimport' | 'imported' | 'archived';
export type ImportQueuePriority = 'high' | 'normal' | 'low';

export interface ImportQueueItem {
  id: string;
  title: string;
  author: string;
  year?: string;
  genre?: string;
  priority: ImportQueuePriority;
  status: ImportQueueStatus;
  sourceUrl?: string;
  notes?: string;
  createdByUid: string;
  importedNovelId?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  pinned?: boolean;
  pinnedAt?: number;
  createdAt: number;
  updatedAt: number;
  /** True only for items added while signed out and not yet pushed to Firestore. Stripped before any cloud write. */
  localOnly?: boolean;
}

export interface ImportQueueInput {
  title: string;
  author: string;
  year?: string;
  genre?: string;
  priority?: ImportQueuePriority;
  status?: ImportQueueStatus;
  sourceUrl?: string;
  notes?: string;
  importedNovelId?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  pinned?: boolean;
  pinnedAt?: number;
}

export interface ImportQueueUpdatePatch {
  title?: string;
  author?: string;
  year?: string;
  genre?: string;
  priority?: ImportQueuePriority;
  status?: ImportQueueStatus;
  sourceUrl?: string;
  notes?: string;
  importedNovelId?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  pinned?: boolean;
  pinnedAt?: number;
}

const STORAGE_KEY = 'visual_library_import_queue_v1';
const DELETED_KEY = 'visual_library_import_queue_deleted_v1';
const DELETED_BOOKS_KEY = 'visual_library_import_queue_deleted_books_v1';
const SEED_VERSION_KEY = 'visual_library_import_queue_seed_version_v1';
const REQUESTED_ADDITIONS_VERSION_KEY = 'visual_library_import_queue_requested_version_v1';
const HUGO_NEBULA_REQUEUE_VERSION_KEY = 'visual_library_import_queue_hn_requeue_version_v1';
const HUGO_NEBULA_INDIVIDUAL_REQUEUE_VERSION = 'hugo_nebula_masters_individual_v1';
const IMPORT_QUEUE_NEON_MIGRATED_KEY = 'visual_library_import_queue_neon_migrated_v1';
const MAX_STORED_ITEMS = 1200;
const CLOUD_QUERY_LIMIT = 1000;
const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const SAFE_HTTP_URL_REGEX = /^https?:\/\/.+/i;
const ADMIN_EMAIL = 'jwalter1@gmail.com';

const queueEmitter = new EventTarget();

let activeUser: User | null = null;
let cloudListenerUnsubscribe: (() => void) | null = null;
let cloudListenerActive = false;
let cloudSyncReady = false;
let cloudSyncError: string | null = null;
let lastCloudItems: ImportQueueItem[] | null = null;
let inFlightSync: Promise<ImportQueueItem[]> | null = null;
let isPromotingLocalItems = false;
let isSyncingRequeuedCloudItems = false;
let legacyQueueMigrationInFlight: Promise<number> | null = null;
const pendingCloudRequeueItems = new Map<string, ImportQueueItem>();

function notifyQueueChange(): void {
  queueEmitter.dispatchEvent(new Event('change'));
}

export function subscribeToImportQueue(callback: () => void): () => void {
  queueEmitter.addEventListener('change', callback);
  return () => queueEmitter.removeEventListener('change', callback);
}

export function getImportQueueSyncState(): {
  ready: boolean;
  error: string | null;
} {
  return {
    ready: cloudSyncReady,
    error: cloudSyncError,
  };
}

function isNavigatorOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isOfflineFirestoreError(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline')
  );
}

export function isAdminUser(user: User | null | undefined): boolean {
  return Boolean(
    user &&
      user.email === ADMIN_EMAIL &&
      user.emailVerified === true,
  );
}

export function canModifyImportQueueItem(
  item: ImportQueueItem,
  user: User | null | undefined,
): boolean {
  if (item.localOnly) return true;
  if (!user || !user.emailVerified) return false;
  if (isAdminUser(user)) return true;
  return item.createdByUid === user.uid && item.status !== 'imported' && item.status !== 'archived';
}

export function canArchiveImportQueueItem(
  item: ImportQueueItem,
  user: User | null | undefined,
): boolean {
  if (item.localOnly) return true;
  if (!user || !user.emailVerified) return false;
  if (isAdminUser(user)) return true;
  return item.createdByUid === user.uid;
}

export function canDeleteImportQueueItem(
  item: ImportQueueItem,
  user: User | null | undefined,
): boolean {
  if (item.localOnly) return true;
  if (!user || !user.emailVerified) return false;
  if (isAdminUser(user)) return true;
  return item.createdByUid === user.uid;
}

export function sanitizeSafeHttpUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 600);
  if (!trimmed) return undefined;
  const candidate =
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && trimmed.includes('.')
      ? `https://${trimmed}`
      : trimmed;
  if (!SAFE_HTTP_URL_REGEX.test(candidate)) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.toString().slice(0, 600);
  } catch {
    return undefined;
  }
}

export function generateImportQueueId(createdAt: number = Date.now()): string {
  const safeTs = Math.max(1, Math.floor(createdAt));
  const rand = Math.random().toString(36).slice(2, 10);
  return `iq_${safeTs}_${rand}`.slice(0, 128);
}

function getDeletedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

function addDeletedId(id: string): void {
  if (!id || !ID_REGEX.test(id)) return;
  try {
    const set = getDeletedIds();
    set.add(id);
    localStorage.setItem(DELETED_KEY, JSON.stringify(Array.from(set).slice(-500)));
  } catch {
    // ignore storage warnings
  }
}

function removeDeletedId(id: string): void {
  try {
    const set = getDeletedIds();
    if (!set.has(id)) return;
    set.delete(id);
    localStorage.setItem(DELETED_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage warnings
  }
}

function makeDeletedBookKey(title: string, author: string): string {
  const t = normalizeBookComparisonKey(title);
  const a = normalizeAuthorKey(author);
  return t ? `${t}::${a}` : '';
}

function getDeletedBookKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_BOOKS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

export function getImportQueueDeletedFilters(): {
  deletedIds: Set<string>;
  deletedBooks: Set<string>;
  makeBookKey: (title: string, author: string) => string;
} {
  return {
    deletedIds: getDeletedIds(),
    deletedBooks: getDeletedBookKeys(),
    makeBookKey: makeDeletedBookKey,
  };
}

function addDeletedBookKey(title: string, author: string): void {
  const key = makeDeletedBookKey(title, author);
  if (!key) return;
  try {
    const set = getDeletedBookKeys();
    set.add(key);
    localStorage.setItem(DELETED_BOOKS_KEY, JSON.stringify(Array.from(set).slice(-500)));
  } catch {
    // ignore storage warnings
  }
}

function removeDeletedBookKey(title: string, author: string): void {
  const key = makeDeletedBookKey(title, author);
  if (!key) return;
  try {
    const set = getDeletedBookKeys();
    if (!set.has(key)) return;
    set.delete(key);
    localStorage.setItem(DELETED_BOOKS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage warnings
  }
}

function sanitizePriority(raw: unknown): ImportQueuePriority {
  if (raw === 'high' || raw === 'low' || raw === 'normal') return raw;
  return 'normal';
}

function sanitizeStatus(raw: unknown): ImportQueueStatus {
  if (
    raw === 'in_progress' ||
    raw === 'reimport' ||
    raw === 'imported' ||
    raw === 'queued' ||
    raw === 'archived'
  ) {
    return raw;
  }
  return 'queued';
}

function sanitizeImportQueueItem(
  raw: any,
  options?: { forceLocalOnly?: boolean },
): ImportQueueItem | null {
  if (!raw || typeof raw !== 'object') return null;

  const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 128) : '';
  if (!id || !ID_REGEX.test(id)) return null;

  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 240) : '';
  const author = typeof raw.author === 'string' ? raw.author.trim().slice(0, 180) : '';
  if (!title || !author) return null;

  const priority = sanitizePriority(raw.priority);
  const status = sanitizeStatus(raw.status);

  const now = Date.now();
  const rawCreated = Number(raw.createdAt);
  const createdAt =
    Number.isFinite(rawCreated) && rawCreated > 0 ? Math.floor(rawCreated) : now;
  const rawUpdated = Number(raw.updatedAt);
  const updatedAt =
    Number.isFinite(rawUpdated) && rawUpdated >= createdAt
      ? Math.floor(rawUpdated)
      : createdAt;

  const createdByUid =
    typeof raw.createdByUid === 'string' && raw.createdByUid.trim().length > 0
      ? raw.createdByUid.trim().slice(0, 128)
      : 'local';

  const year =
    typeof raw.year === 'string' ? raw.year.trim().slice(0, 40) : '';
  const genre =
    typeof raw.genre === 'string' ? raw.genre.trim().slice(0, 80) : '';
  const sourceUrl = sanitizeSafeHttpUrl(raw.sourceUrl);
  const notes =
    typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 1500) : '';
  const rawImportedNovelId =
    typeof raw.importedNovelId === 'string'
      ? raw.importedNovelId.trim().slice(0, 128)
      : '';
  const importedNovelId =
    rawImportedNovelId && ID_REGEX.test(rawImportedNovelId)
      ? rawImportedNovelId
      : '';
  const wikidataId = normalizeWikidataId(raw.wikidataId);
  const openLibraryWorkId = normalizeOpenLibraryWorkId(raw.openLibraryWorkId);

  const item: ImportQueueItem = {
    id,
    title,
    author,
    priority,
    status,
    createdByUid,
    createdAt,
    updatedAt,
  };

  if (year) item.year = year;
  if (genre) item.genre = genre;
  if (sourceUrl) item.sourceUrl = sourceUrl;
  if (notes) item.notes = notes;
  if (importedNovelId) item.importedNovelId = importedNovelId;
  if (wikidataId) item.wikidataId = wikidataId;
  if (openLibraryWorkId) item.openLibraryWorkId = openLibraryWorkId;
  if (raw.pinned === true) {
    item.pinned = true;
    const rawPinnedAt = Number(raw.pinnedAt);
    item.pinnedAt =
      Number.isFinite(rawPinnedAt) && rawPinnedAt > 0
        ? Math.floor(rawPinnedAt)
        : updatedAt;
  }
  if (options?.forceLocalOnly ?? Boolean(raw.localOnly)) {
    item.localOnly = true;
  }

  return item;
}

/**
 * Produces a strict Firestore payload matching firebase-blueprint.json & firestore.rules.
 */
function toFirestorePayload(
  item: ImportQueueItem,
  createdByUid: string,
): Record<string, string | number | boolean> {
  const safeCreatedAt = Math.max(1, Math.floor(item.createdAt));
  const safeUpdatedAt = Math.max(safeCreatedAt, Math.floor(item.updatedAt));
  const payload: Record<string, string | number | boolean> = {
    id: item.id.slice(0, 128),
    title: item.title.trim().slice(0, 240),
    author: item.author.trim().slice(0, 180),
    priority: sanitizePriority(item.priority),
    status: sanitizeStatus(item.status),
    createdByUid: createdByUid.slice(0, 128),
    createdAt: safeCreatedAt,
    updatedAt: safeUpdatedAt,
  };

  if (item.year && item.year.trim()) {
    payload.year = item.year.trim().slice(0, 40);
  }
  if (item.genre && item.genre.trim()) {
    payload.genre = item.genre.trim().slice(0, 80);
  }
  const safeUrl = sanitizeSafeHttpUrl(item.sourceUrl);
  if (safeUrl) {
    payload.sourceUrl = safeUrl;
  }
  if (item.notes && item.notes.trim()) {
    payload.notes = item.notes.trim().slice(0, 1500);
  }
  if (item.importedNovelId && ID_REGEX.test(item.importedNovelId)) {
    payload.importedNovelId = item.importedNovelId.slice(0, 128);
  }
  const safeWikidataId = normalizeWikidataId(item.wikidataId);
  if (safeWikidataId) {
    payload.wikidataId = safeWikidataId;
  }
  const safeOpenLibraryWorkId = normalizeOpenLibraryWorkId(item.openLibraryWorkId);
  if (safeOpenLibraryWorkId) {
    payload.openLibraryWorkId = safeOpenLibraryWorkId;
  }
  if (item.pinned === true) {
    payload.pinned = true;
    const safePinnedAt = Number(item.pinnedAt);
    payload.pinnedAt =
      Number.isFinite(safePinnedAt) && safePinnedAt > 0
        ? Math.floor(safePinnedAt)
        : safeUpdatedAt;
  }

  return payload;
}

const PRIORITY_RANK: Record<ImportQueuePriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

const STATUS_RANK: Record<ImportQueueStatus, number> = {
  in_progress: 0,
  queued: 1,
  reimport: 2,
  imported: 3,
  archived: 4,
};

const HUGO_NEBULA_AWARD_REGEX = /\b(hugo|nebula)\s+award/i;

let cachedHugoNebulaTitleKeys: Set<string> | null = null;
let cachedHugoNebulaSourceLength = -1;

function getHugoNebulaTitleKeys(): Set<string> {
  if (
    !cachedHugoNebulaTitleKeys ||
    cachedHugoNebulaSourceLength !== HUGO_NEBULA_AND_REQUESTED_ADDITIONS.length
  ) {
    cachedHugoNebulaTitleKeys = new Set<string>(
      HUGO_NEBULA_AND_REQUESTED_ADDITIONS
        .filter((entry) => HUGO_NEBULA_AWARD_REGEX.test(entry.notes || ''))
        .map((entry) => normalizeBookComparisonKey(entry.title))
        .filter(Boolean),
    );
    cachedHugoNebulaSourceLength = HUGO_NEBULA_AND_REQUESTED_ADDITIONS.length;
  }
  return cachedHugoNebulaTitleKeys;
}

export function isHugoOrNebulaQueueItem(item: {
  id?: string;
  title?: string;
  notes?: string;
}): boolean {
  if (item.id && item.id.startsWith('iq_hn_')) return true;
  if (item.notes && HUGO_NEBULA_AWARD_REGEX.test(item.notes)) return true;
  const key = item.title ? normalizeBookComparisonKey(item.title) : '';
  return Boolean(key && getHugoNebulaTitleKeys().has(key));
}

function parseQueueYear(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const bceMatch = trimmed.match(/(\d{1,4})\s*(?:bce|bc)\b/i);
  if (bceMatch) return -Number.parseInt(bceMatch[1], 10);
  const matches = trimmed.match(/\b(\d{4})\b/g);
  if (matches && matches.length > 0) {
    return Math.max(...matches.map((m) => Number.parseInt(m, 10)));
  }
  const shortMatch = trimmed.match(/\b(\d{1,4})\b/);
  return shortMatch ? Number.parseInt(shortMatch[1], 10) : null;
}

function parseAwardYearFromNotes(notes?: string): number | null {
  if (!notes) return null;
  const matches = notes.match(/\b(19\d{2}|20\d{2})\b/g);
  if (!matches || matches.length === 0) return null;
  return Math.max(...matches.map((m) => Number.parseInt(m, 10)));
}

export interface QueueSortableBook {
  id?: string;
  title: string;
  author: string;
  year?: string;
  notes?: string;
  priority: ImportQueuePriority;
  importedNovelId?: string;
  pinned?: boolean;
  pinnedAt?: number;
  createdAt: number;
}

export function compareImportQueueItems(
  a: QueueSortableBook,
  b: QueueSortableBook,
  options?: {
    aMatchedNovelId?: string;
    bMatchedNovelId?: string;
    deferHugoNebulaToBottom?: boolean;
    respectPinned?: boolean;
  },
): number {
  const respectPinned = options?.respectPinned ?? true;
  if (respectPinned) {
    const aPinned = Boolean(a.pinned);
    const bPinned = Boolean(b.pinned);
    if (aPinned !== bPinned) {
      return aPinned ? -1 : 1;
    }
    if (aPinned && bPinned) {
      const pinnedDiff = (b.pinnedAt || 0) - (a.pinnedAt || 0);
      if (pinnedDiff !== 0) return pinnedDiff;
    }
  }

  const deferHugoNebula = options?.deferHugoNebulaToBottom ?? true;

  if (deferHugoNebula) {
    const aHugoNebula = isHugoOrNebulaQueueItem(a);
    const bHugoNebula = isHugoOrNebulaQueueItem(b);
    if (aHugoNebula !== bHugoNebula) {
      return aHugoNebula ? 1 : -1;
    }

    if (aHugoNebula && bHugoNebula) {
      // Reverse chronological order (newest year first)
      const aAwardYear = parseAwardYearFromNotes(a.notes);
      const bAwardYear = parseAwardYearFromNotes(b.notes);
      const aYear = parseQueueYear(a.year) ?? aAwardYear ?? 0;
      const bYear = parseQueueYear(b.year) ?? bAwardYear ?? 0;
      if (aYear !== bYear) return bYear - aYear;
      if ((aAwardYear ?? 0) !== (bAwardYear ?? 0)) {
        return (bAwardYear ?? 0) - (aAwardYear ?? 0);
      }
      const titleCmp = a.title.localeCompare(b.title);
      if (titleCmp !== 0) return titleCmp;
      return (b.createdAt || 0) - (a.createdAt || 0);
    }
  }

  const aGb = lookupGreatestBooksEntry({
    importedNovelId: options?.aMatchedNovelId ?? a.importedNovelId,
    title: a.title,
    author: a.author,
  });
  const bGb = lookupGreatestBooksEntry({
    importedNovelId: options?.bMatchedNovelId ?? b.importedNovelId,
    title: b.title,
    author: b.author,
  });
  if (aGb.score !== null && bGb.score === null) return -1;
  if (aGb.score === null && bGb.score !== null) return 1;
  if (aGb.score !== null && bGb.score !== null) {
    if (aGb.score !== bGb.score) return bGb.score - aGb.score;
    if (aGb.rank !== bGb.rank) return aGb.rank - bGb.rank;
  }

  const priorityDiff =
    (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
  if (priorityDiff !== 0) return priorityDiff;
  return (b.createdAt || 0) - (a.createdAt || 0);
}

export function sortImportQueueItems(items: ImportQueueItem[]): ImportQueueItem[] {
  return [...items].sort((a, b) => {
    const statusDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (statusDiff !== 0) return statusDiff;
    return compareImportQueueItems(a, b, {
      deferHugoNebulaToBottom: a.status !== 'imported',
      respectPinned: a.status !== 'imported' && a.status !== 'archived',
    });
  });
}

function readLocalItems(): ImportQueueItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const deleted = getDeletedIds();
    const map = new Map<string, ImportQueueItem>();
    for (const entry of parsed) {
      const clean = sanitizeImportQueueItem(entry);
      if (!clean || deleted.has(clean.id) || isPermanentlyRemovedId(clean.id)) continue;
      map.set(clean.id, clean);
    }
    return sortImportQueueItems(Array.from(map.values())).slice(0, MAX_STORED_ITEMS);
  } catch {
    return [];
  }
}

function writeLocalItems(items: ImportQueueItem[]): void {
  try {
    const trimmed = sortImportQueueItems(items).slice(0, MAX_STORED_ITEMS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota warnings
  }
}

function hasAppliedCuratedSeed(): boolean {
  try {
    return localStorage.getItem(SEED_VERSION_KEY) === CURATED_IMPORT_QUEUE_SEED_VERSION;
  } catch {
    return false;
  }
}

function markCuratedSeedApplied(): void {
  try {
    localStorage.setItem(SEED_VERSION_KEY, CURATED_IMPORT_QUEUE_SEED_VERSION);
  } catch {
    // ignore storage warnings
  }
}

function getAppliedRequestedAdditionsVersion(): string | null {
  try {
    return localStorage.getItem(REQUESTED_ADDITIONS_VERSION_KEY);
  } catch {
    return null;
  }
}

function markRequestedAdditionsApplied(version: string): void {
  try {
    localStorage.setItem(REQUESTED_ADDITIONS_VERSION_KEY, version);
  } catch {
    // ignore storage warnings
  }
}

function getAppliedHugoNebulaRequeueVersion(): string | null {
  try {
    return localStorage.getItem(HUGO_NEBULA_REQUEUE_VERSION_KEY);
  } catch {
    return null;
  }
}

function markHugoNebulaRequeueApplied(version: string): void {
  try {
    localStorage.setItem(HUGO_NEBULA_REQUEUE_VERSION_KEY, version);
  } catch {
    // ignore storage warnings
  }
}

async function applyCuratedSeedBatchIfNeeded(
  existingItems: ImportQueueItem[],
  options?: { cloudHasItems?: boolean },
): Promise<{ items: ImportQueueItem[]; addedAny: boolean; requeuedCloudAny: boolean }> {
  const needsInitialSeed = !hasAppliedCuratedSeed();
  const needsHugoNebulaRequeueCheck =
    getAppliedHugoNebulaRequeueVersion() !== HUGO_NEBULA_INDIVIDUAL_REQUEUE_VERSION;
  await Promise.all([
    ensureAuxiliaryCatalogLoaded().catch(() => {}),
    needsInitialSeed || needsHugoNebulaRequeueCheck
      ? ensureCoreCatalogLoaded().catch(() => {})
      : Promise.resolve(),
  ]);
  const {
    CURATED_IMPORT_QUEUE_SEED,
    REQUESTED_IMPORT_QUEUE_ADDITIONS,
    REQUESTED_IMPORT_QUEUE_ADDITIONS_VERSION,
  } = await import('../data/curatedImportQueueSeed');
  const needsRequestedAdditions =
    REQUESTED_IMPORT_QUEUE_ADDITIONS.length > 0 &&
    getAppliedRequestedAdditionsVersion() !== REQUESTED_IMPORT_QUEUE_ADDITIONS_VERSION;
  const needsHugoNebulaRequeue =
    REQUESTED_IMPORT_QUEUE_ADDITIONS.length > 0 &&
    NOVELS_METADATA.length > 0 &&
    needsHugoNebulaRequeueCheck;

  if (!needsInitialSeed && !needsRequestedAdditions && !needsHugoNebulaRequeue) {
    return { items: existingItems, addedAny: false, requeuedCloudAny: false };
  }

  const deleted = getDeletedIds();
  const deletedBooks = getDeletedBookKeys();
  const next = [...existingItems];
  const existingIds = new Set(existingItems.map((i) => i.id));
  const seedTitleIndex = new Map<string, ImportQueueItem[]>();
  const seedSurnameIndex = new Map<string, ImportQueueItem[]>();
  const seedFallbackItems: ImportQueueItem[] = [];

  const indexSeedItem = (item: ImportQueueItem) => {
    const titleKey = normalizeBookComparisonKey(item.title);
    if (titleKey) {
      let bucket = seedTitleIndex.get(titleKey);
      if (!bucket) {
        bucket = [];
        seedTitleIndex.set(titleKey, bucket);
      }
      bucket.push(item);
    }
    const authorInfo = getParsedAuthorInfo(item.author);
    if (authorInfo.surnames.length === 0 || authorInfo.isGeneric) {
      seedFallbackItems.push(item);
    } else {
      for (const surname of authorInfo.surnames) {
        let bucket = seedSurnameIndex.get(surname);
        if (!bucket) {
          bucket = [];
          seedSurnameIndex.set(surname, bucket);
        }
        bucket.push(item);
      }
    }
  };
  for (const existing of next) {
    indexSeedItem(existing);
  }

  const findExistingCandidate = (title: string, author: string): ImportQueueItem | null => {
    const entryTitleKey = normalizeBookComparisonKey(title);
    const entryAuthorInfo = getParsedAuthorInfo(author);
    const candidatesSet = new Set<ImportQueueItem>();
    const titleMatches = entryTitleKey ? seedTitleIndex.get(entryTitleKey) : undefined;
    if (titleMatches) {
      for (const item of titleMatches) candidatesSet.add(item);
    }
    if (entryAuthorInfo.surnames.length === 0 || entryAuthorInfo.isGeneric) {
      for (const item of next) candidatesSet.add(item);
    } else {
      for (const surname of entryAuthorInfo.surnames) {
        const surnameMatches = seedSurnameIndex.get(surname);
        if (surnameMatches) {
          for (const item of surnameMatches) candidatesSet.add(item);
        }
      }
      for (const item of seedFallbackItems) candidatesSet.add(item);
    }
    if (candidatesSet.size === 0) return null;
    return findDuplicateQueueItem(title, author, Array.from(candidatesSet));
  };

  const baseTs = Date.now();
  let addedAny = false;
  let requeuedCloudAny = false;
  let offset = 0;

  const enqueueEntries = (
    entries: typeof CURATED_IMPORT_QUEUE_SEED,
    opts?: { bypassLocalDeletes?: boolean },
  ) => {
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (isPermanentlyRemovedId(entry.id) || existingIds.has(entry.id)) {
        continue;
      }
      if (
        !opts?.bypassLocalDeletes &&
        (deleted.has(entry.id) || deletedBooks.has(makeDeletedBookKey(entry.title, entry.author)))
      ) {
        continue;
      }
      if (findMatchingLibraryNovel(entry.title, entry.author, NOVELS_METADATA)) continue;
      if (findExistingCandidate(entry.title, entry.author)) {
        continue;
      }

      if (opts?.bypassLocalDeletes) {
        removeDeletedId(entry.id);
        removeDeletedBookKey(entry.title, entry.author);
        deleted.delete(entry.id);
        deletedBooks.delete(makeDeletedBookKey(entry.title, entry.author));
      }

      const ts = Math.max(1, baseTs - offset);
      offset += 1;
      const clean = sanitizeImportQueueItem(
        {
          id: entry.id,
          title: entry.title,
          author: entry.author,
          year: entry.year,
          genre: entry.genre,
          priority: entry.priority,
          status: 'queued',
          sourceUrl: entry.sourceUrl,
          notes: entry.notes,
          createdByUid: 'local',
          createdAt: ts,
          updatedAt: ts,
          localOnly: true,
        },
        { forceLocalOnly: true },
      );

      if (clean) {
        next.push(clean);
        existingIds.add(clean.id);
        indexSeedItem(clean);
        addedAny = true;
      }
    }
  };

  if (needsInitialSeed) {
    // If the shared Firestore queue already has documents, never resurrect missing
    // initial seed items (they may have been intentionally deleted from the queue).
    if (!options?.cloudHasItems) {
      enqueueEntries(CURATED_IMPORT_QUEUE_SEED);
    }
    markCuratedSeedApplied();
  }

  if (needsRequestedAdditions) {
    // If the shared cloud queue already has items, never resurrect previously deleted
    // seed entries from a fresh browser/device.
    if (!options?.cloudHasItems) {
      enqueueEntries(REQUESTED_IMPORT_QUEUE_ADDITIONS);
    }
    markRequestedAdditionsApplied(REQUESTED_IMPORT_QUEUE_ADDITIONS_VERSION);
  }

  if (needsHugoNebulaRequeue) {
    const hugoNebulaEntries = REQUESTED_IMPORT_QUEUE_ADDITIONS.filter((entry) =>
      entry.id.startsWith('iq_hn_'),
    );

    // 1. Reset any existing Hugo & Nebula queue items that were marked imported/archived
    //    only because of the hugo-and-nebula-masters anthology back to 'queued'.
    for (const entry of hugoNebulaEntries) {
      if (findMatchingLibraryNovel(entry.title, entry.author, NOVELS_METADATA)) continue;

      const existingIdx = next.findIndex((item) => item.id === entry.id);
      const matchedExisting =
        existingIdx >= 0
          ? next[existingIdx]
          : findExistingCandidate(entry.title, entry.author);

      if (
        matchedExisting &&
        (matchedExisting.status === 'imported' ||
          matchedExisting.status === 'archived' ||
          matchedExisting.importedNovelId === 'hugo-and-nebula-masters')
      ) {
        const idx = existingIdx >= 0 ? existingIdx : next.indexOf(matchedExisting);
        const nowTs = Math.max(matchedExisting.updatedAt + 1, Date.now());
        const resetItem: ImportQueueItem = {
          ...matchedExisting,
          status: 'queued',
          updatedAt: nowTs,
        };
        delete resetItem.importedNovelId;
        if (idx >= 0) {
          next[idx] = resetItem;
        }
        addedAny = true;
        if (!resetItem.localOnly) {
          pendingCloudRequeueItems.set(resetItem.id, resetItem);
          requeuedCloudAny = true;
        }
      }
    }

    // 2. Add any missing Hugo & Nebula Masters books individually back into the queue.
    enqueueEntries(hugoNebulaEntries, { bypassLocalDeletes: true });

    // Only mark the one-time requeue migration complete once we have evaluated against
    // the cloud queue and there are no un-flushed cloud status resets waiting for admin sync.
    if (cloudSyncReady && pendingCloudRequeueItems.size === 0) {
      markHugoNebulaRequeueApplied(HUGO_NEBULA_INDIVIDUAL_REQUEUE_VERSION);
    }
  }

  if (!addedAny && !requeuedCloudAny) {
    return { items: existingItems, addedAny: false, requeuedCloudAny: false };
  }

  return {
    items: sortImportQueueItems(next).slice(0, MAX_STORED_ITEMS),
    addedAny,
    requeuedCloudAny,
  };
}

function reconcileDeletedCloudItems(cloudItems: ImportQueueItem[]): void {
  const user = getEffectiveUser();
  if (!user || !user.emailVerified || isNavigatorOffline()) {
    return;
  }
  const deleted = getDeletedIds();
  const deletedBooks = getDeletedBookKeys();
  const toPurge = cloudItems.filter(
    (item) =>
      (deleted.has(item.id) ||
        isPermanentlyRemovedId(item.id) ||
        deletedBooks.has(makeDeletedBookKey(item.title, item.author))) &&
      !inFlightCloudDeletes.has(item.id) &&
      canDeleteImportQueueItem(item, user),
  );
  if (toPurge.length === 0) return;
  const ids = toPurge.map((item) => item.id);
  for (const id of ids) {
    inFlightCloudDeletes.add(id);
  }
  void apiFetch('/api/import-queue/batch-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  })
    .catch((err) => {
      if (!isOfflineFirestoreError(err)) {
        console.warn('Background cleanup failed for importQueue batch delete:', err);
      }
    })
    .finally(() => {
      for (const id of ids) {
        inFlightCloudDeletes.delete(id);
      }
    });
}

function mergeCloudAndLocalItems(
  cloudItems: ImportQueueItem[],
  localItems: ImportQueueItem[],
): ImportQueueItem[] {
  const deleted = getDeletedIds();
  const deletedBooks = getDeletedBookKeys();
  const isLocallyDeleted = (item: ImportQueueItem) =>
    deleted.has(item.id) ||
    isPermanentlyRemovedId(item.id) ||
    deletedBooks.has(makeDeletedBookKey(item.title, item.author));
  const merged = new Map<string, ImportQueueItem>();

  for (const item of cloudItems) {
    if (isLocallyDeleted(item)) continue;
    const pendingRequeue = pendingCloudRequeueItems.get(item.id);
    if (pendingRequeue) {
      if (item.status === 'queued' && !item.importedNovelId) {
        pendingCloudRequeueItems.delete(item.id);
        merged.set(item.id, { ...item, localOnly: false });
      } else {
        merged.set(item.id, { ...pendingRequeue, localOnly: false });
      }
      continue;
    }
    merged.set(item.id, { ...item, localOnly: false });
  }

  for (const item of localItems) {
    if (isLocallyDeleted(item)) continue;
    const existing = merged.get(item.id);
    if (!existing) {
      // Keep unsynced local-only entries so guests don't lose work,
      // unless the same book already exists in cloudItems under another ID.
      if (
        item.localOnly &&
        !findDuplicateQueueItem(
          item.title,
          item.author,
          cloudItems,
          undefined,
          extractWorkAuthorityIds(item),
        )
      ) {
        merged.set(item.id, item);
      }
    } else if (item.updatedAt > existing.updatedAt && item.localOnly) {
      merged.set(item.id, item);
    }
  }

  return sortImportQueueItems(Array.from(merged.values())).slice(0, MAX_STORED_ITEMS);
}

export function getImportQueueItems(): ImportQueueItem[] {
  return readLocalItems();
}

export function getQueuedBooksCount(novels?: NovelMetadata[]): number {
  return readLocalItems().filter((item) => {
    if (item.status === 'archived' || item.status === 'reimport') return false;
    const isAnthologyOnlyLink = item.importedNovelId === 'hugo-and-nebula-masters';
    if (item.status === 'imported' && !isAnthologyOnlyLink) return false;
    if (novels && novels.length > 0) {
      const matched =
        (item.importedNovelId && !isAnthologyOnlyLink
          ? novels.some((n) => n.id === item.importedNovelId)
          : false) ||
        Boolean(
          findMatchingLibraryNovel(
            item.title,
            item.author,
            novels,
            extractWorkAuthorityIds(item),
          ),
        );
      if (matched) return false;
    }
    return true;
  }).length;
}

function getEffectiveUser(): User | null {
  return activeUser ?? auth.currentUser ?? null;
}

async function fetchImportQueueFromNeon(): Promise<{
  backend: 'neon' | 'unconfigured';
  items: ImportQueueItem[];
}> {
  const res = await fetch('/api/import-queue', { cache: 'no-store' });
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new Error(errData?.error || `Failed to load import queue (${res.status})`);
  }
  const data = await res.json().catch(() => null);
  const backend: 'neon' | 'unconfigured' =
    data?.backend === 'neon' ? 'neon' : 'unconfigured';
  const rawItems: unknown[] = Array.isArray(data?.items) ? data.items : [];
  const items: ImportQueueItem[] = [];
  for (const raw of rawItems) {
    const clean = sanitizeImportQueueItem(raw, { forceLocalOnly: false });
    if (clean) items.push(clean);
  }
  return { backend, items };
}

/**
 * One-time automatic migration: if signed in as verified admin and not yet run
 * in this browser, reads any legacy Firestore `importQueue` documents and imports
 * missing ones into Neon via POST /api/import-queue/migrate.
 */
async function migrateLegacyFirestoreImportQueueOnce(
  existingNeonIds: Set<string>,
): Promise<number> {
  if (typeof localStorage === 'undefined') return 0;
  if (localStorage.getItem(IMPORT_QUEUE_NEON_MIGRATED_KEY) === '1') return 0;
  // If Neon already holds queue rows, the one-time Firestore -> Neon migration
  // has already completed — never re-import old Firestore docs that were later deleted from Neon.
  if (existingNeonIds.size > 0) {
    localStorage.setItem(IMPORT_QUEUE_NEON_MIGRATED_KEY, '1');
    return 0;
  }
  const user = getEffectiveUser();
  if (!isAdminUser(user) || isNavigatorOffline()) return 0;
  if (legacyQueueMigrationInFlight) return legacyQueueMigrationInFlight;

  legacyQueueMigrationInFlight = (async () => {
    try {
      const { db, fs } = await getLegacyFirestoreForMigration();
      const queueQuery = fs.query(
        fs.collection(db, 'importQueue'),
        fs.where('status', 'in', ['queued', 'in_progress', 'imported', 'archived']),
        fs.limit(CLOUD_QUERY_LIMIT),
      );
      const snapshot = await fs.getDocs(queueQuery);
      const deleted = getDeletedIds();
      const deletedBooks = getDeletedBookKeys();
      const legacyItems: Record<string, string | number | boolean>[] = [];
      snapshot.forEach((docSnap) => {
        const clean = sanitizeImportQueueItem(
          { id: docSnap.id, ...docSnap.data() },
          { forceLocalOnly: false },
        );
        if (
          !clean ||
          existingNeonIds.has(clean.id) ||
          deleted.has(clean.id) ||
          isPermanentlyRemovedId(clean.id) ||
          deletedBooks.has(makeDeletedBookKey(clean.title, clean.author))
        ) {
          return;
        }
        legacyItems.push(toFirestorePayload(clean, clean.createdByUid || user!.uid));
      });

      let migratedCount = 0;
      if (legacyItems.length > 0) {
        const res = await apiFetch('/api/import-queue/migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: legacyItems }),
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          migratedCount = Number(data?.migratedCount || 0);
          localStorage.setItem(IMPORT_QUEUE_NEON_MIGRATED_KEY, '1');
        }
      } else {
        localStorage.setItem(IMPORT_QUEUE_NEON_MIGRATED_KEY, '1');
      }
      return migratedCount;
    } catch (err) {
      console.warn('[ImportQueue] One-time Firestore -> Neon migration skipped:', err);
      return 0;
    } finally {
      legacyQueueMigrationInFlight = null;
    }
  })();

  return legacyQueueMigrationInFlight;
}

async function pushItemToFirestore(
  item: ImportQueueItem,
  operation: 'create' | 'update',
): Promise<boolean> {
  const user = getEffectiveUser();
  if (!user || !user.emailVerified || isNavigatorOffline()) {
    return false;
  }

  const ownerUid =
    operation === 'create'
      ? user.uid
      : item.createdByUid === 'local'
        ? user.uid
        : item.createdByUid;
  const payload = toFirestorePayload(item, ownerUid);

  try {
    const isUpdate = operation === 'update';
    const res = await apiFetch(
      isUpdate ? `/api/import-queue/${encodeURIComponent(item.id)}` : '/api/import-queue',
      {
        method: isUpdate ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item: payload }),
      },
    );
    if (isUpdate && res.status === 404) {
      // Item was already deleted on the server — drop it locally instead of resurrecting it
      addDeletedId(item.id);
      writeLocalItems(readLocalItems().filter((entry) => entry.id !== item.id));
      if (lastCloudItems) {
        lastCloudItems = lastCloudItems.filter((entry) => entry.id !== item.id);
      }
      notifyQueueChange();
      cloudSyncError = null;
      return false;
    }
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      const message = errData?.error || `Unable to save to cloud queue (${res.status}).`;
      cloudSyncError = message;
      notifyQueueChange();
      throw new Error(message);
    }
    cloudSyncError = null;
    return true;
  } catch (error) {
    if (isNavigatorOffline() || isOfflineFirestoreError(error)) {
      return false;
    }
    throw error;
  }
}

async function pushBatchToNeon(
  items: ImportQueueItem[],
  resolveOwnerUid: (item: ImportQueueItem) => string,
): Promise<boolean> {
  const user = getEffectiveUser();
  if (!user || !user.emailVerified || isNavigatorOffline()) {
    return false;
  }
  const payloads = items.map((item) => toFirestorePayload(item, resolveOwnerUid(item)));
  const res = await apiFetch('/api/import-queue/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: payloads }),
  });
  if (!res.ok) {
    const errData = await res.json().catch(() => null);
    throw new Error(errData?.error || `Unable to save batch to cloud queue (${res.status}).`);
  }
  cloudSyncError = null;
  return true;
}

async function promoteLocalOnlyItemsToCloud(user: User): Promise<void> {
  if (
    isPromotingLocalItems ||
    !cloudSyncReady ||
    !user.emailVerified ||
    isNavigatorOffline()
  ) {
    return;
  }

  const current = readLocalItems();
  const pending = current.filter((item) => item.localOnly);
  if (pending.length === 0) return;

  isPromotingLocalItems = true;
  try {
    let changed = false;
    const next: ImportQueueItem[] = [];
    const toPromote: ImportQueueItem[] = [];
    const cloudSnapshot = lastCloudItems ?? [];

    for (const item of current) {
      if (!item.localOnly) {
        next.push(item);
        continue;
      }

      // Skip redundant write if this book already exists in cloud snapshot
      if (
        cloudSnapshot.some((c) => c.id === item.id) ||
        findDuplicateQueueItem(
          item.title,
          item.author,
          cloudSnapshot,
          undefined,
          extractWorkAuthorityIds(item),
        )
      ) {
        changed = true;
        continue;
      }

      toPromote.push(item);
    }

    const BATCH_SIZE = 100;
    for (let start = 0; start < toPromote.length; start += BATCH_SIZE) {
      const liveDeleted = getDeletedIds();
      const liveDeletedBooks = getDeletedBookKeys();
      const chunk = toPromote
        .slice(start, start + BATCH_SIZE)
        .filter(
          (item) =>
            !liveDeleted.has(item.id) &&
            !isPermanentlyRemovedId(item.id) &&
            !liveDeletedBooks.has(makeDeletedBookKey(item.title, item.author)),
        );
      if (chunk.length === 0) continue;

      const promotedChunk = chunk.map((item) => ({
        ...item,
        createdByUid: user.uid,
        status: isAdminUser(user) ? item.status : ('queued' as ImportQueueStatus),
        localOnly: false,
      }));

      try {
        await pushBatchToNeon(promotedChunk, () => user.uid);
        next.push(...promotedChunk);
        changed = true;
      } catch {
        // Fall back to per-item promotion so one invalid/conflicting row never blocks the rest
        for (let i = 0; i < chunk.length; i++) {
          const item = chunk[i];
          const promoted = promotedChunk[i];
          if (getDeletedIds().has(item.id) || isPermanentlyRemovedId(item.id)) continue;
          try {
            const ok = await pushItemToFirestore(promoted, 'create');
            if (ok) {
              next.push(promoted);
              changed = true;
            } else {
              next.push(item);
            }
          } catch {
            next.push(item);
          }
        }
      }
    }

    if (changed) {
      const finalDeleted = getDeletedIds();
      writeLocalItems(
        next.filter((item) => !finalDeleted.has(item.id) && !isPermanentlyRemovedId(item.id)),
      );
      notifyQueueChange();
    }
  } finally {
    isPromotingLocalItems = false;
  }
}

async function flushPendingCloudRequeueItems(user: User): Promise<void> {
  if (
    isSyncingRequeuedCloudItems ||
    pendingCloudRequeueItems.size === 0 ||
    !cloudSyncReady ||
    !isAdminUser(user) ||
    isNavigatorOffline()
  ) {
    return;
  }

  isSyncingRequeuedCloudItems = true;
  try {
    const itemsToUpdate = Array.from(pendingCloudRequeueItems.values());
    const BATCH_SIZE = 100;
    for (let start = 0; start < itemsToUpdate.length; start += BATCH_SIZE) {
      const chunk = itemsToUpdate.slice(start, start + BATCH_SIZE);
      try {
        await pushBatchToNeon(chunk, (item) =>
          item.createdByUid === 'local' ? user.uid : item.createdByUid,
        );
        for (const item of chunk) {
          pendingCloudRequeueItems.delete(item.id);
        }
      } catch {
        for (const item of chunk) {
          try {
            const ok = await pushItemToFirestore(item, 'update');
            if (ok) pendingCloudRequeueItems.delete(item.id);
          } catch {
            // Keep pending for retry
          }
        }
      }
    }
    if (pendingCloudRequeueItems.size === 0) {
      markHugoNebulaRequeueApplied(HUGO_NEBULA_INDIVIDUAL_REQUEUE_VERSION);
    }
  } finally {
    isSyncingRequeuedCloudItems = false;
  }
}

const NEON_POLL_INTERVAL_MS = 30_000;
const NEON_FOCUS_REFRESH_MIN_MS = 15_000;

export function startImportQueueRealtimeListener(): () => void {
  if (cloudListenerActive && cloudListenerUnsubscribe) {
    return cloudListenerUnsubscribe;
  }

  cloudListenerActive = true;

  if (!cloudSyncReady) {
    void syncImportQueueFromCloud({ force: true });
  }

  const pollTimer =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
          if (
            typeof document !== 'undefined' &&
            document.visibilityState !== 'visible'
          ) {
            return;
          }
          if (isNavigatorOffline()) return;
          void syncImportQueueFromCloud({ force: true });
        }, NEON_POLL_INTERVAL_MS)
      : null;

  const handleFocusOrVisible = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      return;
    }
    if (isNavigatorOffline()) return;
    if (Date.now() - lastCloudSyncAt < NEON_FOCUS_REFRESH_MIN_MS) return;
    void syncImportQueueFromCloud({ force: true });
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleFocusOrVisible);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleFocusOrVisible);
  }

  const stop = () => {
    if (pollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(pollTimer);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleFocusOrVisible);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
    }
    cloudListenerUnsubscribe = null;
    cloudListenerActive = false;
  };

  cloudListenerUnsubscribe = stop;
  return stop;
}

let lastCloudSyncAt = 0;
const CLOUD_SYNC_MIN_INTERVAL_MS = 30_000;

export async function syncImportQueueFromCloud(options?: {
  force?: boolean;
}): Promise<ImportQueueItem[]> {
  if (isNavigatorOffline()) {
    cloudSyncReady = true;
    const seeded = await applyCuratedSeedBatchIfNeeded(readLocalItems());
    if (seeded.addedAny) {
      writeLocalItems(seeded.items);
      notifyQueueChange();
    }
    return seeded.items;
  }
  if (
    !options?.force &&
    cloudSyncReady &&
    lastCloudSyncAt > 0 &&
    Date.now() - lastCloudSyncAt < CLOUD_SYNC_MIN_INTERVAL_MS
  ) {
    return readLocalItems();
  }
  if (inFlightSync && !options?.force) return inFlightSync;

  const task = (async () => {
    try {
      let { backend, items: cloudItems } = await fetchImportQueueFromNeon();

      // One-time admin auto-migration from legacy Firestore `importQueue` -> Neon
      if (backend === 'neon') {
        const migrated = await migrateLegacyFirestoreImportQueueOnce(
          new Set(cloudItems.map((i) => i.id)),
        );
        if (migrated > 0) {
          const refreshed = await fetchImportQueueFromNeon();
          cloudItems = refreshed.items;
        }
      }

      lastCloudItems = cloudItems;
      cloudSyncReady = true;
      cloudSyncError = null;
      lastCloudSyncAt = Date.now();
      reconcileDeletedCloudItems(cloudItems);
      const prevItems = readLocalItems();
      const merged = mergeCloudAndLocalItems(cloudItems, prevItems);
      const { items: finalItems } = await applyCuratedSeedBatchIfNeeded(merged, {
        cloudHasItems: cloudItems.length > 0,
      });
      const prevJson = JSON.stringify(prevItems);
      const nextJson = JSON.stringify(finalItems);
      if (prevJson !== nextJson) {
        writeLocalItems(finalItems);
        notifyQueueChange();
      }

      const user = getEffectiveUser();
      if (user && user.emailVerified && backend === 'neon') {
        if (finalItems.some((item) => item.localOnly)) {
          void promoteLocalOnlyItemsToCloud(user);
        }
        if (pendingCloudRequeueItems.size > 0) {
          void flushPendingCloudRequeueItems(user);
        }
      }
      return finalItems;
    } catch (error) {
      cloudSyncReady = true;
      if (!isNavigatorOffline() && !isOfflineFirestoreError(error)) {
        cloudSyncError = 'Live cloud sync unavailable. Showing locally cached queue.';
        notifyQueueChange();
      }
      const seeded = await applyCuratedSeedBatchIfNeeded(readLocalItems());
      if (seeded.addedAny) {
        writeLocalItems(seeded.items);
        notifyQueueChange();
      }
      return seeded.items;
    } finally {
      if (inFlightSync === task) {
        inFlightSync = null;
      }
      if (!cloudListenerActive) {
        startImportQueueRealtimeListener();
      }
    }
  })();

  inFlightSync = task;
  return task;
}

export function setActiveImportQueueUser(user: User | null): void {
  activeUser = user;
  if (user && user.emailVerified) {
    if (
      isAdminUser(user) &&
      typeof localStorage !== 'undefined' &&
      localStorage.getItem(IMPORT_QUEUE_NEON_MIGRATED_KEY) !== '1'
    ) {
      void syncImportQueueFromCloud({ force: true });
    } else if (cloudSyncReady) {
      if (lastCloudItems) {
        reconcileDeletedCloudItems(lastCloudItems);
      }
      void promoteLocalOnlyItemsToCloud(user);
      void flushPendingCloudRequeueItems(user);
    }
  }
  notifyQueueChange();
}

export async function addImportQueueItem(
  input: ImportQueueInput,
): Promise<{ item: ImportQueueItem; syncedToCloud: boolean }> {
  const now = Date.now();
  const user = getEffectiveUser();
  const canWriteCloud = Boolean(user && user.emailVerified);
  const id = generateImportQueueId(now);

  const sanitized = sanitizeImportQueueItem(
    {
      id,
      title: input.title,
      author: input.author,
      year: input.year,
      genre: input.genre,
      priority: input.priority ?? 'normal',
      status: canWriteCloud && isAdminUser(user) ? (input.status ?? 'queued') : 'queued',
      sourceUrl: input.sourceUrl,
      notes: input.notes,
      importedNovelId: input.importedNovelId,
      wikidataId: input.wikidataId,
      openLibraryWorkId: input.openLibraryWorkId,
      pinned: input.pinned === true ? true : undefined,
      pinnedAt: input.pinned === true ? (input.pinnedAt ?? now) : undefined,
      createdByUid: canWriteCloud && user ? user.uid : 'local',
      createdAt: now,
      updatedAt: now,
      localOnly: !canWriteCloud,
    },
    { forceLocalOnly: !canWriteCloud },
  );

  if (!sanitized) {
    throw new Error('Please provide both a book title and an author.');
  }

  removeDeletedId(sanitized.id);
  removeDeletedBookKey(sanitized.title, sanitized.author);

  // Optimistic local write
  const existing = readLocalItems();
  writeLocalItems([sanitized, ...existing]);
  notifyQueueChange();

  if (!canWriteCloud) {
    return { item: sanitized, syncedToCloud: false };
  }

  let synced = false;
  try {
    synced = await pushItemToFirestore(sanitized, 'create');
  } catch (error) {
    // Keep as localOnly if cloud write failed, rethrow so UI can show message
    const fallbackItem: ImportQueueItem = { ...sanitized, localOnly: true };
    const updatedList = readLocalItems().map((entry) =>
      entry.id === sanitized.id ? fallbackItem : entry,
    );
    writeLocalItems(updatedList);
    notifyQueueChange();
    throw error;
  }

  if (!synced) {
    const offlineItem: ImportQueueItem = { ...sanitized, localOnly: true };
    const updatedList = readLocalItems().map((entry) =>
      entry.id === sanitized.id ? offlineItem : entry,
    );
    writeLocalItems(updatedList);
    notifyQueueChange();
    return { item: offlineItem, syncedToCloud: false };
  }

  return { item: sanitized, syncedToCloud: true };
}

export async function addImportQueueItemsBatch(
  inputs: ImportQueueInput[],
): Promise<{ items: ImportQueueItem[]; syncedToCloud: boolean }> {
  if (!inputs || inputs.length === 0) {
    return { items: [], syncedToCloud: false };
  }

  const now = Date.now();
  const user = getEffectiveUser();
  const canWriteCloud = Boolean(user && user.emailVerified && !isNavigatorOffline());

  const existing = readLocalItems();
  const combinedForDedup: ImportQueueItem[] = [...existing];
  const created: ImportQueueItem[] = [];

  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const title = input.title?.trim();
    const author = input.author?.trim();
    if (!title || !author) continue;
    if (
      findDuplicateQueueItem(
        title,
        author,
        combinedForDedup,
        undefined,
        extractWorkAuthorityIds(input),
      )
    ) {
      continue;
    }

    const ts = Math.max(1, now - i);
    const id = generateImportQueueId(ts);
    const sanitized = sanitizeImportQueueItem(
      {
        id,
        title,
        author,
        year: input.year,
        genre: input.genre,
        priority: input.priority ?? 'normal',
        status:
          canWriteCloud && isAdminUser(user)
            ? (input.status ?? 'queued')
            : 'queued',
        sourceUrl: input.sourceUrl,
        notes: input.notes,
        importedNovelId: input.importedNovelId,
        wikidataId: input.wikidataId,
        openLibraryWorkId: input.openLibraryWorkId,
        createdByUid: canWriteCloud && user ? user.uid : 'local',
        createdAt: ts,
        updatedAt: ts,
        localOnly: !canWriteCloud,
      },
      { forceLocalOnly: !canWriteCloud },
    );

    if (!sanitized) continue;
    removeDeletedId(sanitized.id);
    removeDeletedBookKey(sanitized.title, sanitized.author);
    created.push(sanitized);
    combinedForDedup.push(sanitized);
  }

  if (created.length === 0) {
    return { items: [], syncedToCloud: false };
  }

  writeLocalItems([...created, ...existing]);
  notifyQueueChange();

  if (!canWriteCloud || !user) {
    return { items: created, syncedToCloud: false };
  }

  try {
    await pushBatchToNeon(created, () => user.uid);
    return { items: created, syncedToCloud: true };
  } catch (error) {
    const createdIds = new Set(created.map((item) => item.id));
    const fallbackItems = created.map((item) => ({ ...item, localOnly: true }));
    const updatedList = readLocalItems().map((entry) =>
      createdIds.has(entry.id) ? { ...entry, localOnly: true } : entry,
    );
    writeLocalItems(updatedList);
    notifyQueueChange();

    if (isNavigatorOffline() || isOfflineFirestoreError(error)) {
      return { items: fallbackItems, syncedToCloud: false };
    }
    cloudSyncError =
      error instanceof Error ? error.message : 'Unable to save batch to cloud queue.';
    notifyQueueChange();
    throw error;
  }
}

export async function updateImportQueueItem(
  id: string,
  patch: ImportQueueUpdatePatch,
): Promise<ImportQueueItem | null> {
  const currentList = readLocalItems();
  const existing = currentList.find((item) => item.id === id);
  if (!existing) return null;

  const user = getEffectiveUser();
  const patchKeys = Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== undefined);
  const isArchiveToggleOnly =
    patchKeys.length === 1 &&
    patchKeys[0] === 'status' &&
    (patch.status === 'archived' || patch.status === 'imported');
  const canUpdate = isArchiveToggleOnly
    ? canArchiveImportQueueItem(existing, user)
    : canModifyImportQueueItem(existing, user);
  if (!existing.localOnly && !canUpdate) {
    throw new Error('You do not have permission to edit this queued book.');
  }

  const now = Math.max(existing.createdAt, Date.now());
  const nextStatus = patch.status !== undefined ? patch.status : existing.status;
  const isTerminalStatus = nextStatus === 'imported' || nextStatus === 'archived';
  const nextPinned = isTerminalStatus
    ? false
    : patch.pinned !== undefined
      ? patch.pinned
      : Boolean(existing.pinned);
  const nextPinnedAt = nextPinned
    ? patch.pinnedAt !== undefined
      ? patch.pinnedAt
      : patch.pinned === true
        ? now
        : (existing.pinnedAt ?? now)
    : undefined;

  const nextRaw = {
    ...existing,
    title: patch.title !== undefined ? patch.title : existing.title,
    author: patch.author !== undefined ? patch.author : existing.author,
    year: patch.year !== undefined ? patch.year : existing.year,
    genre: patch.genre !== undefined ? patch.genre : existing.genre,
    priority: patch.priority !== undefined ? patch.priority : existing.priority,
    status: nextStatus,
    sourceUrl: patch.sourceUrl !== undefined ? patch.sourceUrl : existing.sourceUrl,
    notes: patch.notes !== undefined ? patch.notes : existing.notes,
    importedNovelId:
      patch.importedNovelId !== undefined
        ? patch.importedNovelId
        : existing.importedNovelId,
    wikidataId:
      patch.wikidataId !== undefined
        ? patch.wikidataId
        : existing.wikidataId,
    openLibraryWorkId:
      patch.openLibraryWorkId !== undefined
        ? patch.openLibraryWorkId
        : existing.openLibraryWorkId,
    pinned: nextPinned || undefined,
    pinnedAt: nextPinnedAt,
    updatedAt: now,
  };

  const sanitized = sanitizeImportQueueItem(nextRaw, {
    forceLocalOnly: Boolean(existing.localOnly),
  });
  if (!sanitized) {
    throw new Error('Book title and author cannot be empty.');
  }

  writeLocalItems(
    currentList.map((item) => (item.id === id ? sanitized : item)),
  );
  notifyQueueChange();

  if (existing.localOnly) {
    if (user && user.emailVerified) {
      const promoted: ImportQueueItem = {
        ...sanitized,
        createdByUid: user.uid,
        localOnly: false,
      };
      try {
        const ok = await pushItemToFirestore(promoted, 'create');
        if (ok) {
          writeLocalItems(
            readLocalItems().map((item) => (item.id === id ? promoted : item)),
          );
          notifyQueueChange();
          return promoted;
        }
      } catch {
        // Keep local copy
      }
    }
    return sanitized;
  }

  await pushItemToFirestore(sanitized, 'update');
  return sanitized;
}

export async function togglePinImportQueueItem(id: string): Promise<ImportQueueItem | null> {
  const existing = readLocalItems().find((item) => item.id === id);
  if (!existing) return null;
  const nextPinned = !existing.pinned;
  return updateImportQueueItem(id, {
    pinned: nextPinned,
    pinnedAt: nextPinned ? Date.now() : undefined,
  });
}

export async function archiveImportQueueItem(id: string): Promise<ImportQueueItem | null> {
  return updateImportQueueItem(id, { status: 'archived' });
}

export async function unarchiveImportQueueItem(id: string): Promise<ImportQueueItem | null> {
  return updateImportQueueItem(id, { status: 'imported' });
}

export async function deleteImportQueueItem(id: string): Promise<void> {
  const currentList = readLocalItems();
  const existing =
    currentList.find((item) => item.id === id) ??
    lastCloudItems?.find((item) => item.id === id);
  if (!existing) return;

  const user = getEffectiveUser();
  const existsInCloud = Boolean(
    !existing.localOnly || lastCloudItems?.some((item) => item.id === id),
  );
  if (existsInCloud && !canDeleteImportQueueItem(existing, user)) {
    throw new Error('You do not have permission to remove this queued book.');
  }
  if (existsInCloud && isNavigatorOffline()) {
    throw new Error('Cannot remove a synced queue item while offline. Reconnect and try again.');
  }

  addDeletedId(id);
  addDeletedBookKey(existing.title, existing.author);
  writeLocalItems(currentList.filter((item) => item.id !== id));
  if (lastCloudItems) {
    lastCloudItems = lastCloudItems.filter((item) => item.id !== id);
  }
  notifyQueueChange();

  if (!user || !user.emailVerified) {
    return;
  }

  inFlightCloudDeletes.add(id);
  try {
    const res = await apiFetch(`/api/import-queue/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(errData?.error || `Failed to remove book from cloud queue (${res.status}).`);
    }
  } catch (error) {
    if (!existsInCloud) {
      // Purely local item that never existed in Neon — keep it deleted locally.
      return;
    }
    // Restore local item if cloud delete did not succeed so UI stays faithful to Neon
    removeDeletedId(id);
    removeDeletedBookKey(existing.title, existing.author);
    if (lastCloudItems) {
      lastCloudItems = [existing, ...lastCloudItems];
      writeLocalItems(mergeCloudAndLocalItems(lastCloudItems, [existing, ...readLocalItems()]));
    } else {
      writeLocalItems([existing, ...readLocalItems()]);
    }
    notifyQueueChange();
    if (isNavigatorOffline() || isOfflineFirestoreError(error)) {
      throw new Error('Unable to remove this book from the cloud queue while offline.');
    }
    throw error;
  } finally {
    inFlightCloudDeletes.delete(id);
  }
}

export async function deleteImportQueueItems(
  ids: string[],
): Promise<{ removedIds: string[] }> {
  const uniqueIds = Array.from(
    new Set(ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)),
  );
  if (uniqueIds.length === 0) return { removedIds: [] };

  const currentList = readLocalItems();
  const localById = new Map(currentList.map((item) => [item.id, item]));
  const cloudById = new Map((lastCloudItems || []).map((item) => [item.id, item]));

  const targets: Array<{ item: ImportQueueItem; existsInCloud: boolean }> = [];
  for (const id of uniqueIds) {
    const existing = localById.get(id) ?? cloudById.get(id);
    if (!existing) continue;
    const existsInCloud = Boolean(!existing.localOnly || cloudById.has(id));
    targets.push({ item: existing, existsInCloud });
  }
  if (targets.length === 0) return { removedIds: [] };

  const user = getEffectiveUser();
  const cloudTargets = targets.filter((t) => t.existsInCloud);
  for (const t of cloudTargets) {
    if (!canDeleteImportQueueItem(t.item, user)) {
      throw new Error('You do not have permission to remove one or more selected queued books.');
    }
  }
  if (cloudTargets.length > 0 && isNavigatorOffline()) {
    throw new Error('Cannot remove synced queue items while offline. Reconnect and try again.');
  }

  const targetIdSet = new Set(targets.map((t) => t.item.id));
  for (const t of targets) {
    addDeletedId(t.item.id);
    addDeletedBookKey(t.item.title, t.item.author);
  }
  writeLocalItems(currentList.filter((item) => !targetIdSet.has(item.id)));
  if (lastCloudItems) {
    lastCloudItems = lastCloudItems.filter((item) => !targetIdSet.has(item.id));
  }
  notifyQueueChange();

  if (!user || !user.emailVerified || cloudTargets.length === 0) {
    return { removedIds: targets.map((t) => t.item.id) };
  }

  const CHUNK_SIZE = 400;
  const succeededIds = new Set<string>(
    targets.filter((t) => !t.existsInCloud).map((t) => t.item.id),
  );
  const failedTargets: ImportQueueItem[] = [];
  let lastError: unknown = null;

  for (let i = 0; i < cloudTargets.length; i += CHUNK_SIZE) {
    const chunk = cloudTargets.slice(i, i + CHUNK_SIZE);
    for (const t of chunk) {
      inFlightCloudDeletes.add(t.item.id);
    }
    try {
      const res = await apiFetch('/api/import-queue/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: chunk.map((t) => t.item.id) }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(
          errData?.error || `Failed to remove selected books from cloud queue (${res.status}).`,
        );
      }
      for (const t of chunk) {
        succeededIds.add(t.item.id);
      }
    } catch (error) {
      lastError = error;
      for (const t of chunk) {
        failedTargets.push(t.item);
      }
    } finally {
      for (const t of chunk) {
        inFlightCloudDeletes.delete(t.item.id);
      }
    }
  }

  if (failedTargets.length > 0) {
    for (const item of failedTargets) {
      removeDeletedId(item.id);
      removeDeletedBookKey(item.title, item.author);
    }
    if (lastCloudItems) {
      lastCloudItems = [...failedTargets, ...lastCloudItems];
      writeLocalItems(
        mergeCloudAndLocalItems(lastCloudItems, [...failedTargets, ...readLocalItems()]),
      );
    } else {
      writeLocalItems([...failedTargets, ...readLocalItems()]);
    }
    notifyQueueChange();
    if (isNavigatorOffline() || isOfflineFirestoreError(lastError)) {
      throw new Error('Unable to remove selected books from the cloud queue while offline.');
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('Unable to remove selected books from the cloud queue.');
  }

  return { removedIds: Array.from(succeededIds) };
}

const BOOK_KEY_CACHE_LIMIT = 8000;
const primaryBookTitleCache = new Map<string, string>();

interface ParsedAuthorInfo {
  norm: string;
  compact: string;
  tokens: string[];
  surnames: string[];
  surnameSet: Set<string>;
  isGeneric: boolean;
  hasMultiAuthorPunct: boolean;
}

const parsedAuthorCache = new Map<string, ParsedAuthorInfo>();

const AUTHOR_PARTICLES = new Set([
  'von',
  'van',
  'der',
  'den',
  'del',
  'della',
  'de',
  'la',
  'le',
  'da',
  'di',
  'du',
  'st',
  'saint',
  'jr',
  'sr',
  'ii',
  'iii',
]);

function extractPrimaryBookTitle(title: string): string {
  const cached = primaryBookTitleCache.get(title);
  if (cached !== undefined) return cached;
  const withoutParens = title.replace(/\s*\([^)]*\)/g, ' ');
  const beforeSubtitle = withoutParens.split(/\s*(?::|—|–|\s-\s)\s*/)[0] ?? withoutParens;
  const withoutPartSuffix = beforeSubtitle.replace(
    /,?\s+(?:part|book|volume|vol\.?|tome)\s+(?:one|two|three|four|five|first|second|third|\d+|[ivx]+)\b.*$/i,
    '',
  );
  const result = normalizeBookComparisonKey(withoutPartSuffix);
  if (primaryBookTitleCache.size >= BOOK_KEY_CACHE_LIMIT) {
    primaryBookTitleCache.clear();
  }
  primaryBookTitleCache.set(title, result);
  return result;
}

const GENERIC_AUTHOR_KEYS = new Set([
  'unknown',
  'unknown author',
  'anonymous',
  'traditional',
  'various',
  'various authors',
  'multiple authors',
  'ancient vedic sages',
  'folklore',
  'folk tale',
  'folktale',
  'wikisource public domain',
  'wikisource',
  'public domain',
  'project gutenberg',
  'internet archive',
  'standard ebooks',
]);

function getParsedAuthorInfo(author: string): ParsedAuthorInfo {
  const cached = parsedAuthorCache.get(author);
  if (cached) return cached;

  const withoutParens = author.replace(/\([^)]*\)/g, ' ');
  const norm = normalizeBookComparisonKey(withoutParens);
  const compact = norm.replace(/\s+/g, '');
  const tokens = norm ? norm.split(' ').filter(Boolean) : [];
  const cleaned = withoutParens
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const segments = cleaned.split(/\s*(?:&|,|;|\band\b)\s*/i);
  const surnames: string[] = [];
  for (const segment of segments) {
    const ofIndex = segment.search(/\bof\b/i);
    const primarySegment = ofIndex > 0 ? segment.slice(0, ofIndex) : segment;
    const primaryTokens = primarySegment
      .replace(/['’`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !AUTHOR_PARTICLES.has(t));
    if (primaryTokens.length > 0) {
      surnames.push(primaryTokens[primaryTokens.length - 1]);
    } else {
      const segTokens = segment
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !AUTHOR_PARTICLES.has(t));
      if (segTokens.length > 0) {
        surnames.push(segTokens[segTokens.length - 1]);
      }
    }
  }

  const uniqueSurnames = Array.from(new Set(surnames));
  const info: ParsedAuthorInfo = {
    norm,
    compact,
    tokens,
    surnames: uniqueSurnames,
    surnameSet: new Set(uniqueSurnames),
    isGeneric: !norm || GENERIC_AUTHOR_KEYS.has(norm),
    hasMultiAuthorPunct: author.includes('&') || author.includes(','),
  };
  if (parsedAuthorCache.size >= BOOK_KEY_CACHE_LIMIT) {
    parsedAuthorCache.clear();
  }
  parsedAuthorCache.set(author, info);
  return info;
}

function normalizeAuthorKey(author: string): string {
  return getParsedAuthorInfo(author).norm;
}

function extractAuthorSurnames(author: string): string[] {
  return getParsedAuthorInfo(author).surnames;
}

function isGenericOrMissingAuthor(author: string): boolean {
  return getParsedAuthorInfo(author).isGeneric;
}

const AUTHOR_HONORIFIC_TOKENS = new Set([
  'saint',
  'st',
  'sir',
  'lady',
  'lord',
  'dr',
  'fr',
  'rev',
  'pope',
  'emperor',
  'king',
  'queen',
]);

function stripAuthorHonorificsAndToponym(tokens: string[]): string[] {
  let start = 0;
  while (start < tokens.length && AUTHOR_HONORIFIC_TOKENS.has(tokens[start])) {
    start++;
  }
  let end = tokens.length;
  const ofIdx = tokens.indexOf('of', start);
  if (ofIdx > start) {
    end = ofIdx;
  }
  return tokens.slice(start, end);
}

function firstNamesConflictFromTokens(tokensA: string[], tokensB: string[]): boolean {
  const cleanA = stripAuthorHonorificsAndToponym(tokensA);
  const cleanB = stripAuthorHonorificsAndToponym(tokensB);
  if (cleanA.length < 2 || cleanB.length < 2) return false;
  const firstA = cleanA[0];
  const firstB = cleanB[0];
  if (firstA === firstB) return false;
  // Allow single-letter initial match (e.g. "F. Scott Fitzgerald" vs "Francis Scott Fitzgerald")
  if (firstA.length === 1 && firstB.startsWith(firstA)) return false;
  if (firstB.length === 1 && firstA.startsWith(firstB)) return false;
  return true;
}

function authorsLikelyMatchInfo(a: ParsedAuthorInfo, b: ParsedAuthorInfo): boolean {
  if (!a.norm || !b.norm) return false;
  if (a.norm === b.norm || a.norm.includes(b.norm) || b.norm.includes(a.norm)) {
    return true;
  }
  if (a.compact === b.compact) return true;

  let sharedSurname = false;
  for (let i = 0; i < a.surnames.length; i++) {
    if (b.surnameSet.has(a.surnames[i])) {
      sharedSurname = true;
      break;
    }
  }
  if (!sharedSurname) return false;

  // Prevent distinct authors sharing a surname (e.g. "Charlotte Brontë" vs "Emily Brontë",
  // "Henry James" vs "William James") from matching when both specify different first names.
  if (
    !a.hasMultiAuthorPunct &&
    !b.hasMultiAuthorPunct &&
    firstNamesConflictFromTokens(a.tokens, b.tokens)
  ) {
    return false;
  }

  return true;
}

function authorsLikelyMatch(authorA: string, authorB: string): boolean {
  return authorsLikelyMatchInfo(getParsedAuthorInfo(authorA), getParsedAuthorInfo(authorB));
}

const SEQUEL_OR_EDITION_MARKER_REGEX =
  /\b(second|third|fourth|fifth|part\s*(?:two|three|ii|iii|2|3)|volume\s*(?:two|ii|2)|book\s*(?:two|ii|2)|vol\s*(?:ii|2)|sequel|return)\b/i;

function hasConflictingSequelMarker(titleA: string, titleB: string): boolean {
  const matchA = titleA.match(SEQUEL_OR_EDITION_MARKER_REGEX)?.[0]?.toLowerCase() ?? '';
  const matchB = titleB.match(SEQUEL_OR_EDITION_MARKER_REGEX)?.[0]?.toLowerCase() ?? '';
  return matchA !== matchB;
}

function stripLeadingAuthorPossessive(titleKey: string, author: string): string {
  const surnames = extractAuthorSurnames(author);
  for (const surname of surnames) {
    const possessivePrefix = `${surname}s `;
    if (titleKey.startsWith(possessivePrefix)) {
      return titleKey.slice(possessivePrefix.length).trim();
    }
  }
  return titleKey;
}

const NUMERAL_OR_ROMAN_TOKEN_REGEX =
  /\b(?:\d+|i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii)\b/gi;

function extractNumeralSignature(normalizedTitle: string): string {
  const matches = normalizedTitle.match(NUMERAL_OR_ROMAN_TOKEN_REGEX);
  if (!matches) return '';
  return matches.map((m) => m.toLowerCase()).join(' ');
}

function boundedLevenshtein(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  let prev = new Array<number>(lenB + 1);
  let curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenB];
}

function isSameAuthorTransliterationOrSpellingVariant(
  primaryA: string,
  primaryB: string,
): boolean {
  const minLen = Math.min(primaryA.length, primaryB.length);
  const maxLen = Math.max(primaryA.length, primaryB.length);
  if (minLen < 6) return false;

  // Never fuzzy-match titles with different numbers or Roman numerals
  // (e.g. "Henry IV" vs "Henry V", "Richard II" vs "Richard III", "Part 1" vs "Part 2").
  if (extractNumeralSignature(primaryA) !== extractNumeralSignature(primaryB)) {
    return false;
  }

  // Compound-word spacing variants (e.g. "Sea Gull" vs "Seagull")
  const compactA = primaryA.replace(/\s+/g, '');
  const compactB = primaryB.replace(/\s+/g, '');
  if (compactA === compactB) {
    return true;
  }

  if (minLen < 7) return false;

  const wordsA = primaryA.split(' ');
  const wordsB = primaryB.split(' ');

  // Require matching word count (or compact near-match) so distinct shorter/longer titles don't collide
  if (wordsA.length !== wordsB.length) {
    return false;
  }

  const maxAllowedDist = maxLen >= 11 ? 2 : 1;
  const dist = boundedLevenshtein(primaryA, primaryB, maxAllowedDist);
  if (dist > maxAllowedDist) return false;

  // For single-word titles, require longer length and small relative edit ratio
  if (wordsA.length === 1) {
    return maxLen >= 8 && dist === 1;
  }

  // For multi-word titles, require dist <= 2 (for len >= 11) or 1 (for len >= 7),
  // and ensure no very short word (<= 3 chars) was completely swapped for a different short word
  // while keeping edit ratio tight (e.g. "Hadji Murad" vs "Hadji Murat", "Death of Ivan Ilyich" vs "Death of Ivan Ilych").
  for (let i = 0; i < wordsA.length; i++) {
    if (wordsA[i] !== wordsB[i] && Math.min(wordsA[i].length, wordsB[i].length) <= 2) {
      return false;
    }
  }

  return dist / maxLen <= 0.19;
}

export function titlesMatchForSameAuthor(
  titleA: string,
  titleB: string,
  authorA: string,
  authorB: string,
): boolean {
  if (hasConflictingSequelMarker(titleA, titleB)) return false;

  const primaryA = stripLeadingAuthorPossessive(
    extractPrimaryBookTitle(titleA),
    authorA || authorB,
  );
  const primaryB = stripLeadingAuthorPossessive(
    extractPrimaryBookTitle(titleB),
    authorB || authorA,
  );

  if (!primaryA || !primaryB) return false;
  if (primaryA === primaryB && primaryA.length >= 2) {
    return true;
  }

  if (isSameAuthorTransliterationOrSpellingVariant(primaryA, primaryB)) {
    return true;
  }

  const shorter = primaryA.length <= primaryB.length ? primaryA : primaryB;
  const longer = primaryA.length <= primaryB.length ? primaryB : primaryA;
  if (shorter.length < 4) return false;

  // Match whole-word prefix or suffix containment (e.g. "Faust" vs "Faust Part One" or "Doctor Faustus" vs "Tragical History of Doctor Faustus")
  return (
    longer.startsWith(`${shorter} `) ||
    longer.endsWith(` ${shorter}`)
  );
}

interface IndexedNovelEntry {
  novel: NovelMetadata;
  normTitle: string;
  authorInfo: ParsedAuthorInfo;
}

interface IndexedNovelsCatalog {
  length: number;
  entries: IndexedNovelEntry[];
  byWikidataId: Map<string, NovelMetadata>;
  byOpenLibraryWorkId: Map<string, NovelMetadata>;
  byTitle: Map<string, IndexedNovelEntry[]>;
  bySurname: Map<string, IndexedNovelEntry[]>;
  fallbackEntries: IndexedNovelEntry[];
}

const indexedNovelsCache = new WeakMap<NovelMetadata[], IndexedNovelsCatalog>();

function getIndexedNovelsCatalog(novels: NovelMetadata[]): IndexedNovelsCatalog {
  const cached = indexedNovelsCache.get(novels);
  if (cached && cached.length === novels.length) {
    return cached;
  }

  const entries: IndexedNovelEntry[] = [];
  const byWikidataId = new Map<string, NovelMetadata>();
  const byOpenLibraryWorkId = new Map<string, NovelMetadata>();
  const byTitle = new Map<string, IndexedNovelEntry[]>();
  const bySurname = new Map<string, IndexedNovelEntry[]>();
  const fallbackEntries: IndexedNovelEntry[] = [];

  for (const novel of novels) {
    const qid = normalizeWikidataId(novel.wikidataId);
    if (qid && !byWikidataId.has(qid)) {
      byWikidataId.set(qid, novel);
    }
    const olWorkId = normalizeOpenLibraryWorkId(novel.openLibraryWorkId);
    if (olWorkId && !byOpenLibraryWorkId.has(olWorkId)) {
      byOpenLibraryWorkId.set(olWorkId, novel);
    }

    const normTitle = normalizeBookComparisonKey(novel.title);
    const authorInfo = getParsedAuthorInfo(novel.author);
    const entry: IndexedNovelEntry = { novel, normTitle, authorInfo };
    entries.push(entry);

    if (normTitle) {
      let bucket = byTitle.get(normTitle);
      if (!bucket) {
        bucket = [];
        byTitle.set(normTitle, bucket);
      }
      bucket.push(entry);
    }

    if (authorInfo.surnames.length === 0 || authorInfo.isGeneric) {
      fallbackEntries.push(entry);
    } else {
      for (const surname of authorInfo.surnames) {
        let bucket = bySurname.get(surname);
        if (!bucket) {
          bucket = [];
          bySurname.set(surname, bucket);
        }
        bucket.push(entry);
      }
    }
  }

  const built: IndexedNovelsCatalog = {
    length: novels.length,
    entries,
    byWikidataId,
    byOpenLibraryWorkId,
    byTitle,
    bySurname,
    fallbackEntries,
  };
  indexedNovelsCache.set(novels, built);
  return built;
}

export function findMatchingLibraryNovel(
  title: string,
  author: string,
  novels: NovelMetadata[],
  authorityIds?: WorkAuthorityIds | null,
): NovelMetadata | null {
  const catalog = getIndexedNovelsCatalog(novels);

  // 1. O(1) canonical work-level authority ID match (Wikidata QID -> Open Library Work ID)
  if (authorityIds) {
    const qid = normalizeWikidataId(authorityIds.wikidataId);
    if (qid) {
      const exactByWikidata = catalog.byWikidataId.get(qid);
      if (exactByWikidata) return exactByWikidata;
    }
    const olWorkId = normalizeOpenLibraryWorkId(authorityIds.openLibraryWorkId);
    if (olWorkId) {
      const exactByOpenLibrary = catalog.byOpenLibraryWorkId.get(olWorkId);
      if (exactByOpenLibrary && !workAuthorityIdsConflict(authorityIds, exactByOpenLibrary)) {
        return exactByOpenLibrary;
      }
    }
  }

  // 2. Fallback to normalized title + author matching
  const normTitle = normalizeBookComparisonKey(title);
  if (!normTitle || normTitle.length < 2) return null;
  const authorInfo = getParsedAuthorInfo(author);
  const authorUnspecified = authorInfo.isGeneric;

  const candidates = new Set<IndexedNovelEntry>();
  const titleMatches = catalog.byTitle.get(normTitle);
  if (titleMatches) {
    for (const entry of titleMatches) candidates.add(entry);
  }
  if (authorInfo.surnames.length === 0 || authorUnspecified) {
    // Only need full scan when author has no 4+ char surname (e.g. "Poe", "Lao Tzu")
    if (authorInfo.norm && !authorUnspecified) {
      for (const entry of catalog.entries) candidates.add(entry);
    }
  } else {
    for (const surname of authorInfo.surnames) {
      const surnameMatches = catalog.bySurname.get(surname);
      if (surnameMatches) {
        for (const entry of surnameMatches) candidates.add(entry);
      }
    }
    for (const entry of catalog.fallbackEntries) candidates.add(entry);
  }

  for (const { novel, normTitle: novelTitle, authorInfo: novelAuthorInfo } of candidates) {
    if (authorityIds && workAuthorityIdsConflict(authorityIds, novel)) {
      continue;
    }
    const sameAuthor = authorsLikelyMatchInfo(authorInfo, novelAuthorInfo);
    const compatibleAuthor =
      sameAuthor || authorUnspecified || novelAuthorInfo.isGeneric;

    if (
      novelTitle === normTitle &&
      compatibleAuthor &&
      (normTitle.length >= 3 || sameAuthor)
    ) {
      return novel;
    }

    if (
      sameAuthor &&
      titlesMatchForSameAuthor(title, novel.title, author, novel.author)
    ) {
      return novel;
    }
  }

  return null;
}

export function findDuplicateQueueItem(
  title: string,
  author: string,
  items: ImportQueueItem[],
  excludeId?: string,
  authorityIds?: WorkAuthorityIds | null,
): ImportQueueItem | null {
  // 1. Canonical work-level authority ID match
  if (hasWorkAuthorityId(authorityIds)) {
    for (const item of items) {
      if (excludeId && item.id === excludeId) continue;
      if (workAuthorityIdsMatch(authorityIds, item)) {
        return item;
      }
    }
  }

  // 2. Fallback to normalized title + author matching
  const normTitle = normalizeBookComparisonKey(title);
  if (!normTitle || normTitle.length < 2) return null;
  const authorInfo = getParsedAuthorInfo(author);
  const normAuthor = authorInfo.norm;

  for (const item of items) {
    if (excludeId && item.id === excludeId) continue;
    if (authorityIds && workAuthorityIdsConflict(authorityIds, item)) {
      continue;
    }
    const itemTitle = normalizeBookComparisonKey(item.title);
    const itemAuthorInfo = getParsedAuthorInfo(item.author);
    const itemAuthor = itemAuthorInfo.norm;
    const matchedAuthor =
      normAuthor && itemAuthor
        ? authorsLikelyMatchInfo(authorInfo, itemAuthorInfo)
        : false;
    const sameAuthor = !normAuthor || !itemAuthor || matchedAuthor;

    if (itemTitle === normTitle && sameAuthor) {
      return item;
    }
    if (
      matchedAuthor &&
      titlesMatchForSameAuthor(title, item.title, author, item.author)
    ) {
      return item;
    }
  }
  return null;
}

export function buildImportSkillPrompt(
  item: Pick<ImportQueueItem, 'title' | 'author' | 'year' | 'sourceUrl' | 'notes'>,
): string {
  const parts = [`import ${item.title.trim()} by ${item.author.trim()} using the import skill`];
  if (item.year?.trim()) {
    parts.push(`(${item.year.trim()})`);
  }
  const extras: string[] = [];
  if (item.sourceUrl?.trim()) {
    extras.push(`Source: ${item.sourceUrl.trim()}`);
  }
  if (item.notes?.trim()) {
    extras.push(`Notes: ${item.notes.trim()}`);
  }
  return extras.length > 0 ? `${parts.join(' ')}\n${extras.join('\n')}` : parts.join(' ');
}

const AUTHOR_CACHE_STORAGE_KEY = 'author_bibliographies_cache_v2';

/**
 * Builds a map of novel.id -> exact description note from the user's Import Queue
 * and cached Import Queue "By Author" bibliographies.
 */
export function buildImportQueueNotesByNovelId(
  novels: NovelMetadata[],
  queueItems: ImportQueueItem[],
): Record<string, string> {
  const result: Record<string, string> = {};
  if (novels.length === 0) return result;

  const novelById = new Map<string, NovelMetadata>();
  for (const n of novels) novelById.set(n.id, n);

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(AUTHOR_CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const entry of Object.values(parsed as Record<string, any>)) {
            if (
              !entry ||
              typeof entry !== 'object' ||
              typeof entry.canonicalAuthor !== 'string' ||
              !Array.isArray(entry.works)
            ) {
              continue;
            }
            const canonicalAuthor = entry.canonicalAuthor.trim();
            for (const work of entry.works) {
              if (!work || typeof work !== 'object') continue;
              const title = typeof work.title === 'string' ? work.title.trim() : '';
              const notes = typeof work.notes === 'string' ? cleanImportQueueNote(work.notes) : '';
              if (!title || !isMeaningfulImportQueueNote(notes)) continue;
              const matched = findMatchingLibraryNovel(title, canonicalAuthor, novels);
              if (matched && !result[matched.id]) {
                result[matched.id] = notes;
              }
            }
          }
        }
      }
    } catch {
      // Ignore storage read / JSON errors
    }
  }

  for (const item of queueItems) {
    const cleaned = cleanImportQueueNote(item.notes);
    if (!isMeaningfulImportQueueNote(cleaned)) continue;
    const matched =
      (item.importedNovelId ? novelById.get(item.importedNovelId) ?? null : null) ??
      findMatchingLibraryNovel(
        item.title,
        item.author,
        novels,
        extractWorkAuthorityIds(item),
      );
    if (matched && matched.id !== 'hugo-and-nebula-masters') {
      result[matched.id] = cleaned;
    }
  }

  return result;
}

