import React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  Check,
  CheckCircle,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
} from "lucide-react";
import { CachedAsset } from "../CachedAsset";
import { resolveCoverImage } from "../../lib/resolutionUtils";
import type {
  EpubDialogueFormat,
  EpubExportResult,
} from "../../services/epubExportService";
import type { Novel, NovelMetadata } from "../../types";

export interface AdminEpubOptions {
  includeCover: boolean;
  includeTitlePage: boolean;
  includeDramatisPersonae: boolean;
  includeCharacterPortraits: boolean;
  includeSceneImages: boolean;
  includePageImages: boolean;
  dialogueFormat: EpubDialogueFormat;
}

export interface AdminEpubSummaryStats {
  chaptersCount: number;
  scenesCount: number;
  passagesCount: number;
  wordCount: number;
  charactersCount: number;
}

export interface AdminExportTabProps {
  novels: NovelMetadata[];
  novelId: string;
  novelData: Novel | null;
  assetFilter: "abridged" | "unabridged";
  assetsCount: number;
  spritesCount: number;
  epubSummaryStats: AdminEpubSummaryStats;
  epubOptions: AdminEpubOptions;
  setEpubOptions: React.Dispatch<React.SetStateAction<AdminEpubOptions>>;
  isExportingEpub: boolean;
  epubProgress: { phase: string; detail?: string; percent: number } | null;
  epubError: string | null;
  lastEpubExport: { url: string; result: EpubExportResult } | null;
  handleExportEpub: () => void;
  handleCancelEpubExport: () => void;
  triggerEpubDownload: (url: string, filename: string) => void;
}

