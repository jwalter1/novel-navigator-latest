import React, { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  Image as ImageIcon,
  Loader2,
  Plus,
  Save,
} from "lucide-react";
import { CachedAsset } from "../CachedAsset";
import { appendCacheBuster } from "./adminAssetUtils";
import {
  AdminSearchableSelect,
  type SearchableSelectOption,
} from "./AdminSearchableSelect";
import type { Novel, Scene } from "../../types";

export interface AdminPromptsTabProps {
  novelData: Novel | null;
  promptScope: "global" | "scene";
  setPromptScope: (scope: "global" | "scene") => void;
  selectedSceneId: string;
  setSelectedSceneId: (id: string) => void;
  selectedSceneData: (Scene & { chapterTitle: string }) | null;
  promptBackgroundUrl: string | null;
  assetVersion: number;
  setLightboxImage: (url: string | null) => void;
  isFetchingPrompt: boolean;
  currentPrompt: string;
  setCurrentPrompt: (val: string) => void;
  promptMessage: { type: "success" | "error"; text: string } | null;
  isSavingPrompt: boolean;
  handleSavePrompt: () => void;
}

export function AdminPromptsTab({
  novelData,
  promptScope,
  setPromptScope,
  selectedSceneId,
  setSelectedSceneId,
  selectedSceneData,
  promptBackgroundUrl,
  assetVersion,
  setLightboxImage,
  isFetchingPrompt,
  currentPrompt,
  setCurrentPrompt,
  promptMessage,
  isSavingPrompt,
  handleSavePrompt,
}: AdminPromptsTabProps) {
  const sceneOptions = useMemo<SearchableSelectOption[]>(() => {
    if (!novelData) return [];
    const opts: SearchableSelectOption[] = [];
    novelData.chapters.forEach((ch, chIdx) => {
      const groupLabel = ch.title
        ? `Chapter ${chIdx + 1}: ${ch.title}`
        : `Chapter ${chIdx + 1}`;
      ch.scenes.forEach((s, sIdx) => {
        opts.push({
          value: s.id,
          label: s.title,
          group: groupLabel,
          searchText: `ch ${chIdx + 1} chapter ${chIdx + 1} ${ch.title || ""} ${ch.id} scene ${sIdx + 1} ${s.title} ${s.id}`,
        });
      });
    });
    return opts;
  }, [novelData]);

  return (
    <div className="flex-1 flex flex-col space-y-6 overflow-hidden">
      {/* Prompt Scope Switch */}
      <div className="flex border-b border-[#b39770] dark:border-[#2e261f] overflow-x-auto">
        <button
          onClick={() => setPromptScope("global")}
          className={cn(
            "flex-1 sm:flex-initial px-3 sm:px-6 py-3 text-xs font-bold uppercase tracking-widest transition-colors whitespace-nowrap text-center",
            promptScope === "global"
              ? "bg-[#d5bb90] dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-b-2 border-amber-800"
              : "text-gray-400 dark:text-[#8c7f70] hover:text-gray-600 dark:hover:text-[#cfc3b3]",
          )}
        >
          Global Style (Novel-Wide)
        </button>
        <button
          onClick={() => setPromptScope("scene")}
          className={cn(
            "flex-1 sm:flex-initial px-3 sm:px-6 py-3 text-xs font-bold uppercase tracking-widest transition-colors whitespace-nowrap text-center",
            promptScope === "scene"
              ? "bg-[#d5bb90] dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-b-2 border-amber-800"
              : "text-gray-400 dark:text-[#8c7f70] hover:text-gray-600 dark:hover:text-[#cfc3b3]",
          )}
        >
          Scene Specific Overrides
        </button>
      </div>

      <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex-1 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <h3 className="text-lg font-serif font-bold">
            {promptScope === "global"
              ? "Style Prompt Override"
              : "Scene Prompt Override"}
          </h3>
          {promptScope === "scene" && novelData && (
            <AdminSearchableSelect
              value={selectedSceneId}
              options={sceneOptions}
              onChange={setSelectedSceneId}
              placeholder="Select a scene..."
              searchPlaceholder="Search scenes or chapters..."
              ariaLabel="Select scene for prompt override"
              emptyText="No matching scenes."
              className="w-full sm:w-64"
              triggerClassName="px-2.5 py-2 sm:py-1.5 border border-[#96784e] dark:border-[#352c23] rounded bg-[#f6efe2] dark:bg-[#191613]"
              menuMinWidth={280}
              align="right"
            />
          )}
        </div>

        <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-6 leading-relaxed">
          {promptScope === "global"
            ? "Define the global visual style for this novel. This prompt will be appended to every scene generation to maintain aesthetic consistency."
            : "Define a specific prompt override for this scene. If set, this will be used INSTEAD of the global style prompt for this specific scene."}
        </p>

        {promptScope === "scene" && selectedSceneData && (
          <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] rounded">
            <div className="space-y-4">
              <div
                className="aspect-video bg-[#c8af89] dark:bg-[#2a231d] border border-[#96784e] dark:border-[#352c23] overflow-hidden relative cursor-pointer group"
                onClick={() =>
                  promptBackgroundUrl &&
                  setLightboxImage(
                    appendCacheBuster(promptBackgroundUrl, assetVersion),
                  )
                }
              >
                {promptBackgroundUrl ? (
                  <CachedAsset
                    key={`${selectedSceneData.id}-${promptBackgroundUrl}-${assetVersion}`}
                    src={appendCacheBuster(promptBackgroundUrl, assetVersion)}
                    alt="Current Stage Image"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    refreshKey={assetVersion}
                    store="backgrounds"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400 dark:text-[#8c7f70]">
                    <ImageIcon className="w-8 h-8" />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                  <Plus className="w-8 h-8 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="absolute top-2 left-2 px-2 py-1 bg-black/60 text-white text-[10px] font-bold uppercase tracking-widest">
                  Current Stage Image
                </div>
              </div>

              <div className="space-y-1">
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                  Scene Context
                </h4>
                <p className="text-xs text-gray-600 dark:text-[#cfc3b3] italic line-clamp-3">
                  "
                  {selectedSceneData.dialogue[0]?.text ||
                    "No dialogue description available."}
                  "
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-2">
                  <AlertCircle className="w-3 h-3" />
                  Prompt Precedence
                </h4>
                <div className="space-y-2 text-[11px] font-mono">
                  <div
                    className={cn(
                      "flex items-center gap-2 p-1.5 rounded",
                      currentPrompt
                        ? "bg-green-50 dark:bg-emerald-950/40 text-green-800 dark:text-emerald-300 border border-green-100 dark:border-emerald-900/50"
                        : "bg-[#d7c09c] dark:bg-[#211c18] text-gray-400 dark:text-[#8c7f70]",
                    )}
                  >
                    <div
                      className={cn(
                        "w-2 h-2 rounded-full",
                        currentPrompt
                          ? "bg-green-500"
                          : "bg-gray-300 dark:bg-[#3a3128]",
                      )}
                    />
                    <span>
                      Scene Specific Override{" "}
                      {currentPrompt ? "(ACTIVE)" : "(EMPTY)"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-100 dark:border-blue-900/50 rounded">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <span>Global Style Prompt (FALLBACK)</span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 bg-[#d7c09c] dark:bg-[#211c18] text-gray-600 dark:text-[#cfc3b3] border border-[#b39770] dark:border-[#2e261f] rounded">
                    <div className="w-2 h-2 rounded-full bg-gray-400 dark:bg-[#52463a]" />
                    <span>Novel Default Metadata (LAST RESORT)</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#b89d76] dark:border-[#26201a]">
                <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] leading-relaxed uppercase font-bold tracking-tighter">
                  Location:{" "}
                  {(selectedSceneData.background.includes("/api/s3/")
                    ? selectedSceneData.background
                        .split("%2F")
                        .pop()
                        ?.replace(/\.(jpg|jpeg)$/i, "")
                    : selectedSceneData.background
                  )?.replace(/_/g, " ")}
                </p>
                <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] leading-relaxed uppercase font-bold tracking-tighter">
                  Chapter: {selectedSceneData.chapterTitle}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 flex flex-col gap-4">
          <div className="relative flex-1">
            {isFetchingPrompt && (
              <div className="absolute inset-0 bg-white/50 dark:bg-[#211c18]/70 z-10 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
              </div>
            )}
            <textarea
              value={currentPrompt}
              onChange={(e) => setCurrentPrompt(e.target.value)}
              placeholder="Enter style instructions (e.g. realistic, watercolor, cinematic lighting...)"
              className="w-full h-full min-h-[180px] sm:min-h-[220px] p-4 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] font-mono text-sm resize-none focus:ring-1 focus:ring-[#8b7355] outline-none transition-all"
            />
          </div>

          <div className="flex flex-col gap-2">
            {promptMessage && (
              <div
                className={cn(
                  "p-3 rounded text-sm text-center font-bold tracking-wider uppercase",
                  promptMessage.type === "success"
                    ? "bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300"
                    : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300",
                )}
              >
                {promptMessage.text}
              </div>
            )}
            <Button
              onClick={handleSavePrompt}
              disabled={
                isSavingPrompt ||
                isFetchingPrompt ||
                (promptScope === "scene" && !selectedSceneId)
              }
              className="bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs h-12"
            >
              {isSavingPrompt ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : (
                <Save className="w-4 h-4 mr-2" />
              )}
              Save {promptScope === "global" ? "Global" : "Scene"} Prompt
            </Button>
          </div>
        </div>

        <div className="mt-6 p-4 bg-[#d5bb90] dark:bg-amber-950/40 border border-amber-100 dark:border-amber-900/50 rounded text-xs text-amber-800 dark:text-amber-300 leading-relaxed italic">
          <strong>Note:</strong>{" "}
          {promptScope === "global"
            ? "Changes to the style prompt will affect all future 'Regenerate' and 'Batch Generation' actions for this novel."
            : "Scene overrides take high precedence. They are useful for scenes that require a drastically different visual mood than the rest of the book."}
        </div>
      </div>
    </div>
  );
}
