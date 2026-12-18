import type { NovelMetadata } from '../types';
import { getRelatedNovels } from '../components/RelatedBooksSection';
import { resolveBackendUrl } from '../lib/platform';

export type BookInterestSignalType = 'card-flip' | 'title-open' | 'reading-open';

export interface BookInterestEvent {
  novelId: string;
  type: BookInterestSignalType;
  timestamp: number;
}

export interface SemanticSeedRecommendation {
  novelId: string;
  reason: string;
}

export interface WantToReadRecommendation {
  novel: NovelMetadata;
  score: number;
  reason: string;
  seedNovelId: string;
  seedNovelTitle: string;
  signalType: BookInterestSignalType;
  sourceLabel: string;
}

const EVENTS_STORAGE_PREFIX = 'novel_navigator_book_interest_v1:';
const DISMISSED_STORAGE_PREFIX = 'novel_navigator_wtr_dismissed_recs_v1:';
const MAX_STORED_EVENTS = 60;
const CARD_FLIP_DEDUPE_WINDOW_MS = 30_000;
const OPEN_DEDUPE_WINDOW_MS = 10_000;
const RECENCY_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

export const SIGNAL_WEIGHTS: Record<BookInterestSignalType, number> = {
  'card-flip': 1.0,
  'title-open': 2.2,
  'reading-open': 3.5,
};

let activeUserScope: string = 'guest';
const listeners = new Set<() => void>();
const semanticRecsCache = new Map<string, SemanticSeedRecommendation[]>();
const semanticInFlight = new Map<string, Promise<SemanticSeedRecommendation[]>>();

function getEventsStorageKey(scope: string = activeUserScope): string {
  return `${EVENTS_STORAGE_PREFIX}${scope}`;
}

function getDismissedStorageKey(scope: string = activeUserScope): string {
  return `${DISMISSED_STORAGE_PREFIX}${scope}`;
}

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore individual subscriber errors
    }
  });
}

function readJsonArray<T>(key: string): T[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeJsonArray<T>(key: string, items: T[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function setActiveBookInterestUser(uid: string | null): void {
  const nextScope = uid && uid.trim().length > 0 ? uid.trim() : 'guest';
  if (nextScope === activeUserScope) return;
  activeUserScope = nextScope;
  notifyListeners();
}

export function getActiveBookInterestUser(): string {
  return activeUserScope;
}

export function subscribeToBookInterest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBookInterestEvents(): BookInterestEvent[] {
  const raw = readJsonArray<unknown>(getEventsStorageKey());
  const valid: BookInterestEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    if (
      typeof candidate.novelId === 'string' &&
      candidate.novelId.trim().length > 0 &&
      (candidate.type === 'card-flip' ||
        candidate.type === 'title-open' ||
        candidate.type === 'reading-open') &&
      typeof candidate.timestamp === 'number' &&
      Number.isFinite(candidate.timestamp)
    ) {
      valid.push({
        novelId: candidate.novelId,
        type: candidate.type,
        timestamp: candidate.timestamp,
      });
    }
  }
  return valid;
}

export function recordBookInterest(
  novelId: string,
  type: BookInterestSignalType,
  now: number = Date.now(),
): void {
  const cleanId = typeof novelId === 'string' ? novelId.trim() : '';
  if (!cleanId) return;

  const existing = getBookInterestEvents();
  const dedupeWindow =
    type === 'card-flip' ? CARD_FLIP_DEDUPE_WINDOW_MS : OPEN_DEDUPE_WINDOW_MS;

  // Avoid inflating score when the exact same novel+signal fires repeatedly within a short window
  const recentDuplicate = existing.find(
    (ev) =>
      ev.novelId === cleanId &&
      ev.type === type &&
      Math.abs(now - ev.timestamp) < dedupeWindow,
  );
  if (recentDuplicate) {
    return;
  }

  const next: BookInterestEvent[] = [
    { novelId: cleanId, type, timestamp: now },
    ...existing,
  ].slice(0, MAX_STORED_EVENTS);

  writeJsonArray(getEventsStorageKey(), next);
  notifyListeners();
}

export function clearBookInterestEvents(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(getEventsStorageKey());
    }
  } catch {
    // Ignore storage errors
  }
  notifyListeners();
}

export function getDismissedWantToReadRecommendations(): string[] {
  const raw = readJsonArray<unknown>(getDismissedStorageKey());
  return raw.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
}

export function dismissWantToReadRecommendation(novelId: string): void {
  const cleanId = typeof novelId === 'string' ? novelId.trim() : '';
  if (!cleanId) return;
  const existing = getDismissedWantToReadRecommendations();
  if (existing.includes(cleanId)) return;
  const next = [cleanId, ...existing].slice(0, 100);
  writeJsonArray(getDismissedStorageKey(), next);
  notifyListeners();
}

export function clearDismissedWantToReadRecommendations(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(getDismissedStorageKey());
    }
  } catch {
    // Ignore storage errors
  }
  notifyListeners();
}

export interface WeightedInterestSeed {
  novelId: string;
  weight: number;
  dominantSignal: BookInterestSignalType;
  latestTimestamp: number;
}

