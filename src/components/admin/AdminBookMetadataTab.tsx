import React, { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch as fetch } from "../../lib/apiAuthFetch";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Save,
} from "lucide-react";
import { CachedAsset } from "../CachedAsset";
import { resolveCoverImage } from "../../lib/resolutionUtils";
import { NOVEL_SHORT_OVERVIEWS } from "../../data/novelShortOverviews";
import { getDynamicCatalogRecord } from "../../lib/dynamicCatalog";
import type { NovelMetadata } from "../../types";

export interface BookMetadataUpdatePayload {
  novelId: string;
  metadata: NovelMetadata;
  premise: string;
}

export interface AdminBookMetadataTabProps {
  novels: NovelMetadata[];
  novelId: string;
  onMetadataUpdated?: (update: BookMetadataUpdatePayload) => void;
}

interface BookMetadataFormState {
  title: string;
  author: string;
  year: string;
  description: string;
  premise: string;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function resolveInitialForm(
  novelMeta: NovelMetadata | undefined,
  novelId: string,
): BookMetadataFormState {
  const dynamicRec = getDynamicCatalogRecord(novelId);
  const premise =
    dynamicRec?.shortOverview?.trim() ||
    NOVEL_SHORT_OVERVIEWS[novelId]?.trim() ||
    "";

  return {
    title: novelMeta?.title || "",
    author: novelMeta?.author || "",
    year: novelMeta?.year || "",
    description: novelMeta?.description || "",
    premise,
  };
}

export function AdminBookMetadataTab({
  novels,
  novelId,
  onMetadataUpdated,
}: AdminBookMetadataTabProps) {
  const currentNovelMeta = useMemo(
    () => novels.find((n) => n.id === novelId),
    [novels, novelId],
  );

  const [initialForm, setInitialForm] = useState<BookMetadataFormState>(() =>
    resolveInitialForm(currentNovelMeta, novelId),
  );
  const [form, setForm] = useState<BookMetadataFormState>(() =>
    resolveInitialForm(currentNovelMeta, novelId),
  );
  const [isLoadingServer, setIsLoadingServer] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [sourcesInfo, setSourcesInfo] = useState<{
    inCore: boolean;
    inImported: boolean;
  } | null>(null);
  const [coverFailed, setCoverFailed] = useState(false);

  // Sync local baseline and hydrate authoritative metadata + premise from server when novelId changes
  useEffect(() => {
    const localSeed = resolveInitialForm(currentNovelMeta, novelId);
    setInitialForm(localSeed);
    setForm(localSeed);
    setErrorMessage(null);
    setSuccessMessage(null);
    setSourcesInfo(null);
    setCoverFailed(false);

    if (!novelId) return;
    let cancelled = false;
    setIsLoadingServer(true);

    fetch(`/api/admin/catalog/novels/${encodeURIComponent(novelId)}/metadata`, {
      method: "GET",
      headers: { Accept: "application/json" },
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (cancelled || !data?.metadata) return;
        const hydrated: BookMetadataFormState = {
          title: String(data.metadata.title ?? localSeed.title),
          author: String(data.metadata.author ?? localSeed.author),
          year: String(data.metadata.year ?? localSeed.year),
          description: String(data.metadata.description ?? localSeed.description),
          premise:
            typeof data.premise === "string" ? data.premise : localSeed.premise,
        };
        setInitialForm(hydrated);
        setForm(hydrated);
        if (data.sources) {
          setSourcesInfo(data.sources);
        }
      })
      .catch(() => {
        // Keep hydrated local catalog baseline if offline/unavailable
      })
      .finally(() => {
        if (!cancelled) setIsLoadingServer(false);
      });

    return () => {
      cancelled = true;
    };
  }, [novelId]);

  const isDirty =
    form.title !== initialForm.title ||
    form.author !== initialForm.author ||
    form.year !== initialForm.year ||
    form.description !== initialForm.description ||
    form.premise !== initialForm.premise;

  const premiseWordCount = useMemo(() => countWords(form.premise), [form.premise]);
  const premiseWordStatus =
    premiseWordCount === 0
      ? "empty"
      : premiseWordCount >= 7 && premiseWordCount <= 22
        ? "optimal"
        : "note";

  const resolvedCover = currentNovelMeta
    ? resolveCoverImage(currentNovelMeta, novelId)
    : "";

  const genreSummary = Array.isArray(currentNovelMeta?.genre)
    ? currentNovelMeta.genre.join(", ")
    : currentNovelMeta?.genre || "";

  const handleReset = useCallback(() => {
    setForm(initialForm);
    setErrorMessage(null);
    setSuccessMessage(null);
  }, [initialForm]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const trimmedTitle = form.title.trim();
    const trimmedAuthor = form.author.trim();
    const trimmedYear = form.year.trim();
    const trimmedDescription = form.description.trim();
    const trimmedPremise = form.premise.trim();

    if (!trimmedTitle) {
      setErrorMessage("Book title is required.");
      return;
    }
    if (!trimmedAuthor) {
      setErrorMessage("Author name is required.");
      return;
    }
    if (!trimmedYear) {
      setErrorMessage("Publication date is required.");
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(
        `/api/admin/catalog/novels/${encodeURIComponent(novelId)}/metadata`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            title: trimmedTitle,
            author: trimmedAuthor,
            year: trimmedYear,
            description: trimmedDescription,
            premise: trimmedPremise,
          }),
        },
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.success) {
        throw new Error(
          data?.message || `Failed to save book metadata (${response.status}).`,
        );
      }

