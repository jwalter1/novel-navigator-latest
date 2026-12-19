import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  Loader2,
  Pencil,
  Search,
  User as UserIcon,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { BookVersion, Character, DialogueLine } from "../types";

export interface AdminEditDialogueTarget {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  dialogue: DialogueLine;
}

export interface AdminEditDialogueSavePayload {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  characterId: string | null;
  text: string;
  emotion: string | null;
  modernText?: string | null;
}

export interface AdminEditDialogueModalProps {
  target: AdminEditDialogueTarget | null;
  version: BookVersion;
  characters: Record<string, Character>;
  hasModernEnglish?: boolean;
  isDarkMode: boolean;
  hasStagedEdit?: boolean;
  onRevertBlock?: () => void;
  onClose: () => void;
  onSave: (payload: AdminEditDialogueSavePayload) => Promise<void> | void;
}

export const AdminEditDialogueModal: React.FC<AdminEditDialogueModalProps> = ({
  target,
  version,
  characters,
  hasModernEnglish = false,
  isDarkMode,
  hasStagedEdit = false,
  onRevertBlock,
  onClose,
  onSave,
}) => {
  const initialCharacterId =
    target?.dialogue.characterId &&
    target.dialogue.characterId.toLowerCase() !== "narrator"
      ? target.dialogue.characterId
      : null;

  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(
    initialCharacterId,
  );
  const [text, setText] = useState<string>(target?.dialogue.text ?? "");
  const [emotion, setEmotion] = useState<string>(target?.dialogue.emotion ?? "");
  const [modernText, setModernText] = useState<string>(
    target?.dialogue.modernText ?? "",
  );
  const [characterSearch, setCharacterSearch] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const nextCharId =
      target.dialogue.characterId &&
      target.dialogue.characterId.toLowerCase() !== "narrator"
        ? target.dialogue.characterId
        : null;
    setSelectedCharacterId(nextCharId);
    setText(target.dialogue.text ?? "");
    setEmotion(target.dialogue.emotion ?? "");
    setModernText(target.dialogue.modernText ?? "");
    setCharacterSearch("");
    setErrorMsg(null);
    setIsSaving(false);
  }, [target]);

  const sortedCharacters = useMemo(() => {
    const list = Object.values(characters || {}).filter(
      (c) => c && c.id && c.id.toLowerCase() !== "narrator",
    );
    list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [characters]);

  const filteredCharacters = useMemo(() => {
    const q = characterSearch.trim().toLowerCase();
    if (!q) return sortedCharacters;
    return sortedCharacters.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.description && c.description.toLowerCase().includes(q)),
    );
  }, [sortedCharacters, characterSearch]);

  const showModernField = Boolean(
    hasModernEnglish || (target?.dialogue.modernText && target.dialogue.modernText.trim()),
  );

  const originalCharId =
    target?.dialogue.characterId &&
    target.dialogue.characterId.toLowerCase() !== "narrator"
      ? target.dialogue.characterId
      : null;

  const speakerChanged = selectedCharacterId !== originalCharId;
  const textChanged = text.trim() !== (target?.dialogue.text ?? "").trim();
  const emotionChanged = emotion.trim() !== (target?.dialogue.emotion ?? "").trim();
  const modernChanged =
    showModernField &&
    modernText.trim() !== (target?.dialogue.modernText ?? "").trim();
  const hasChanges = speakerChanged || textChanged || emotionChanged || modernChanged;

  const getSpeakerLabel = (charId: string | null): string => {
    if (!charId) return "Narrator";
    return characters[charId]?.name || charId;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!target || isSaving) return;
    const cleanedText = text.trim();
    if (!cleanedText) {
      setErrorMsg("Dialogue text cannot be empty.");
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const payload: AdminEditDialogueSavePayload = {
        chapterIndex: target.chapterIndex,
        sceneIndex: target.sceneIndex,
        dialogueIndex: target.dialogueIndex,
        characterId: selectedCharacterId,
        text: cleanedText,
        emotion: emotion.trim() || null,
      };
      if (showModernField) {
        payload.modernText = modernText.trim() || null;
      }
      await onSave(payload);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to save dialogue correction.");
    } finally {
      setIsSaving(false);
    }
  };

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSaving) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && hasChanges && !isSaving) {
        e.preventDefault();
        e.stopPropagation();
        void handleSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  if (!target || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit and reassign dialogue block"
      onClick={() => {
        if (!isSaving) onClose();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[260] flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden font-sans",
          isDarkMode
            ? "bg-[#171411] border-[#383027] text-[#ece6dd]"
            : "bg-[#f8eedb] border-[#9d7a4a]/75 text-[#1b1109]",
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "px-4 py-3 border-b flex items-start justify-between gap-3 shrink-0",
            isDarkMode
              ? "bg-[#120f0c] border-[#2e2822]"
              : "bg-[#efe0c5] border-[#b29161]/55",
          )}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Pencil className="w-4 h-4 text-amber-500 shrink-0" />
              <h2 className="font-serif font-bold text-base leading-snug">
                Edit &amp; Reassign Dialogue Block
              </h2>
            </div>
            <p
              className={cn(
                "text-[11px] mt-0.5 truncate",
                isDarkMode ? "text-[#a99e90]" : "text-[#5a4126]",
              )}
            >
              Ch. {target.chapterIndex + 1}
              {target.chapterTitle ? ` (${target.chapterTitle})` : ""} · Scene{" "}
              {target.sceneIndex + 1} · Block #{target.dialogueIndex + 1} ·{" "}
              <span className="uppercase tracking-wider">{version}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            aria-label="Close"
            className={cn(
              "p-1 rounded-md transition-colors cursor-pointer shrink-0",
              isDarkMode
                ? "text-slate-400 hover:text-white hover:bg-white/10"
                : "text-[#5a4126] hover:text-[#1b1109] hover:bg-black/10",
            )}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-4 space-y-4"
        >
          {/* Speaker / Character Assignment */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase tracking-widest opacity-80">
                Assigned Speaker
              </label>
              <span
                className={cn(
                  "text-xs font-medium",
                  speakerChanged
                    ? "text-amber-500 font-semibold"
                    : isDarkMode
                      ? "text-[#bfb4a5]"
                      : "text-[#4e3621]",
                )}
              >
                {speakerChanged
                  ? `${getSpeakerLabel(originalCharId)} → ${getSpeakerLabel(selectedCharacterId)}`
                  : getSpeakerLabel(selectedCharacterId)}
              </span>
            </div>

            {sortedCharacters.length > 6 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-55 pointer-events-none" />
                <input
                  type="text"
                  value={characterSearch}
                  onChange={(e) => setCharacterSearch(e.target.value)}
                  placeholder="Filter characters…"
                  className={cn(
                    "w-full h-8 pl-8 pr-3 rounded-lg border text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/60",
                    isDarkMode
                      ? "bg-[#110e0b] border-[#332c24] text-[#ece6dd] placeholder:text-[#7a7063]"
                      : "bg-[#fffaf0] border-[#c4a678] text-[#1b1109] placeholder:text-[#7c6548]",
                  )}
                />
              </div>
            )}

            <div
              role="radiogroup"
              aria-label="Choose speaker"
              className={cn(
                "max-h-40 overflow-y-auto rounded-xl border p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1",
                isDarkMode
                  ? "bg-[#110e0b] border-[#2e2822]"
                  : "bg-[#fffaf0]/80 border-[#c4a678]/80",
              )}
            >
              {/* Narrator option (always visible unless filtered out) */}
              {(!characterSearch.trim() ||
                "narrator".includes(characterSearch.trim().toLowerCase())) && (
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedCharacterId === null}
                  onClick={() => setSelectedCharacterId(null)}
                  className={cn(
                    "px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left text-xs font-medium transition-colors cursor-pointer border",
                    selectedCharacterId === null
                      ? isDarkMode
                        ? "bg-amber-500/20 border-amber-500/60 text-amber-200"
                        : "bg-amber-200/75 border-amber-700/60 text-[#1b1109]"
                      : isDarkMode
                        ? "border-transparent hover:bg-white/5 text-[#d7ccbc]"
                        : "border-transparent hover:bg-black/5 text-[#2b1a0c]",
                  )}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-full shrink-0 bg-[#8b7355]"
                    />
                    <span className="truncate">Narrator</span>
                  </span>
                  {selectedCharacterId === null && (
                    <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  )}
                </button>
              )}

              {filteredCharacters.map((char) => {
                const isSelected = selectedCharacterId === char.id;
                return (
                  <button
                    key={char.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => setSelectedCharacterId(char.id)}
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left text-xs font-medium transition-colors cursor-pointer border",
                      isSelected
                        ? isDarkMode
                          ? "bg-amber-500/20 border-amber-500/60 text-amber-200"
                          : "bg-amber-200/75 border-amber-700/60 text-[#1b1109]"
                        : isDarkMode
                          ? "border-transparent hover:bg-white/5 text-[#d7ccbc]"
                          : "border-transparent hover:bg-black/5 text-[#2b1a0c]",
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/20"
                        style={{ backgroundColor: char.color || "#c8a97e" }}
                      />
                      <span className="truncate">{char.name}</span>
                    </span>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                  </button>
                );
              })}

              {filteredCharacters.length === 0 &&
                characterSearch.trim() &&
                !"narrator".includes(characterSearch.trim().toLowerCase()) && (
                  <div className="col-span-full py-3 text-center text-xs opacity-60 flex items-center justify-center gap-1.5">
                    <UserIcon className="w-3.5 h-3.5" />
                    <span>No matching characters</span>
                  </div>
                )}
            </div>
          </div>

          {/* Dialogue Text */}
          <div className="space-y-1.5">
            <label
              htmlFor="admin-dialogue-text"
              className="block text-[11px] font-semibold uppercase tracking-widest opacity-80"
            >
              Dialogue / Passage Text
            </label>
            <textarea
              id="admin-dialogue-text"
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className={cn(
                "w-full rounded-xl border p-3 text-sm font-serif leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-amber-500/60",
                isDarkMode
                  ? "bg-[#110e0b] border-[#332c24] text-[#f4eee4]"
                  : "bg-[#fffaf0] border-[#c4a678] text-[#1b1109]",
              )}
            />
          </div>

          {/* Optional Emotion / Delivery Cue */}
          <div className="space-y-1.5">
            <label
              htmlFor="admin-dialogue-emotion"
              className="block text-[11px] font-semibold uppercase tracking-widest opacity-80"
            >
              Emotion / Delivery Cue <span className="opacity-60 font-normal normal-case">(optional)</span>
            </label>
            <input
              id="admin-dialogue-emotion"
              type="text"
              value={emotion}
              onChange={(e) => setEmotion(e.target.value)}
              placeholder="e.g. calm, amused, urgent, solemn…"
              className={cn(
                "w-full h-9 px-3 rounded-lg border text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/60",
                isDarkMode
                  ? "bg-[#110e0b] border-[#332c24] text-[#ece6dd] placeholder:text-[#7a7063]"
                  : "bg-[#fffaf0] border-[#c4a678] text-[#1b1109] placeholder:text-[#7c6548]",
              )}
            />
          </div>

          {/* Optional Modern English Parallel Text */}
          {showModernField && (
            <div className="space-y-1.5">
              <label
                htmlFor="admin-dialogue-modern-text"
                className="block text-[11px] font-semibold uppercase tracking-widest opacity-80"
              >
                Modern English Rendering <span className="opacity-60 font-normal normal-case">(optional)</span>
              </label>
              <textarea
                id="admin-dialogue-modern-text"
                rows={3}
                value={modernText}
                onChange={(e) => setModernText(e.target.value)}
                className={cn(
                  "w-full rounded-xl border p-3 text-xs font-sans leading-relaxed resize-y focus:outline-none focus:ring-2 focus:ring-amber-500/60",
                  isDarkMode
                    ? "bg-[#110e0b] border-[#332c24] text-[#ece6dd]"
                    : "bg-[#fffaf0] border-[#c4a678] text-[#1b1109]",
                )}
              />
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/50 bg-red-500/12 px-3 py-2 text-xs text-red-400 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </form>

        {/* Footer */}
        <div
          className={cn(
            "px-4 py-3 border-t flex flex-wrap items-center justify-between gap-2 shrink-0",
            isDarkMode
              ? "bg-[#120f0c] border-[#2e2822]"
              : "bg-[#efe0c5] border-[#b29161]/55",
          )}
        >
          <div className="flex items-center gap-2 text-[11px]">
            <span className="opacity-70">
              {hasChanges
                ? "Stages locally — commit when done"
                : hasStagedEdit
                  ? "Block has a staged edit"
                  : "No changes yet"}
            </span>
            {hasStagedEdit && onRevertBlock && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => {
                  onRevertBlock();
                  onClose();
                }}
                className={cn(
                  "px-2 py-0.5 rounded border text-[11px] font-medium transition-colors cursor-pointer",
                  isDarkMode
                    ? "border-rose-500/45 text-rose-300 hover:bg-rose-500/15"
                    : "border-rose-700/45 text-rose-800 hover:bg-rose-100",
                )}
              >
                Revert Block
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={onClose}
              className={cn(
                "h-8 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer",
                isDarkMode
                  ? "border-[#383027] text-[#cfc4b4] hover:bg-white/5"
                  : "border-[#b29161] text-[#3d2817] hover:bg-black/5",
              )}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!hasChanges || isSaving || !text.trim()}
              onClick={() => void handleSubmit()}
              className={cn(
                "h-8 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                isDarkMode
                  ? "bg-amber-600 hover:bg-amber-500 text-white"
                  : "bg-[#7c4714] hover:bg-[#66390f] text-[#fffaf0]",
              )}
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Applying…</span>
                </>
              ) : (
                <span>Stage Change</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
