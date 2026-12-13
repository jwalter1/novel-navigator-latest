import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  CheckCircle,
  Download,
  Image as ImageIcon,
  Loader2,
  Search,
  Sparkles,
  Terminal,
  Volume2,
  X,
} from "lucide-react";
import { CachedAsset } from "../CachedAsset";
import { ModalMaximizeButton } from "../ModalMaximizeButton";
import {
  SearchVoiceLibraryPanel,
  type SearchVoiceCharacterInfo,
} from "../SearchVoiceLibraryPanel";
import { PreviewAllVoicesModal } from "../PreviewAllVoicesModal";
import { playAudio } from "../../services/ttsService";
import { appendCacheBuster } from "./adminAssetUtils";
import type { Scene } from "../../types";

export interface AdminOverlayModalsProps {
  isDarkMode: boolean;
  assetFilter: "abridged" | "unabridged";
  assetVersion: number;
  assets: Array<{ key: string; url: string }>;
  availableVoices: any[];
  isFetchingVoices: boolean;
  onRefreshVoices?: () => Promise<void>;
  maximizedSubModals: Record<string, boolean>;
  toggleSubModalMaximize: (key: string) => void;

  assigningTo: {
    type: "page" | "scene" | "chapter" | "category";
    scene?: Scene;
    pIdx?: number;
    chapterIdx?: number;
    sceneIdx?: number;
    category?: string;
  } | null;
  setAssigningTo: (val: any) => void;
  handleAssignBackground: (url: string) => void;

  spriteBatchConfirm: {
    overwrite: boolean;
    count: number;
    total: number;
    targetNames: string[];
  } | null;
  setSpriteBatchConfirm: (val: any) => void;
  handleBatchGenerateSprites: (overwrite: boolean) => void;

  metadataViewKey: string | null;
  setMetadataViewKey: (val: string | null) => void;
  selectedAssetMetadata: any;
  setSelectedAssetMetadata: (val: any) => void;
  isFetchingMetadata: boolean;

  lightboxImage: string | null;
  setLightboxImage: (val: string | null) => void;

  isS3PreviewOpen: boolean;
  setIsS3PreviewOpen: (open: boolean) => void;
  s3PreviewContent: string;

  isVoiceDesignOpen: boolean;
  setIsVoiceDesignOpen: (open: boolean) => void;
  voiceDesignChar: any;
  userSubscription: any;
  voiceDesignParams: {
    description: string;
    gender: "male" | "female";
    age: "young" | "middle_aged" | "old";
    accent: string;
    accentStrength: number;
  };
  setVoiceDesignParams: React.Dispatch<
    React.SetStateAction<{
      description: string;
      gender: "male" | "female";
      age: "young" | "middle_aged" | "old";
      accent: string;
      accentStrength: number;
    }>
  >;
  voiceDesignError: string | null;
  voicePreviewUrl: string | null;
  setVoicePreviewUrl: (val: string | null) => void;
  voicePreviewOptions: Array<{ previewId: string; base64Data: string }>;
  lastPreviewId: string | null;
  setLastPreviewId: (val: string | null) => void;
  isGeneratingVoicePreview: boolean;
  isCreatingVoice: boolean;
  handleGenerateVoiceDesignPreview: () => void;
  handleSaveVoiceDesign: () => void;

  isSearchVoiceOpen: boolean;
  setIsSearchVoiceOpen: (open: boolean) => void;
  searchVoiceChar: SearchVoiceCharacterInfo | null;
  voiceMappings: Record<string, string>;
  setVoiceMappings: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setVoiceNameMappings: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  setVoiceMessage: (
    val: { type: "success" | "error"; text: string } | null,
  ) => void;

  isPreviewAllVoicesOpen: boolean;
  setIsPreviewAllVoicesOpen: (open: boolean) => void;
}