export function AdminExportTab({
  novels,
  novelId,
  novelData,
  assetFilter,
  assetsCount,
  spritesCount,
  epubSummaryStats,
  epubOptions,
  setEpubOptions,
  isExportingEpub,
  epubProgress,
  epubError,
  lastEpubExport,
  handleExportEpub,
  handleCancelEpubExport,
  triggerEpubDownload,
}: AdminExportTabProps) {
  const currentNovelMeta =
    novels.find((n) => n.id === novelId) || novelData?.metadata;
  const resolvedCover = currentNovelMeta
    ? resolveCoverImage(currentNovelMeta, novelId)
    : "";
  const genreText = Array.isArray(currentNovelMeta?.genre)
    ? currentNovelMeta?.genre.join(" · ")
    : currentNovelMeta?.genre || "";

  return (
    <div className="flex-1 flex flex-col space-y-6">
      {/* Book Summary Banner */}
      <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex flex-col md:flex-row gap-4 sm:gap-6 shadow-sm">
        <div className="relative w-24 sm:w-28 aspect-[2/3] rounded overflow-hidden shadow-md border border-[#96784e] dark:border-[#352c23] bg-black/10 shrink-0 mx-auto md:mx-0">
          {resolvedCover ? (
            <CachedAsset
              src={resolvedCover}
              alt={currentNovelMeta?.title || novelId}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).src =
                  `https://picsum.photos/seed/${novelId}/400/600?sepia`;
              }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-gray-400 dark:text-[#8c7f70]">
              No Cover
            </div>
          )}
          <div className="absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/35 via-white/15 to-transparent pointer-events-none" />
        </div>

        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="px-2 py-0.5 text-[10px] font-sans font-bold uppercase tracking-wider bg-[#e8dec9] dark:bg-[#141210] text-[#5c4d3c] dark:text-[#cfc3b3] rounded">
                {assetFilter === "unabridged"
                  ? "Unabridged Edition"
                  : "Abridged Edition"}
              </span>
              {currentNovelMeta?.year && (
                <span className="text-xs text-gray-500 dark:text-[#a89b8b] font-sans">
                  {currentNovelMeta.year}
                </span>
              )}
              {genreText && (
                <span className="text-xs text-gray-500 dark:text-[#a89b8b] font-sans truncate">
                  · {genreText}
                </span>
              )}
            </div>
            <h3 className="text-xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6]">
              {currentNovelMeta?.title || novelId}
            </h3>
            {currentNovelMeta?.author && (
              <p className="text-sm text-[#6b5d4e] dark:text-[#b8aa99] italic font-serif mt-0.5">
                by {currentNovelMeta.author}
              </p>
            )}
            {currentNovelMeta?.description && (
              <p className="text-xs text-gray-600 dark:text-[#cfc3b3] mt-2.5 line-clamp-2 leading-relaxed">
                {currentNovelMeta.description}
              </p>
            )}
          </div>

          {novelData ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-[#ece5d8] dark:border-[#2e261f]">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                  Chapters
                </div>
                <div className="text-base font-serif font-bold text-[#21150c] dark:text-[#f5efe6]">
                  {epubSummaryStats.chaptersCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                  Scenes
                </div>
                <div className="text-base font-serif font-bold text-[#21150c] dark:text-[#f5efe6]">
                  {epubSummaryStats.scenesCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                  Passages
                </div>
                <div className="text-base font-serif font-bold text-[#21150c] dark:text-[#f5efe6]">
                  {epubSummaryStats.passagesCount.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
                  Words
                </div>
                <div className="text-base font-serif font-bold text-[#21150c] dark:text-[#f5efe6]">
                  ~{epubSummaryStats.wordCount.toLocaleString()}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-4 pt-4 border-t border-[#ece5d8] dark:border-[#2e261f] flex items-center gap-2 text-xs text-gray-500 dark:text-[#a89b8b]">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
              Loading edition manuscript...
            </div>
          )}
        </div>
      </div>

      {/* EPUB Configuration Options */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
        <div className="bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg space-y-4">
          <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-2">
            <ImageIcon className="w-4 h-4" />
            Book Matter & Artwork
          </h4>

          <div className="space-y-3">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={epubOptions.includeCover}
                onChange={(e) =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    includeCover: e.target.checked,
                  }))
                }
                disabled={isExportingEpub}
                className="mt-0.5 rounded border-[#96784e] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
              />
              <div>
                <div className="text-sm font-medium text-[#21150c] dark:text-[#f5efe6]">
                  Embed Cover Image
                </div>
                <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                  Include the novel cover art as EPUB cover metadata and opening page.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={epubOptions.includeTitlePage}
                onChange={(e) =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    includeTitlePage: e.target.checked,
                  }))
                }
                disabled={isExportingEpub}
                className="mt-0.5 rounded border-[#96784e] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
              />
              <div>
                <div className="text-sm font-medium text-[#21150c] dark:text-[#f5efe6]">
                  Include Title Page & Synopsis
                </div>
                <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                  Opening front-matter page with edition badge, author, and book summary.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={epubOptions.includeDramatisPersonae}
                onChange={(e) =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    includeDramatisPersonae: e.target.checked,
                  }))
                }
                disabled={isExportingEpub}
                className="mt-0.5 rounded border-[#96784e] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
              />
              <div>
                <div className="text-sm font-medium text-[#21150c] dark:text-[#f5efe6]">
                  Include Dramatis Personae ({epubSummaryStats.charactersCount} characters)
                </div>
                <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                  Dedicated cast chapter listing character descriptions, roles, and relationships.
                </div>
              </div>
            </label>

            <label
              className={cn(
                "flex items-start gap-3 pl-6 select-none",
                epubOptions.includeDramatisPersonae
                  ? "cursor-pointer"
                  : "opacity-50 cursor-not-allowed",
              )}
            >
              <input
                type="checkbox"
                checked={
                  epubOptions.includeDramatisPersonae &&
                  epubOptions.includeCharacterPortraits
                }
                onChange={(e) =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    includeCharacterPortraits: e.target.checked,
                  }))
                }
                disabled={
                  isExportingEpub || !epubOptions.includeDramatisPersonae
                }
                className="mt-0.5 rounded border-[#96784e] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
              />
              <div>
                <div className="text-sm font-medium text-[#21150c] dark:text-[#f5efe6]">
                  Embed Character Portraits
                </div>
                <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                  Attach generated character sprites next to each character entry.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={epubOptions.includeSceneImages}
                onChange={(e) =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    includeSceneImages: e.target.checked,
                  }))
                }
                disabled={isExportingEpub}
                className="mt-0.5 rounded border-[#96784e] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
              />
              <div>
                <div className="text-sm font-medium text-[#21150c] dark:text-[#f5efe6]">
                  Embed Scene Illustrations
                </div>
                <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                  Include resolved S3 and fallback artwork at the opening of each scene.
                </div>
              </div>
            </label>

            <label
              className={cn(
                "flex items-start gap-3 pl-6 select-none",
                epubOptions.includeSceneImages
                  ? "cursor-pointer"
                  : "opacity-50 cursor-not-allowed",
              )}
            >
              <input
                type="checkbox"
                checked={
                  epubOptions.includeSceneImages &&
                  epubOptions.includePageImages
                }
                onChange={(e) =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    includePageImages: e.target.checked,
                  }))
                }
                disabled={isExportingEpub || !epubOptions.includeSceneImages}
                className="mt-0.5 rounded border-[#96784e] dark:border-[#352c23] text-[#8b7355] dark:text-[#d4b88c] focus:ring-[#8b7355]"
              />
              <div>
                <div className="text-sm font-medium text-[#21150c] dark:text-[#f5efe6]">
                  Include Per-Passage Illustrations
                </div>
                <div className="text-xs text-gray-500 dark:text-[#a89b8b]">
                  Embed unique passage-level images where assigned (increases EPUB file size).
                </div>
              </div>
            </label>
          </div>
        </div>

        <div className="bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-2">
              <Layers className="w-4 h-4" />
              Typography & Dialogue Style
            </h4>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isExportingEpub}
                onClick={() =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    dialogueFormat: "editorial",
                  }))
                }
                className={cn(
                  "w-full p-3.5 text-left rounded border transition-colors",
                  epubOptions.dialogueFormat === "editorial"
                    ? "bg-[#decaa9] dark:bg-[#211c18] border-[#8b7355] dark:border-[#a88b67] ring-1 ring-[#8b7355]"
                    : "bg-[#decaa9] dark:bg-[#191613] border-[#ae926a] dark:border-[#352c23] hover:bg-[#f0e4ce] dark:hover:bg-[#26211c]",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#21150c] dark:text-[#f5efe6]">
                    Editorial Script Layout
                  </span>
                  {epubOptions.dialogueFormat === "editorial" && (
                    <Check className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-[#a89b8b] mt-1 leading-relaxed">
                  Center-aligns scenes, artwork, uppercase speaker headings, spoken lines, and italicized narrative blocks—ideal for dialogue-rich adaptations.
                </p>
              </button>

              <button
                type="button"
                disabled={isExportingEpub}
                onClick={() =>
                  setEpubOptions((prev) => ({
                    ...prev,
                    dialogueFormat: "prose",
                  }))
                }
                className={cn(
                  "w-full p-3.5 text-left rounded border transition-colors",
                  epubOptions.dialogueFormat === "prose"
                    ? "bg-[#decaa9] dark:bg-[#211c18] border-[#8b7355] dark:border-[#a88b67] ring-1 ring-[#8b7355]"
                    : "bg-[#decaa9] dark:bg-[#191613] border-[#ae926a] dark:border-[#352c23] hover:bg-[#f0e4ce] dark:hover:bg-[#26211c]",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-[#21150c] dark:text-[#f5efe6]">
                    Classic Book Prose
                  </span>
                  {epubOptions.dialogueFormat === "prose" && (
                    <Check className="w-4 h-4 text-[#8b7355] dark:text-[#d4b88c]" />
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-[#a89b8b] mt-1 leading-relaxed">
                  Formats passages with traditional indented book paragraphs and inline speaker prefixes for Kindle & Apple Books flow.
                </p>
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-[#ece5d8] dark:border-[#2e261f] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-[#a89b8b]">
              <span>Loaded background assets: {assetsCount}</span>
              <span>Character sprites: {spritesCount}</span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <Button
                onClick={handleExportEpub}
                disabled={
                  !novelData ||
                  isExportingEpub ||
                  epubSummaryStats.chaptersCount === 0
                }
                className="w-full sm:flex-1 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs h-11 flex items-center justify-center gap-2"
              >
                {isExportingEpub ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Building EPUB...</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Export EPUB ({assetFilter})</span>
                  </>
                )}
              </Button>

              {isExportingEpub && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleCancelEpubExport}
                  className="w-full sm:w-auto h-11 px-4 border-red-300 dark:border-red-800/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 font-bold tracking-widest uppercase text-xs"
                >
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Export Progress Bar */}
      {isExportingEpub && epubProgress && (
        <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-5 rounded-lg space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#8b7355] dark:text-[#d4b88c]">
            <span>
              {epubProgress.phase}
              {epubProgress.detail ? ` — ${epubProgress.detail}` : ""}
            </span>
            <span>{epubProgress.percent}%</span>
          </div>
          <div className="w-full h-2 bg-[#ebe5d9] dark:bg-[#2a231d] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#8b7355] transition-all duration-300"
              style={{ width: `${epubProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Export Error Banner */}
      {epubError && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/50 p-4 rounded-lg flex items-start gap-3 text-red-800 dark:text-red-300">
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="text-sm">
            <div className="font-bold">EPUB Export Failed</div>
            <div className="text-xs text-red-700 dark:text-red-300 mt-0.5">
              {epubError}
            </div>
          </div>
        </div>
      )}

      {/* Export Success & Download Card */}
      {lastEpubExport && !isExportingEpub && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 p-5 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-950/60 rounded-full flex items-center justify-center text-emerald-700 dark:text-emerald-300 shrink-0">
              <CheckCircle className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-serif font-bold text-emerald-900 dark:text-emerald-200">
                EPUB Ready: {lastEpubExport.result.filename}
              </h4>
              <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
                {(lastEpubExport.result.sizeBytes / (1024 * 1024)).toFixed(2)} MB ·{" "}
                {lastEpubExport.result.chaptersCount} chapters ·{" "}
                {lastEpubExport.result.scenesCount} scenes ·{" "}
                {lastEpubExport.result.passagesCount.toLocaleString()} passages ·{" "}
                {lastEpubExport.result.embeddedImagesCount} embedded images
                {lastEpubExport.result.skippedImagesCount > 0
                  ? ` (${lastEpubExport.result.skippedImagesCount} unavailable images skipped)`
                  : ""}
              </p>
            </div>
          </div>

          <Button
            type="button"
            onClick={() =>
              triggerEpubDownload(
                lastEpubExport.url,
                lastEpubExport.result.filename,
              )
            }
            className="w-full sm:w-auto bg-emerald-700 hover:bg-emerald-800 text-white font-bold tracking-widest uppercase text-xs h-10 px-5 shrink-0 flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            Download Again
          </Button>
        </div>
      )}
    </div>
  );
}