export function aggregateInterestSeeds(
  events: BookInterestEvent[],
  now: number = Date.now(),
  maxSeeds: number = 5,
): WeightedInterestSeed[] {
  if (!events.length) return [];

  const byNovel = new Map<
    string,
    {
      rawWeight: number;
      eventCount: number;
      bestSignalPriority: number;
      dominantSignal: BookInterestSignalType;
      latestTimestamp: number;
    }
  >();

  for (const ev of events) {
    const ageMs = Math.max(0, now - ev.timestamp);
    const decay = Math.pow(0.5, ageMs / RECENCY_HALF_LIFE_MS);
    const baseWeight = SIGNAL_WEIGHTS[ev.type] ?? 1;
    const entry = byNovel.get(ev.novelId);

    if (!entry) {
      byNovel.set(ev.novelId, {
        rawWeight: baseWeight * decay,
        eventCount: 1,
        bestSignalPriority: baseWeight,
        dominantSignal: ev.type,
        latestTimestamp: ev.timestamp,
      });
    } else {
      // Diminishing returns on repeated interactions with the same book
      const diminishingFactor = 1 / Math.sqrt(entry.eventCount + 1);
      entry.rawWeight += baseWeight * decay * diminishingFactor;
      entry.eventCount += 1;
      if (ev.timestamp > entry.latestTimestamp) {
        entry.latestTimestamp = ev.timestamp;
      }
      if (baseWeight > entry.bestSignalPriority) {
        entry.bestSignalPriority = baseWeight;
        entry.dominantSignal = ev.type;
      }
    }
  }

  return Array.from(byNovel.entries())
    .map(([novelId, info]) => ({
      novelId,
      weight: info.rawWeight,
      dominantSignal: info.dominantSignal,
      latestTimestamp: info.latestTimestamp,
    }))
    .sort((a, b) => {
      if (Math.abs(b.weight - a.weight) > 1e-6) return b.weight - a.weight;
      return b.latestTimestamp - a.latestTimestamp;
    })
    .slice(0, maxSeeds);
}

export function formatSignalSourceLabel(
  signalType: BookInterestSignalType,
  seedTitle: string,
): string {
  const shortTitle =
    seedTitle.length > 28 ? `${seedTitle.slice(0, 27).trimEnd()}…` : seedTitle;
  switch (signalType) {
    case 'reading-open':
      return `Because you opened ${shortTitle}`;
    case 'title-open':
      return `Because you viewed ${shortTitle}`;
    case 'card-flip':
      return `Because you flipped ${shortTitle}`;
  }
}

export function getCachedSemanticSeedRecommendations(
  seedNovelId: string,
): SemanticSeedRecommendation[] | undefined {
  return semanticRecsCache.get(seedNovelId);
}

export async function fetchSemanticSeedRecommendations(
  seedNovelId: string,
): Promise<SemanticSeedRecommendation[]> {
  const cached = semanticRecsCache.get(seedNovelId);
  if (cached) return cached;

  const pending = semanticInFlight.get(seedNovelId);
  if (pending) return pending;

  const promise = fetch(
    resolveBackendUrl(`/api/related-novels/${encodeURIComponent(seedNovelId)}`),
  )
    .then(async (res) => {
      if (!res.ok) return [];
      const data = await res.json().catch(() => null);
      if (!data || !Array.isArray(data.imported)) return [];
      const items: SemanticSeedRecommendation[] = [];
      for (const item of data.imported) {
        if (item && typeof item.novelId === 'string' && item.novelId.trim()) {
          items.push({
            novelId: item.novelId.trim(),
            reason:
              typeof item.reason === 'string' && item.reason.trim()
                ? item.reason.trim()
                : 'Thematic Match',
          });
        }
      }
      if (!data.fallback && items.length > 0) {
        semanticRecsCache.set(seedNovelId, items);
      }
      return items;
    })
    .catch(() => [])
    .finally(() => {
      semanticInFlight.delete(seedNovelId);
    });

  semanticInFlight.set(seedNovelId, promise);
  return promise;
}

