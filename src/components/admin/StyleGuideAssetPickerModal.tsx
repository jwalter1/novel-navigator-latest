import React, { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  BookOpen,
  Check,
  Image as ImageIcon,
  Layers,
  Loader2,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { NovelMetadata } from "../../types";
import { listS3Objects } from "../../services/imageService";
import {
  buildStyleGuideAssetCatalog,
  getStyleAnchorKey,
  resolveNovelCoverStyleAnchor,
  resolveStyleAnchorPreviewUrl,
  type StyleAnchorRefInfo,
  type StyleGuideAssetCategory,
} from "../../lib/backgroundHarness";

interface StyleGuideAssetPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  novelId: string;
  novelTitle: string;
  assetFilter: "abridged" | "unabridged";
  currentBookCatalog: StyleAnchorRefInfo[];
  defaultCoverAnchor: StyleAnchorRefInfo | null;
  allNovels?: NovelMetadata[];
  selectedAnchors: StyleAnchorRefInfo[];
  maxSelections: number;
  isRefreshing?: boolean;
  onRefreshCurrentBook: () => Promise<void>;
  onApplySelection: (anchors: StyleAnchorRefInfo[]) => void;
}

type CategoryFilter = "all" | StyleGuideAssetCategory;

const CATEGORY_LABELS: Record<StyleGuideAssetCategory, string> = {
  cover: "Cover",
  chapter: "Chapter",
  scene: "Scene",
  page: "Stage",
  background: "Background",
  other: "Asset",
};

const CATEGORY_BADGE_CLASSES: Record<StyleGuideAssetCategory, string> = {
  cover:
    "bg-amber-900/85 text-amber-100 border-amber-500/50",
  chapter:
    "bg-emerald-900/85 text-emerald-100 border-emerald-500/50",
  scene:
    "bg-sky-900/85 text-sky-100 border-sky-500/50",
  page:
    "bg-violet-900/85 text-violet-100 border-violet-500/50",
  background:
    "bg-stone-900/85 text-stone-100 border-stone-500/50",
  other:
    "bg-stone-800/85 text-stone-100 border-stone-500/50",
};

