import React, { useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Pencil,
  RotateCcw,
  UploadCloud,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { BookVersion, Character, DialogueLine } from "../types";

export interface PendingAdminDialogueEdit {
  key: string;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  originalLine: DialogueLine;
  updatedLine: DialogueLine;
}

export interface AdminPendingEditsBarProps {
  edits: PendingAdminDialogueEdit[];
  version: BookVersion;
  characters: Record<string, Character>;
  isDarkMode: boolean;
  isCommitting: boolean;
  commitError: string | null;
  commitSuccessMessage: string | null;
  onJumpAndEdit: (chapterIndex: number, sceneIndex: number, dialogueIndex: number) => void;
  onRevertEdit: (key: string) => void;
  onDiscardAll: () => void;
  onCommitAll: () => void;
  onDismissNotice: () => void;
}

export const AdminPendingEditsBar: React.FC<AdminPendingEditsBarProps> = ({
  edits,
  version,
  characters,
  isDarkMode,
  isCommitting,
  commitError,
  commitSuccessMessage,
  onJumpAndEdit,
  onRevertEdit,
  onDiscardAll,
  onCommitAll,
  onDismissNotice,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  if (typeof document === "undefined") return null;
  if (edits.length === 0 && !commitSuccessMessage) return null;

  const speakerLabel = (charId?: string) => {
    if (!charId || charId.toLowerCase() === "narrator") return "Narrator";
    return characters[charId]?.name || charId;
  };

  if (edits.length === 0 && commitSuccessMessage) {
    return createPortal(
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "fixed bottom-20 right-4 z-[210] max-w-sm rounded-xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-md font-sans text-xs flex items-center gap-2.5",
          isDarkMode
            ? "bg-[#152019]/95 border-emerald-500/45 text-emerald-200"
            : "bg-emerald-50/95 border-emerald-700/45 text-emerald-950",
        )}
      >
        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
        <span className="flex-1 font-medium">{commitSuccessMessage}</span>
        <button
          type="button"
          onClick={onDismissNotice}
          aria-label="Dismiss notification"
          className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      role="region"
      aria-label="Pending admin dialogue edits"
      className={cn(
        "fixed bottom-20 right-3 sm:right-4 z-[210] w-[min(calc(100vw-1.5rem),26rem)] rounded-2xl border shadow-2xl backdrop-blur-xl font-sans overflow-hidden",
        isDarkMode
          ? "bg-[#171411]/95 border-amber-500/50 text-[#ece6dd]"
          : "bg-[#f8eedb]/95 border-[#8f5b22]/65 text-[#1b1109]",
      )}
    >
      {/* Expanded Staged Changes Drawer */}
      {isExpanded && (
        <div
          className={cn(
            "max-h-52 overflow-y-auto border-b divide-y text-xs",
            isDarkMode
              ? "border-[#2f2820] divide-[#27211b] bg-[#120f0c]/90"
              : "border-[#c4a678]/65 divide-[#d7c19e]/65 bg-[#fffaf0]/85",
          )}
        >
          {edits.map((item) => {
            const oldSpeaker = speakerLabel(item.originalLine.characterId);
            const newSpeaker = speakerLabel(item.updatedLine.characterId);
            const speakerChanged = oldSpeaker !== newSpeaker;
            const textChanged = item.originalLine.text !== item.updatedLine.text;
            return (
              <div
                key={item.key}
                className="px-3 py-2 flex items-start justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() =>
                    onJumpAndEdit(
                      item.chapterIndex,
                      item.sceneIndex,
                      item.dialogueIndex,
                    )
                  }
                  className="flex-1 min-w-0 text-left hover:underline cursor-pointer"
                  title="Click to jump to and edit this block"
                >
                  <div className="font-semibold flex items-center gap-1.5 truncate">
                    <span>
                      Ch. {item.chapterIndex + 1} · S{item.sceneIndex + 1} · #
                      {item.dialogueIndex + 1}
                    </span>
                    {speakerChanged && (
                      <span className="text-amber-500 font-medium truncate">
                        {oldSpeaker} → {newSpeaker}
                      </span>
                    )}
                    {!speakerChanged && textChanged && (
                      <span className="opacity-70 font-normal">Text edited</span>
                    )}
                  </div>
                  <div className="text-[11px] opacity-75 truncate mt-0.5 font-serif">
                    {item.updatedLine.text}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={isCommitting}
                  onClick={() => onRevertEdit(item.key)}
                  title="Revert this block"
                  aria-label={`Revert edit on chapter ${item.chapterIndex + 1} block ${item.dialogueIndex + 1}`}
                  className={cn(
                    "p-1 rounded-md transition-colors cursor-pointer shrink-0",
                    isDarkMode
                      ? "text-slate-400 hover:text-rose-300 hover:bg-white/10"
                      : "text-[#5a4126] hover:text-rose-700 hover:bg-black/10",
                  )}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {commitError && (
        <div
          role="alert"
          className="px-3 py-2 text-[11px] bg-red-500/15 text-red-400 border-b border-red-500/30 flex items-start gap-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="flex-1">{commitError}</span>
        </div>
      )}

      {/* Main Action Bar */}
      <div className="px-3 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
          aria-expanded={isExpanded}
          title="Inspect staged dialogue edits"
        >
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/20 text-amber-500 shrink-0">
            <Pencil className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold leading-tight flex items-center gap-1">
              <span>
                {edits.length} staged {edits.length === 1 ? "edit" : "edits"}
              </span>
              {isExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5 opacity-70" />
              )}
            </div>
            <div className="text-[10.5px] opacity-70 uppercase tracking-wider">
              {version} · uncommitted
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isCommitting}
            onClick={onDiscardAll}
            title="Discard all staged edits and revert"
            className={cn(
              "h-7 px-2.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-45",
              isDarkMode
                ? "border-[#383027] text-[#cfc4b4] hover:text-rose-300 hover:border-rose-500/45"
                : "border-[#b29161] text-[#3d2817] hover:text-rose-800 hover:border-rose-600/50",
            )}
          >
            Discard
          </button>
          <button
            type="button"
            disabled={isCommitting}
            onClick={onCommitAll}
            className={cn(
              "h-7 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50",
              isDarkMode
                ? "bg-amber-600 hover:bg-amber-500 text-white"
                : "bg-[#7c4714] hover:bg-[#66390f] text-[#fffaf0]",
            )}
          >
            {isCommitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Committing…</span>
              </>
            ) : (
              <>
                <UploadCloud className="w-3.5 h-3.5" />
                <span>Commit New Version</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
