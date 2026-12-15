import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  RefreshCw,
  X,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  ExternalLink,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { resolveBackendUrl } from "../lib/platform";
import { cn } from "@/lib/utils";
import { NovelMetadata } from "../types";

interface S3ListEntry {
  key?: string;
  url?: string;
  lastModified?: string | null;
  size?: number;
}

export interface ThematicBackgroundEntry {
  key: string;
  url: string;
  novelId: string;
  novelTitle: string;
  themeKey: string;
  themeLabel: string;
  extension: string;
  lastModified: string | null;
  lastModifiedMs: number;
  size: number;
}

interface ThematicGalleryTabProps {
  novels: NovelMetadata[];
  currentNovelId: string;
  assetVersion: number;
  onSelectNovel?: (novelId: string) => void;
}

const PAGE_SIZE = 18;
const THEMATIC_KEY_REGEX = /^backgrounds\/fallbacks\/([^/]+)\/([^/]+)\.(png|jpe?g|webp)$/i;

function humanizeSlug(slug: string): string {
  return slug
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Unknown date";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatFullTimestamp(iso: string | null): string {
  if (!iso) return "Unknown date";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const ThematicImageCard: React.FC<{
  item: ThematicBackgroundEntry;
  assetVersion: number;
  onOpen: (item: ThematicBackgroundEntry) => void;
}> = React.memo(({ item, assetVersion, onOpen }) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const imageSrc = useMemo(() => {
    const resolved = resolveBackendUrl(item.url);
    const sep = resolved.includes("?") ? "&" : "?";
    return `${resolved}${sep}v=${assetVersion}`;
  }, [item.url, assetVersion]);

  const sizeLabel = formatFileSize(item.size);
  const dateLabel = formatTimestamp(item.lastModified);

  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="group text-left bg-[#decaa9] dark:bg-[#1e1a16] border border-[#e3d9c8] dark:border-[#2e261f] hover:border-[#8b7355] dark:hover:border-[#a88b67] rounded-lg overflow-hidden transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7355] cursor-pointer flex flex-col"
    >
      <div className="relative aspect-video w-full bg-[#ede6d8] dark:bg-[#141210] overflow-hidden">
        {failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-[#8b7355] dark:text-[#a89b8b] px-4 text-center">
            <ImageIcon className="w-6 h-6 opacity-60" />
            <span className="text-xs font-serif truncate max-w-full">
              {item.themeLabel}
            </span>
          </div>
        ) : (
          <>
            {!loaded && (
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-[#ebe4d6] dark:bg-[#1a1613]"
              />
            )}
            <img
              src={imageSrc}
              alt={`${item.novelTitle} — ${item.themeLabel}`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              className={cn(
                "w-full h-full object-cover transition-[transform,opacity] duration-200 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100",
                loaded ? "opacity-100" : "opacity-0",
              )}
            />
          </>
        )}
      </div>

      <div className="p-3 space-y-1 min-w-0">
        <div className="font-serif font-semibold text-sm text-[#21150c] dark:text-[#f5efe6] truncate">
          {item.themeLabel}
        </div>
        <div className="text-xs text-[#6e5f4d] dark:text-[#b8aa99] truncate">
          {item.novelTitle}
        </div>
        <div className="text-[11px] text-[#8c7b67] dark:text-[#8c7f70] flex items-center gap-1.5 tabular-nums pt-0.5 truncate">
          <span>{dateLabel}</span>
          {sizeLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{sizeLabel}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{item.extension}</span>
        </div>
      </div>
    </button>
  );
});

ThematicImageCard.displayName = "ThematicImageCard";

export const ThematicGalleryTab: React.FC<ThematicGalleryTabProps> = ({
  novels,
  currentNovelId,
  assetVersion,
  onSelectNovel,
}) => {
  const [items, setItems] = useState<ThematicBackgroundEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | "current">("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const novelTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of novels) {
      map.set(n.id, n.title);
    }
    return map;
  }, [novels]);

  const fetchThematicBackgrounds = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/s3/list?prefix=${encodeURIComponent("backgrounds/fallbacks/")}`,
      );
      if (!res.ok) {
        throw new Error(`Unable to list thematic stage images (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { items?: S3ListEntry[] };
      const parsed: ThematicBackgroundEntry[] = [];

      for (const raw of data.items || []) {
        if (!raw?.key) continue;
        const match = raw.key.match(THEMATIC_KEY_REGEX);
        if (!match) continue;

        const [, novelId, themeKey, ext] = match;
        const lastModified =
          typeof raw.lastModified === "string" && raw.lastModified
            ? raw.lastModified
            : null;
        const parsedMs = lastModified ? Date.parse(lastModified) : 0;

        parsed.push({
          key: raw.key,
          url: raw.url || `/api/s3/get?key=${encodeURIComponent(raw.key)}`,
          novelId,
          novelTitle: novelTitleMap.get(novelId) || humanizeSlug(novelId),
          themeKey,
          themeLabel: humanizeSlug(themeKey),
          extension: ext.toUpperCase(),
          lastModified,
          lastModifiedMs: Number.isFinite(parsedMs) ? parsedMs : 0,
          size: typeof raw.size === "number" ? raw.size : 0,
        });
      }

      // Latest first, deterministic tie-breaker by key descending
      parsed.sort((a, b) => {
        if (b.lastModifiedMs !== a.lastModifiedMs) {
          return b.lastModifiedMs - a.lastModifiedMs;
        }
        return b.key.localeCompare(a.key);
      });

      setItems(parsed);
      setVisibleCount(PAGE_SIZE);
    } catch (err: any) {
      setError(
        err?.message || "Failed to load thematic stage images from storage.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [novelTitleMap]);

  useEffect(() => {
    void fetchThematicBackgrounds();
  }, [fetchThematicBackgrounds]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (scopeFilter === "current" && item.novelId !== currentNovelId) {
        return false;
      }
      if (!q) return true;
      return (
        item.novelTitle.toLowerCase().includes(q) ||
        item.novelId.toLowerCase().includes(q) ||
        item.themeLabel.toLowerCase().includes(q) ||
        item.themeKey.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, scopeFilter, currentNovelId]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    setLightboxIndex(null);
  }, [searchQuery, scopeFilter]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );
  const hasMore = visibleCount < filteredItems.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || isLoading) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) =>
            Math.min(prev + PAGE_SIZE, filteredItems.length),
          );
        }
      },
      { rootMargin: "400px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isLoading, filteredItems.length]);

  const activeLightboxItem =
    lightboxIndex !== null ? filteredItems[lightboxIndex] ?? null : null;

  useEffect(() => {
    if (lightboxIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxIndex(null);
      } else if (e.key === "ArrowRight") {
        setLightboxIndex((prev) => {
          if (prev === null) return null;
          const next = Math.min(prev + 1, filteredItems.length - 1);
          if (next >= visibleCount) {
            setVisibleCount((v) => Math.min(v + PAGE_SIZE, filteredItems.length));
          }
          return next;
        });
      } else if (e.key === "ArrowLeft") {
        setLightboxIndex((prev) => (prev === null ? null : Math.max(prev - 1, 0)));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxIndex, filteredItems.length, visibleCount]);

  const handleOpenItem = useCallback(
    (item: ThematicBackgroundEntry) => {
      const idx = filteredItems.findIndex((candidate) => candidate.key === item.key);
      if (idx >= 0) {
        setLightboxIndex(idx);
      }
    },
    [filteredItems],
  );

  const currentNovelTitle =
    novelTitleMap.get(currentNovelId) || humanizeSlug(currentNovelId);

  return (
    <div className="flex-1 flex flex-col space-y-5 min-w-0">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by book title or theme name..."
            aria-label="Filter thematic stage images"
            className="w-full h-10 bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] rounded pl-9 pr-8 text-sm text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#9b8b76] dark:placeholder:text-[#7a6d5e] focus:outline-none focus:border-[#8b7355] dark:focus:border-[#a88b67]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear filter"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8c7b67] hover:text-[#2d1f13] dark:hover:text-[#f5efe6] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex bg-[#e8dec9] dark:bg-[#141210] p-0.5 rounded-sm shrink-0">
            <button
              type="button"
              onClick={() => setScopeFilter("all")}
              className={cn(
                "px-3 py-2 sm:py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                scopeFilter === "all"
                  ? "bg-white dark:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
                  : "text-[#5c4d3c] dark:text-[#cfc3b3] hover:bg-white/50 dark:hover:bg-white/10",
              )}
            >
              All Novels
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter("current")}
              className={cn(
                "px-3 py-2 sm:py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                scopeFilter === "current"
                  ? "bg-white dark:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6] shadow-sm"
                  : "text-[#5c4d3c] dark:text-[#cfc3b3] hover:bg-white/50 dark:hover:bg-white/10",
              )}
              title={`Filter to ${currentNovelTitle}`}
            >
              Current Novel
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchThematicBackgrounds()}
            disabled={isLoading}
            title="Refresh thematic stage images"
            aria-label="Refresh thematic stage images"
            className="h-10 w-10 sm:h-9 sm:w-9 flex items-center justify-center rounded border border-[#96784e] dark:border-[#352c23] bg-[#decaa9] dark:bg-[#191613] text-[#5c4d3c] dark:text-[#d4b88c] hover:border-[#8b7355] transition-colors shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={cn("w-4 h-4", isLoading && "animate-spin")} />
          </button>
        </div>
      </div>

      {/* Quiet metadata line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#786b59] dark:text-[#a89b8b] tabular-nums">
        <div className="flex items-center gap-2">
          <span>
            {isLoading
              ? "Loading thematic stage images..."
              : `Showing ${visibleItems.length.toLocaleString()} of ${filteredItems.length.toLocaleString()} stage images`}
          </span>
          {!isLoading && scopeFilter === "current" && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[240px]">{currentNovelTitle}</span>
            </>
          )}
        </div>
        <span>Ordered by latest first</span>
      </div>

      {/* States */}
      {error ? (
        <div className="border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 rounded-lg p-6 text-center space-y-3">
          <div className="inline-flex items-center gap-2 text-sm font-medium text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <div>
            <button
              type="button"
              onClick={() => void fetchThematicBackgrounds()}
              className="px-4 py-2 text-xs font-medium rounded border border-[#96784e] dark:border-[#352c23] bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] hover:border-[#8b7355] cursor-pointer"
            >
              Try again
            </button>
          </div>
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-[#decaa9] dark:bg-[#1e1a16] border border-[#e3d9c8] dark:border-[#2e261f] rounded-lg overflow-hidden"
            >
              <div className="aspect-video w-full bg-[#ebe4d6] dark:bg-[#241f1b] animate-pulse" />
              <div className="p-3 space-y-2">
                <div className="h-4 w-2/3 bg-[#ebe4d6] dark:bg-[#241f1b] rounded animate-pulse" />
                <div className="h-3 w-1/2 bg-[#f1ebe0] dark:bg-[#1e1a16] rounded animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="border border-[#e3d9c8] dark:border-[#2e261f] bg-[#decaa9] dark:bg-[#1e1a16] rounded-lg py-12 px-6 text-center space-y-2">
          <ImageIcon className="w-8 h-8 text-[#a89b8b] mx-auto opacity-60" />
          <p className="text-sm font-serif text-[#21150c] dark:text-[#f5efe6]">
            No thematic stage images match this filter.
          </p>
          {(searchQuery || scopeFilter === "current") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setScopeFilter("all");
              }}
              className="text-xs font-medium text-[#8b7355] dark:text-[#d4b88c] underline underline-offset-2 cursor-pointer"
            >
              Show all novels
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleItems.map((item) => (
              <ThematicImageCard
                key={item.key}
                item={item}
                assetVersion={assetVersion}
                onOpen={handleOpenItem}
              />
            ))}
          </div>

          {/* Infinite Scroll Sentinel */}
          <div
            ref={sentinelRef}
            className="py-6 flex flex-col items-center justify-center gap-2"
          >
            {hasMore ? (
              <button
                type="button"
                onClick={() =>
                  setVisibleCount((prev) =>
                    Math.min(prev + PAGE_SIZE, filteredItems.length),
                  )
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#5c4d3c] dark:text-[#d4b88c] border border-[#96784e] dark:border-[#352c23] rounded hover:border-[#8b7355] bg-[#decaa9] dark:bg-[#191613] transition-colors cursor-pointer"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin opacity-70" />
                <span>
                  Load more ({(filteredItems.length - visibleCount).toLocaleString()} remaining)
                </span>
              </button>
            ) : (
              <span className="text-xs text-[#8c7b67] dark:text-[#8c7f70] tabular-nums">
                End of gallery · {filteredItems.length.toLocaleString()} thematic{" "}
                {filteredItems.length === 1 ? "stage image" : "stage images"}
              </span>
            )}
          </div>
        </>
      )}

      {/* Fullscreen Lightbox */}
      {activeLightboxItem &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${activeLightboxItem.novelTitle} — ${activeLightboxItem.themeLabel}`}
            className="fixed inset-0 z-[10000] bg-black/90 flex flex-col items-center justify-center p-4 sm:p-8"
            onClick={() => setLightboxIndex(null)}
          >
            <div
              className="relative w-full max-w-5xl flex flex-col gap-3"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Top bar */}
              <div className="flex items-center justify-between gap-4 text-white">
                <div className="min-w-0">
                  <h3 className="font-serif text-lg sm:text-xl font-semibold truncate">
                    {activeLightboxItem.themeLabel}
                  </h3>
                  <div className="text-xs text-white/70 flex flex-wrap items-center gap-1.5 tabular-nums">
                    <span>{activeLightboxItem.novelTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatFullTimestamp(activeLightboxItem.lastModified)}</span>
                    {activeLightboxItem.size > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatFileSize(activeLightboxItem.size)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {(lightboxIndex ?? 0) + 1} / {filteredItems.length}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {onSelectNovel && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetNovelId = activeLightboxItem.novelId;
                        setLightboxIndex(null);
                        onSelectNovel(targetNovelId);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-white/10 hover:bg-white/20 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Novel</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(null)}
                    aria-label="Close lightbox"
                    className="h-10 w-10 flex items-center justify-center rounded bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Image stage */}
              <div className="relative bg-[#0f0d0b] rounded-lg overflow-hidden border border-white/10 flex items-center justify-center max-h-[76dvh]">
                <img
                  src={`${resolveBackendUrl(activeLightboxItem.url)}${activeLightboxItem.url.includes("?") ? "&" : "?"}v=${assetVersion}`}
                  alt={`${activeLightboxItem.novelTitle} — ${activeLightboxItem.themeLabel}`}
                  referrerPolicy="no-referrer"
                  className="max-h-[76dvh] w-auto max-w-full object-contain"
                />

                {lightboxIndex !== null && lightboxIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => setLightboxIndex((prev) => (prev ? prev - 1 : 0))}
                    aria-label="Previous image"
                    className="absolute left-3 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                )}

                {lightboxIndex !== null && lightboxIndex < filteredItems.length - 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = lightboxIndex + 1;
                      if (next >= visibleCount) {
                        setVisibleCount((v) =>
                          Math.min(v + PAGE_SIZE, filteredItems.length),
                        );
                      }
                      setLightboxIndex(next);
                    }}
                    aria-label="Next image"
                    className="absolute right-3 top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                )}
              </div>

              <div className="text-[11px] font-mono text-white/50 truncate">
                {activeLightboxItem.key}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
