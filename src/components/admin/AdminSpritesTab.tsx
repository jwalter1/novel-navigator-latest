import React, { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { CachedAsset } from "../CachedAsset";
import { appendCacheBuster } from "./adminAssetUtils";
import type { Novel } from "../../types";

export interface AdminSpritesTabProps {
  novelData: Novel | null;
  isGeneratingSprites: boolean;
  isPreparingSpriteBatch: boolean;
  isUploading: boolean;
  isFetchingSprites: boolean;
  confirmBatchData: {
    active: boolean;
    type: string;
    count: number;
  } | null;
  spriteResults: Array<{
    key: string;
    status: "pending" | "success" | "error" | "skipped";
    message?: string;
  }>;
  sprites: Array<{ key: string; url: string }>;
  assetVersion: number;
  regeneratingKeys: Record<string, boolean>;
  handleCancelGeneration: () => void;
  handlePrepareBatchGenerateSprites: (overwrite: boolean) => void;
  handleFileUpload: (
    e: React.ChangeEvent<HTMLInputElement>,
    type?: "background" | "sprite",
  ) => void | Promise<void>;
  setLightboxImage: (url: string | null) => void;
  handleRegenerateAsset: (key: string) => void;
  handleViewMetadata: (key: string) => void;
  handleDeleteAsset: (key: string) => void;
}

export function AdminSpritesTab({
  novelData,
  isGeneratingSprites,
  isPreparingSpriteBatch,
  isUploading,
  isFetchingSprites,
  confirmBatchData,
  spriteResults,
  sprites,
  assetVersion,
  regeneratingKeys,
  handleCancelGeneration,
  handlePrepareBatchGenerateSprites,
  handleFileUpload,
  setLightboxImage,
  handleRegenerateAsset,
  handleViewMetadata,
  handleDeleteAsset,
}: AdminSpritesTabProps) {
  const [isSpriteLogCollapsed, setIsSpriteLogCollapsed] = useState(false);

  return (
    <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg">
          <h3 className="text-lg font-serif font-bold mb-2">
            Automated Generation
          </h3>
          <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-6 leading-relaxed">
            Generate missing character portraits using AI. This uses the
            book's global style prompt and character descriptions.
          </p>
          <div className="flex flex-col gap-2">
            {isGeneratingSprites ? (
              <Button
                onClick={handleCancelGeneration}
                variant="destructive"
                className="w-full h-10 font-bold tracking-widest uppercase text-xs"
              >
                Halt Sprite Generation
              </Button>
            ) : (
              <>
                <Button
                  onClick={() => handlePrepareBatchGenerateSprites(false)}
                  disabled={
                    isGeneratingSprites ||
                    isPreparingSpriteBatch ||
                    !novelData
                  }
                  variant={
                    confirmBatchData?.active &&
                    confirmBatchData.type === "sprites"
                      ? "destructive"
                      : "default"
                  }
                  className={cn(
                    "w-full h-10 font-bold tracking-widest uppercase text-xs transition-colors",
                    confirmBatchData?.active &&
                      confirmBatchData.type === "sprites"
                      ? "bg-red-600 text-white hover:bg-red-700 border-red-600"
                      : "bg-[#8b7355] hover:bg-[#7a654a] text-white",
                  )}
                >
                  {isPreparingSpriteBatch ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  ) : (
                    <Sparkles className="w-4 h-4 mr-2" />
                  )}
                  {isPreparingSpriteBatch
                    ? "Checking Portraits..."
                    : confirmBatchData?.active &&
                        confirmBatchData.type === "sprites"
                      ? `Confirm (${confirmBatchData.count})`
                      : "Generate Missing"}
                </Button>
                <Button
                  onClick={() => handlePrepareBatchGenerateSprites(true)}
                  disabled={
                    isGeneratingSprites ||
                    isPreparingSpriteBatch ||
                    !novelData
                  }
                  variant="outline"
                  className="w-full h-10 border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#e3d4bb] dark:hover:bg-[#2a231d] font-bold tracking-widest uppercase text-xs"
                >
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Generate All (Overwrite)
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg">
          <h3 className="text-lg font-serif font-bold mb-2">
            Manual Upload
          </h3>
          <p className="text-sm text-gray-500 dark:text-[#a89b8b] mb-6 italic">
            Add manual character portraits from files
          </p>
          <input
            type="file"
            id="sprite-upload"
            className="hidden"
            onChange={(e) => handleFileUpload(e, "sprite")}
            accept="image/jpeg,.jpg,.jpeg"
          />
          <label
            htmlFor="sprite-upload"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "w-full border-[#8b7355] dark:border-[#a88b67] text-[#8b7355] dark:text-[#d4b88c] hover:bg-[#8b7355] hover:text-white rounded-none cursor-pointer h-10 px-6",
              isUploading && "opacity-50 pointer-events-none",
            )}
          >
            {isUploading ? (
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
            ) : (
              <Upload className="w-4 h-4 mr-2" />
            )}
            Upload Sprite
          </label>
        </div>
      </div>

      {spriteResults.length > 0 && (
        <div className="bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] shrink-0">
          <button
            type="button"
            onClick={() => setIsSpriteLogCollapsed((prev) => !prev)}
            aria-expanded={!isSpriteLogCollapsed}
            className={cn(
              "w-full px-4 py-2 bg-[#c8af89] dark:bg-[#141210] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#bfa37b] dark:hover:bg-[#1b1714] transition-colors",
              !isSpriteLogCollapsed &&
                "border-b border-[#96784e] dark:border-[#352c23]",
            )}
          >
            <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#3a2714] dark:text-[#e6cfb0]">
              {isSpriteLogCollapsed ? (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              )}
              Sprite Generation Logs ({spriteResults.length})
            </span>
            <span className="text-[10px] font-mono text-[#4a3928] dark:text-[#b5a795]">
              {isSpriteLogCollapsed ? "Show" : "Hide"}
            </span>
          </button>
          {!isSpriteLogCollapsed && (
            <div className="p-4 space-y-1 max-h-[200px] overflow-y-auto font-mono text-[10px]">
              {spriteResults.map((res) => (
                <div
                  key={res.key}
                  className="flex items-center justify-between py-0.5 border-b border-[#b89d76] dark:border-[#26201a] last:border-0"
                >
                  <span className="text-gray-600 dark:text-[#cfc3b3] truncate mr-4">
                    {res.key}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {res.status === "pending" && (
                      <span className="text-blue-500 animate-pulse">
                        GENERATING...
                      </span>
                    )}
                    {res.status === "success" && (
                      <span className="text-green-600 dark:text-emerald-400 flex items-center gap-1">
                        <CheckCircle className="w-3 h-3" />{" "}
                        {res.message || "SUCCESS"}
                      </span>
                    )}
                    {res.status === "skipped" && (
                      <span className="text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-1 opacity-60">
                        EXISTS
                      </span>
                    )}
                    {res.status === "error" && (
                      <span className="text-red-500 dark:text-red-400">ERROR</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] overflow-hidden flex flex-col min-h-0">
        <div className="px-4 py-3 bg-[#c8af89] dark:bg-[#141210] border-b border-[#96784e] dark:border-[#352c23]">
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
            Character Portfolios ({sprites.length})
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {isFetchingSprites ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 dark:text-[#8c7f70] gap-2">
              <Loader2 className="w-8 h-8 animate-spin" />
              <p className="text-sm italic">Scanning character vault...</p>
            </div>
          ) : sprites.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 dark:text-[#8c7f70] opacity-60">
              <Users className="w-12 h-12 mb-2" />
              <p className="text-sm italic">No character sprites found.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {sprites.map((sprite) => {
                const charId =
                  sprite.key.split("/").pop()?.replace(/\.jpg$/i, "") || "";
                const charName =
                  novelData?.characters[charId]?.name ||
                  charId.charAt(0).toUpperCase() + charId.slice(1);

                return (
                  <div
                    key={sprite.key}
                    className="group relative aspect-[3/4] bg-[#c8af89] dark:bg-[#2a231d] border border-[#96784e] dark:border-[#352c23] overflow-hidden cursor-pointer"
                    onClick={() =>
                      setLightboxImage(
                        appendCacheBuster(sprite.url, assetVersion),
                      )
                    }
                  >
                    <CachedAsset
                      src={appendCacheBuster(sprite.url, assetVersion)}
                      alt={charName}
                      className="w-full h-full object-contain p-2 hover:scale-105 transition-transform duration-500"
                      refreshKey={assetVersion}
                      store="sprites"
                    />
                    <div className="absolute inset-0 bg-black/20 sm:bg-black/40 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex flex-col items-end justify-start p-2 gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRegenerateAsset(sprite.key);
                        }}
                        disabled={Boolean(regeneratingKeys[sprite.key])}
                        className="bg-amber-600 text-white p-2 sm:p-1.5 hover:bg-amber-700 shadow-lg disabled:opacity-60"
                        title="Regenerate 3:4 Portrait"
                      >
                        {regeneratingKeys[sprite.key] ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleViewMetadata(sprite.key);
                        }}
                        className="bg-blue-500 text-white p-2 sm:p-1.5 hover:bg-blue-600 shadow-lg"
                        title="View AI Prompt"
                      >
                        <Terminal className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteAsset(sprite.key);
                        }}
                        className="bg-red-600 text-white p-2 sm:p-1.5 hover:bg-red-700 shadow-lg"
                        title="Delete Sprite"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white p-2">
                      <p className="text-[10px] font-bold uppercase tracking-widest truncate">
                        {charName}
                      </p>
                      <p className="text-[8px] opacity-60 font-mono truncate">
                        {charId}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
