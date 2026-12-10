import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ListPlus,
  Loader2,
  Plus,
  Star,
} from "lucide-react";
import { NovelMetadata } from "../types";
import { resolveCoverImage, resolveCoverThumbnail } from "../lib/resolutionUtils";
import { resolveBackendUrl } from "../lib/platform";
import { cn } from "@/lib/utils";
import { apiFetch } from "../lib/apiAuthFetch";
import { getQuickBookOverview } from "../data/novelShortOverviews";
import {
  getUnimportedRelatedBooks,
  UnimportedBookEntry,
  UnimportedRelatedMatch,
} from "../data/unimportedRelatedCatalog";
import {
  addImportQueueItem,
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  getImportQueueItems,
  ImportQueueItem,
  subscribeToImportQueue,
} from "../services/importQueueService";
import {
  ensureAuxiliaryCatalogLoaded,
  subscribeCatalogHydration,
} from "../lib/catalogDataLoader";

const INITIAL_UNIMPORTED_VISIBLE = 4;
const UNIMPORTED_LOAD_STEP = 4;
const DISCOVER_BATCH_SIZE = 6;

function normalizeBookDedupeKey(title: string, author: string): string {
  const normTitle = title
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const normAuthor = author
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${normTitle}::${normAuthor}`;
}

export interface SemanticRelatedCandidate {
  novelId: string;
  profileSimilarity: number | null;
  proseSimilarity: number | null;
  combinedSimilarity: number;
}

export interface RelatedNovelMatch {
  novel: NovelMetadata;
  score: number;
  reason: string;
}

const semanticRelatedCache = new Map<string, SemanticRelatedCandidate[]>();

const STOPWORDS = new Set([
  "about",
  "across",
  "after",
  "adaptation",
  "among",
  "around",
  "based",
  "before",
  "between",
  "book",
  "classic",
  "could",
  "dramatized",
  "edition",
  "exploring",
  "first",
  "follow",
  "following",
  "follows",
  "found",
  "great",
  "having",
  "history",
  "human",
  "into",
  "life",
  "lives",
  "novel",
  "original",
  "other",
  "people",
  "present",
  "rather",
  "same",
  "scene",
  "scenes",
  "several",
  "should",
  "since",
  "some",
  "story",
  "stories",
  "study",
  "their",
  "there",
  "these",
  "they",
  "this",
  "those",
  "though",
  "three",
  "through",
  "times",
  "together",
  "toward",
  "towards",
  "under",
  "until",
  "visual",
  "where",
  "which",
  "while",
  "within",
  "without",
  "world",
  "would",
  "years",
  "young",
]);

function toStringList(value?: string | string[]): string[] {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .map((v) => v.trim())
    .filter(Boolean);
}

function normalizeAuthors(author: string): string[] {
  return author
    .toLowerCase()
    .split(/\s*(?:&|,|\band\b)\s*/i)
    .map((part) => part.replace(/\./g, "").replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 2);
}

function parseNumericYear(year?: string): number | null {
  if (!year) return null;
  const match = year.match(/(-?\d{3,4})/);
  if (!match) return null;
  const num = parseInt(match[1], 10);
  if (Number.isNaN(num)) return null;
  if (/bce|bc/i.test(year) && num > 0) return -num;
  return num;
}

function extractKeywords(meta: NovelMetadata): Set<string> {
  const blob = `${meta.title} ${meta.description || ""}`.toLowerCase();
  const words = blob.match(/[a-z]{4,}/g) || [];
  const out = new Set<string>();
  for (const w of words) {
    if (!STOPWORDS.has(w)) {
      out.add(w);
    }
  }
  return out;
}

function getSeriesPrefix(id: string): string | null {
  if (id.startsWith("harry-potter-")) return "harry-potter";
  return null;
}

export function getRelatedNovels(
  current: NovelMetadata,
  allNovels: NovelMetadata[],
  limit: number = 8,
  semanticCandidates?: SemanticRelatedCandidate[],
): RelatedNovelMatch[] {
  const currentAuthors = new Set(normalizeAuthors(current.author || ""));
  const currentGenres = toStringList(current.genre);
  const currentGenreSet = new Set(currentGenres.map((g) => g.toLowerCase()));
  const currentMoods = toStringList(current.mood);
  const currentMoodSet = new Set(currentMoods.map((m) => m.toLowerCase()));
  const currentYear = parseNumericYear(current.year);
  const currentKeywords = extractKeywords(current);
  const currentSeries = getSeriesPrefix(current.id);

  const hasSemantic = Boolean(semanticCandidates && semanticCandidates.length > 0);
  const semanticMap = new Map<string, { cand: SemanticRelatedCandidate; rank: number }>();
  let minCombined = 1;
  let maxCombined = 0;
  if (hasSemantic && semanticCandidates) {
    semanticCandidates.forEach((cand, idx) => {
      semanticMap.set(cand.novelId, { cand, rank: idx });
      if (cand.combinedSimilarity < minCombined) minCombined = cand.combinedSimilarity;
      if (cand.combinedSimilarity > maxCombined) maxCombined = cand.combinedSimilarity;
    });
  }
  const simSpan = Math.max(0.04, maxCombined - minCombined);

  const scored: RelatedNovelMatch[] = [];

  for (const candidate of allNovels) {
    if (!candidate || candidate.id === current.id) continue;
    if (candidate.available === false) continue;

    let score = 0;

    // 1. Author match
    const candAuthors = normalizeAuthors(candidate.author || "");
    const sameAuthor = candAuthors.some((a) => currentAuthors.has(a));
    if (sameAuthor) {
      score += hasSemantic ? 24 : 50;
    }

    // 2. Series match
    const candSeries = getSeriesPrefix(candidate.id);
    const sameSeries = Boolean(currentSeries && candSeries === currentSeries);
    if (sameSeries) {
      score += hasSemantic ? 28 : 22;
    }

    // 3. Genre overlap
    const candGenres = toStringList(candidate.genre);
    const sharedGenres = candGenres.filter((g) =>
      currentGenreSet.has(g.toLowerCase()),
    );
    if (sharedGenres.length > 0) {
      score += hasSemantic
        ? Math.min(12, sharedGenres.length * 6)
        : sharedGenres.length * 18;
      if (
        !hasSemantic &&
        currentGenres[0] &&
        candGenres[0] &&
        currentGenres[0].toLowerCase() === candGenres[0].toLowerCase()
      ) {
        score += 6;
      }
    }

    // 4. Mood overlap
    const candMoods = toStringList(candidate.mood);
    const sharedMoods = candMoods.filter((m) =>
      currentMoodSet.has(m.toLowerCase()),
    );
    if (sharedMoods.length > 0) {
      score += hasSemantic
        ? Math.min(8, sharedMoods.length * 4)
        : sharedMoods.length * 10;
    }

    // 5. Historical era proximity
    const candYear = parseNumericYear(candidate.year);
    if (currentYear !== null && candYear !== null) {
      const diff = Math.abs(currentYear - candYear);
      if (diff <= 25) score += hasSemantic ? 3 : 6;
      else if (diff <= 75) score += hasSemantic ? 1.5 : 3;
    }

    // 6. Thematic keyword overlap (title + description)
    const candKeywords = extractKeywords(candidate);
    let keywordHits = 0;
    for (const kw of candKeywords) {
      if (currentKeywords.has(kw)) {
        keywordHits += 1;
      }
    }
    if (keywordHits > 0) {
      score += hasSemantic
        ? Math.min(6, keywordHits * 2)
        : Math.min(12, keywordHits * 3);
    }

    // 7. Two-part semantic embedding match (book-profile vector + passage centroid vector)
    const semEntry = semanticMap.get(candidate.id);
    let isStrongSemantic = false;
    let semanticReason: string | null = null;
    if (semEntry) {
      const { cand, rank } = semEntry;
      const normalizedRel = Math.max(0, Math.min(1, (cand.combinedSimilarity - minCombined) / simSpan));
      const rankBoost = Math.max(0, 14 - rank * 0.6);
      const profilePts =
        cand.profileSimilarity !== null
          ? Math.max(0, (cand.profileSimilarity - 0.5) / 0.45) * 46
          : 0;
      const prosePts =
        cand.proseSimilarity !== null
          ? Math.max(0, (cand.proseSimilarity - 0.5) / 0.45) * 30
          : 0;
      const semanticPts =
        cand.profileSimilarity !== null && cand.proseSimilarity !== null
          ? profilePts + prosePts + normalizedRel * 16 + rankBoost
          : (profilePts || prosePts) * 1.45 + normalizedRel * 16 + rankBoost;
      score += semanticPts;

      if (rank < 16 || normalizedRel >= 0.35) {
        isStrongSemantic = true;
        const pSim = cand.profileSimilarity ?? 0;
        const sSim = cand.proseSimilarity ?? 0;
        if (cand.profileSimilarity !== null && cand.proseSimilarity !== null) {
          if (pSim >= 0.72 && sSim >= 0.78) {
            semanticReason = "Themes & Style";
          } else if (sSim - pSim >= 0.08) {
            semanticReason = "Similar Prose & Tone";
          } else {
            semanticReason = "Thematic Match";
          }
        } else if (cand.profileSimilarity !== null) {
          semanticReason = "Thematic Match";
        } else {
          semanticReason = "Similar Prose & Tone";
        }
      }
    }

    // Small rating tiebreaker
    if (typeof candidate.goodreadsRating === "number") {
      score += Math.max(0, candidate.goodreadsRating - 3.5) * 2;
    }

    let reason = candGenres[0] || candMoods[0] || "Recommended";
    if (sameSeries) {
      reason = "Same Series";
    } else if (sameAuthor) {
      reason = "Same Author";
    } else if (isStrongSemantic && semanticReason) {
      reason = semanticReason;
    } else if (sharedGenres.length > 0) {
      reason = sharedGenres.slice(0, 2).join(" · ");
    } else if (sharedMoods.length > 0) {
      reason = `${sharedMoods[0]} Mood`;
    }

    scored.push({ novel: candidate, score, reason });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ratingDiff =
      (b.novel.goodreadsRating ?? 0) - (a.novel.goodreadsRating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    return a.novel.title.localeCompare(b.novel.title);
  });

  return scored.slice(0, limit);
}

interface RelatedBooksSectionProps {
  currentMetadata: NovelMetadata;
  allNovels: NovelMetadata[];
  isDarkMode: boolean;
  onSelectNovel: (novelId: string) => void;
  onOpenImportQueue?: () => void;
}

export const RelatedBooksSection: React.FC<RelatedBooksSectionProps> = ({
  currentMetadata,
  allNovels,
  isDarkMode,
  onSelectNovel,
  onOpenImportQueue,
}) => {
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const [visibleUnimportedCount, setVisibleUnimportedCount] = useState(
    INITIAL_UNIMPORTED_VISIBLE,
  );
  const [discoveredByNovelId, setDiscoveredByNovelId] = useState<
    Record<string, UnimportedRelatedMatch[]>
  >({});
  const [isLoadingMoreUnimported, setIsLoadingMoreUnimported] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoverNotice, setDiscoverNotice] = useState<string | null>(null);
  const activeDiscoverNovelIdRef = useRef<string>(currentMetadata.id);

  const [queueItems, setQueueItems] = useState<ImportQueueItem[]>(() =>
    getImportQueueItems(),
  );
  const [addingBookIds, setAddingBookIds] = useState<Record<string, boolean>>({});
  const [justAddedBookIds, setJustAddedBookIds] = useState<Record<string, boolean>>({});
  const [queueFeedback, setQueueFeedback] = useState<{
    type: "info" | "error";
    message: string;
  } | null>(null);

  const updateSliderScrollState = useCallback(() => {
    const el = sliderRef.current;
    if (!el) {
      setCanScrollPrev(false);
      setCanScrollNext(false);
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollPrev(el.scrollLeft > 4);
    setCanScrollNext(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    activeDiscoverNovelIdRef.current = currentMetadata.id;
    if (sliderRef.current) {
      sliderRef.current.scrollTo({ left: 0, behavior: "auto" });
    }
    setVisibleUnimportedCount(INITIAL_UNIMPORTED_VISIBLE);
    setIsLoadingMoreUnimported(false);
    setDiscoverError(null);
    setDiscoverNotice(null);
    setQueueFeedback(null);
  }, [currentMetadata.id]);

  useEffect(() => {
    setQueueItems(getImportQueueItems());
    return subscribeToImportQueue(() => {
      setQueueItems(getImportQueueItems());
    });
  }, []);

  const [semanticCandidates, setSemanticCandidates] = useState<
    SemanticRelatedCandidate[] | undefined
  >(() => semanticRelatedCache.get(currentMetadata.id));

  useEffect(() => {
    const cached = semanticRelatedCache.get(currentMetadata.id);
    setSemanticCandidates(cached);
    if (cached) return;

    const controller = new AbortController();
    const targetId = currentMetadata.id;

    fetch(
      resolveBackendUrl(`/api/related-novels/${encodeURIComponent(targetId)}?limit=30`),
      { signal: controller.signal },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { matches?: SemanticRelatedCandidate[] } | null) => {
        if (controller.signal.aborted) return;
        const matches = Array.isArray(data?.matches) ? data.matches : [];
        if (matches.length > 0) {
          semanticRelatedCache.set(targetId, matches);
          setSemanticCandidates(matches);
        }
      })
      .catch(() => {
        // Silently keep metadata-based recommendations when offline or unindexed
      });

    return () => {
      controller.abort();
    };
  }, [currentMetadata.id]);

  const relatedMatches = useMemo(
    () => getRelatedNovels(currentMetadata, allNovels, 12, semanticCandidates),
    [currentMetadata, allNovels, semanticCandidates],
  );

  useEffect(() => {
    const el = sliderRef.current;
    updateSliderScrollState();
    if (!el) return;
    const onScroll = () => updateSliderScrollState();
    el.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => updateSliderScrollState());
      ro.observe(el);
    }
    const rafId = window.requestAnimationFrame(() => updateSliderScrollState());
    return () => {
      window.cancelAnimationFrame(rafId);
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [relatedMatches.length, currentMetadata.id, updateSliderScrollState]);

  const scrollRelatedSlider = useCallback((direction: "prev" | "next") => {
    const el = sliderRef.current;
    if (!el) return;
    const step = Math.max(220, el.clientWidth + 12);
    el.scrollBy({
      left: direction === "next" ? step : -step,
      behavior: "smooth",
    });
  }, []);

  const importedQueueItems = useMemo(
    () => queueItems.filter((item) => item.status === "imported"),
    [queueItems],
  );

  const [catalogVersion, setCatalogVersion] = useState(0);

  useEffect(() => {
    const unsub = subscribeCatalogHydration(() => {
      setCatalogVersion((v) => v + 1);
    });
    void ensureAuxiliaryCatalogLoaded().catch(() => {});
    return unsub;
  }, []);

  const curatedUnimportedMatches = useMemo(
    () =>
      getUnimportedRelatedBooks(
        currentMetadata,
        allNovels,
        Number.POSITIVE_INFINITY,
        importedQueueItems,
      ),
    // catalogVersion re-evaluates curated unimported recommendations after auxiliary catalog hydrates
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentMetadata, allNovels, importedQueueItems, catalogVersion],
  );

  const unimportedMatches = useMemo(() => {
    const discovered = discoveredByNovelId[currentMetadata.id] ?? [];
    if (discovered.length === 0) return curatedUnimportedMatches;

    const seenKeys = new Set<string>(
      curatedUnimportedMatches.map(({ book }) =>
        normalizeBookDedupeKey(book.title, book.author),
      ),
    );
    const currentKey = normalizeBookDedupeKey(
      currentMetadata.title,
      currentMetadata.author || "",
    );
    seenKeys.add(currentKey);

    const filteredDiscovered: UnimportedRelatedMatch[] = [];
    for (const match of discovered) {
      const key = normalizeBookDedupeKey(match.book.title, match.book.author);
      if (seenKeys.has(key)) continue;
      if (findMatchingLibraryNovel(match.book.title, match.book.author, allNovels)) {
        continue;
      }
      if (
        importedQueueItems.length > 0 &&
        findDuplicateQueueItem(match.book.title, match.book.author, importedQueueItems)
      ) {
        continue;
      }
      seenKeys.add(key);
      filteredDiscovered.push(match);
    }

    return [...curatedUnimportedMatches, ...filteredDiscovered];
  }, [
    curatedUnimportedMatches,
    discoveredByNovelId,
    currentMetadata.id,
    currentMetadata.title,
    currentMetadata.author,
    allNovels,
    importedQueueItems,
  ]);

  const activeQueueCount = useMemo(
    () => queueItems.filter((item) => item.status !== "imported").length,
    [queueItems],
  );

  const handleLoadMoreUnimported = async () => {
    if (isLoadingMoreUnimported) return;
    setDiscoverError(null);
    setDiscoverNotice(null);

    // Tier 1: Reveal additional already-available curated or cached matches immediately
    if (visibleUnimportedCount < unimportedMatches.length) {
      setVisibleUnimportedCount((prev) =>
        Math.min(unimportedMatches.length, prev + UNIMPORTED_LOAD_STEP),
      );
      return;
    }

    // Tier 2: Discover additional related books from the server
    const targetNovelId = currentMetadata.id;
    setIsLoadingMoreUnimported(true);

    try {
      const excludeTitles = Array.from(
        new Set([
          currentMetadata.title,
          ...allNovels.map((n) => n.title),
          ...importedQueueItems.map((q) => q.title),
          ...unimportedMatches.map(({ book }) => book.title),
        ]),
      ).filter(Boolean);

      const response = await apiFetch("/api/related-books/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: currentMetadata.title,
          author: currentMetadata.author || "",
          year: currentMetadata.year || "",
          genres: Array.isArray(currentMetadata.genre)
            ? currentMetadata.genre
            : currentMetadata.genre
              ? [currentMetadata.genre]
              : [],
          moods: Array.isArray(currentMetadata.mood)
            ? currentMetadata.mood
            : currentMetadata.mood
              ? [currentMetadata.mood]
              : [],
          description: currentMetadata.description || "",
          excludeTitles,
          count: DISCOVER_BATCH_SIZE,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const msg =
          typeof payload?.message === "string" && payload.message.trim()
            ? payload.message
            : typeof payload?.error === "string" && payload.error.trim()
              ? payload.error
              : "Could not load additional related books right now.";
        throw new Error(msg);
      }

      if (activeDiscoverNovelIdRef.current !== targetNovelId) {
        return;
      }

      const rawBooks = Array.isArray(payload?.books) ? payload.books : [];
      const existingKeys = new Set<string>([
        normalizeBookDedupeKey(
          currentMetadata.title,
          currentMetadata.author || "",
        ),
        ...unimportedMatches.map(({ book }) =>
          normalizeBookDedupeKey(book.title, book.author),
        ),
      ]);

      const newMatches: UnimportedRelatedMatch[] = [];
      for (const raw of rawBooks) {
        const title = typeof raw?.title === "string" ? raw.title.trim() : "";
        const author = typeof raw?.author === "string" ? raw.author.trim() : "";
        if (!title || !author) continue;

        const key = normalizeBookDedupeKey(title, author);
        if (existingKeys.has(key)) continue;
        if (findMatchingLibraryNovel(title, author, allNovels)) continue;
        if (
          importedQueueItems.length > 0 &&
          findDuplicateQueueItem(title, author, importedQueueItems)
        ) {
          continue;
        }
        existingKeys.add(key);

        const genre =
          typeof raw?.genre === "string" && raw.genre.trim()
            ? raw.genre.trim()
            : "Literature";
        const year = typeof raw?.year === "string" ? raw.year.trim() : "";
        const blurb =
          typeof raw?.blurb === "string" && raw.blurb.trim()
            ? raw.blurb.trim()
            : `A related work by ${author}.`;
        const reason =
          typeof raw?.reason === "string" && raw.reason.trim()
            ? raw.reason.trim()
            : genre;
        const id =
          typeof raw?.id === "string" && raw.id.trim()
            ? `${raw.id.trim()}-${targetNovelId}`
            : `discovered-${targetNovelId}-${newMatches.length}-${Date.now()}`;

        const entry: UnimportedBookEntry = {
          id,
          title,
          author,
          year,
          genre,
          genres: [genre],
          moods: [],
          blurb,
          tags: [],
        };

        newMatches.push({
          book: entry,
          score: 10,
          reason,
        });
      }

      if (newMatches.length === 0) {
        setDiscoverNotice(
          "No additional unique titles were found in this batch. You can try again for another set.",
        );
        return;
      }

      setDiscoveredByNovelId((prev) => ({
        ...prev,
        [targetNovelId]: [...(prev[targetNovelId] ?? []), ...newMatches],
      }));
      setVisibleUnimportedCount(
        unimportedMatches.length + newMatches.length,
      );
    } catch (err) {
      if (activeDiscoverNovelIdRef.current !== targetNovelId) {
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : "Could not load additional related books right now.";
      setDiscoverError(message);
    } finally {
      if (activeDiscoverNovelIdRef.current === targetNovelId) {
        setIsLoadingMoreUnimported(false);
      }
    }
  };

  const handleAddToImportQueue = async (
    book: UnimportedBookEntry,
    _reason: string,
  ) => {
    if (addingBookIds[book.id]) return;

    const existing = findDuplicateQueueItem(book.title, book.author, queueItems);
    if (existing) {
      onOpenImportQueue?.();
      return;
    }

    setQueueFeedback(null);
    setAddingBookIds((prev) => ({ ...prev, [book.id]: true }));

    try {
      const notes = (book.blurb || '').trim().slice(0, 1500);
      const { syncedToCloud } = await addImportQueueItem({
        title: book.title,
        author: book.author,
        year: book.year,
        genre: book.genre,
        priority: "normal",
        notes,
      });

      setJustAddedBookIds((prev) => ({ ...prev, [book.id]: true }));
      setQueueFeedback({
        type: "info",
        message: syncedToCloud
          ? `Added "${book.title}" to your import queue.`
          : `Added "${book.title}" to your local import queue.`,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not add this book to the import queue.";
      setQueueFeedback({
        type: "error",
        message: `Saved locally, but cloud sync encountered an issue: ${message}`,
      });
    } finally {
      setAddingBookIds((prev) => {
        const next = { ...prev };
        delete next[book.id];
        return next;
      });
    }
  };

  const showSliderControls =
    canScrollPrev || canScrollNext || relatedMatches.length > 4;

  const visibleUnimported = unimportedMatches.slice(0, visibleUnimportedCount);
  const remainingBufferedCount = Math.max(
    0,
    unimportedMatches.length - visibleUnimported.length,
  );
  const canCollapseUnimported =
    visibleUnimported.length > INITIAL_UNIMPORTED_VISIBLE;

  return (
    <section
      aria-labelledby={
        relatedMatches.length > 0
          ? "related-books-heading"
          : "unimported-related-books-heading"
      }
      className={cn(
        "mt-7 pt-6 border-t",
        isDarkMode ? "border-[#3a3128]" : "border-black/10",
      )}
    >
      {relatedMatches.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-3 mb-3.5">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-4 h-4 text-amber-500 shrink-0" />
              <h2
                id="related-books-heading"
                className={cn(
                  "text-xs uppercase tracking-[0.2em] font-sans font-bold truncate",
                  isDarkMode ? "text-[#f5efe6]" : "text-[#1a1a1a]",
                )}
              >
                Related Books
              </h2>
              <span
                className={cn(
                  "hidden sm:inline text-[11px] font-sans truncate",
                  isDarkMode ? "text-[#9c9284]" : "text-gray-500",
                )}
              >
                · Matched by author, genre &amp; mood
              </span>
            </div>

            {showSliderControls && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={cn(
                    "hidden sm:inline text-[11px] font-sans tabular-nums mr-1",
                    isDarkMode ? "text-[#9c9284]" : "text-gray-500",
                  )}
                >
                  {relatedMatches.length} books
                </span>
                <button
                  type="button"
                  onClick={() => scrollRelatedSlider("prev")}
                  disabled={!canScrollPrev}
                  aria-label="Scroll related books left"
                  title="Previous related books"
                  className={cn(
                    "inline-flex items-center justify-center w-7 h-7 rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                    canScrollPrev
                      ? isDarkMode
                        ? "border-[#463b30] bg-[#1a1612] text-amber-200 hover:bg-white/10 hover:border-amber-500/50 cursor-pointer"
                        : "border-[#d8cbb9] bg-white/80 text-amber-900 hover:bg-amber-50 hover:border-amber-600/50 cursor-pointer"
                      : isDarkMode
                        ? "border-[#2f2821] bg-transparent text-[#5f564c] opacity-45 cursor-not-allowed"
                        : "border-[#e6ddd0] bg-transparent text-gray-400 opacity-45 cursor-not-allowed",
                  )}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollRelatedSlider("next")}
                  disabled={!canScrollNext}
                  aria-label="Scroll related books right"
                  title="More related books"
                  className={cn(
                    "inline-flex items-center justify-center w-7 h-7 rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                    canScrollNext
                      ? isDarkMode
                        ? "border-[#463b30] bg-[#1a1612] text-amber-200 hover:bg-white/10 hover:border-amber-500/50 cursor-pointer"
                        : "border-[#d8cbb9] bg-white/80 text-amber-900 hover:bg-amber-50 hover:border-amber-600/50 cursor-pointer"
                      : isDarkMode
                        ? "border-[#2f2821] bg-transparent text-[#5f564c] opacity-45 cursor-not-allowed"
                        : "border-[#e6ddd0] bg-transparent text-gray-400 opacity-45 cursor-not-allowed",
                  )}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div
            ref={sliderRef}
            role="region"
            aria-label="Related books slider"
            className="flex gap-3 overflow-x-auto scroll-smooth snap-x snap-mandatory no-scrollbar pb-1"
          >
            {relatedMatches.map(({ novel: rel, reason }) => {
              const coverUrl = resolveCoverImage(rel, rel.id);
              const thumbUrl = resolveCoverThumbnail(coverUrl);
              const resolvedFull = coverUrl ? resolveBackendUrl(coverUrl) : "";
              const resolvedThumb = thumbUrl ? resolveBackendUrl(thumbUrl) : "";
              const primarySrc =
                resolvedThumb && resolvedThumb !== resolvedFull
                  ? resolvedThumb
                  : resolvedFull;
              const premise = getQuickBookOverview(rel.id, rel.description);
              return (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => onSelectNovel(rel.id)}
                  className={cn(
                    "group shrink-0 snap-start w-[calc((100%-0.75rem)/2)] sm:w-[calc((100%-2.25rem)/4)] text-left rounded-lg border p-2 transition-all duration-200 cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                    isDarkMode
                      ? "bg-[#141210]/70 border-[#352c23] hover:bg-[#231e19] hover:border-amber-500/40"
                      : "bg-white/70 border-[#e2d8cb] hover:bg-white hover:border-amber-600/40 hover:shadow-sm",
                  )}
                >
                  <div className="relative w-full aspect-[2/3] rounded overflow-hidden bg-black/15 dark:bg-black/40 mb-2 ring-1 ring-black/10 dark:ring-white/10">
                    {primarySrc ? (
                      <img
                        src={primarySrc}
                        alt={rel.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        onError={(e) => {
                          const img = e.currentTarget;
                          const step = img.dataset.fallbackStep || "0";
                          if (step === "0" && resolvedFull && img.src !== resolvedFull) {
                            img.dataset.fallbackStep = "1";
                            img.src = resolvedFull;
                          } else if (step !== "2") {
                            img.dataset.fallbackStep = "2";
                            img.src = `https://picsum.photos/seed/${rel.id}/400/600?sepia`;
                          }
                        }}
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-br from-[#2c251f] to-[#141210] text-[#f5efe6]">
                        <span className="text-[11px] font-bold line-clamp-3">
                          {rel.title}
                        </span>
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />

                    {typeof rel.goodreadsRating === "number" && (
                      <div className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-xs text-[10px] font-sans font-semibold text-amber-200 tabular-nums pointer-events-none">
                        <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400 shrink-0" />
                        <span>{rel.goodreadsRating.toFixed(1)}</span>
                      </div>
                    )}

                    <div className="absolute bottom-1.5 left-1.5 right-1.5 pointer-events-none">
                      <span className="inline-block max-w-full truncate px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-xs text-[9px] font-sans font-medium uppercase tracking-wider text-amber-100">
                        {reason}
                      </span>
                    </div>
                  </div>

                  <h3
                    className={cn(
                      "text-xs font-serif font-bold leading-snug line-clamp-2 transition-colors",
                      isDarkMode
                        ? "text-[#f5efe6] group-hover:text-amber-300"
                        : "text-[#1a1a1a] group-hover:text-amber-800",
                    )}
                  >
                    {rel.title}
                  </h3>
                  <p
                    className={cn(
                      "text-[11px] font-sans truncate mt-0.5 w-full",
                      isDarkMode ? "text-[#a89b8b]" : "text-gray-600",
                    )}
                  >
                    {rel.author}
                    {rel.year ? ` · ${rel.year}` : ""}
                  </p>
                  {premise && (
                    <p
                      className={cn(
                        "text-[11px] font-sans leading-snug mt-1.5 line-clamp-3 w-full",
                        isDarkMode ? "text-[#bfb5a8]/90" : "text-[#4b453e]",
                      )}
                    >
                      {premise}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}

      <div
        aria-labelledby="unimported-related-books-heading"
        className={cn(
          relatedMatches.length > 0 && "mt-7 pt-6 border-t",
          relatedMatches.length > 0 &&
            (isDarkMode ? "border-[#3a3128]" : "border-black/10"),
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <ListPlus className="w-4 h-4 text-amber-500 shrink-0" />
            <h2
              id="unimported-related-books-heading"
              className={cn(
                "text-xs uppercase tracking-[0.2em] font-sans font-bold truncate",
                isDarkMode ? "text-[#f5efe6]" : "text-[#1a1a1a]",
              )}
            >
              Not Yet Imported
            </h2>
            <span
              className={cn(
                "hidden sm:inline text-[11px] font-sans truncate",
                isDarkMode ? "text-[#9c9284]" : "text-gray-500",
              )}
            >
              · Related works to add to your import queue
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenImportQueue && (
              <button
                type="button"
                onClick={onOpenImportQueue}
                className={cn(
                  "inline-flex items-center gap-1.5 text-[11px] font-sans font-semibold px-2.5 py-1 rounded border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                  isDarkMode
                    ? "border-[#463b30] text-[#e5dccf] hover:bg-white/10 hover:text-white"
                    : "border-[#d8cbb9] text-[#3a3026] hover:bg-[#f2ebe0] hover:text-[#1a1a1a]",
                )}
              >
                <span>Import Queue</span>
                <span
                  className={cn(
                    "tabular-nums",
                    isDarkMode ? "text-amber-300" : "text-amber-800",
                  )}
                >
                  ({activeQueueCount})
                </span>
              </button>
            )}

            {canCollapseUnimported && (
              <button
                type="button"
                onClick={() =>
                  setVisibleUnimportedCount(INITIAL_UNIMPORTED_VISIBLE)
                }
                className={cn(
                  "inline-flex items-center gap-1 text-[11px] font-sans font-semibold uppercase tracking-wider px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                  isDarkMode
                    ? "text-amber-300/90 hover:bg-white/10 hover:text-amber-200"
                    : "text-amber-700 hover:bg-amber-50 hover:text-amber-900",
                )}
              >
                <span>Show Less</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {queueFeedback && (
          <div
            role="status"
            className={cn(
              "mb-3 flex items-center justify-between gap-3 px-3 py-2 rounded-md border text-xs font-sans",
              queueFeedback.type === "error"
                ? isDarkMode
                  ? "bg-red-950/40 border-red-800/60 text-red-200"
                  : "bg-red-50 border-red-200 text-red-800"
                : isDarkMode
                  ? "bg-amber-950/30 border-amber-700/40 text-amber-100"
                  : "bg-amber-50/90 border-amber-200 text-amber-950",
            )}
          >
            <span className="min-w-0 truncate">{queueFeedback.message}</span>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenImportQueue && queueFeedback.type === "info" && (
                <button
                  type="button"
                  onClick={onOpenImportQueue}
                  className={cn(
                    "font-semibold underline underline-offset-2 cursor-pointer whitespace-nowrap",
                    isDarkMode
                      ? "text-amber-300 hover:text-amber-200"
                      : "text-amber-800 hover:text-amber-950",
                  )}
                >
                  Open Queue
                </button>
              )}
              <button
                type="button"
                onClick={() => setQueueFeedback(null)}
                className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {visibleUnimported.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {visibleUnimported.map(({ book, reason }) => {
              const existingQueueEntry = findDuplicateQueueItem(
                book.title,
                book.author,
                queueItems,
              );
              const isQueued =
                Boolean(existingQueueEntry) || Boolean(justAddedBookIds[book.id]);
              const isAdding = Boolean(addingBookIds[book.id]);

              return (
                <article
                  key={book.id}
                  className={cn(
                    "rounded-lg border p-3.5 transition-colors duration-200 flex flex-col justify-between gap-2.5",
                    isDarkMode
                      ? "bg-[#141210]/70 border-[#352c23] hover:border-amber-500/35"
                      : "bg-white/75 border-[#e2d8cb] hover:border-amber-600/35",
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3
                          className={cn(
                            "text-sm font-serif font-bold leading-snug",
                            isDarkMode ? "text-[#f5efe6]" : "text-[#1a1a1a]",
                          )}
                        >
                          {book.title}
                        </h3>
                        <p
                          className={cn(
                            "text-xs font-sans mt-0.5 truncate",
                            isDarkMode ? "text-[#b5a795]" : "text-[#575049]",
                          )}
                        >
                          {book.author}
                          {book.year ? ` · ${book.year}` : ""}
                        </p>
                      </div>

                      {isQueued ? (
                        <button
                          type="button"
                          onClick={() => onOpenImportQueue?.()}
                          disabled={!onOpenImportQueue}
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-sans font-semibold border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                            onOpenImportQueue ? "cursor-pointer" : "cursor-default",
                            isDarkMode
                              ? "bg-emerald-950/45 border-emerald-700/60 text-emerald-200 hover:bg-emerald-900/50"
                              : "bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100",
                          )}
                          title={
                            onOpenImportQueue
                              ? "Open Import Queue"
                              : "Already in your Import Queue"
                          }
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>In Queue</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleAddToImportQueue(book, reason)}
                          disabled={isAdding}
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-sans font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-60 disabled:cursor-wait",
                            isDarkMode
                              ? "bg-amber-500/15 border-amber-500/45 text-amber-200 hover:bg-amber-500/25 hover:text-amber-100"
                              : "bg-amber-50 border-amber-600/40 text-amber-900 hover:bg-amber-100 hover:border-amber-700/60",
                          )}
                        >
                          {isAdding ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                          ) : (
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{isAdding ? "Adding..." : "Add to Queue"}</span>
                        </button>
                      )}
                    </div>

                    <p
                      className={cn(
                        "text-xs font-sans leading-relaxed mt-2 line-clamp-2",
                        isDarkMode ? "text-[#bfb5a8]" : "text-[#4b453e]",
                      )}
                    >
                      {book.blurb}
                    </p>
                  </div>

                  <div
                    className={cn(
                      "flex items-center justify-between gap-2 pt-2 border-t text-[11px] font-sans",
                      isDarkMode
                        ? "border-[#2a231c] text-[#9c9080]"
                        : "border-[#ece4d8] text-[#6b6359]",
                    )}
                  >
                    <span className="truncate">{reason}</span>
                    <span className="shrink-0">{book.genre}</span>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div
            className={cn(
              "rounded-lg border px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3",
              isDarkMode
                ? "bg-[#141210]/60 border-[#352c23] text-[#bfb5a8]"
                : "bg-white/70 border-[#e2d8cb] text-[#4b453e]",
            )}
          >
            <p className="text-xs font-sans leading-relaxed">
              No curated catalog matches are currently listed for{" "}
              <span
                className={cn(
                  "font-semibold",
                  isDarkMode ? "text-[#f5efe6]" : "text-[#1a1a1a]",
                )}
              >
                {currentMetadata.title}
              </span>
              . Load related unimported works to expand your import queue.
            </p>
            <button
              type="button"
              onClick={() => void handleLoadMoreUnimported()}
              disabled={isLoadingMoreUnimported}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-md text-xs font-sans font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-60 disabled:cursor-wait",
                isDarkMode
                  ? "bg-amber-500/15 border-amber-500/45 text-amber-200 hover:bg-amber-500/25 hover:text-amber-100"
                  : "bg-amber-50 border-amber-600/40 text-amber-900 hover:bg-amber-100 hover:border-amber-700/60",
              )}
            >
              {isLoadingMoreUnimported ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Plus className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isLoadingMoreUnimported ? "Loading Books..." : "Load Related Books"}
              </span>
            </button>
          </div>
        )}

        {discoverError && (
          <div
            role="alert"
            className={cn(
              "mt-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md border text-xs font-sans",
              isDarkMode
                ? "bg-red-950/40 border-red-800/60 text-red-200"
                : "bg-red-50 border-red-200 text-red-800",
            )}
          >
            <span className="min-w-0 flex-1">{discoverError}</span>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleLoadMoreUnimported()}
                disabled={isLoadingMoreUnimported}
                className="font-semibold underline underline-offset-2 cursor-pointer whitespace-nowrap"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => setDiscoverError(null)}
                className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {discoverNotice && !discoverError && (
          <div
            role="status"
            className={cn(
              "mt-3 flex items-center justify-between gap-3 px-3 py-2 rounded-md border text-xs font-sans",
              isDarkMode
                ? "bg-[#1a1612] border-[#3a3128] text-[#bfb5a8]"
                : "bg-[#f8f3eb] border-[#dfd3c2] text-[#4b453e]",
            )}
          >
            <span className="min-w-0">{discoverNotice}</span>
            <button
              type="button"
              onClick={() => setDiscoverNotice(null)}
              className="text-[11px] opacity-75 hover:opacity-100 cursor-pointer whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {visibleUnimported.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <span
              className={cn(
                "text-[11px] font-sans tabular-nums",
                isDarkMode ? "text-[#9c9080]" : "text-[#6b6359]",
              )}
            >
              {remainingBufferedCount > 0
                ? `Showing ${visibleUnimported.length} of ${unimportedMatches.length} ready`
                : `Showing ${visibleUnimported.length} ${visibleUnimported.length === 1 ? "book" : "books"}`}
            </span>

            <div className="flex items-center gap-2">
              {canCollapseUnimported && (
                <button
                  type="button"
                  onClick={() =>
                    setVisibleUnimportedCount(INITIAL_UNIMPORTED_VISIBLE)
                  }
                  className={cn(
                    "inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 rounded-md text-xs font-sans font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                    isDarkMode
                      ? "border-[#463b30] text-[#d6cbbd] hover:bg-white/10 hover:text-white"
                      : "border-[#d8cbb9] text-[#4b4137] hover:bg-[#f2ebe0] hover:text-[#1a1a1a]",
                  )}
                >
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  <span>Show Less</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleLoadMoreUnimported()}
                disabled={isLoadingMoreUnimported}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-md text-xs font-sans font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-60 disabled:cursor-wait",
                  isDarkMode
                    ? "bg-[#1d1814] border-amber-500/45 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100"
                    : "bg-amber-50/80 border-amber-600/40 text-amber-900 hover:bg-amber-100 hover:border-amber-700/60",
                )}
              >
                {isLoadingMoreUnimported ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : remainingBufferedCount > 0 ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="tabular-nums">
                  {isLoadingMoreUnimported
                    ? "Loading More Books..."
                    : remainingBufferedCount > 0
                      ? `Load More (+${Math.min(UNIMPORTED_LOAD_STEP, remainingBufferedCount)})`
                      : "Load More Books"}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