      const savedForm: BookMetadataFormState = {
        title: data.metadata?.title ?? trimmedTitle,
        author: data.metadata?.author ?? trimmedAuthor,
        year: data.metadata?.year ?? trimmedYear,
        description: data.metadata?.description ?? trimmedDescription,
        premise: typeof data.premise === "string" ? data.premise : trimmedPremise,
      };

      setInitialForm(savedForm);
      setForm(savedForm);
      setSuccessMessage("Book metadata saved and synced across the library catalog.");

      const mergedMeta: NovelMetadata = {
        ...(currentNovelMeta || ({} as NovelMetadata)),
        ...(data.metadata || {}),
        id: novelId,
        title: savedForm.title,
        author: savedForm.author,
        year: savedForm.year,
        description: savedForm.description,
      };
      onMetadataUpdated?.({
        novelId,
        metadata: mergedMeta,
        premise: savedForm.premise,
      });
    } catch (err: any) {
      setErrorMessage(
        err?.message || "Unable to save book metadata. Please try again.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (!currentNovelMeta) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center py-16 text-center">
        <BookOpen className="w-8 h-8 text-[#8b7355] dark:text-[#d4b88c] mb-3" />
        <h3 className="text-base font-serif font-semibold text-[#21150c] dark:text-[#f5efe6]">
          Select a book to edit its details
        </h3>
        <p className="text-sm text-[#5c4d3c] dark:text-[#a89b8b] mt-1 max-w-md">
          Choose any title from the novel selector above to update its title,
          author, publication date, description, and short premise.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex-1 flex flex-col space-y-6">
      {/* Compact Editorial Book Header (Single-Elevation, Zero-Pill Metadata) */}
      <div className="flex flex-col sm:flex-row items-start gap-5 pb-6 border-b border-[#b39770] dark:border-[#2e261f]">
        <div className="relative w-20 sm:w-24 aspect-[2/3] rounded-md overflow-hidden border border-[#96784e] dark:border-[#352c23] bg-[#cbb593] dark:bg-[#241e18] shrink-0">
          {resolvedCover && !coverFailed ? (
            <CachedAsset
              src={resolvedCover}
              alt={`Cover for ${form.title || currentNovelMeta.title}`}
              className="w-full h-full object-cover"
              onError={() => setCoverFailed(true)}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-br from-[#d5be99] to-[#bfa277] dark:from-[#26201a] dark:to-[#1a1612]">
              <BookOpen className="w-5 h-5 text-[#6b5437] dark:text-[#b59c7a] mb-1" />
              <span className="text-[10px] font-serif leading-tight text-[#3d2c1d] dark:text-[#d4c5b2] line-clamp-2">
                {form.title || currentNovelMeta.title}
              </span>
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6b563c] dark:text-[#a89b8b]">
            <span className="font-mono tabular-nums">{novelId}</span>
            {form.year && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{form.year}</span>
              </>
            )}
            {genreSummary && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{genreSummary}</span>
              </>
            )}
            {sourcesInfo && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {sourcesInfo.inCore && sourcesInfo.inImported
                    ? "Core & Imported Catalog"
                    : sourcesInfo.inImported
                      ? "Imported Catalog"
                      : "Core Catalog"}
                </span>
              </>
            )}
          </div>

          <h3 className="text-xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6] mt-1.5 leading-snug">
            {form.title || currentNovelMeta.title}
          </h3>
          <p className="text-sm font-serif italic text-[#5c4d3c] dark:text-[#b8aa99] mt-0.5">
            by {form.author || currentNovelMeta.author}
          </p>

          {isLoadingServer && (
            <div className="inline-flex items-center gap-1.5 text-xs text-[#6b563c] dark:text-[#a89b8b] mt-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Loading latest saved metadata…</span>
            </div>
          )}
        </div>
      </div>

      {/* Feedback Banners (Explicit Icon + Text, Never Color Alone) */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 rounded-md border border-red-700/35 dark:border-red-500/40 bg-red-50/90 dark:bg-red-950/35 text-red-900 dark:text-red-200 text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 px-4 py-3 rounded-md border border-emerald-700/35 dark:border-emerald-500/35 bg-emerald-50/90 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200 text-sm"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Core Bibliographic Fields */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        <div className="md:col-span-6 space-y-1.5">
          <label
            htmlFor="admin-book-meta-title"
            className="block text-sm font-medium text-[#21150c] dark:text-[#f5efe6]"
          >
            Title
          </label>
          <input
            id="admin-book-meta-title"
            type="text"
            required
            maxLength={240}
            value={form.title}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, title: e.target.value }));
              setSuccessMessage(null);
            }}
            placeholder="e.g., Pride and Prejudice"
            className="w-full min-h-[42px] px-3.5 py-2 rounded-md border border-[#96784e] dark:border-[#3c3228] bg-[#f7f1e3] dark:bg-[#141210] text-sm text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8c785c] dark:placeholder:text-[#6e6256] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7355] dark:focus-visible:ring-[#d4b88c]"
          />
        </div>

        <div className="md:col-span-4 space-y-1.5">
          <label
            htmlFor="admin-book-meta-author"
            className="block text-sm font-medium text-[#21150c] dark:text-[#f5efe6]"
          >
            Author
          </label>
          <input
            id="admin-book-meta-author"
            type="text"
            required
            maxLength={200}
            value={form.author}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, author: e.target.value }));
              setSuccessMessage(null);
            }}
            placeholder="e.g., Jane Austen"
            className="w-full min-h-[42px] px-3.5 py-2 rounded-md border border-[#96784e] dark:border-[#3c3228] bg-[#f7f1e3] dark:bg-[#141210] text-sm text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8c785c] dark:placeholder:text-[#6e6256] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7355] dark:focus-visible:ring-[#d4b88c]"
          />
        </div>

        <div className="md:col-span-2 space-y-1.5">
          <label
            htmlFor="admin-book-meta-year"
            className="block text-sm font-medium text-[#21150c] dark:text-[#f5efe6]"
          >
            Publication Date
          </label>
          <input
            id="admin-book-meta-year"
            type="text"
            required
            maxLength={60}
            value={form.year}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, year: e.target.value }));
              setSuccessMessage(null);
            }}
            placeholder="e.g., 1813"
            className="w-full min-h-[42px] px-3.5 py-2 rounded-md border border-[#96784e] dark:border-[#3c3228] bg-[#f7f1e3] dark:bg-[#141210] text-sm font-mono tabular-nums text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8c785c] dark:placeholder:text-[#6e6256] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7355] dark:focus-visible:ring-[#d4b88c]"
          />
        </div>
      </div>

      {/* Short Premise (Library Card / Hover Overview) */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label
            htmlFor="admin-book-meta-premise"
            className="block text-sm font-medium text-[#21150c] dark:text-[#f5efe6]"
          >
            Premise
          </label>
          <span
            className={cn(
              "text-xs font-mono tabular-nums",
              premiseWordStatus === "optimal"
                ? "text-emerald-800 dark:text-emerald-400"
                : "text-[#6b563c] dark:text-[#a89b8b]",
            )}
          >
            {premiseWordCount} {premiseWordCount === 1 ? "word" : "words"} · recommended 7–22 words
          </span>
        </div>
        <textarea
          id="admin-book-meta-premise"
          rows={2}
          maxLength={400}
          value={form.premise}
          onChange={(e) => {
            setForm((prev) => ({ ...prev, premise: e.target.value }));
            setSuccessMessage(null);
          }}
          placeholder="A concise one-sentence premise shown on library shelves and hover previews."
          className="w-full px-3.5 py-2.5 rounded-md border border-[#96784e] dark:border-[#3c3228] bg-[#f7f1e3] dark:bg-[#141210] text-sm leading-relaxed text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8c785c] dark:placeholder:text-[#6e6256] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7355] dark:focus-visible:ring-[#d4b88c] resize-y"
        />
        <p className="text-xs text-[#6b563c] dark:text-[#a89b8b]">
          High-concept one-line hook used across library cards and quick previews.
        </p>
      </div>

      {/* Full Description (Book Overview Modal & Catalog Detail) */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label
            htmlFor="admin-book-meta-description"
            className="block text-sm font-medium text-[#21150c] dark:text-[#f5efe6]"
          >
            Description
          </label>
          <span className="text-xs font-mono tabular-nums text-[#6b563c] dark:text-[#a89b8b]">
            {form.description.length.toLocaleString()} / 2,500 chars
          </span>
        </div>
        <textarea
          id="admin-book-meta-description"
          rows={5}
          maxLength={2500}
          value={form.description}
          onChange={(e) => {
            setForm((prev) => ({ ...prev, description: e.target.value }));
            setSuccessMessage(null);
          }}
          placeholder="Full synopsis displayed in the book overview modal and reader details."
          className="w-full px-3.5 py-2.5 rounded-md border border-[#96784e] dark:border-[#3c3228] bg-[#f7f1e3] dark:bg-[#141210] text-sm leading-relaxed text-[#21150c] dark:text-[#f5efe6] placeholder:text-[#8c785c] dark:placeholder:text-[#6e6256] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8b7355] dark:focus-visible:ring-[#d4b88c] resize-y"
        />
      </div>

      {/* Action Footer */}
      <div className="pt-4 border-t border-[#b39770] dark:border-[#2e261f] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <span className="text-xs text-[#5c4d3c] dark:text-[#a89b8b]">
          {isDirty
            ? "You have unsaved changes to this book's metadata."
            : "All fields match the saved catalog record."}
        </span>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || isSaving}
            onClick={handleReset}
            className="min-h-[40px] px-4 py-2 whitespace-nowrap shrink-0 border-[#96784e] dark:border-[#3c3228] bg-transparent hover:bg-[#e8dec9] dark:hover:bg-[#2a231d] text-[#21150c] dark:text-[#f5efe6]"
          >
            <RotateCcw className="w-4 h-4 mr-1.5" />
            Reset
          </Button>
          <Button
            type="submit"
            disabled={!isDirty || isSaving}
            className="min-h-[40px] px-5 py-2 whitespace-nowrap shrink-0 bg-[#3a2819] hover:bg-[#2a1c11] dark:bg-[#d4b88c] dark:hover:bg-[#e2cba6] text-[#f9f4eb] dark:text-[#191613] font-medium"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <Save className="w-4 h-4 mr-1.5" />
                Save Changes
              </>
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