export function AdminOverlayModals({
  isDarkMode,
  assetFilter,
  assetVersion,
  assets,
  availableVoices,
  isFetchingVoices,
  onRefreshVoices,
  maximizedSubModals,
  toggleSubModalMaximize,
  assigningTo,
  setAssigningTo,
  handleAssignBackground,
  spriteBatchConfirm,
  setSpriteBatchConfirm,
  handleBatchGenerateSprites,
  metadataViewKey,
  setMetadataViewKey,
  selectedAssetMetadata,
  setSelectedAssetMetadata,
  isFetchingMetadata,
  lightboxImage,
  setLightboxImage,
  isS3PreviewOpen,
  setIsS3PreviewOpen,
  s3PreviewContent,
  isVoiceDesignOpen,
  setIsVoiceDesignOpen,
  voiceDesignChar,
  userSubscription,
  voiceDesignParams,
  setVoiceDesignParams,
  voiceDesignError,
  voicePreviewUrl,
  setVoicePreviewUrl,
  voicePreviewOptions,
  lastPreviewId,
  setLastPreviewId,
  isGeneratingVoicePreview,
  isCreatingVoice,
  handleGenerateVoiceDesignPreview,
  handleSaveVoiceDesign,
  isSearchVoiceOpen,
  setIsSearchVoiceOpen,
  searchVoiceChar,
  voiceMappings,
  setVoiceMappings,
  setVoiceNameMappings,
  setVoiceMessage,
  isPreviewAllVoicesOpen,
  setIsPreviewAllVoicesOpen,
}: AdminOverlayModalsProps) {
  return (
    <>
      {/* Background Assignment Modal */}
      <AnimatePresence>
        {assigningTo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 z-[300] flex items-center justify-center modal-safe-backdrop bg-black/80 backdrop-blur-sm",
              maximizedSubModals.assignBg && "modal-maximized-backdrop",
            )}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={cn(
                "bg-[#decaa9] dark:bg-[#191613] w-full max-w-4xl max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(85vh,var(--modal-safe-max-h))] flex flex-col shadow-2xl overflow-hidden rounded-lg border border-[#96784e] dark:border-[#352c23]",
                maximizedSubModals.assignBg && "modal-maximized-panel",
              )}
            >
              <div className="p-3 sm:p-4 border-b border-[#96784e] dark:border-[#352c23] flex items-center justify-between gap-3 bg-[#decaa9] dark:bg-[#211c18]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-[#8b7355] text-white flex items-center justify-center rounded shrink-0">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6] truncate">
                      Assign Background Asset
                    </h2>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase tracking-widest font-bold truncate">
                      Target:{" "}
                      {assigningTo.type === "page"
                        ? `${assigningTo.scene?.title} / Page ${assigningTo.pIdx}`
                        : assigningTo.type === "scene"
                          ? `Scene: ${assigningTo.scene?.title}`
                          : assigningTo.type === "chapter"
                            ? `Chapter ${(assigningTo.chapterIdx || 0) + 1} Default`
                            : assigningTo.type === "category"
                              ? `Category: ${assigningTo.category}`
                              : "General"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedSubModals.assignBg)}
                    onToggle={() => toggleSubModalMaximize("assignBg")}
                    className="p-2 hover:bg-[#bca076] dark:hover:bg-[#2e2620] rounded-full min-h-[44px] min-w-[44px] text-gray-500 dark:text-[#a89b8b]"
                  />
                  <button
                    onClick={() => setAssigningTo(null)}
                    className="p-2 hover:bg-[#bca076] dark:hover:bg-[#2e2620] rounded-full transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <X className="w-6 h-6 text-gray-400 dark:text-[#8c7f70]" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 sm:p-6 custom-scrollbar bg-[#d6bf9b] dark:bg-[#211c18]">
                {assets.length === 0 ? (
                  <div className="flex flex-col items-center justify-center p-12 sm:p-24 text-gray-400 dark:text-[#8c7f70] text-center">
                    <ImageIcon className="w-16 h-16 mb-4 opacity-20" />
                    <p className="italic text-sm">
                      No custom assets found. Upload or generate some in the
                      "Backgrounds" tab first.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-6">
                    {assets.map((asset) => (
                      <div
                        key={asset.key}
                        className="group relative aspect-video bg-[#c8af89] dark:bg-[#2a231d] border-2 border-transparent hover:border-[#8b7355] overflow-hidden cursor-pointer transition-all shadow-md hover:shadow-xl"
                        onClick={() => handleAssignBackground(asset.url)}
                      >
                        <img
                          src={appendCacheBuster(asset.url, assetVersion)}
                          alt={asset.key}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-[#8b7355]/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <div className="bg-[#decaa9] dark:bg-[#191613] text-[#8b7355] dark:text-[#d4b88c] px-4 py-2 text-[10px] font-bold uppercase tracking-widest shadow-2xl transform translate-y-2 group-hover:translate-y-0 transition-transform">
                            Select This Asset
                          </div>
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 bg-black/60 backdrop-blur-sm p-2 group-hover:bg-black/80 transition-colors">
                          <p
                            className="text-[10px] text-white truncate font-mono tracking-tighter"
                            title={decodeURIComponent(
                              asset.key.split("/").pop() || "",
                            )}
                          >
                            {decodeURIComponent(
                              asset.key.split("/").pop() || "",
                            ).replace(/\.(png|jpg|jpeg|webp)$/i, "")}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-3 sm:p-4 border-t border-[#96784e] dark:border-[#352c23] flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2.5 bg-[#decaa9] dark:bg-[#191613]">
                <span className="text-[11px] text-gray-500 dark:text-[#a89b8b] italic">
                  Showing {assets.length} available assets for this novel.
                </span>
                <Button
                  onClick={() => setAssigningTo(null)}
                  variant="outline"
                  className="w-full sm:w-auto border-[#96784e] dark:border-[#352c23] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest text-[10px] h-10 px-8"
                >
                  Cancel
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Batch Portrait Generation Confirmation Modal */}
      <AnimatePresence>
        {spriteBatchConfirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSpriteBatchConfirm(null)}
            className="fixed inset-0 z-[400] bg-black/60 backdrop-blur-sm flex items-center justify-center modal-safe-backdrop"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#decaa9] dark:bg-[#191613] border-2 border-[#8b7355] dark:border-[#a88b67] shadow-2xl max-w-md w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-5 sm:p-8"
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={cn(
                  "w-12 h-12 rounded-full flex items-center justify-center mb-6",
                  spriteBatchConfirm.overwrite
                    ? "bg-[#d5bb90] dark:bg-amber-950/40 text-amber-600 dark:text-amber-400"
                    : spriteBatchConfirm.count === 0
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400"
                      : "bg-[#c8af89] dark:bg-[#141210] text-[#8b7355] dark:text-[#d4b88c]",
                )}
              >
                {spriteBatchConfirm.count === 0 ? (
                  <CheckCircle className="w-6 h-6" />
                ) : spriteBatchConfirm.overwrite ? (
                  <AlertCircle className="w-6 h-6" />
                ) : (
                  <Sparkles className="w-6 h-6" />
                )}
              </div>

              <h3 className="text-xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6] mb-2">
                {spriteBatchConfirm.overwrite
                  ? "Regenerate All Portraits"
                  : spriteBatchConfirm.count === 0
                    ? "All Portraits Exist"
                    : "Confirm Portrait Generation"}
              </h3>

              <p className="text-base font-semibold text-[#21150c] dark:text-[#f5efe6] mb-3 tabular-nums">
                {spriteBatchConfirm.count === 0
                  ? `0 portraits will be generated.`
                  : `${spriteBatchConfirm.count} ${spriteBatchConfirm.count === 1 ? "portrait" : "portraits"} will be generated${spriteBatchConfirm.total > 0 ? ` (${spriteBatchConfirm.total} total characters)` : ""}.`}
              </p>

              <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-4 leading-relaxed">
                {spriteBatchConfirm.overwrite
                  ? "All existing character portraits for this novel will be regenerated and overwritten using your current style prompt. This cannot be undone."
                  : spriteBatchConfirm.count === 0
                    ? `All ${spriteBatchConfirm.total} character portraits for this novel are already generated.`
                    : "Only missing character portraits will be generated using your current style prompt."}
              </p>

              {spriteBatchConfirm.targetNames.length > 0 && (
                <div className="mb-6 bg-[#decaa9] dark:bg-[#211c18] border border-[#ae926a] dark:border-[#352c23] p-3 text-xs text-[#5c4d3c] dark:text-[#cfc3b3] leading-relaxed">
                  <span className="font-semibold text-[#21150c] dark:text-[#f5efe6]">
                    Characters:{" "}
                  </span>
                  {spriteBatchConfirm.targetNames.slice(0, 8).join(", ")}
                  {spriteBatchConfirm.targetNames.length > 8 &&
                    `, and ${spriteBatchConfirm.targetNames.length - 8} more`}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 sm:gap-3">
                <Button
                  onClick={() => setSpriteBatchConfirm(null)}
                  variant="outline"
                  className="w-full sm:flex-1 h-11 sm:h-12 border-[#96784e] dark:border-[#352c23] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest text-[10px]"
                >
                  {spriteBatchConfirm.count === 0 ? "Close" : "Cancel"}
                </Button>
                {spriteBatchConfirm.count > 0 && (
                  <Button
                    onClick={() => {
                      const shouldOverwrite = spriteBatchConfirm.overwrite;
                      setSpriteBatchConfirm(null);
                      handleBatchGenerateSprites(shouldOverwrite);
                    }}
                    className="w-full sm:flex-1 h-11 sm:h-12 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold uppercase tracking-widest text-[10px] tabular-nums"
                  >
                    {spriteBatchConfirm.overwrite
                      ? `Confirm & Overwrite (${spriteBatchConfirm.count})`
                      : `Start Generation (${spriteBatchConfirm.count})`}
                  </Button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Metadata Detail Overlay */}
      <AnimatePresence>
        {metadataViewKey && (
          <motion.div
            initial={{ opacity: 0, y: 100 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 100 }}
            className="fixed bottom-0 left-0 right-0 z-[200] bg-[#decaa9] dark:bg-[#191613] border-t border-[#96784e] dark:border-[#352c23] shadow-[0_-10px_30px_rgba(0,0,0,0.1)] p-4 sm:p-6 max-h-[85dvh] overflow-y-auto"
          >
            <div className="max-w-4xl mx-auto flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded flex items-center justify-center shrink-0">
                    <Terminal className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                      AI Generation Metadata
                    </h4>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] font-mono break-all sm:truncate sm:max-w-[400px]">
                      {metadataViewKey}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setMetadataViewKey(null);
                    setSelectedAssetMetadata(null);
                  }}
                  className="p-2 hover:bg-[#bca076] dark:hover:bg-[#2e2620] rounded-full transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4 rounded min-h-[100px] relative">
                {isFetchingMetadata ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/60 dark:bg-[#191613]/75">
                    <Loader2 className="w-6 h-6 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
                  </div>
                ) : selectedAssetMetadata ? (
                  <div className="space-y-4">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-gray-400 dark:text-[#8c7f70] block mb-1">
                        AI Prompt
                      </span>
                      <p className="text-sm font-serif leading-relaxed text-[#4a3f35] dark:text-[#dfd5c6] italic">
                        "{selectedAssetMetadata.prompt}"
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-4 sm:gap-10">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-gray-400 dark:text-[#8c7f70] block mb-1">
                          Generated At
                        </span>
                        <span className="text-xs font-mono">
                          {new Date(
                            selectedAssetMetadata.generatedAt,
                          ).toLocaleString()}
                        </span>
                      </div>
                      {selectedAssetMetadata.charId && (
                        <div>
                          <span className="text-[10px] font-bold uppercase text-gray-400 dark:text-[#8c7f70] block mb-1">
                            Character ID
                          </span>
                          <span className="text-xs font-mono">
                            {selectedAssetMetadata.charId}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-4 text-gray-400 dark:text-[#8c7f70] italic">
                    <AlertCircle className="w-8 h-8 mb-2 opacity-20" />
                    <p className="text-sm">
                      No recorded metadata found for this asset.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Image Lightbox, S3 Preview, Voice Design, and Search Voice Library Modals */}
      <AnimatePresence>
        {lightboxImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-black/95 flex items-center justify-center modal-safe-backdrop cursor-zoom-out"
            onClick={() => setLightboxImage(null)}
          >
            <motion.button
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="absolute top-[max(0.75rem,calc(env(safe-area-inset-top)+0.5rem))] right-[max(0.75rem,calc(env(safe-area-inset-right)+0.5rem))] sm:top-[max(1.5rem,calc(env(safe-area-inset-top)+0.5rem))] sm:right-[max(1.5rem,calc(env(safe-area-inset-right)+0.5rem))] z-10 text-white bg-white/10 hover:bg-white/20 p-2 rounded-full transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
              onClick={() => setLightboxImage(null)}
            >
              <X className="w-6 h-6" />
            </motion.button>
            <CachedAsset
              src={lightboxImage}
              alt="Full Preview"
              className="max-w-full max-h-full object-contain shadow-2xl"
              refreshKey={assetVersion}
              onClick={(e) => e.stopPropagation()}
              store={
                lightboxImage?.includes("/sprites/") ? "sprites" : "backgrounds"
              }
            />
          </motion.div>
        )}

        {isS3PreviewOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 z-[400] bg-black/60 flex items-center justify-center modal-safe-backdrop",
              maximizedSubModals.s3Preview && "modal-maximized-backdrop",
            )}
            onClick={() => setIsS3PreviewOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={cn(
                "bg-[#decaa9] dark:bg-[#191613] rounded-lg shadow-2xl w-full max-w-4xl max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(80vh,var(--modal-safe-max-h))] flex flex-col overflow-hidden",
                maximizedSubModals.s3Preview && "modal-maximized-panel",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-3 sm:p-4 border-b flex items-center justify-between bg-[#d7c09c] dark:bg-[#211c18]">
                <div className="flex items-center gap-2 min-w-0">
                  <Terminal className="w-5 h-5 text-[#8b7355] dark:text-[#d4b88c] shrink-0" />
                  <h3 className="font-bold text-[#8b7355] dark:text-[#d4b88c] uppercase tracking-wider text-xs sm:text-sm truncate">
                    S3 Voice Assignments JSON
                  </h3>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedSubModals.s3Preview)}
                    onToggle={() => toggleSubModalMaximize("s3Preview")}
                    className="rounded-full min-h-[44px] min-w-[44px] hover:bg-[#af9165]/70 dark:hover:bg-white/10 text-gray-600 dark:text-[#bfb3a2]"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setIsS3PreviewOpen(false)}
                    className="rounded-full min-h-[44px] min-w-[44px]"
                  >
                    <X className="w-5 h-5" />
                  </Button>
                </div>
              </div>
              <div className="flex-1 overflow-auto p-3 sm:p-6 bg-slate-900">
                <pre className="text-emerald-400 font-mono text-xs whitespace-pre-wrap break-words">
                  {s3PreviewContent}
                </pre>
              </div>
              <div className="p-3 sm:p-4 border-t bg-[#d7c09c] dark:bg-[#211c18] flex flex-col sm:flex-row sm:justify-end gap-2 sm:gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const blob = new Blob([s3PreviewContent], {
                      type: "application/json",
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "voice_assignments.json";
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="w-full sm:w-auto h-10 sm:h-9 text-xs font-bold uppercase tracking-widest border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c]"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Download JSON
                </Button>
                <Button
                  size="sm"
                  onClick={() => setIsS3PreviewOpen(false)}
                  className="w-full sm:w-auto h-10 sm:h-9 bg-[#8b7355] hover:bg-[#725e46] text-xs font-bold uppercase tracking-widest"
                >
                  Close
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* Voice Design Modal */}
        {isVoiceDesignOpen && voiceDesignChar && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 z-[500] bg-black/60 backdrop-blur-sm flex items-center justify-center modal-safe-backdrop",
              maximizedSubModals.voiceDesign && "modal-maximized-backdrop",
            )}
            onClick={() => setIsVoiceDesignOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className={cn(
                "bg-[#decaa9] dark:bg-[#191613] border-2 border-[#8b7355] dark:border-[#a88b67] shadow-2xl max-w-2xl w-full flex flex-col max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(90vh,var(--modal-safe-max-h))] overflow-hidden",
                maximizedSubModals.voiceDesign && "modal-maximized-panel",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-3 sm:p-4 border-b border-[#96784e] dark:border-[#352c23] flex items-center justify-between gap-3 bg-[#decaa9] dark:bg-[#211c18]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-purple-600 text-white flex items-center justify-center rounded shrink-0">
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6] truncate">
                      Create Voice for {voiceDesignChar.name}
                    </h2>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase tracking-widest font-bold">
                      ElevenLabs Voice Design
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedSubModals.voiceDesign)}
                    onToggle={() => toggleSubModalMaximize("voiceDesign")}
                    className="p-2 hover:bg-[#bca076] dark:hover:bg-[#2e2620] rounded-full min-h-[44px] min-w-[44px] text-gray-500 dark:text-[#a89b8b]"
                  />
                  <button
                    onClick={() => setIsVoiceDesignOpen(false)}
                    className="p-2 hover:bg-[#bca076] dark:hover:bg-[#2e2620] rounded-full transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <X className="w-6 h-6 text-gray-400 dark:text-[#8c7f70]" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 custom-scrollbar bg-[#decaa9] dark:bg-[#191613]">
                {userSubscription && (
                  <div
                    className={cn(
                      "p-3 text-xs border rounded space-y-1.5",
                      isDarkMode
                        ? "bg-[#2b2215] border-[#594423] text-[#f0d095]"
                        : "bg-[#d5bb90] border-amber-200 text-amber-900",
                    )}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span>
                        ElevenLabs Plan: {userSubscription.tier?.toUpperCase()}
                      </span>
                      <span>
                        {userSubscription.character_count?.toLocaleString()} /{" "}
                        {userSubscription.character_limit?.toLocaleString()} chars
                        used (
                        <strong className="underline">
                          {Math.max(
                            0,
                            (userSubscription.character_limit || 0) -
                              (userSubscription.character_count || 0),
                          ).toLocaleString()}{" "}
                          remaining
                        </strong>
                        )
                      </span>
                    </div>
                    {userSubscription.next_character_count_reset_unix && (
                      <div className="text-[11px] opacity-85">
                        Quota resets on:{" "}
                        {new Date(
                          userSubscription.next_character_count_reset_unix *
                            1000,
                        ).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    )}
                  </div>
                )}
                <div className="space-y-4">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                      Voice Description
                    </label>
                    <textarea
                      value={voiceDesignParams.description}
                      onChange={(e) =>
                        setVoiceDesignParams((prev) => ({
                          ...prev,
                          description: e.target.value,
                        }))
                      }
                      placeholder="Describe how the voice should sound... (e.g. A deep, dramatic narrator with a gravelly British accent. At least 20 characters.)"
                      className="w-full h-32 p-3 text-sm border border-[#96784e] dark:border-[#352c23] rounded focus:ring-1 focus:ring-[#8b7355] outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Gender
                      </label>
                      <select
                        value={voiceDesignParams.gender}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            gender: e.target.value as any,
                          }))
                        }
                        className="w-full p-2 border border-[#96784e] dark:border-[#352c23] rounded text-sm outline-none bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark]"
                      >
                        <option
                          value="male"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          Male
                        </option>
                        <option
                          value="female"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          Female
                        </option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Age
                      </label>
                      <select
                        value={voiceDesignParams.age}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            age: e.target.value as any,
                          }))
                        }
                        className="w-full p-2 border border-[#96784e] dark:border-[#352c23] rounded text-sm outline-none bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark]"
                      >
                        <option
                          value="young"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          Young
                        </option>
                        <option
                          value="middle_aged"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          Middle Aged
                        </option>
                        <option
                          value="old"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          Old
                        </option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Accent
                      </label>
                      <select
                        value={voiceDesignParams.accent}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            accent: e.target.value,
                          }))
                        }
                        className="w-full p-2 border border-[#96784e] dark:border-[#352c23] rounded text-sm outline-none bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark]"
                      >
                        <option
                          value="american"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          American
                        </option>
                        <option
                          value="british"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          British
                        </option>
                        <option
                          value="african"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          African
                        </option>
                        <option
                          value="australian"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          Australian
                        </option>
                        <option
                          value="indian"
                          className="bg-[#decaa9] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                        >
                          Indian
                        </option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] block mb-2">
                        Accent Strength (
                        {voiceDesignParams.accentStrength.toFixed(1)})
                      </label>
                      <input
                        type="range"
                        min="0.3"
                        max="2.0"
                        step="0.1"
                        value={voiceDesignParams.accentStrength}
                        onChange={(e) =>
                          setVoiceDesignParams((prev) => ({
                            ...prev,
                            accentStrength: parseFloat(e.target.value),
                          }))
                        }
                        className="w-full accent-[#8b7355]"
                      />
                    </div>
                  </div>
                </div>

                {voiceDesignError && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/50 rounded-lg text-xs text-red-700 dark:text-red-300 font-medium">
                    {voiceDesignError}
                  </div>
                )}

                {voicePreviewUrl && (
                  <div className="p-4 bg-purple-50 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900/50 rounded-lg space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 bg-purple-600 text-white rounded-full flex items-center justify-center">
                          <Volume2 className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-bold text-purple-700 dark:text-purple-300 uppercase tracking-wider">
                          Preview Ready
                        </span>
                      </div>
                      <Button
                        onClick={() => playAudio(voicePreviewUrl)}
                        variant="ghost"
                        size="sm"
                        className="text-purple-600 dark:text-purple-400 hover:bg-purple-100 dark:hover:bg-purple-950/60"
                      >
                        Play Again
                      </Button>
                    </div>
                    {voicePreviewOptions.length > 1 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {voicePreviewOptions.map((opt, idx) => {
                          const isSelected = lastPreviewId === opt.previewId;
                          return (
                            <Button
                              key={opt.previewId}
                              type="button"
                              size="sm"
                              variant={isSelected ? "default" : "outline"}
                              onClick={() => {
                                setLastPreviewId(opt.previewId);
                                setVoicePreviewUrl(opt.base64Data);
                                void playAudio(opt.base64Data);
                              }}
                              className={
                                isSelected
                                  ? "h-7 px-2.5 text-xs bg-purple-600 hover:bg-purple-700 text-white"
                                  : "h-7 px-2.5 text-xs border-purple-200 dark:border-purple-800/50 text-purple-700 dark:text-purple-300 hover:bg-purple-100 dark:hover:bg-purple-950/60"
                              }
                            >
                              Option {idx + 1}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="p-4 sm:p-6 border-t border-[#96784e] dark:border-[#352c23] bg-[#decaa9] dark:bg-[#211c18] flex flex-col gap-3">
                <Button
                  onClick={handleGenerateVoiceDesignPreview}
                  disabled={
                    isGeneratingVoicePreview ||
                    isCreatingVoice ||
                    !voiceDesignParams.description
                  }
                  className="w-full h-12 bg-purple-600 hover:bg-purple-700 text-white font-bold tracking-widest uppercase text-xs"
                >
                  {isGeneratingVoicePreview ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Sparkles className="w-4 h-4 mr-2" />
                  )}
                  {voicePreviewUrl ? "Regenerate Preview" : "Generate Preview"}
                </Button>

                <div className="flex gap-3">
                  <Button
                    onClick={() => setIsVoiceDesignOpen(false)}
                    variant="outline"
                    className="flex-1 h-12 border-[#96784e] dark:border-[#352c23] text-gray-600 dark:text-[#cfc3b3] font-bold uppercase tracking-widest text-[10px]"
                  >
                    Cancel
                  </Button>
                  <Button
                    onClick={handleSaveVoiceDesign}
                    disabled={!lastPreviewId || isCreatingVoice}
                    className="flex-1 h-12 bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold uppercase tracking-widest text-[10px]"
                  >
                    {isCreatingVoice ? (
                      <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                      <CheckCircle className="w-4 h-4 mr-2" />
                    )}
                    Use This Voice
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* Search ElevenLabs Voice Library Modal */}
        {isSearchVoiceOpen && searchVoiceChar && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={cn(
              "fixed inset-0 z-[500] bg-black/60 backdrop-blur-sm flex items-center justify-center modal-safe-backdrop",
              maximizedSubModals.searchVoice && "modal-maximized-backdrop",
            )}
            onClick={() => setIsSearchVoiceOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className={cn(
                "bg-[#decaa9] dark:bg-[#191613] border-2 border-[#8b7355] dark:border-[#a88b67] shadow-2xl max-w-2xl w-full flex flex-col max-h-[min(92dvh,var(--modal-safe-max-h))] sm:max-h-[min(90vh,var(--modal-safe-max-h))] overflow-hidden",
                maximizedSubModals.searchVoice && "modal-maximized-panel",
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-3 sm:p-4 border-b border-[#96784e] dark:border-[#352c23] flex items-center justify-between gap-3 bg-[#decaa9] dark:bg-[#211c18]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-[#8b7355] text-white flex items-center justify-center rounded shrink-0">
                    <Search className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-serif font-bold text-[#21150c] dark:text-[#f5efe6] truncate">
                      Search Voice for {searchVoiceChar.name}
                    </h2>
                    <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] uppercase tracking-widest font-bold">
                      ElevenLabs Voice Library
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <ModalMaximizeButton
                    isMaximized={Boolean(maximizedSubModals.searchVoice)}
                    onToggle={() => toggleSubModalMaximize("searchVoice")}
                    className="p-2 hover:bg-[#bca076] dark:hover:bg-[#2e2620] rounded-full min-h-[44px] min-w-[44px] text-gray-500 dark:text-[#a89b8b]"
                  />
                  <button
                    onClick={() => setIsSearchVoiceOpen(false)}
                    className="p-2 hover:bg-[#bca076] dark:hover:bg-[#2e2620] rounded-full transition-colors cursor-pointer shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
                  >
                    <X className="w-6 h-6 text-gray-400 dark:text-[#8c7f70]" />
                  </button>
                </div>
              </div>

              <SearchVoiceLibraryPanel
                character={searchVoiceChar}
                currentVoiceId={voiceMappings[searchVoiceChar.id] || ""}
                existingVoiceIds={
                  new Set(availableVoices.map((v: any) => v.voice_id))
                }
                isDarkMode={isDarkMode}
                onRefreshVoices={onRefreshVoices}
                onAssignVoice={(newVoiceId, voiceName) => {
                  setVoiceMappings((prev) => ({
                    ...prev,
                    [searchVoiceChar.id]: newVoiceId,
                  }));
                  setVoiceNameMappings((prev) => ({
                    ...prev,
                    [searchVoiceChar.id]: voiceName,
                  }));
                  setVoiceMessage({
                    type: "success",
                    text: `Assigned "${voiceName}" from Voice Library to ${searchVoiceChar.name}!`,
                  });
                  setIsSearchVoiceOpen(false);
                }}
                onCancel={() => setIsSearchVoiceOpen(false)}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <PreviewAllVoicesModal
        isOpen={isPreviewAllVoicesOpen}
        onClose={() => setIsPreviewAllVoicesOpen(false)}
        assetFilter={assetFilter}
        elevenLabsVoices={availableVoices}
        isFetchingVoices={isFetchingVoices}
        onRefreshVoices={onRefreshVoices}
        isDarkMode={isDarkMode}
      />
    </>
  );
}