export function computeWantToReadRecommendations(params: {
  events: BookInterestEvent[];
  allNovels: NovelMetadata[];
  excludeNovelIds?: Set<string>;
  semanticBySeed?: Record<string, SemanticSeedRecommendation[]>;
  limit?: number;
  now?: number;
}): WantToReadRecommendation[] {
  const {
    events,
    allNovels,
    excludeNovelIds = new Set<string>(),
    semanticBySeed = {},
    limit = 6,
    now = Date.now(),
  } = params;

  if (!events.length || !allNovels.length || limit <= 0) {
    return [];
  }

  const novelById = new Map<string, NovelMetadata>();
  const availableNovels: NovelMetadata[] = [];
  for (const novel of allNovels) {
    if (!novel) continue;
    novelById.set(novel.id, novel);
    if (novel.available !== false) {
      availableNovels.push(novel);
    }
  }

  const seeds = aggregateInterestSeeds(events, now, 5).filter((s) =>
    novelById.has(s.novelId),
  );
  if (!seeds.length) return [];

  const seedIdSet = new Set(seeds.map((s) => s.novelId));
  const candidateMap = new Map<
    string,
    {
      novel: NovelMetadata;
      totalScore: number;
      bestContribution: number;
      bestReason: string;
      bestSeedNovelId: string;
      bestSeedNovelTitle: string;
      bestSignalType: BookInterestSignalType;
      matchedSeedCount: number;
    }
  >();

  for (const seed of seeds) {
    const seedNovel = novelById.get(seed.novelId);
    if (!seedNovel) continue;

    // 1. Instant local metadata/genre/mood/keyword similarity via getRelatedNovels
    const localMatches = getRelatedNovels(seedNovel, availableNovels, 10);
    for (let idx = 0; idx < localMatches.length; idx += 1) {
      const match = localMatches[idx];
      const candId = match.novel.id;
      if (excludeNovelIds.has(candId) || seedIdSet.has(candId)) continue;

      const rankBonus = Math.max(0.2, 1 - idx * 0.08);
      const contribution = (match.score + 12 * rankBonus) * seed.weight;
      const existing = candidateMap.get(candId);
      if (!existing) {
        candidateMap.set(candId, {
          novel: match.novel,
          totalScore: contribution,
          bestContribution: contribution,
          bestReason: match.reason,
          bestSeedNovelId: seedNovel.id,
          bestSeedNovelTitle: seedNovel.title,
          bestSignalType: seed.dominantSignal,
          matchedSeedCount: 1,
        });
      } else {
        // Multi-seed synergy boost when a candidate matches more than one interacted book
        existing.totalScore += contribution * 0.85 + 8;
        existing.matchedSeedCount += 1;
        if (contribution > existing.bestContribution) {
          existing.bestContribution = contribution;
          existing.bestReason = match.reason;
          existing.bestSeedNovelId = seedNovel.id;
          existing.bestSeedNovelTitle = seedNovel.title;
          existing.bestSignalType = seed.dominantSignal;
        }
      }
    }

    // 2. Semantic/curated matches from /api/related-novels/:seedId when available
    const semanticItems = semanticBySeed[seed.novelId];
    if (Array.isArray(semanticItems) && semanticItems.length > 0) {
      semanticItems.forEach((item, idx) => {
        const candNovel = novelById.get(item.novelId);
        if (!candNovel || candNovel.available === false) return;
        if (excludeNovelIds.has(candNovel.id) || seedIdSet.has(candNovel.id)) return;

        const semanticScore = Math.max(18, 48 - idx * 4.5) * seed.weight;
        const existing = candidateMap.get(candNovel.id);
        if (!existing) {
          candidateMap.set(candNovel.id, {
            novel: candNovel,
            totalScore: semanticScore,
            bestContribution: semanticScore,
            bestReason: item.reason,
            bestSeedNovelId: seedNovel.id,
            bestSeedNovelTitle: seedNovel.title,
            bestSignalType: seed.dominantSignal,
            matchedSeedCount: 1,
          });
        } else {
          existing.totalScore += semanticScore * 0.75;
          if (semanticScore >= existing.bestContribution * 0.8) {
            existing.bestContribution = Math.max(existing.bestContribution, semanticScore);
            existing.bestReason = item.reason;
            existing.bestSeedNovelId = seedNovel.id;
            existing.bestSeedNovelTitle = seedNovel.title;
            existing.bestSignalType = seed.dominantSignal;
          }
        }
      });
    }
  }

  const ranked = Array.from(candidateMap.values()).sort((a, b) => {
    if (Math.abs(b.totalScore - a.totalScore) > 1e-6) {
      return b.totalScore - a.totalScore;
    }
    const ratingDiff =
      (b.novel.goodreadsRating ?? 0) - (a.novel.goodreadsRating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    return a.novel.title.localeCompare(b.novel.title);
  });

  // Author diversity pass: prefer at most 1 book per author across the top recommendations
  const selected: WantToReadRecommendation[] = [];
  const deferred: typeof ranked = [];
  const seenAuthors = new Set<string>();

  for (const item of ranked) {
    if (selected.length >= limit) break;
    const authorKey = (item.novel.author || '').trim().toLowerCase();
    if (!authorKey || !seenAuthors.has(authorKey)) {
      if (authorKey) seenAuthors.add(authorKey);
      selected.push({
        novel: item.novel,
        score: item.totalScore,
        reason: item.bestReason,
        seedNovelId: item.bestSeedNovelId,
        seedNovelTitle: item.bestSeedNovelTitle,
        signalType: item.bestSignalType,
        sourceLabel: formatSignalSourceLabel(item.bestSignalType, item.bestSeedNovelTitle),
      });
    } else {
      deferred.push(item);
    }
  }

  for (const item of deferred) {
    if (selected.length >= limit) break;
    selected.push({
      novel: item.novel,
      score: item.totalScore,
      reason: item.bestReason,
      seedNovelId: item.bestSeedNovelId,
      seedNovelTitle: item.bestSeedNovelTitle,
      signalType: item.bestSignalType,
      sourceLabel: formatSignalSourceLabel(item.bestSignalType, item.bestSeedNovelTitle),
    });
  }

  return selected;
}