export function StyleGuideAssetPickerModal({
  isOpen,
  onClose,
  novelId,
  novelTitle,
  assetFilter,
  currentBookCatalog,
  defaultCoverAnchor,
  allNovels = [],
  selectedAnchors,
  maxSelections,
  isRefreshing = false,
  onRefreshCurrentBook,
  onApplySelection,
}: StyleGuideAssetPickerModalProps) {
  const [draftSelection, setDraftSelection] = useState<StyleAnchorRefInfo[]>(selectedAnchors);
  const [sourceScope, setSourceScope] = useState<"current" | "other_books">("current");
  const [otherBookId, setOtherBookId] = useState<string>("__all_covers__");
  const [otherBookCatalog, setOtherBookCatalog] = useState<StyleAnchorRefInfo[]>([]);
  const [isLoadingOtherBook, setIsLoadingOtherBook] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [limitNotice, setLimitNotice] = useState(false);

  // Sync draft selection when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setDraftSelection(selectedAnchors);
    setCategoryFilter("all");
    setSearchQuery("");
    setLimitNotice(false);
  }, [isOpen, selectedAnchors]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const sortedOtherNovels = useMemo(
    () =>
      [...allNovels]
        .filter((n) => n.id !== novelId)
        .sort((a, b) =>
          (a.title || "").localeCompare(b.title || "", undefined, {
            sensitivity: "base",
          }),
        ),
    [allNovels, novelId],
  );

  // Load alternative book assets when browsing other books
  useEffect(() => {
    if (!isOpen || sourceScope !== "other_books") return;
    let cancelled = false;

    if (otherBookId === "__all_covers__") {
      const coverItems: StyleAnchorRefInfo[] = [];
      const seen = new Set<string>();
      for (const book of sortedOtherNovels) {
        const anchor = resolveNovelCoverStyleAnchor({
          novelId: book.id,
          novelTitle: book.title,
          coverImage: book.coverImage,
        });
        if (!anchor) continue;
        const key = getStyleAnchorKey(anchor);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        coverItems.push(anchor);
      }
      setOtherBookCatalog(coverItems);
      setIsLoadingOtherBook(false);
      return;
    }

    const targetBook = sortedOtherNovels.find((n) => n.id === otherBookId);
    if (!targetBook) {
      setOtherBookCatalog([]);
      return;
    }

    setIsLoadingOtherBook(true);
    const prefixes = [
      `novels/${targetBook.id}/`,
      `backgrounds/scenes/${targetBook.id}/`,
      `backgrounds/pages/${targetBook.id}/`,
      `backgrounds/fallbacks/${targetBook.id}/`,
      `scenes/${targetBook.id}/`,
    ];
    Promise.all(prefixes.map((p) => listS3Objects(p).catch(() => [])))
      .then((chunks) => {
        if (cancelled) return;
        const dedup = new Map<string, { key: string; url: string }>();
        for (const item of chunks.flat()) {
          if (item?.key) dedup.set(item.key, item);
        }
        const built = buildStyleGuideAssetCatalog({
          novelId: targetBook.id,
          novelTitle: targetBook.title,
          coverImage: targetBook.coverImage,
          existingAssets: Array.from(dedup.values()),
        });
        setOtherBookCatalog(built);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingOtherBook(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, sourceScope, otherBookId, sortedOtherNovels]);

  const activeCatalog =
    sourceScope === "current" ? currentBookCatalog : otherBookCatalog;

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: activeCatalog.length,
      cover: 0,
      chapter: 0,
      scene: 0,
      page: 0,
      background: 0,
      other: 0,
    };
    for (const item of activeCatalog) {
      const cat = item.category || "other";
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [activeCatalog]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeCatalog.filter((item) => {
      if (categoryFilter !== "all" && (item.category || "other") !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        (item.s3Key || "").toLowerCase().includes(q) ||
        (item.staticCoverPath || "").toLowerCase().includes(q)
      );
    });
  }, [activeCatalog, categoryFilter, searchQuery]);

  const selectedIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    draftSelection.forEach((item, idx) => {
      const key = getStyleAnchorKey(item);
      if (key) map.set(key, idx);
    });
    return map;
  }, [draftSelection]);

  if (!isOpen) return null;

  const toggleAsset = (asset: StyleAnchorRefInfo) => {
    const key = getStyleAnchorKey(asset);
    if (!key) return;
    setLimitNotice(false);
    setDraftSelection((prev) => {
      const existsIdx = prev.findIndex((item) => getStyleAnchorKey(item) === key);
      if (existsIdx >= 0) {
        return prev.filter((_, idx) => idx !== existsIdx);
      }
      if (prev.length >= maxSelections) {
        setLimitNotice(true);
        return prev;
      }
      return [...prev, asset];
    });
  };

  const removeSelectedAt = (idx: number) => {
    setLimitNotice(false);
    setDraftSelection((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleResetToDefaultCover = () => {
    setLimitNotice(false);
    setDraftSelection(defaultCoverAnchor ? [defaultCoverAnchor] : []);
  };

  const filterTabs: { id: CategoryFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "cover", label: "Covers" },
    { id: "chapter", label: "Chapters" },
    { id: "scene", label: "Scenes" },
    { id: "page", label: "Stage / Pages" },
    { id: "background", label: "Backgrounds" },
  ];

  return (
    <div
      className="fixed inset-0 z-[240] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-[#f5ede0] dark:bg-[#191511] border border-[#8b7355] dark:border-[#524536] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-[#8b7355]/50 dark:border-[#3c332a] bg-[#eadcc5] dark:bg-[#221c16]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#8b5a2b] dark:text-[#e2b675] shrink-0" />
              <h3 className="text-sm sm:text-base font-serif font-bold text-[#1a1109] dark:text-[#faf4ec] truncate">
                Select Style Guide Grounding Assets
              </h3>
            </div>
            <p className="text-[11px] text-[#4a3723] dark:text-[#c7b8a3] mt-0.5">
              Choose up to {maxSelections} stored assets (covers, chapter art, scene art, or stage backgrounds) to guide brushwork, color palette, and atmosphere across generated beats.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close style guide asset picker"
            className="shrink-0 h-8 w-8 rounded-full text-[#3a2714] dark:text-[#e2d6c3] hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Active Selection Tray */}
        <div className="px-4 py-2.5 border-b border-[#8b7355]/40 dark:border-[#352c23] bg-[#efe3cf] dark:bg-[#1f1a15] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#3a2714] dark:text-[#f0dfc6]">
                Active Style Guide ({draftSelection.length} / {maxSelections})
              </span>
              {limitNotice && (
                <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  Maximum of {maxSelections} style guide assets reached — remove one to add another.
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {defaultCoverAnchor && (
                <button
                  type="button"
                  onClick={handleResetToDefaultCover}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-[#8b7355]/60 dark:border-[#524536] bg-[#f8f1e5] dark:bg-[#2a231c] text-[#2b1c0e] dark:text-[#efe3cf] hover:bg-[#eadcc5] dark:hover:bg-[#352c23] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Default Cover Only
                </button>
              )}
              {draftSelection.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setLimitNotice(false);
                    setDraftSelection([]);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold border border-rose-700/40 dark:border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200 hover:bg-rose-500/20 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear
                </button>
              )}
            </div>
          </div>

          {draftSelection.length === 0 ? (
            <div className="text-[11px] italic text-[#5c4732] dark:text-[#a89883] py-1">
              No style guide assets selected. Storyboard beats will rely on prompt style instructions, rolling scene continuity, and character sprites.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {draftSelection.map((asset, idx) => {
                const preview = resolveStyleAnchorPreviewUrl(asset);
                const cat = asset.category || "other";
                return (
                  <div
                    key={getStyleAnchorKey(asset) || `${asset.label}-${idx}`}
                    className="flex items-center gap-2 pr-1.5 pl-1.5 py-1 border border-[#8b5a2b]/65 dark:border-[#c99d5e]/55 bg-[#fbf6ed] dark:bg-[#2a221a] max-w-[240px]"
                  >
                    <div className="relative w-11 h-7 shrink-0 bg-black/20 overflow-hidden border border-[#8b7355]/40">
                      {preview ? (
                        <img
                          src={preview}
                          alt={asset.label}
                          className={cn(
                            "w-full h-full",
                            cat === "cover" ? "object-contain bg-black/40" : "object-cover",
                          )}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon className="w-3.5 h-3.5 opacity-60" />
                        </div>
                      )}
                      <span className="absolute top-0 left-0 px-1 text-[9px] font-bold bg-[#1a1109]/85 text-amber-200 leading-tight">
                        #{idx + 1}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-[#1a1109] dark:text-[#faf4ec] truncate">
                        {asset.label}
                      </div>
                      <div className="text-[9px] uppercase tracking-wider text-[#6a5237] dark:text-[#bda98f]">
                        {CATEGORY_LABELS[cat]}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSelectedAt(idx)}
                      aria-label={`Remove ${asset.label}`}
                      className="p-0.5 text-[#5c4732] dark:text-[#c7b8a3] hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Repository Scope, Category Filters & Search */}
        <div className="px-4 py-2.5 border-b border-[#8b7355]/35 dark:border-[#352c23] bg-[#f5ede0] dark:bg-[#191511] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSourceScope("current");
                  setCategoryFilter("all");
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border transition-colors cursor-pointer",
                  sourceScope === "current"
                    ? "border-[#6e461f] dark:border-[#c99d5e] bg-[#3a2714] dark:bg-[#c99d5e] text-[#faf4ec] dark:text-[#1a1109]"
                    : "border-[#8b7355]/50 dark:border-[#524536] bg-[#f8f1e5] dark:bg-[#241e19] text-[#2b1c0e] dark:text-[#e8dcc8] hover:border-[#6e461f]",
                )}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>{novelTitle}</span>
                <span className="opacity-75 text-[10px]">({currentBookCatalog.length})</span>
              </button>

              {sortedOtherNovels.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceScope("other_books");
                    setCategoryFilter("all");
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border transition-colors cursor-pointer",
                    sourceScope === "other_books"
                      ? "border-[#6e461f] dark:border-[#c99d5e] bg-[#3a2714] dark:bg-[#c99d5e] text-[#faf4ec] dark:text-[#1a1109]"
                      : "border-[#8b7355]/50 dark:border-[#524536] bg-[#f8f1e5] dark:bg-[#241e19] text-[#2b1c0e] dark:text-[#e8dcc8] hover:border-[#6e461f]",
                  )}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Other Books in Repository</span>
                </button>
              )}

              {sourceScope === "other_books" && sortedOtherNovels.length > 0 && (
                <select
                  value={otherBookId}
                  onChange={(e) => {
                    setOtherBookId(e.target.value);
                    setCategoryFilter("all");
                  }}
                  className="px-2.5 py-1.5 text-xs font-semibold border border-[#8b7355]/60 dark:border-[#524536] bg-[#fbf6ed] dark:bg-[#241e19] text-[#1a1109] dark:text-[#faf4ec] [color-scheme:light] dark:[color-scheme:dark] max-w-[260px]"
                >
                  <option value="__all_covers__">All Other Book Covers ({sortedOtherNovels.length})</option>
                  {sortedOtherNovels.map((book) => (
                    <option key={book.id} value={book.id}>
                      {book.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6a5237] dark:text-[#a89883]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter chapters, scenes, keys..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-[#8b7355]/55 dark:border-[#524536] bg-[#fbf6ed] dark:bg-[#241e19] text-[#1a1109] dark:text-[#faf4ec] placeholder:text-[#7c654b] dark:placeholder:text-[#8f806e] focus:outline-none focus:border-[#6e461f] dark:focus:border-[#c99d5e]"
                />
              </div>
              {sourceScope === "current" && (
                <button
                  type="button"
                  onClick={() => void onRefreshCurrentBook()}
                  disabled={isRefreshing}
                  title="Reload stored assets from S3 repository"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#8b7355]/55 dark:border-[#524536] bg-[#f8f1e5] dark:bg-[#241e19] text-[#2b1c0e] dark:text-[#efe3cf] hover:bg-[#eadcc5] dark:hover:bg-[#322920] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {filterTabs.map((tab) => {
              const count = categoryCounts[tab.id] || 0;
              if (tab.id !== "all" && count === 0) return null;
              const active = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={cn(
                    "px-2.5 py-1 text-[11px] font-semibold border transition-colors cursor-pointer",
                    active
                      ? "border-[#8b5a2b] dark:border-[#c99d5e] bg-[#8b5a2b]/20 dark:bg-[#c99d5e]/20 text-[#1a1109] dark:text-[#faf4ec]"
                      : "border-[#8b7355]/35 dark:border-[#3c332a] bg-transparent text-[#5c4732] dark:text-[#b5a48e] hover:border-[#8b7355]",
                  )}
                >
                  {tab.label} ({count})
                </button>
              );
            })}
            <span className="ml-auto text-[10px] text-[#6a5237] dark:text-[#a89883]">
              Edition filter: {assetFilter}
            </span>
          </div>
        </div>

        {/* Asset Grid */}
        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar min-h-[260px]">
          {isLoadingOtherBook || (sourceScope === "current" && isRefreshing && activeCatalog.length === 0) ? (
            <div className="flex flex-col items-center justify-center py-14 text-xs text-[#5c4732] dark:text-[#b5a48e] gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-[#8b5a2b] dark:text-[#e2b675]" />
              <span>Loading stored repository assets…</span>
            </div>
          ) : filteredCatalog.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center space-y-2">
              <ImageIcon className="w-7 h-7 text-[#8b7355]/60" />
              <div className="text-xs font-semibold text-[#3a2714] dark:text-[#e8dcc8]">
                No matching stored assets found
              </div>
              <p className="text-[11px] text-[#6a5237] dark:text-[#a89883] max-w-md">
                {searchQuery
                  ? "Try clearing your search query or switching category tabs."
                  : "Generate chapter headers, scene art, or stage backgrounds first — or browse another book's repository to borrow its illustration style."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {filteredCatalog.map((asset) => {
                const key = getStyleAnchorKey(asset);
                const selectedIdx = selectedIndexByKey.get(key);
                const isSelected = selectedIdx !== undefined;
                const previewUrl = resolveStyleAnchorPreviewUrl(asset);
                const cat = asset.category || "other";
                const atLimit = !isSelected && draftSelection.length >= maxSelections;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleAsset(asset)}
                    className={cn(
                      "group text-left flex flex-col border transition-all overflow-hidden focus:outline-none cursor-pointer",
                      isSelected
                        ? "border-2 border-[#8b5a2b] dark:border-[#e2b675] bg-[#fbf4e6] dark:bg-[#2d2318] shadow-md"
                        : atLimit
                          ? "border-[#8b7355]/30 dark:border-[#3a3128] bg-[#f8f1e5]/70 dark:bg-[#201b16]/70 opacity-65 hover:opacity-90"
                          : "border-[#8b7355]/45 dark:border-[#463b2f] bg-[#fbf6ed] dark:bg-[#221c17] hover:border-[#8b5a2b] dark:hover:border-[#c99d5e]",
                    )}
                  >
                    <div className="relative aspect-video w-full bg-[#1a1511] overflow-hidden">
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt={asset.label}
                          loading="lazy"
                          className={cn(
                            "w-full h-full transition-transform duration-200 group-hover:scale-[1.03]",
                            cat === "cover" ? "object-contain p-1" : "object-cover",
                          )}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#8b7355]">
                          <ImageIcon className="w-6 h-6" />
                        </div>
                      )}

                      <span
                        className={cn(
                          "absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider border",
                          CATEGORY_BADGE_CLASSES[cat],
                        )}
                      >
                        {CATEGORY_LABELS[cat]}
                      </span>

                      {isSelected ? (
                        <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-bold bg-[#8b5a2b] dark:bg-[#e2b675] text-white dark:text-[#1a1109] shadow">
                          <Check className="w-3 h-3" />
                          #{selectedIdx + 1}
                        </span>
                      ) : (
                        <span className="absolute top-1.5 right-1.5 w-5 h-5 border border-white/70 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[10px] font-bold">
                          +
                        </span>
                      )}
                    </div>

                    <div className="p-2 flex-1 flex flex-col justify-between gap-1">
                      <div
                        className="text-[11px] font-semibold text-[#1a1109] dark:text-[#faf4ec] line-clamp-2 leading-snug"
                        title={asset.label}
                      >
                        {asset.label}
                      </div>
                      <div
                        className="text-[9px] font-mono text-[#6a5237] dark:text-[#9c8c79] truncate"
                        title={asset.s3Key || asset.staticCoverPath || ""}
                      >
                        {asset.s3Key || asset.staticCoverPath}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-[#8b7355]/50 dark:border-[#3c332a] bg-[#eadcc5] dark:bg-[#221c16]">
          <div className="flex items-center gap-1.5 text-[11px] text-[#4a3723] dark:text-[#c7b8a3]">
            <Sparkles className="w-3.5 h-3.5 text-[#8b5a2b] dark:text-[#e2b675] shrink-0" />
            <span>
              Selected assets stay locked as your multi-image style guide across every beat, layer edit, and refinement turn.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="border-[#8b7355]/60 dark:border-[#524536] bg-transparent text-[#2b1c0e] dark:text-[#e8dcc8]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onApplySelection(draftSelection);
                onClose();
              }}
              className="bg-[#5c3d1e] hover:bg-[#492f16] dark:bg-[#c99d5e] dark:hover:bg-[#d8b074] text-[#faf4ec] dark:text-[#1a1109] font-semibold"
            >
              Apply Style Guide ({draftSelection.length})
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
