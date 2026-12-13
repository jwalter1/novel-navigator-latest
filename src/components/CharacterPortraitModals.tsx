import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Check, ChevronLeft, History, RefreshCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { apiFetch } from "../lib/apiAuthFetch";
import type { Character, NovelMetadata } from "../types";
import { saveToCache } from "../services/cacheService";
import { CachedAsset } from "./CachedAsset";
import { ModalCloseButton, ModalMaximizeButton } from "./ModalMaximizeButton";

export interface RegeneratePortraitModalProps {
  isOpen: boolean;
  character: Character | null | undefined;
  isDarkMode: boolean;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  promptAddition: string;
  onPromptAdditionChange: (value: string) => void;
  onRegenerate: (characterId: string, promptAddition: string) => void;
}

export function RegeneratePortraitModal({
  isOpen,
  character,
  isDarkMode,
  isMaximized,
  onToggleMaximize,
  onClose,
  promptAddition,
  onPromptAdditionChange,
  onRegenerate,
}: RegeneratePortraitModalProps) {
  return (
    <AnimatePresence>
      {isOpen && character && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className={cn(
            "fixed inset-0 z-[110] flex items-center justify-center modal-safe-backdrop bg-black/60 backdrop-blur-md",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <Card
            className={cn(
              "max-w-md w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-8 rounded-none shadow-2xl border flex flex-col",
              isDarkMode
                ? "bg-[#191613] border-[#3d342b] text-[#ece6dd]"
                : "bg-[#dcc7a5] border-[#96784e] text-[#21150c]",
              isMaximized && "modal-maximized-panel",
            )}
          >
            <div className="flex items-start justify-between gap-3 mb-6 shrink-0">
              <div className="flex items-start gap-3 min-w-0">
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "-ml-2 mt-0.5 h-9 w-9 rounded-none shrink-0 transition-colors",
                    isDarkMode
                      ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd] dark:hover:bg-[#26201b] dark:hover:text-[#ece6dd]"
                      : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910] dark:hover:bg-[#d6c2a2] dark:hover:text-[#241910]",
                  )}
                  onClick={onClose}
                  aria-label="Back"
                >
                  <ChevronLeft className="w-5 h-5" />
                </Button>
                <div>
                  <h2 className="text-2xl font-serif font-bold">
                    Regenerate Portrait
                  </h2>
                  <p className="text-xs font-sans text-[#8b7355] uppercase tracking-widest mt-0.5">
                    {character.name}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={onToggleMaximize}
                  className={cn(
                    "h-9 w-9 rounded-none",
                    isDarkMode
                      ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd]"
                      : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]",
                  )}
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="square"
                  ariaLabel="Close Regenerate Portrait"
                />
              </div>
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-xs font-sans font-semibold uppercase tracking-widest text-[#8b7355]">
                  Additional Instructions
                </label>
                <textarea
                  className={cn(
                    "w-full h-32 p-4 border rounded-none focus:outline-none transition-colors resize-none font-sans text-sm",
                    isDarkMode
                      ? "bg-[#120f0d] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59] focus:border-[#8b7355]"
                      : "bg-[#decaa9] border-[#9b7d53] text-[#21150c] placeholder:text-[#8c7d6b] focus:border-[#8b7355]",
                  )}
                  placeholder="e.g. 'Wearing a hat', 'Looking angry', 'In the rain'..."
                  value={promptAddition}
                  onChange={(e) => onPromptAdditionChange(e.target.value)}
                />
                <p
                  className={cn(
                    "text-[11px] font-serif italic",
                    isDarkMode ? "text-[#9e8f7c]" : "text-[#6e5f4d]",
                  )}
                >
                  These instructions will be appended to the base artistic
                  prompt.
                </p>
              </div>
            </div>

            <div className="mt-8 flex gap-4">
              <Button
                variant="outline"
                className={cn(
                  "flex-1 rounded-none",
                  isDarkMode
                    ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#26201b] hover:text-white"
                    : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-black",
                )}
                onClick={() => {
                  onClose();
                  onPromptAdditionChange("");
                }}
              >
                Cancel
              </Button>
              <Button
                className={cn(
                  "flex-1 rounded-none flex items-center justify-center gap-2",
                  isDarkMode
                    ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]"
                    : "bg-[#1a140f] text-[#f5efe6] hover:bg-[#2a2119]",
                )}
                onClick={() => {
                  onRegenerate(character.id, promptAddition);
                  onClose();
                  onPromptAdditionChange("");
                }}
              >
                <Sparkles className="w-4 h-4" />
                Regenerate
              </Button>
            </div>
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export interface PortraitHistoryModalProps {
  isOpen: boolean;
  character: Character | null | undefined;
  selectedNovelId: string;
  isDarkMode: boolean;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  onOpenRegenerate: () => void;
  onSyncCloud: () => void;
  spriteHistory: Record<string, string[]>;
  generatedSprites: Record<string, string>;
  assetVersion: number;
  persistSpriteAssignment: (characterId: string, url: string) => Promise<void>;
}

export function PortraitHistoryModal({
  isOpen,
  character,
  selectedNovelId,
  isDarkMode,
  isMaximized,
  onToggleMaximize,
  onClose,
  onOpenRegenerate,
  onSyncCloud,
  spriteHistory,
  generatedSprites,
  assetVersion,
  persistSpriteAssignment,
}: PortraitHistoryModalProps) {
  return (
    <AnimatePresence>
      {isOpen && character && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className={cn(
            "fixed inset-0 z-[100] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <Card
            className={cn(
              "max-w-4xl w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-8 rounded-none shadow-2xl border flex flex-col",
              isDarkMode
                ? "bg-[#191613] border-[#3d342b] text-[#ece6dd]"
                : "bg-[#dcc7a5] border-[#96784e] text-[#21150c]",
              isMaximized && "modal-maximized-panel",
            )}
          >
            <div className="flex justify-between items-center mb-6 gap-3 shrink-0">
              <div className="flex items-start gap-3">
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "-ml-2 mt-0.5 h-9 w-9 rounded-none shrink-0 transition-colors",
                    isDarkMode
                      ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd] dark:hover:bg-[#26201b] dark:hover:text-[#ece6dd]"
                      : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910] dark:hover:bg-[#d6c2a2] dark:hover:text-[#241910]",
                  )}
                  onClick={onClose}
                  aria-label="Back"
                >
                  <ChevronLeft className="w-5 h-5" />
                </Button>
                <div>
                  <h2 className="text-2xl font-serif font-bold">
                    Portrait History
                  </h2>
                  <p className="text-xs font-sans text-[#8b7355] uppercase tracking-widest mt-0.5">
                    {character.name}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "text-[10px] font-sans font-semibold uppercase tracking-widest rounded-none h-8 whitespace-nowrap shrink-0",
                    isDarkMode
                      ? "border-[#3d342b] bg-transparent text-[#d4c5b0] hover:bg-[#26201b] hover:text-white dark:bg-transparent dark:hover:bg-[#26201b] dark:hover:text-white"
                      : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-[#1a140f] dark:bg-[#decaa9] dark:hover:bg-[#dac7a8] dark:hover:text-[#1a140f]",
                  )}
                  onClick={onSyncCloud}
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Sync Cloud
                </Button>
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={onToggleMaximize}
                  className={cn(
                    "h-8 w-8 rounded-none",
                    isDarkMode
                      ? "text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd]"
                      : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]",
                  )}
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="square"
                  ariaLabel="Close Portrait History"
                />
              </div>
            </div>

            <div
              className={cn(
                "overflow-y-auto custom-scrollbar pr-4",
                isMaximized ? "flex-1 min-h-0" : "max-h-[70vh]",
              )}
            >
              {(() => {
                const currentHistory = spriteHistory[character.id] || [];
                const activeSprite = generatedSprites[character.id];
                const defaultSprite = character.image;

                // Combine them ensuring uniqueness, putting current active at the start
                let displayList: string[] = [];
                if (activeSprite) displayList.push(activeSprite);
                displayList.push(...currentHistory);
                if (defaultSprite) displayList.push(defaultSprite);

                // Remove duplicates
                displayList = Array.from(new Set(displayList));

                if (displayList.length === 0) {
                  return (
                    <div className="flex flex-col items-center justify-center h-full text-[#8b7355]/70 space-y-4 py-20">
                      <History className="w-12 h-12 opacity-30" />
                      <p className="font-serif">
                        No previous portraits found.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                    {displayList.map((img, idx) => {
                      const isActive =
                        activeSprite === img ||
                        (!activeSprite && character.image === img);
                      return (
                        <div
                          key={idx}
                          className={cn(
                            "relative aspect-[3/4] cursor-pointer group border-2 transition-colors duration-200 overflow-hidden",
                            isActive
                              ? "border-[#c4a77d]"
                              : isDarkMode
                                ? "border-[#2e2822] hover:border-[#8b7355]"
                                : "border-[#e2dacb] hover:border-[#8b7355]",
                          )}
                          onClick={async () => {
                            // Fast update
                            await persistSpriteAssignment(character.id, img);

                            // Process upload if it's base64, then update with real URL
                            let finalUrl = img;
                            try {
                              if (img.startsWith("data:")) {
                                const base64Data = img.split(",")[1];
                                const s3Res = await apiFetch("/api/s3/upload", {
                                  method: "POST",
                                  headers: {
                                    "Content-Type": "application/json",
                                  },
                                  body: JSON.stringify({
                                    key: `novels/${selectedNovelId}/sprites/${character.id}.jpg`,
                                    base64Data,
                                    contentType: "image/jpeg",
                                  }),
                                });
                                if (s3Res.ok) {
                                  const s3Data = await s3Res.json();
                                  finalUrl = s3Data.url;
                                  // Sync to assignments.json now that we have a real URL
                                  await persistSpriteAssignment(
                                    character.id,
                                    finalUrl,
                                  );
                                }
                              }
                            } catch (e) {
                              console.error(
                                "Failed to update active sprite in S3:",
                                e,
                              );
                            }

                            await saveToCache("sprites", character.id, finalUrl);

                            onClose();
                          }}
                        >
                          <CachedAsset
                            src={img || ""}
                            alt={`${character.name} portrait ${idx + 1}`}
                            className="w-full h-full object-cover grayscale-[0.05] sepia-[0.05]"
                            refreshKey={assetVersion}
                            store="sprites"
                          />
                          {img === character.image && (
                            <div className="absolute top-2 left-2 px-2 py-0.5 bg-[#16120e]/85 backdrop-blur-md text-[9px] font-sans font-semibold uppercase tracking-widest text-[#e6dfd3] border border-[#96784e]/40 z-20">
                              Default
                            </div>
                          )}
                          {isActive && (
                            <div className="absolute top-2 right-2 bg-[#16120e]/90 backdrop-blur-md text-amber-200 p-1 border border-amber-400/50 shadow-md z-20">
                              <Check className="w-3 h-3" />
                            </div>
                          )}
                          <div className="absolute inset-0 bg-[#16120e]/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center z-10">
                            <span className="text-[#f5efe6] text-[10px] font-sans font-semibold uppercase tracking-widest">
                              Select Portrait
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="mt-8 flex gap-4">
              <Button
                variant="outline"
                className={cn(
                  "flex-1 rounded-none",
                  isDarkMode
                    ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#26201b] hover:text-white"
                    : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-black",
                )}
                onClick={onClose}
              >
                Close
              </Button>
              <Button
                className={cn(
                  "flex-1 rounded-none",
                  isDarkMode
                    ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]"
                    : "bg-[#1a140f] text-[#f5efe6] hover:bg-[#2a2119]",
                )}
                onClick={onOpenRegenerate}
              >
                Generate New
              </Button>
            </div>
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export interface CharacterLoreModalProps {
  isOpen: boolean;
  character: Character | null | undefined;
  novelMetadata: NovelMetadata | null | undefined;
  shouldShowSprite: boolean;
  isDarkMode: boolean;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  onBrowseFullCast: (characterId: string) => void;
}

export function CharacterLoreModal({
  isOpen,
  character,
  novelMetadata,
  shouldShowSprite,
  isDarkMode,
  isMaximized,
  onToggleMaximize,
  onClose,
  onBrowseFullCast,
}: CharacterLoreModalProps) {
  return (
    <AnimatePresence>
      {isOpen && character && character.id !== "narrator" && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={cn(
            "fixed inset-0 z-[150] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm pointer-events-auto",
            shouldShowSprite && "lg:hidden",
            isMaximized && "modal-maximized-backdrop",
          )}
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 12 }}
            transition={{ duration: 0.18 }}
            className={cn(
              "max-w-lg w-full max-h-[var(--modal-safe-max-h)] flex flex-col pointer-events-auto",
              isMaximized && "modal-maximized-panel",
            )}
            onClick={(e) => e.stopPropagation()}
          >
            <Card
              className={cn(
                "p-6 max-h-[var(--modal-safe-max-h)] overflow-y-auto shadow-2xl relative border rounded-none flex flex-col",
                isDarkMode
                  ? "bg-[#181512] border-[#332a22] text-[#ece6dd]"
                  : "bg-[#dcc7a5] border-[#96784e] text-[#21150c]",
                isMaximized && "modal-maximized-panel",
              )}
            >
              <div
                className={cn(
                  "space-y-5",
                  isMaximized && "flex-1 flex flex-col min-h-0",
                )}
              >
                <div className="flex justify-between items-start gap-3 pb-3 border-b border-[#96784e]/30 shrink-0">
                  <div className="min-w-0">
                    <h3 className="text-2xl font-serif font-bold leading-tight">
                      {character.name}
                    </h3>
                    <p className="text-[11px] uppercase tracking-widest font-sans text-[#8b7355] mt-1">
                      {character.gender === "female"
                        ? "Dramatis Personae · Female"
                        : "Dramatis Personae · Male"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <ModalMaximizeButton
                      isMaximized={isMaximized}
                      onToggle={onToggleMaximize}
                      className={cn(
                        "h-9 w-9 rounded-none",
                        isDarkMode
                          ? "text-[#c9beae] hover:bg-white/10 hover:text-white"
                          : "text-[#8b7355] hover:bg-[#d4c5b0]/20 hover:text-[#2d1f13]",
                      )}
                    />
                    <ModalCloseButton
                      onClick={onClose}
                      isDarkMode={isDarkMode}
                      shape="square"
                      ariaLabel="Close character dossier"
                    />
                  </div>
                </div>

                <div
                  className={cn(
                    "space-y-5 overflow-y-auto pr-2 custom-scrollbar",
                    isMaximized ? "flex-1 min-h-0" : "max-h-[60vh]",
                  )}
                >
                  {character.description && (
                    <div>
                      <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                        01. Introduction
                      </h4>
                      <p
                        className={cn(
                          "text-sm leading-relaxed italic font-serif",
                          isDarkMode ? "text-[#ece6dd]" : "text-[#21150c]",
                        )}
                      >
                        “{character.description}”
                      </p>
                    </div>
                  )}

                  {character.personality && (
                    <div className="pt-4 border-t border-[#96784e]/20">
                      <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                        02. Personality & Temperament
                      </h4>
                      <p
                        className={cn(
                          "text-sm leading-relaxed font-serif",
                          isDarkMode
                            ? "text-[#dfd7ca]"
                            : "text-[#21150c]/90",
                        )}
                      >
                        {character.personality}
                      </p>
                    </div>
                  )}

                  {character.relationships && (
                    <div className="pt-4 border-t border-[#96784e]/20">
                      <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                        03. Social Context
                      </h4>
                      <p
                        className={cn(
                          "text-sm leading-relaxed font-serif",
                          isDarkMode
                            ? "text-[#dfd7ca]"
                            : "text-[#21150c]/90",
                        )}
                      >
                        {character.relationships}
                      </p>
                    </div>
                  )}

                  {character.significance && (
                    <div className="pt-4 border-t border-[#96784e]/20">
                      <h4 className="text-[11px] uppercase tracking-widest font-sans font-semibold text-[#8b7355] mb-1.5">
                        04. Literary Significance
                      </h4>
                      <p
                        className={cn(
                          "text-sm leading-relaxed font-serif",
                          isDarkMode
                            ? "text-[#dfd7ca]"
                            : "text-[#21150c]/90",
                        )}
                      >
                        {character.significance}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-[#96784e]/30 flex justify-between items-center gap-3">
                <div className="text-[10px] uppercase tracking-widest font-sans text-[#8b7355] truncate">
                  <span>
                    {novelMetadata?.author
                      ? `${novelMetadata.author} Archives`
                      : "Literary Archives"}
                  </span>
                  {novelMetadata?.translatedBy && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>Translated by {novelMetadata.translatedBy}</span>
                    </>
                  )}
                  {novelMetadata?.year && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{novelMetadata.year} Edition</span>
                    </>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onBrowseFullCast(character.id)}
                  className={cn(
                    "h-8 px-3 text-xs rounded-none whitespace-nowrap shrink-0",
                    isDarkMode
                      ? "border-[#4a3f35] bg-transparent text-[#ece6dd] hover:bg-white/10 hover:text-white"
                      : "border-[#c9beae] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-black",
                  )}
                >
                  Browse Full Cast
                </Button>
              </div>
            </Card>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
