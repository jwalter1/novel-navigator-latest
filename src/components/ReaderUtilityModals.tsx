import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { BookOpen, ChevronLeft, Mic, Play, User as UserIcon, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { DEFAULT_NARRATOR_VOICE } from "../data/voiceAssignments";
import { generateSpeechDetailed, playAudio } from "../services/ttsService";
import type { Chapter, Character, Scene } from "../types";
import type { SelectedCharacterVoiceTarget } from "./CharacterVoiceModal";
import { ModalCloseButton, ModalMaximizeButton } from "./ModalMaximizeButton";

export interface VoiceSettingsModalProps {
  isOpen: boolean;
  isDarkMode: boolean;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  onOpenPreviewAllVoices: () => void;
  selectedNovelId: string | null;
  characters: Record<string, Character>;
  voiceIdOverrides: Record<string, string>;
  elevenLabsVoices: Array<{ voice_id: string; name?: string }>;
  pinnedElevenLabsVoices: Array<{ voice_id: string; name?: string }>;
  assetFilter: string;
  readingSpeed: number;
  onSelectCharacterVoice: (target: SelectedCharacterVoiceTarget) => void;
}

export function VoiceSettingsModal({
  isOpen,
  isDarkMode,
  isMaximized,
  onToggleMaximize,
  onClose,
  onOpenPreviewAllVoices,
  selectedNovelId,
  characters,
  voiceIdOverrides,
  elevenLabsVoices,
  pinnedElevenLabsVoices,
  assetFilter,
  readingSpeed,
  onSelectCharacterVoice,
}: VoiceSettingsModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={cn(
            "fixed inset-0 z-[200] flex items-center justify-center modal-safe-backdrop bg-black/70 backdrop-blur-sm",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.96, opacity: 0 }}
            className={cn(
              "w-full max-w-2xl max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col shadow-2xl rounded-xl border overflow-hidden transition-colors duration-300",
              isDarkMode
                ? "bg-[#191613] text-[#ece6dd] border-[#3d342b]"
                : "bg-[#decaa9] text-[#21150c] border-[#96784e]",
              isMaximized && "modal-maximized-panel",
            )}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={cn(
                "px-5 py-4 sm:px-6 border-b flex items-center justify-between gap-3 shrink-0",
                isDarkMode
                  ? "bg-[#1f1a16] border-[#352c23]"
                  : "bg-[#d4bc97] border-[#a78a61]",
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Volume2 className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <h2 className="text-lg sm:text-xl font-bold font-serif truncate">
                  Voice Settings
                </h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onOpenPreviewAllVoices}
                  className={cn(
                    "rounded-lg h-8 px-3 whitespace-nowrap gap-1.5 text-xs font-sans font-semibold cursor-pointer",
                    isDarkMode
                      ? "border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white"
                      : "border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#f1e9dd]",
                  )}
                >
                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span>Preview All</span>
                </Button>
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={onToggleMaximize}
                  className={cn(
                    "h-8 w-8 rounded-lg",
                    isDarkMode
                      ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                      : "text-[#3d2817] hover:text-[#241910] hover:bg-black/5",
                  )}
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  ariaLabel="Close voice settings"
                  title="Close Voice Settings (Esc)"
                />
              </div>
            </div>

            <div
              className={cn(
                "flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-5 py-5 sm:px-6 touch-pan-y",
                isDarkMode
                  ? "sidebar-scrollbar-dark"
                  : "sidebar-scrollbar-light",
              )}
            >
              <div className="space-y-6">
                {(() => {
                  const resolveElevenLabsName = (voiceId?: string) => {
                    if (!voiceId) return "ElevenLabs Studio";
                    const fromLibrary = elevenLabsVoices.find(
                      (v) => v.voice_id === voiceId,
                    );
                    if (fromLibrary?.name) return fromLibrary.name;
                    const fromPinned = pinnedElevenLabsVoices.find(
                      (v) => v.voice_id === voiceId,
                    );
                    if (fromPinned?.name) return fromPinned.name;
                    return `ElevenLabs (${voiceId.slice(0, 8)}...)`;
                  };

                  const narratorVoiceId =
                    voiceIdOverrides["narrator"] ||
                    (characters as any)?.["narrator"]?.voiceId ||
                    DEFAULT_NARRATOR_VOICE.voiceId ||
                    "";
                  const narratorVoiceLabel =
                    resolveElevenLabsName(narratorVoiceId);

                  const characterEntries = Object.entries(characters) as [
                    string,
                    any,
                  ][];

                  return (
                    <>
                      {/* Global Narrator Voice (ElevenLabs Primary) */}
                      <div className="space-y-2.5">
                        <h3 className="text-sm font-sans font-semibold flex items-center gap-2">
                          <BookOpen className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span>Narrator Voice</span>
                        </h3>
                        <div
                          className={cn(
                            "p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                            isDarkMode
                              ? "bg-[#211c18] border-[#352c23]"
                              : "bg-[#decaa9]/80 border-[#a78a61]",
                          )}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="font-serif font-bold text-sm">
                              Narrator
                            </div>
                            <div
                              className={cn(
                                "flex flex-wrap items-center gap-1.5 text-xs font-sans",
                                isDarkMode
                                  ? "text-[#bfb3a2]"
                                  : "text-[#3d2817]",
                              )}
                            >
                              <span className="font-medium text-amber-600 dark:text-amber-400">
                                ElevenLabs
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">
                                {narratorVoiceLabel}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className={cn(
                                "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                isDarkMode
                                  ? "border-[#3d342b] bg-[#191613] text-[#ece6dd] hover:bg-[#2c251f]"
                                  : "border-[#dcd0bf] bg-[#d9c3a0] text-[#21150c] hover:bg-[#f1e9dd]",
                              )}
                              onClick={async () => {
                                const speechResult =
                                  await generateSpeechDetailed(
                                    "In the quiet of the evening, every voice carries its own story.",
                                    "narrator",
                                    "ElevenLabs",
                                    false,
                                    selectedNovelId || undefined,
                                    "male",
                                    narratorVoiceId || undefined,
                                    undefined,
                                    assetFilter,
                                    readingSpeed * 1.15,
                                  );
                                if (speechResult.audio)
                                  playAudio(
                                    speechResult.audio,
                                    speechResult.playbackRate,
                                  );
                              }}
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Preview</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              className={cn(
                                "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                isDarkMode
                                  ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                                  : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                              )}
                              onClick={() => {
                                onSelectCharacterVoice({
                                  id: "narrator",
                                  name: "Narrator",
                                  gender: "male",
                                  description:
                                    "A clear, expressive literary narrator voice.",
                                });
                              }}
                            >
                              <Mic className="w-3.5 h-3.5" />
                              <span>Change Voice</span>
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* Character Specific Voices (ElevenLabs Primary) */}
                      <div className="space-y-2.5">
                        <h3 className="text-sm font-sans font-semibold flex items-center gap-2">
                          <UserIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          <span>Character Voices</span>
                        </h3>
                        <div className="space-y-2.5">
                          {characterEntries.map(([id, char]) => {
                            const charVoiceId =
                              voiceIdOverrides[id] || char?.voiceId || "";
                            const charVoiceLabel =
                              resolveElevenLabsName(charVoiceId);

                            return (
                              <div
                                key={id}
                                className={cn(
                                  "p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                                  isDarkMode
                                    ? "bg-[#211c18] border-[#352c23]"
                                    : "bg-[#decaa9]/80 border-[#a78a61]",
                                )}
                              >
                                <div className="min-w-0 space-y-1">
                                  <div
                                    className="font-serif font-bold text-sm truncate"
                                    style={{ color: char.color }}
                                  >
                                    {char.name}
                                  </div>
                                  <div
                                    className={cn(
                                      "flex flex-wrap items-center gap-1.5 text-xs font-sans",
                                      isDarkMode
                                        ? "text-[#bfb3a2]"
                                        : "text-[#3d2817]",
                                    )}
                                  >
                                    <span className="font-medium text-amber-600 dark:text-amber-400">
                                      ElevenLabs
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate">
                                      {charVoiceLabel}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap shrink-0">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className={cn(
                                      "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                      isDarkMode
                                        ? "border-[#3d342b] bg-[#191613] text-[#ece6dd] hover:bg-[#2c251f]"
                                        : "border-[#dcd0bf] bg-[#d9c3a0] text-[#21150c] hover:bg-[#f1e9dd]",
                                    )}
                                    onClick={async () => {
                                      const speechResult =
                                        await generateSpeechDetailed(
                                          "Hello, I am " + char.name + ".",
                                          id,
                                          "ElevenLabs",
                                          false,
                                          selectedNovelId || undefined,
                                          char.gender,
                                          charVoiceId || undefined,
                                          undefined,
                                          assetFilter,
                                          readingSpeed,
                                        );
                                      if (speechResult.audio)
                                        playAudio(
                                          speechResult.audio,
                                          speechResult.playbackRate,
                                        );
                                    }}
                                  >
                                    <Volume2 className="w-3.5 h-3.5" />
                                    <span>Preview</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    className={cn(
                                      "h-8 px-3 rounded-lg text-xs gap-1.5 whitespace-nowrap cursor-pointer",
                                      isDarkMode
                                        ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                                        : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                                    )}
                                    onClick={() => {
                                      onSelectCharacterVoice({
                                        id,
                                        name: char.name,
                                        gender: char.gender,
                                        description: char.description,
                                        personality: char.personality,
                                      });
                                    }}
                                  >
                                    <Mic className="w-3.5 h-3.5" />
                                    <span>Change Voice</span>
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>

            <div
              className={cn(
                "px-5 py-3.5 sm:px-6 border-t flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0",
                isDarkMode
                  ? "bg-[#1f1a16] border-[#352c23]"
                  : "bg-[#d4bc97] border-[#a78a61]",
              )}
            >
              <div className="hidden sm:block" />

              <Button
                type="button"
                onClick={onClose}
                title="Save & Close (Esc)"
                className={cn(
                  "rounded-lg h-9 px-5 font-sans font-semibold text-xs cursor-pointer shrink-0",
                  isDarkMode
                    ? "bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]"
                    : "bg-[#2c241a] text-white hover:bg-[#3f3426]",
                )}
              >
                Save & Close
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export interface NavigationModalProps {
  isOpen: boolean;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onClose: () => void;
  currentChapter: Chapter;
  currentScene: Scene;
  currentSceneIndex: number;
  currentDialogueIndex: number;
  onSelectDialogueIndex: (index: number) => void;
  onSelectSceneIndex: (index: number) => void;
}

export function NavigationModal({
  isOpen,
  isMaximized,
  onToggleMaximize,
  onClose,
  currentChapter,
  currentScene,
  currentSceneIndex,
  currentDialogueIndex,
  onSelectDialogueIndex,
  onSelectSceneIndex,
}: NavigationModalProps) {
  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className={cn(
            "fixed inset-0 z-[100] flex items-center justify-center modal-safe-backdrop bg-black/40 backdrop-blur-sm",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <Card
            className={cn(
              "max-w-md w-full max-h-[var(--modal-safe-max-h)] overflow-y-auto p-8 bg-[#decaa9] rounded-none shadow-2xl",
              isMaximized && "modal-maximized-panel",
            )}
          >
            <div className="flex items-center justify-between gap-3 mb-6">
              <div className="flex items-center gap-3">
                <Button
                  variant="ghost"
                  size="icon"
                  className="-ml-2 text-[#1b1109] hover:bg-[#bca076] hover:text-[#241910] dark:hover:bg-gray-100 dark:hover:text-[#241910]"
                  onClick={onClose}
                  aria-label="Back"
                >
                  <ChevronLeft className="w-6 h-6" />
                </Button>
                <h2 className="text-2xl font-bold">Jump to Dialog</h2>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={onToggleMaximize}
                  className="h-9 w-9 rounded-none text-[#1b1109] hover:bg-[#bca076]"
                />
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={false}
                  shape="square"
                  ariaLabel="Close Jump to Dialog"
                />
              </div>
            </div>

            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-500 uppercase tracking-widest">
                  Dialogue Step
                </label>
                <div className="flex items-center gap-4">
                  <input
                    type="range"
                    min="0"
                    max={currentScene.dialogue.length - 1}
                    value={currentDialogueIndex}
                    onChange={(e) => {
                      onSelectDialogueIndex(parseInt(e.target.value, 10));
                    }}
                    className="flex-1 h-2 bg-[#b79a70] rounded-lg appearance-none cursor-pointer accent-[#1a1a1a]"
                  />
                  <span className="font-mono text-lg w-12 text-center">
                    {currentDialogueIndex} / {currentScene.dialogue.length}
                  </span>
                </div>
              </div>

              {currentChapter.scenes.length > 1 && (
                <div className="space-y-2">
                  <label className="text-sm font-medium text-gray-500 uppercase tracking-widest">
                    Scene
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {currentChapter.scenes.map((scene, idx) => (
                      <Button
                        key={idx}
                        variant={
                          idx === currentSceneIndex ? "default" : "outline"
                        }
                        className="justify-start rounded-none"
                        onClick={() => onSelectSceneIndex(idx)}
                      >
                        {scene.title}
                      </Button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <Button
              className="w-full mt-8 bg-[#1a1a1a] text-white rounded-none"
              onClick={onClose}
            >
              Close
            </Button>
          </Card>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
