import React, { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BookOpen,
  Clock,
  CheckCircle2,
  History,
  Library,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatHoursAndMinutes,
  formatPageCount,
  getReadingGoalSummary,
  subscribeToReadingStats,
  wordsToPages,
  ReadingGoalSummary,
} from "../services/readingStatsService";
import { BookVersion } from "../types";
import { ModalMaximizeButton, useModalMaximize } from "./ModalMaximizeButton";
import { formatSessionDuration } from "../lib/formatSessionDuration";
export { formatSessionDuration };

export interface ReadingSessionSummaryData {
  id?: string;
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: BookVersion;
  wordsRead: number;
  passagesRead: number;
  durationSeconds: number;
  endedAt: number;
}

interface ReadingSessionSummaryModalProps {
  session: ReadingSessionSummaryData | null;
  onClose: () => void;
  onDeleteSession?: (session: ReadingSessionSummaryData) => Promise<void> | void;
  onReturnToLibrary?: () => void;
  canReturnToLibrary?: boolean;
  onOpenSessionLog?: () => void;
  isDarkMode?: boolean;
}



export const ReadingSessionSummaryModal: React.FC<
  ReadingSessionSummaryModalProps
> = ({
  session,
  onClose,
  onDeleteSession,
  onReturnToLibrary,
  canReturnToLibrary = false,
  onOpenSessionLog,
  isDarkMode = true,
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(Boolean(session));
  const prefersReducedMotion = useReducedMotion();
  const [statsTick, setStatsTick] = useState(0);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const canDelete = Boolean(session?.id && onDeleteSession);

  useEffect(() => {
    setIsConfirmingDelete(false);
    setIsDeleting(false);
  }, [session?.id, session?.endedAt]);

  useEffect(() => {
    if (!session) return;
    return subscribeToReadingStats(() => setStatsTick((n) => n + 1));
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (isDeleting) return;
        if (isConfirmingDelete) {
          setIsConfirmingDelete(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [session, onClose, isConfirmingDelete, isDeleting]);

  const handleConfirmDelete = async () => {
    if (!session || !onDeleteSession || isDeleting) return;
    setIsDeleting(true);
    try {
      await onDeleteSession(session);
    } finally {
      setIsDeleting(false);
      setIsConfirmingDelete(false);
    }
  };

  const goalSummary: ReadingGoalSummary = useMemo(
    () => getReadingGoalSummary(),
    [statsTick, session?.endedAt],
  );

  const wordsPerMinute = useMemo(() => {
    if (!session || session.wordsRead <= 0 || session.durationSeconds < 10) {
      return null;
    }
    const wpm = Math.round((session.wordsRead / session.durationSeconds) * 60);
    if (wpm < 20 || wpm > 1200) return null;
    return wpm;
  }, [session]);

  return (
    <AnimatePresence>
      {session && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.1 : 0.18 }}
          className={cn(
            "fixed inset-0 z-[220] flex items-center justify-center modal-safe-backdrop bg-black/65 backdrop-blur-sm",
            isMaximized && "modal-maximized-backdrop",
          )}
          onClick={() => {
            if (!isDeleting) onClose();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reading-session-summary-title"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.96, y: 8 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, scale: 0.97, y: 6 }
            }
            transition={{
              duration: prefersReducedMotion ? 0.12 : 0.2,
              ease: [0.16, 1, 0.3, 1],
            }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "w-full max-w-xl max-h-[var(--modal-safe-max-h)] overflow-y-auto border shadow-2xl",
              isDarkMode
                ? "bg-[#161310] border-[#332a22] text-[#ece6dd]"
                : "bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109]",
              isMaximized && "modal-maximized-panel",
            )}
          >
            {/* Curatorial Header */}
            <div
              className={cn(
                "px-6 pt-6 pb-5 border-b flex items-start justify-between gap-4",
                isDarkMode ? "border-[#2a231c]" : "border-[#ae926a]",
              )}
            >
              <div className="min-w-0 space-y-1">
                <p
                  className={cn(
                    "text-[11px] uppercase tracking-[0.18em] font-sans font-semibold",
                    isDarkMode ? "text-[#b5a48e]" : "text-[#786b59]",
                  )}
                >
                  Reading Session Summary
                </p>
                <h2
                  id="reading-session-summary-title"
                  className="text-2xl sm:text-3xl font-serif font-bold leading-tight tracking-tight"
                  style={{ textWrap: "balance" } as React.CSSProperties}
                >
                  {session.novelTitle}
                </h2>
                <div
                  className={cn(
                    "flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-sans pt-0.5",
                    isDarkMode ? "text-[#9e8f7c]" : "text-[#6e5f4d]",
                  )}
                >
                  {session.novelAuthor && (
                    <>
                      <span>By {session.novelAuthor}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span>
                    {session.version === "unabridged"
                      ? "Unabridged Edition"
                      : "Abridged Edition"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0 -mr-1 -mt-1">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    "h-9 w-9 rounded-none transition-colors",
                    isDarkMode
                      ? "text-[#c9beae] hover:bg-[#241e19] hover:text-white"
                      : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]",
                  )}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={isDeleting}
                  onClick={onClose}
                  aria-label="Close session summary"
                  className={cn(
                    "h-9 w-9 rounded-none shrink-0 transition-colors",
                    isDarkMode
                      ? "text-[#c9beae] hover:bg-[#241e19] hover:text-white dark:hover:bg-[#241e19] dark:hover:text-white"
                      : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910] dark:hover:bg-[#d6c2a2] dark:hover:text-[#241910]",
                  )}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Session Metrics Ledger */}
            <div className="px-6 py-6 space-y-5">
              <div
                className={cn(
                  "grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x border",
                  isDarkMode
                    ? "bg-[#1b1713] border-[#2c241c] divide-[#2c241c]"
                    : "bg-[#decaa9] border-[#e2dacb] divide-[#e2dacb]",
                )}
              >
                {/* Metric 1: Pages Read */}
                <div className="p-5 flex flex-col justify-between gap-2">
                  <div
                    className={cn(
                      "flex items-center gap-2 text-xs uppercase tracking-widest font-sans font-semibold",
                      isDarkMode ? "text-[#b5a48e]" : "text-[#6e5f4d]",
                    )}
                  >
                    <BookOpen className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
                    <span>Pages Read</span>
                  </div>
                  <div className="pt-1">
                    <div className="text-3xl sm:text-4xl font-serif font-bold tabular-nums leading-none">
                      {formatPageCount(wordsToPages(session.wordsRead))}
                    </div>
                    <p
                      className={cn(
                        "mt-2 text-xs font-sans tabular-nums",
                        isDarkMode ? "text-[#9e8f7c]" : "text-[#6e5f4d]",
                      )}
                    >
                      {session.passagesRead.toLocaleString()}{" "}
                      {session.passagesRead === 1 ? "passage" : "passages"} in
                      this session
                    </p>
                  </div>
                </div>

                {/* Metric 2: Time Spent */}
                <div className="p-5 flex flex-col justify-between gap-2">
                  <div
                    className={cn(
                      "flex items-center gap-2 text-xs uppercase tracking-widest font-sans font-semibold",
                      isDarkMode ? "text-[#b5a48e]" : "text-[#6e5f4d]",
                    )}
                  >
                    <Clock className="w-3.5 h-3.5 text-[#8b7355] shrink-0" />
                    <span>Time Spent</span>
                  </div>
                  <div className="pt-1">
                    <div className="text-3xl sm:text-4xl font-serif font-bold tabular-nums leading-none">
                      {formatSessionDuration(session.durationSeconds)}
                    </div>
                    <p
                      className={cn(
                        "mt-2 text-xs font-sans tabular-nums",
                        isDarkMode ? "text-[#9e8f7c]" : "text-[#6e5f4d]",
                      )}
                    >
                      {wordsPerMinute
                        ? `~${wordsPerMinute.toLocaleString()} words / min`
                        : "Active reading duration"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Quiet Daily Goal Context */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-3 text-xs font-sans">
                  <span
                    className={cn(
                      "font-medium",
                      isDarkMode ? "text-[#cfc5b7]" : "text-[#4a3f35]",
                    )}
                  >
                    Today’s Daily Goal
                  </span>
                  <span
                    className={cn(
                      "tabular-nums flex items-center gap-1.5 font-medium",
                      goalSummary.goalMetToday
                        ? isDarkMode
                          ? "text-emerald-400"
                          : "text-emerald-700"
                        : isDarkMode
                          ? "text-[#b5a48e]"
                          : "text-[#6e5f4d]",
                    )}
                  >
                    {goalSummary.goalMetToday && (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {goalSummary.goalType === "minutes"
                        ? `${formatHoursAndMinutes(goalSummary.goalCurrent)} / ${formatHoursAndMinutes(goalSummary.goalTarget)}`
                        : goalSummary.goalType === "pages"
                          ? `${formatPageCount(goalSummary.goalCurrent)} / ${goalSummary.goalTarget.toLocaleString()} ${goalSummary.goalTarget === 1 ? "page" : "pages"}`
                          : `${goalSummary.goalCurrent.toLocaleString()} / ${goalSummary.goalTarget.toLocaleString()} ${goalSummary.goalTarget === 1 ? "dialog" : "dialogs"}`}
                    </span>
                  </span>
                </div>
                <div
                  className={cn(
                    "w-full h-1.5 overflow-hidden",
                    isDarkMode ? "bg-[#26201b]" : "bg-[#e6dfd3]",
                  )}
                >
                  <div
                    className={cn(
                      "h-full transition-transform duration-300 origin-left",
                      goalSummary.goalMetToday
                        ? "bg-emerald-600 dark:bg-emerald-500"
                        : "bg-[#8b7355] dark:bg-[#c4a77d]",
                    )}
                    style={{
                      transform: `scaleX(${Math.min(1, Math.max(0, goalSummary.goalPercent / 100))})`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div
              className={cn(
                "px-6 py-4 border-t flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5",
                isDarkMode
                  ? "border-[#2a231c] bg-[#13100d]"
                  : "border-[#ae926a] bg-[#cbb38e]",
              )}
            >
              {isConfirmingDelete ? (
                <>
                  <p
                    className={cn(
                      "text-xs font-sans font-medium text-center sm:text-left",
                      isDarkMode ? "text-[#d6cbbd]" : "text-[#4a3f35]",
                    )}
                  >
                    Delete this reading session from your log?
                  </p>
                  <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isDeleting}
                      onClick={() => setIsConfirmingDelete(false)}
                      className={cn(
                        "h-10 px-4 rounded-none text-xs uppercase tracking-widest font-sans font-semibold whitespace-nowrap shrink-0",
                        isDarkMode
                          ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#241e19] hover:text-white dark:bg-transparent dark:hover:bg-[#241e19] dark:hover:text-white"
                          : "border-[#c9beae] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-[#241910] dark:bg-[#decaa9] dark:hover:bg-[#dac7a8] dark:hover:text-[#241910]",
                      )}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleConfirmDelete}
                      className="h-10 px-4 rounded-none text-xs uppercase tracking-widest font-sans font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 bg-red-700 text-white hover:bg-red-800 dark:bg-red-600 dark:hover:bg-red-500"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{isDeleting ? "Deleting..." : "Delete Session"}</span>
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                    {onOpenSessionLog && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={onOpenSessionLog}
                        className={cn(
                          "h-10 px-3 rounded-none text-xs uppercase tracking-widest font-sans font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 w-full sm:w-auto",
                          isDarkMode
                            ? "text-[#c9beae] hover:bg-[#241e19] hover:text-white dark:hover:bg-[#241e19] dark:hover:text-white"
                            : "text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910] dark:hover:bg-[#d6c2a2] dark:hover:text-[#241910]",
                        )}
                      >
                        <History className="w-3.5 h-3.5 shrink-0" />
                        <span>Session Log</span>
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setIsConfirmingDelete(true)}
                        className={cn(
                          "h-10 px-3 rounded-none text-xs uppercase tracking-widest font-sans font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 w-full sm:w-auto transition-colors",
                          isDarkMode
                            ? "text-[#a89885] hover:bg-red-950/40 hover:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            : "text-[#6e5f4d] hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-50 dark:hover:text-red-700",
                        )}
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Delete</span>
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                    {canReturnToLibrary && onReturnToLibrary && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={onReturnToLibrary}
                        className={cn(
                          "h-10 px-4 rounded-none text-xs uppercase tracking-widest font-sans font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0",
                          isDarkMode
                            ? "border-[#3d342b] bg-transparent text-[#ece6dd] hover:bg-[#241e19] hover:text-white dark:bg-transparent dark:hover:bg-[#241e19] dark:hover:text-white"
                            : "border-[#c9beae] bg-[#decaa9] text-[#21150c] hover:bg-[#b99d73] hover:text-[#241910] dark:bg-[#decaa9] dark:hover:bg-[#dac7a8] dark:hover:text-[#241910]",
                        )}
                      >
                        <Library className="w-3.5 h-3.5 shrink-0" />
                        <span>Return to Library</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      onClick={onClose}
                      className={cn(
                        "h-10 px-6 rounded-none text-xs uppercase tracking-widest font-sans font-semibold whitespace-nowrap shrink-0",
                        !canReturnToLibrary &&
                          !onOpenSessionLog &&
                          !canDelete &&
                          "w-full",
                        isDarkMode
                          ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]"
                          : "bg-[#1a140f] text-[#f5efe6] hover:bg-[#2a2119]",
                      )}
                    >
                      Done
                    </Button>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
