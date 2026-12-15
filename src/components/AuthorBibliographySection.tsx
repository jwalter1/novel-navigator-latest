import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Feather,
  Loader2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { NovelMetadata } from "../types";
import { cn } from "@/lib/utils";
import {
  AuthorBibliographyResponse,
  UnifiedAuthorWork,
  buildUnifiedAuthorWorks,
  cleanCanonicalAuthorName,
  fetchAuthorBibliography,
  getCachedAuthorBibliography,
  normalizeAuthorComparisonKey,
} from "../services/authorWorksService";
import {
  ImportQueueItem,
  addImportQueueItem,
  addImportQueueItemsBatch,
  findDuplicateQueueItem,
  getImportQueueItems,
  subscribeToImportQueue,
} from "../services/importQueueService";
import {
  ensureAuxiliaryCatalogLoaded,
  subscribeCatalogHydration,
} from "../lib/catalogDataLoader";
import { lookupGreatestAuthorEntry } from "../data/greatestAuthorsScores";
import { resolveCoverImage, resolveCoverThumbnail } from "../lib/resolutionUtils";
import { resolveDirectMediaUrl } from "../lib/platform";
import { useOfflineBooks, useOfflineMode } from "../hooks/useOfflineMode";

interface AuthorBibliographySectionProps {
  currentMetadata: NovelMetadata;
  allNovels: NovelMetadata[];
  isDarkMode: boolean;
  onSelectNovel: (novelId: string) => void;
  onOpenImportQueue?: () => void;
}

type StatusFilter = "all" | "imported" | "queued" | "not_imported";
type SortMode = "acclaim" | "chronological" | "title";

const INITIAL_VISIBLE_COUNT = 8;

const IGNORED_AUTHOR_KEYS = new Set([
  "unknown",
  "anonymous",
  "god",
  "traditional",
  "ancient vedic sages",
  "various",
  "various authors",
]);

function extractNamedAuthors(rawAuthor?: string): string[] {
  const cleaned = cleanCanonicalAuthorName(rawAuthor || "");
  if (!cleaned) return [];
  const rawSegments = cleaned.split(/\s*(?:&|;|\band\b)\s*/i);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const seg of rawSegments) {
    const name = seg.trim();
    const key = normalizeAuthorComparisonKey(name);
    if (!key || key.length < 2 || IGNORED_AUTHOR_KEYS.has(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

function parseSortableYear(year?: string): number {
  if (!year) return Number.MAX_SAFE_INTEGER;
  const trimmed = year.trim();
  const isBce = /\b(bce|bc)\b/i.test(trimmed);
  const match = trimmed.match(/\d{1,4}/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const num = parseInt(match[0], 10);
  if (!Number.isFinite(num)) return Number.MAX_SAFE_INTEGER;
  return isBce ? -num : num;
}

export const AuthorBibliographySection: React.FC<
  AuthorBibliographySectionProps
> = ({
  currentMetadata,
  allNovels,
  isDarkMode,
  onSelectNovel,
  onOpenImportQueue,
}) => {
  const { isOffline } = useOfflineMode();
  const offlineBooks = useOfflineBooks();
  const offlineNovelIdSet = useMemo(() => {
    const ids = new Set<string>();
    for (const rec of offlineBooks) {
      ids.add(rec.novelId);
    }
    return ids;
  }, [offlineBooks]);

  const effectiveAllNovels = useMemo(
    () => (isOffline ? allNovels.filter((n) => offlineNovelIdSet.has(n.id)) : allNovels),
    [isOffline, allNovels, offlineNovelIdSet],
  );

  const authorCandidates = useMemo(
    () => extractNamedAuthors(currentMetadata.author),
    [currentMetadata.author],
  );

  const [selectedAuthorIdx, setSelectedAuthorIdx] = useState(0);
  const activeAuthor = authorCandidates[selectedAuthorIdx] || authorCandidates[0] || "";

  const [queueItems, setQueueItems] = useState<ImportQueueItem[]>(() =>
    getImportQueueItems(),
  );
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [bibliography, setBibliography] =
    useState<AuthorBibliographyResponse | null>(() =>
      activeAuthor ? getCachedAuthorBibliography(activeAuthor) : null,
    );
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("acclaim");
  const [isExpanded, setIsExpanded] = useState(false);

  const [addingWorkKeys, setAddingWorkKeys] = useState<Record<string, boolean>>({});
  const [justAddedWorkKeys, setJustAddedWorkKeys] = useState<Record<string, boolean>>({});
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [isAddingSelected, setIsAddingSelected] = useState(false);
  const [queueFeedback, setQueueFeedback] = useState<{
    type: "info" | "error";
    message: string;
  } | null>(null);

  const activeRequestAuthorRef = useRef(activeAuthor);

  // Reset per-book UI state when switching books
  useEffect(() => {
    setSelectedAuthorIdx(0);
    setStatusFilter("all");
    setSortMode("acclaim");
    setIsExpanded(false);
    setSelectedKeys(new Set());
    setQueueFeedback(null);
    setJustAddedWorkKeys({});
  }, [currentMetadata.id]);

  // Subscribe to queue and auxiliary catalog updates
  useEffect(() => {
    setQueueItems(getImportQueueItems());
    const unsubQueue = subscribeToImportQueue(() => {
      setQueueItems(getImportQueueItems());
    });
    const unsubCatalog = subscribeCatalogHydration(() => {
      setCatalogVersion((v) => v + 1);
    });
    void ensureAuxiliaryCatalogLoaded().catch(() => {});
    return () => {
      unsubQueue();
      unsubCatalog();
    };
  }, []);

  // Load bibliography (hits localStorage -> Firestore -> S3 cache before Gemini)
  useEffect(() => {
    activeRequestAuthorRef.current = activeAuthor;
    setFetchError(null);
    setIsRefreshing(false);
    setIsExpanded(false);
    setSelectedKeys(new Set());

    if (!activeAuthor) {
      setBibliography(null);
      setIsLoading(false);
      return;
    }

    const syncCached = getCachedAuthorBibliography(activeAuthor);
    if (syncCached) {
      setBibliography(syncCached);
      setIsLoading(false);
      return;
    }

    if (isOffline) {
      setBibliography(null);
      setIsLoading(false);
      return;
    }

    setBibliography(null);
    setIsLoading(true);
    let cancelled = false;

    void fetchAuthorBibliography(activeAuthor, {
      source: "title-page",
      novelId: currentMetadata.id,
    })
      .then((res) => {
        if (cancelled || activeRequestAuthorRef.current !== activeAuthor) return;
        setBibliography(res);
      })
      .catch((err) => {
        if (cancelled || activeRequestAuthorRef.current !== activeAuthor) return;
        setFetchError(
          err instanceof Error
            ? err.message
            : "Could not load full bibliography right now.",
        );
      })
      .finally(() => {
        if (!cancelled && activeRequestAuthorRef.current === activeAuthor) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeAuthor, currentMetadata.id, isOffline]);

  const handleRefresh = useCallback(async () => {
    if (!activeAuthor || isRefreshing || isLoading) return;
    setIsRefreshing(true);
    setFetchError(null);
    try {
      const res = await fetchAuthorBibliography(activeAuthor, {
        forceRefresh: true,
        source: "title-page",
        novelId: currentMetadata.id,
      });
      if (activeRequestAuthorRef.current === activeAuthor) {
        setBibliography(res);
      }
    } catch (err) {
      if (activeRequestAuthorRef.current === activeAuthor) {
        setFetchError(
          err instanceof Error
            ? err.message
            : "Could not refresh bibliography right now.",
        );
      }
    } finally {
      if (activeRequestAuthorRef.current === activeAuthor) {
        setIsRefreshing(false);
      }
    }
  }, [activeAuthor, currentMetadata.id, isRefreshing, isLoading]);

  const canonicalDisplayAuthor =
    bibliography?.canonicalAuthor?.trim() || activeAuthor;

  const authorStanding = useMemo(
    () => lookupGreatestAuthorEntry(canonicalDisplayAuthor || activeAuthor),
    // catalogVersion re-evaluates standing after core/auxiliary catalog hydrates
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canonicalDisplayAuthor, activeAuthor, catalogVersion],
  );

  const unified = useMemo(() => {
    if (!activeAuthor) {
      return {
        notImported: [] as UnifiedAuthorWork[],
        queued: [] as UnifiedAuthorWork[],
        imported: [] as UnifiedAuthorWork[],
        all: [] as UnifiedAuthorWork[],
      };
    }
    const built = buildUnifiedAuthorWorks({
      authorName: activeAuthor,
      novels: effectiveAllNovels,
      queueItems: isOffline ? [] : queueItems,
      fetchedWorks: isOffline ? [] : (bibliography?.works ?? []),
    });
    if (isOffline) {
      const offlineOnly = built.imported.filter(
        (w) => Boolean(w.matchedNovel && offlineNovelIdSet.has(w.matchedNovel.id)),
      );
      return {
        notImported: [] as UnifiedAuthorWork[],
        queued: [] as UnifiedAuthorWork[],
        imported: offlineOnly,
        all: offlineOnly,
      };
    }
    return built;
    // catalogVersion re-merges Greatest Books & curated unimported catalogs on hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAuthor, effectiveAllNovels, isOffline, offlineNovelIdSet, queueItems, bibliography, catalogVersion]);

  const filteredAndSortedWorks = useMemo(() => {
    const source = isOffline
      ? unified.imported
      : statusFilter === "imported"
        ? unified.imported
        : statusFilter === "queued"
          ? unified.queued
          : statusFilter === "not_imported"
            ? unified.notImported
            : unified.all;

    const list = [...source];
    list.sort((a, b) => {
      if (sortMode === "chronological") {
        const yearDiff = parseSortableYear(a.year) - parseSortableYear(b.year);
        if (yearDiff !== 0) return yearDiff;
        return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      }
      if (sortMode === "title") {
        return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      }
      // Acclaim: Greatest Books score descending, then rank, then chronological
      if (a.greatestBooksScore !== null && b.greatestBooksScore === null) return -1;
      if (a.greatestBooksScore === null && b.greatestBooksScore !== null) return 1;
      if (a.greatestBooksScore !== null && b.greatestBooksScore !== null) {
        if (a.greatestBooksScore !== b.greatestBooksScore) {
          return b.greatestBooksScore - a.greatestBooksScore;
        }
        if (a.greatestBooksRank !== b.greatestBooksRank) {
          return a.greatestBooksRank - b.greatestBooksRank;
        }
      }
      const yearDiff = parseSortableYear(a.year) - parseSortableYear(b.year);
      if (yearDiff !== 0) return yearDiff;
      return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
    });
    return list;
  }, [unified, statusFilter, sortMode]);

  const selectableWorks = useMemo(
    () =>
      filteredAndSortedWorks.filter(
        (work) =>
          !work.matchedNovel &&
          work.status !== "queued" &&
          !justAddedWorkKeys[work.key] &&
          !findDuplicateQueueItem(work.title, work.author, queueItems),
      ),
    [filteredAndSortedWorks, justAddedWorkKeys, queueItems],
  );

  const top5SelectableWorks = useMemo(
    () => selectableWorks.slice(0, 5),
    [selectableWorks],
  );

  const selectedWorks = useMemo(
    () => selectableWorks.filter((work) => selectedKeys.has(work.key)),
    [selectableWorks, selectedKeys],
  );

  const allSelectableSelected =
    selectableWorks.length > 0 &&
    selectableWorks.every((work) => selectedKeys.has(work.key));

  const exactTop5Selected =
    top5SelectableWorks.length > 0 &&
    selectedWorks.length === top5SelectableWorks.length &&
    top5SelectableWorks.every((work) => selectedKeys.has(work.key));

  const toggleWorkSelection = useCallback((workKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(workKey)) {
        next.delete(workKey);
      } else {
        next.add(workKey);
      }
      return next;
    });
  }, []);

  const handleSelectTop5 = useCallback(() => {
    if (top5SelectableWorks.length === 0) return;
    setSelectedKeys((prev) => {
      const currentSelectedInFilter = selectableWorks.filter((w) => prev.has(w.key));
      const alreadyExactTop5 =
        currentSelectedInFilter.length === top5SelectableWorks.length &&
        top5SelectableWorks.every((w) => prev.has(w.key));
      if (alreadyExactTop5) {
        return new Set();
      }
      return new Set(top5SelectableWorks.map((w) => w.key));
    });
  }, [selectableWorks, top5SelectableWorks]);

  const handleSelectAll = useCallback(() => {
    if (selectableWorks.length === 0) return;
    setSelectedKeys((prev) => {
      const allSelected = selectableWorks.every((w) => prev.has(w.key));
      if (allSelected) {
        return new Set();
      }
      return new Set(selectableWorks.map((w) => w.key));
    });
  }, [selectableWorks]);

  const handleClearSelection = useCallback(() => {
    setSelectedKeys(new Set());
  }, []);

  const handleAddSelectedToQueue = async () => {
    if (selectedWorks.length === 0 || isAddingSelected) return;
    setQueueFeedback(null);
    setIsAddingSelected(true);
    try {
      const { items: added, syncedToCloud } = await addImportQueueItemsBatch(
        selectedWorks.map((work) => ({
          title: work.title,
          author: canonicalDisplayAuthor || work.author,
          year: work.year,
          genre: work.genre,
          priority: "normal",
          notes: (work.notes || "").trim().slice(0, 1500),
        })),
      );
      setJustAddedWorkKeys((prev) => {
        const next = { ...prev };
        for (const work of selectedWorks) {
          next[work.key] = true;
        }
        return next;
      });
      setSelectedKeys(new Set());
      const count = added.length || selectedWorks.length;
      setQueueFeedback({
        type: "info",
        message: syncedToCloud
          ? `Added ${count} ${count === 1 ? "work" : "works"} to your import queue.`
          : `Added ${count} ${count === 1 ? "work" : "works"} to your local import queue.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not add the selected works to your import queue.";
      setQueueFeedback({
        type: "error",
        message: `Saved locally, but cloud sync encountered an issue: ${msg}`,
      });
    } finally {
      setIsAddingSelected(false);
    }
  };

  const handleAddToQueue = async (work: UnifiedAuthorWork) => {
    if (addingWorkKeys[work.key]) return;
    const existing = findDuplicateQueueItem(work.title, work.author, queueItems);
    if (existing) {
      onOpenImportQueue?.();
      return;
    }

    setQueueFeedback(null);
    setAddingWorkKeys((prev) => ({ ...prev, [work.key]: true }));
    try {
      const { syncedToCloud } = await addImportQueueItem({
        title: work.title,
        author: canonicalDisplayAuthor || work.author,
        year: work.year,
        genre: work.genre,
        priority: "normal",
        notes: (work.notes || "").trim().slice(0, 1500),
      });
      setJustAddedWorkKeys((prev) => ({ ...prev, [work.key]: true }));
      setSelectedKeys((prev) => {
        if (!prev.has(work.key)) return prev;
        const next = new Set(prev);
        next.delete(work.key);
        return next;
      });
      setQueueFeedback({
        type: "info",
        message: syncedToCloud
          ? `Added "${work.title}" to your import queue.`
          : `Added "${work.title}" to your local import queue.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not add this work to your import queue.";
      setQueueFeedback({
        type: "error",
        message: `Saved locally, but cloud sync encountered an issue: ${msg}`,
      });
    } finally {
      setAddingWorkKeys((prev) => {
        const next = { ...prev };
        delete next[work.key];
        return next;
      });
    }
  };

  if (authorCandidates.length === 0) {
    return null;
  }

  if (isOffline && unified.imported.length === 0) {
    return null;
  }

  const visibleWorks = isExpanded
    ? filteredAndSortedWorks
    : filteredAndSortedWorks.slice(0, INITIAL_VISIBLE_COUNT);
  const hiddenCount = Math.max(
    0,
    filteredAndSortedWorks.length - visibleWorks.length,
  );

  const summaryParts: string[] = [];
  if (unified.imported.length > 0) {
    summaryParts.push(`${unified.imported.length} in library`);
  }
  if (unified.queued.length > 0) {
    summaryParts.push(`${unified.queued.length} queued`);
  }
  if (unified.notImported.length > 0) {
    summaryParts.push(`${unified.notImported.length} not imported`);
  }

  return (
    <section
      aria-labelledby="author-bibliography-heading"
      className={cn(
        "mt-7 pt-6 border-t",
        isDarkMode ? "border-[#3a3128]" : "border-black/10",
      )}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 mb-3">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
          <div className="inline-flex items-center gap-2 min-w-0">
            <Feather className="w-4 h-4 text-amber-500 shrink-0" />
            <h2
              id="author-bibliography-heading"
              className={cn(
                "text-xs uppercase tracking-[0.2em] font-sans font-bold whitespace-nowrap",
                isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
              )}
            >
              Author Bibliography
            </h2>
          </div>
          <span
            className={cn(
              "text-sm font-serif italic truncate",
              isDarkMode ? "text-amber-200/90" : "text-[#4a2e16]",
            )}
          >
            {canonicalDisplayAuthor}
          </span>
          {authorStanding.score !== null && (
            <span
              className={cn(
                "text-[11px] font-sans tabular-nums whitespace-nowrap",
                isDarkMode ? "text-[#9c9284]" : "text-[#6b533b]",
              )}
            >
              · Canon Score {authorStanding.score}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {summaryParts.length > 0 && (
            <span
              className={cn(
                "hidden md:inline text-[11px] font-sans tabular-nums mr-1.5",
                isDarkMode ? "text-[#9c9284]" : "text-[#5c4732]",
              )}
            >
              {summaryParts.join(" · ")}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing || isLoading}
            title={`Refresh full bibliography for ${canonicalDisplayAuthor}`}
            className={cn(
              "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-[11px] font-sans font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-55 disabled:cursor-wait",
              isDarkMode
                ? "border-[#463b30] bg-[#1a1612] text-[#e5dccf] hover:bg-white/10 hover:border-amber-500/50 hover:text-amber-200 cursor-pointer"
                : "border-[#c7b08e] bg-[#decaa9]/80 text-[#3a3026] hover:bg-[#cfb488] hover:border-amber-700/50 hover:text-amber-950 cursor-pointer",
            )}
          >
            <RefreshCw
              className={cn(
                "w-3 h-3 shrink-0",
                (isRefreshing || isLoading) && "animate-spin",
              )}
            />
            <span>{isRefreshing ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* Co-author selector if book has multiple named authors */}
      {authorCandidates.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          {authorCandidates.map((name, idx) => {
            const active = idx === selectedAuthorIdx;
            return (
              <button
                key={name}
                type="button"
                onClick={() => setSelectedAuthorIdx(idx)}
                className={cn(
                  "px-2.5 py-1 rounded text-xs font-sans font-medium border transition-colors cursor-pointer whitespace-nowrap",
                  active
                    ? isDarkMode
                      ? "bg-amber-500/20 border-amber-400/50 text-amber-200"
                      : "bg-[#cfb386] border-[#8c5a2b]/60 text-[#221409]"
                    : isDarkMode
                      ? "bg-[#1a1612] border-[#352c23] text-[#b8afa2] hover:text-[#f5efe6]"
                      : "bg-[#e7d6b9]/70 border-[#c7b08e] text-[#4e3621] hover:bg-[#dcc49c]",
                )}
              >
                {name}
              </button>
            );
          })}
        </div>
      )}

      {/* Filter & Sort Toolbar */}
      {unified.all.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div
            role="tablist"
            aria-label="Filter bibliography by library status"
            className={cn(
              "inline-flex flex-wrap items-center gap-1 p-0.5 rounded-md border",
              isDarkMode
                ? "bg-[#141210]/90 border-[#2e261e]"
                : "bg-[#d8c19c]/65 border-[#b89b72]/60",
            )}
          >
            {(
              [
                { id: "all", label: "All", count: unified.all.length },
                { id: "imported", label: "In Library", count: unified.imported.length },
                { id: "queued", label: "Queued", count: unified.queued.length },
                {
                  id: "not_imported",
                  label: "Not Imported",
                  count: unified.notImported.length,
                },
              ] as const
            )
              .filter((tab) => tab.id === "all" || tab.count > 0)
              .map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setStatusFilter(tab.id);
                      setIsExpanded(false);
                    }}
                    className={cn(
                      "px-2.5 py-1 rounded text-[11px] font-sans font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums",
                      active
                        ? isDarkMode
                          ? "bg-[#2a231c] text-[#f5efe6] shadow-sm"
                          : "bg-[#f5ebd8] text-[#1b1109] shadow-sm"
                        : isDarkMode
                          ? "text-[#a89b8b] hover:text-[#ece6dd]"
                          : "text-[#4e3621] hover:text-[#1b1109]",
                    )}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
          </div>

          <div
            aria-label="Sort bibliography"
            className={cn(
              "inline-flex items-center gap-1 p-0.5 rounded-md border",
              isDarkMode
                ? "bg-[#141210]/90 border-[#2e261e]"
                : "bg-[#d8c19c]/65 border-[#b89b72]/60",
            )}
          >
            {(
              [
                { id: "acclaim", label: "Acclaim" },
                { id: "chronological", label: "Chronological" },
                { id: "title", label: "A–Z" },
              ] as const
            ).map((option) => {
              const active = sortMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setSortMode(option.id)}
                  className={cn(
                    "px-2 py-1 rounded text-[11px] font-sans font-medium transition-colors cursor-pointer whitespace-nowrap",
                    active
                      ? isDarkMode
                        ? "bg-[#2a231c] text-amber-200 shadow-sm"
                        : "bg-[#f5ebd8] text-[#1b1109] shadow-sm"
                      : isDarkMode
                        ? "text-[#a89b8b] hover:text-[#ece6dd]"
                        : "text-[#4e3621] hover:text-[#1b1109]",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Feedback & Error notices */}
      {queueFeedback && (
        <div
          role={queueFeedback.type === "error" ? "alert" : "status"}
          className={cn(
            "mb-3 px-3 py-2 rounded-md border text-xs font-sans flex items-center justify-between gap-2",
            queueFeedback.type === "error"
              ? isDarkMode
                ? "bg-red-950/35 border-red-800/50 text-red-200"
                : "bg-red-50 border-red-200 text-red-900"
              : isDarkMode
                ? "bg-emerald-950/30 border-emerald-800/45 text-emerald-200"
                : "bg-emerald-50 border-emerald-300 text-emerald-900",
          )}
        >
          <span>{queueFeedback.message}</span>
          {onOpenImportQueue && queueFeedback.type === "info" && (
            <button
              type="button"
              onClick={onOpenImportQueue}
              className="underline font-semibold whitespace-nowrap cursor-pointer shrink-0"
            >
              View Queue
            </button>
          )}
        </div>
      )}

      {fetchError && (
        <div
          role="alert"
          className={cn(
            "mb-3 px-3 py-2 rounded-md border text-xs font-sans flex items-center justify-between gap-2",
            isDarkMode
              ? "bg-amber-950/30 border-amber-800/45 text-amber-200"
              : "bg-amber-50 border-amber-300 text-amber-950",
          )}
        >
          <span>
            Showing catalog works only — {fetchError}
          </span>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            className="underline font-semibold whitespace-nowrap cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Bibliography List */}
      {isLoading && visibleWorks.length === 0 ? (
        <div
          className={cn(
            "rounded-lg border px-4 py-6 flex items-center justify-center gap-2 text-xs font-sans",
            isDarkMode
              ? "bg-[#141210]/60 border-[#2e261e] text-[#a89b8b]"
              : "bg-[#e7d7bc]/60 border-[#b89b72]/60 text-[#4e3621]",
          )}
        >
          <Loader2 className="w-4 h-4 animate-spin text-amber-500 shrink-0" />
          <span>Loading bibliography for {canonicalDisplayAuthor}...</span>
        </div>
      ) : visibleWorks.length === 0 ? (
        <div
          className={cn(
            "rounded-lg border px-4 py-5 text-center text-xs font-sans",
            isDarkMode
              ? "bg-[#141210]/60 border-[#2e261e] text-[#a89b8b]"
              : "bg-[#e7d7bc]/60 border-[#b89b72]/60 text-[#4e3621]",
          )}
        >
          No works found in this filter for {canonicalDisplayAuthor}.
        </div>
      ) : (
        <div
          className={cn(
            "rounded-lg border overflow-hidden",
            isDarkMode
              ? "bg-[#141210]/70 border-[#2e261e]"
              : "bg-[#efe2c9]/75 border-[#b89b72]/70",
          )}
        >
          {/* Quick Multi-Select Toolbar for Unimported Works */}
          {selectableWorks.length > 0 && (
            <div
              className={cn(
                "px-3.5 sm:px-4 py-2 border-b flex flex-wrap items-center justify-between gap-2 text-xs font-sans",
                isDarkMode
                  ? "bg-[#1a1612]/90 border-[#2a231c]"
                  : "bg-[#e3cfa9]/80 border-[#c8b08a]/75",
              )}
            >
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={handleSelectTop5}
                  disabled={isAddingSelected}
                  className={cn(
                    "px-2 py-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50",
                    exactTop5Selected
                      ? isDarkMode
                        ? "bg-amber-500/20 border-amber-400/55 text-amber-200"
                        : "bg-[#cfb386] border-[#8c5a2b]/70 text-[#1b1109]"
                      : isDarkMode
                        ? "bg-[#141210] border-[#3a3128] text-amber-300 hover:border-amber-500/50 hover:text-amber-200"
                        : "bg-[#f4e8d2] border-[#b89b72] text-[#5c320d] hover:bg-[#ead8b8]",
                  )}
                >
                  Select top 5
                </button>
                <button
                  type="button"
                  onClick={handleSelectAll}
                  disabled={isAddingSelected}
                  className={cn(
                    "px-2 py-1 rounded border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer tabular-nums disabled:opacity-50",
                    allSelectableSelected
                      ? isDarkMode
                        ? "bg-amber-500/20 border-amber-400/55 text-amber-200"
                        : "bg-[#cfb386] border-[#8c5a2b]/70 text-[#1b1109]"
                      : isDarkMode
                        ? "bg-[#141210] border-[#3a3128] text-amber-300 hover:border-amber-500/50 hover:text-amber-200"
                        : "bg-[#f4e8d2] border-[#b89b72] text-[#5c320d] hover:bg-[#ead8b8]",
                  )}
                >
                  {allSelectableSelected
                    ? "Deselect all"
                    : `Select all (${selectableWorks.length})`}
                </button>
                {selectedWorks.length > 0 && !allSelectableSelected && (
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    disabled={isAddingSelected}
                    className={cn(
                      "text-[11px] font-medium hover:underline underline-offset-2 whitespace-nowrap cursor-pointer disabled:opacity-50",
                      isDarkMode
                        ? "text-[#9c9284] hover:text-[#ece6dd]"
                        : "text-[#5c4732] hover:text-[#1b1109]",
                    )}
                  >
                    Clear ({selectedWorks.length})
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {selectedWorks.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => void handleAddSelectedToQueue()}
                    disabled={isAddingSelected}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors whitespace-nowrap cursor-pointer tabular-nums disabled:opacity-60 disabled:cursor-wait"
                  >
                    {isAddingSelected ? (
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    ) : (
                      <Plus className="w-3 h-3 shrink-0" />
                    )}
                    <span>
                      {isAddingSelected
                        ? "Adding..."
                        : `Add ${selectedWorks.length} to Queue`}
                    </span>
                  </button>
                ) : (
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      isDarkMode ? "text-[#9c9284]" : "text-[#5c4732]",
                    )}
                  >
                    {selectableWorks.length}{" "}
                    {selectableWorks.length === 1 ? "work" : "works"} not imported
                  </span>
                )}
              </div>
            </div>
          )}

          <ul
            className={cn(
              "divide-y",
              isDarkMode ? "divide-[#26201a]" : "divide-[#c8b08a]/65",
            )}
          >
            {visibleWorks.map((work) => {
              const isCurrentBook =
                work.matchedNovel?.id === currentMetadata.id;
              const isImported = Boolean(work.matchedNovel);
              const isQueued =
                !isImported &&
                (work.status === "queued" ||
                  Boolean(justAddedWorkKeys[work.key]) ||
                  Boolean(
                    findDuplicateQueueItem(work.title, work.author, queueItems),
                  ));
              const isAdding = Boolean(addingWorkKeys[work.key]);
              const isSelectable = !isImported && !isQueued;
              const isSelected = isSelectable && selectedKeys.has(work.key);

              const coverSrc = work.matchedNovel
                ? resolveDirectMediaUrl(
                    resolveCoverThumbnail(
                      resolveCoverImage(work.matchedNovel, work.matchedNovel.id),
                    ) || resolveCoverImage(work.matchedNovel, work.matchedNovel.id),
                  )
                : "";

              const metaParts: string[] = [];
              if (work.genre) metaParts.push(work.genre);
              if (work.greatestBooksScore !== null) {
                metaParts.push(`Score ${work.greatestBooksScore}`);
              }

              return (
                <li
                  key={work.key}
                  className={cn(
                    "px-3.5 sm:px-4 py-3 flex items-start sm:items-center gap-3 transition-colors",
                    isSelected
                      ? isDarkMode
                        ? "bg-amber-500/[0.09]"
                        : "bg-[#e2c89c]/80"
                      : isCurrentBook
                        ? isDarkMode
                          ? "bg-amber-500/[0.07]"
                          : "bg-[#dfc79f]/70"
                        : isDarkMode
                          ? "hover:bg-white/[0.03]"
                          : "hover:bg-[#e5d2b0]/75",
                  )}
                >
                  {/* Selection Checkbox (aligned column when unimported works are present) */}
                  {selectableWorks.length > 0 && (
                    <div className="w-4 shrink-0 flex items-center justify-center pt-0.5 sm:pt-0">
                      {isSelectable ? (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isSelected}
                          aria-label={`Select ${work.title}`}
                          onClick={() => toggleWorkSelection(work.key)}
                          disabled={isAddingSelected}
                          className={cn(
                            "w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-50",
                            isSelected
                              ? "bg-amber-600 border-amber-600 text-white"
                              : isDarkMode
                                ? "border-[#54473a] bg-[#1a1612] hover:border-amber-400/70"
                                : "border-[#96784e] bg-[#f7ecd9] hover:border-amber-800",
                          )}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[2.75]" />}
                        </button>
                      ) : (
                        <span className="w-4 h-4 block" aria-hidden="true" />
                      )}
                    </div>
                  )}

                  {/* Publication Year */}
                  <span
                    className={cn(
                      "w-14 sm:w-16 shrink-0 font-mono tabular-nums text-[11px] pt-0.5 sm:pt-0",
                      isDarkMode ? "text-[#9c9080]" : "text-[#634b34]",
                    )}
                  >
                    {work.year || "—"}
                  </span>

                  {/* Subtle mini cover thumb for imported works */}
                  {isImported && coverSrc && (
                    <div
                      className={cn(
                        "hidden sm:block w-7 h-10 rounded-[3px] overflow-hidden shrink-0 border",
                        isDarkMode
                          ? "border-white/10 bg-[#211c18]"
                          : "border-[#96784e]/50 bg-[#d5bb90]",
                      )}
                    >
                      <img
                        src={coverSrc}
                        alt={work.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}

                  {/* Work Title, Metadata & Concise Note */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {isImported && !isCurrentBook && work.matchedNovel ? (
                        <button
                          type="button"
                          onClick={() => onSelectNovel(work.matchedNovel!.id)}
                          className={cn(
                            "text-left font-serif font-semibold text-sm hover:underline cursor-pointer transition-colors",
                            isDarkMode
                              ? "text-[#f5efe6] hover:text-amber-200"
                              : "text-[#1b1109] hover:text-[#6b3c12]",
                          )}
                        >
                          {work.title}
                        </button>
                      ) : (
                        <span
                          className={cn(
                            "font-serif font-semibold text-sm",
                            isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
                          )}
                        >
                          {work.title}
                        </span>
                      )}

                      {metaParts.length > 0 && (
                        <span
                          className={cn(
                            "text-[11px] font-sans tabular-nums",
                            isDarkMode ? "text-[#9c9080]" : "text-[#634b34]",
                          )}
                        >
                          {metaParts.join(" · ")}
                        </span>
                      )}
                    </div>

                    {work.notes && (
                      <p
                        className={cn(
                          "text-xs font-sans leading-relaxed mt-0.5 line-clamp-1 sm:line-clamp-2",
                          isDarkMode ? "text-[#b8afa2]/90" : "text-[#4a3520]",
                        )}
                      >
                        {work.notes}
                      </p>
                    )}
                  </div>

                  {/* Right-aligned Status / Action */}
                  <div className="shrink-0 flex items-center">
                    {isCurrentBook ? (
                      <span
                        className={cn(
                          "text-[11px] font-sans font-semibold whitespace-nowrap px-1.5",
                          isDarkMode ? "text-amber-300/90" : "text-[#7a4515]",
                        )}
                      >
                        Current Book
                      </span>
                    ) : isImported && work.matchedNovel ? (
                      <button
                        type="button"
                        onClick={() => onSelectNovel(work.matchedNovel!.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-sans font-semibold border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500",
                          isDarkMode
                            ? "bg-[#211c18] border-[#463b30] text-[#f5efe6] hover:bg-white/10 hover:border-amber-500/50 hover:text-amber-200"
                            : "light-vellum-btn",
                        )}
                      >
                        <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>Open</span>
                      </button>
                    ) : isQueued ? (
                      <button
                        type="button"
                        onClick={() => onOpenImportQueue?.()}
                        disabled={!onOpenImportQueue}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-sans font-semibold border transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500",
                          onOpenImportQueue ? "cursor-pointer" : "cursor-default",
                          isDarkMode
                            ? "bg-emerald-950/45 border-emerald-700/60 text-emerald-200 hover:bg-emerald-900/50"
                            : "bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100",
                        )}
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>In Queue</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleAddToQueue(work)}
                        disabled={isAdding}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-sans font-semibold border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 disabled:opacity-60 disabled:cursor-wait",
                          isDarkMode
                            ? "bg-amber-500/15 border-amber-500/45 text-amber-200 hover:bg-amber-500/25 hover:text-amber-100"
                            : "bg-[#d5bb90] border-amber-700/40 text-amber-950 hover:bg-[#e5cfa9] hover:border-amber-800/60",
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
                </li>
              );
            })}
          </ul>

          {/* Bottom Selection Action Bar when list is long */}
          {selectedWorks.length > 0 && visibleWorks.length > 6 && (
            <div
              className={cn(
                "px-3.5 sm:px-4 py-2.5 border-t flex items-center justify-between gap-3 text-xs font-sans",
                isDarkMode
                  ? "bg-[#1a1612]/90 border-[#2a231c]"
                  : "bg-[#e3cfa9]/80 border-[#c8b08a]/75",
              )}
            >
              <div className="flex items-center gap-3 tabular-nums">
                <span
                  className={cn(
                    "font-semibold",
                    isDarkMode ? "text-[#f5efe6]" : "text-[#1b1109]",
                  )}
                >
                  {selectedWorks.length}{" "}
                  {selectedWorks.length === 1 ? "work" : "works"} selected
                </span>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  disabled={isAddingSelected}
                  className={cn(
                    "text-[11px] font-medium hover:underline underline-offset-2 cursor-pointer disabled:opacity-50",
                    isDarkMode
                      ? "text-[#9c9284] hover:text-[#ece6dd]"
                      : "text-[#5c4732] hover:text-[#1b1109]",
                  )}
                >
                  Clear
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleAddSelectedToQueue()}
                disabled={isAddingSelected}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors whitespace-nowrap cursor-pointer tabular-nums disabled:opacity-60 disabled:cursor-wait"
              >
                {isAddingSelected ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {isAddingSelected
                    ? "Adding..."
                    : `Add ${selectedWorks.length} to Queue`}
                </span>
              </button>
            </div>
          )}

          {/* Background loading indicator when catalog entries are already visible */}
          {isLoading && visibleWorks.length > 0 && (
            <div
              className={cn(
                "px-4 py-2 border-t flex items-center gap-2 text-[11px] font-sans",
                isDarkMode
                  ? "border-[#26201a] text-[#9c9080] bg-[#12100e]/60"
                  : "border-[#c8b08a]/65 text-[#5c4732] bg-[#e5d3b2]/60",
              )}
            >
              <Loader2 className="w-3 h-3 animate-spin text-amber-500 shrink-0" />
              <span>Loading complete bibliography...</span>
            </div>
          )}
        </div>
      )}

      {/* Expand / Collapse Footer */}
      {(hiddenCount > 0 || isExpanded) && filteredAndSortedWorks.length > INITIAL_VISIBLE_COUNT && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border text-xs font-sans font-semibold transition-colors cursor-pointer whitespace-nowrap",
              isDarkMode
                ? "border-[#463b30] bg-[#1a1612] text-[#e5dccf] hover:bg-white/10 hover:border-amber-500/50 hover:text-amber-200"
                : "border-[#b89b72] bg-[#e4d2b2] text-[#3a2614] hover:bg-[#d7bf96]",
            )}
          >
            {isExpanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                <span>Show fewer works</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Show all {filteredAndSortedWorks.length} works ({hiddenCount} more)
                </span>
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
};
