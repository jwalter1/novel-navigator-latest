import React, {
  useState,
  useEffect,
  useRef,
  useSyncExternalStore,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  X,
  Check,
  Plus,
  Minus,
  Bell,
  BellOff,
  VolumeX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getSessionGoalTimerSnapshot,
  subscribeSessionGoalTimer,
  startSessionGoal,
  pauseSessionGoal,
  resumeSessionGoal,
  addSessionGoalMinutes,
  resetSessionGoal,
  clearSessionGoal,
  dismissSessionGoalBanner,
  setSessionGoalPreferences,
  formatCountdownClock,
  formatGoalDurationLabel,
} from "../services/sessionGoalTimerService";
import { useLanguage } from "../contexts/LanguageContext";

const DURATION_PRESETS = [5, 10, 15, 20, 30, 45, 60] as const;

export function useSessionGoalTimer() {
  return useSyncExternalStore(
    subscribeSessionGoalTimer,
    getSessionGoalTimerSnapshot,
    getSessionGoalTimerSnapshot,
  );
}

export interface SessionGoalTimerButtonProps {
  isDarkMode?: boolean;
  /** Visual style context: reader toolbar, visual stage header, or book start menu. */
  variant?: "toolbar" | "stage" | "menu";
  className?: string;
}

export const SessionGoalTimerButton: React.FC<SessionGoalTimerButtonProps> = ({
  isDarkMode = true,
  variant = "toolbar",
  className,
}) => {
  const { t } = useLanguage();
  const timer = useSessionGoalTimer();
  const [isOpen, setIsOpen] = useState(false);
  const [draftMinutes, setDraftMinutes] = useState<number>(() =>
    Math.max(1, Math.round((timer.targetSeconds || 15 * 60) / 60)),
  );
  const [draftLabel, setDraftLabel] = useState<string>(timer.label);
  const [popoverCoords, setPopoverCoords] = useState<{
    top: number;
    left: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const darkSurface = variant === "stage" || isDarkMode;

  const updatePopoverPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const popoverWidth = 312;
    const popoverEstHeight = 360;
    const margin = 12;

    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - margin) {
      left = Math.max(margin, rect.right - popoverWidth);
    }
    if (left < margin) {
      left = margin;
    }

    let top = rect.bottom + 8;
    if (top + popoverEstHeight > window.innerHeight - margin) {
      const aboveTop = rect.top - popoverEstHeight - 8;
      if (aboveTop >= margin) {
        top = aboveTop;
      } else {
        top = Math.max(margin, window.innerHeight - popoverEstHeight - margin);
      }
    }

    setPopoverCoords({ top, left });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePopoverPosition();

    const handleReposition = () => updatePopoverPosition();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);

    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isOpen, updatePopoverPosition]);

  const handleToggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOpen && timer.status === "idle") {
      setDraftMinutes(
        Math.max(1, Math.round((timer.targetSeconds || 15 * 60) / 60)),
      );
      setDraftLabel(timer.label);
    }
    setIsOpen((prev) => !prev);
  };

  const handleStartDraft = (e?: React.FormEvent) => {
    e?.preventDefault();
    const mins = Math.max(1, Math.min(240, Number(draftMinutes) || 15));
    startSessionGoal(mins, {
      label: draftLabel,
      chimeEnabled: timer.chimeEnabled,
      pauseAudioOnFinish: timer.pauseAudioOnFinish,
    });
    setIsOpen(false);
  };

  const progressRatio =
    timer.targetSeconds > 0
      ? Math.max(
          0,
          Math.min(
            1,
            (timer.targetSeconds - timer.remainingSeconds) /
              timer.targetSeconds,
          ),
        )
      : 0;

  const isRunning = timer.status === "running";
  const isPaused = timer.status === "paused";
  const isCompleted = timer.status === "completed";
  const isActive = isRunning || isPaused;
  const isFinalMinute = isRunning && timer.remainingSeconds <= 60;

  const triggerTitle = isRunning
    ? `Session goal countdown: ${formatCountdownClock(timer.remainingSeconds)} remaining`
    : isPaused
      ? timer.pausedByReading
        ? `Session goal paused (reading paused) at ${formatCountdownClock(timer.remainingSeconds)}`
        : `Session goal paused at ${formatCountdownClock(timer.remainingSeconds)}`
      : isCompleted
        ? `Session goal complete (${formatGoalDurationLabel(timer.targetSeconds)})`
        : "Set a one-time reading session countdown goal";

  // Ring geometry for active countdown popover
  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progressRatio);

  const buttonClasses =
    variant === "stage"
      ? cn(
          "relative overflow-hidden bg-[#16120e]/70 border backdrop-blur-md px-3 py-1 tracking-wider text-[10px] h-auto rounded-none flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors font-mono tabular-nums cursor-pointer",
          isCompleted
            ? "border-emerald-400/50 text-emerald-200 hover:bg-emerald-950/60"
            : isFinalMinute
              ? "border-amber-400/65 text-amber-200 hover:bg-[#241e18]/90"
              : isActive
                ? "border-amber-400/45 text-[#f5efe6] hover:bg-[#241e18]/90"
                : "border-[#96784e]/25 text-[#ece6dd]/85 hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45",
        )
      : variant === "menu"
        ? cn(
            "relative overflow-hidden h-8 px-3 rounded-none border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums",
            isCompleted
              ? darkSurface
                ? "border-emerald-500/50 bg-emerald-950/40 text-emerald-200"
                : "border-emerald-600/50 bg-emerald-50 text-emerald-800"
              : isActive
                ? darkSurface
                  ? "border-amber-500/50 bg-amber-500/10 text-amber-200"
                  : "border-[#b88946] bg-[#d2b688] text-[#5c3d14]"
                : darkSurface
                  ? "border-[#3a3128] bg-[#191511] text-[#d6cdc0] hover:bg-[#241e18] hover:text-white"
                  : "border-[#9b7d53] bg-[#decaa9] text-[#3d3328] hover:bg-[#bca076] hover:text-black",
          )
        : cn(
            "relative overflow-hidden h-7 px-2.5 rounded-none border text-[11px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors tabular-nums",
            isCompleted
              ? darkSurface
                ? "border-emerald-500/50 bg-emerald-950/45 text-emerald-200"
                : "border-emerald-600/50 bg-emerald-50 text-emerald-800"
              : isFinalMinute
                ? darkSurface
                  ? "border-amber-400/60 bg-amber-500/15 text-amber-200"
                  : "border-amber-600 bg-[#d5bb90] text-amber-900"
                : isActive
                  ? darkSurface
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/15"
                    : "border-[#b88946] bg-[#d2b688] text-[#5c3d14] hover:bg-[#efe0c4]"
                  : darkSurface
                    ? "border-[#332b23] bg-[#1b1714] text-[#d6cdc0] hover:bg-[#28221c] hover:text-white"
                    : "border-[#a4875e] bg-[#decaa9] text-[#3d3328] hover:bg-[#bca076] hover:text-black",
          );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={triggerTitle}
        title={triggerTitle}
        onClick={handleToggleOpen}
        className={cn(buttonClasses, className)}
      >
        {isCompleted ? (
          <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
        ) : isPaused ? (
          <Pause className="w-3 h-3 shrink-0" aria-hidden="true" />
        ) : (
          <Timer
            className={cn(
              "w-3 h-3 shrink-0",
              variant === "stage"
                ? isActive
                  ? "text-amber-300"
                  : "text-[#d4c5b0]/80"
                : isActive
                  ? darkSurface
                    ? "text-amber-300"
                    : "text-[#9c6b27]"
                  : "opacity-75",
            )}
            aria-hidden="true"
          />
        )}

        {isActive ? (
          <span className="font-mono font-semibold tracking-tight">
            {formatCountdownClock(timer.remainingSeconds)}
          </span>
        ) : isCompleted ? (
          <span className="font-sans font-semibold tracking-tight">
            {t("goalDone")}
          </span>
        ) : (
          <span
            className={cn(
              variant === "stage" ? "uppercase tracking-widest" : "font-sans",
            )}
          >
            {variant === "menu" ? t("setSessionGoal") : t("goal")}
          </span>
        )}

        {/* Delicate hairline remaining-progress indicator along bottom edge when active */}
        {isActive && (
          <span
            aria-hidden="true"
            className={cn(
              "absolute bottom-0 left-0 h-[2px] transition-all duration-300",
              isFinalMinute
                ? "bg-amber-400"
                : darkSurface
                  ? "bg-[#d4a052]"
                  : "bg-[#9c6b27]",
            )}
            style={{ width: `${Math.max(2, Math.round((1 - progressRatio) * 100))}%` }}
          />
        )}
      </button>

      {isOpen &&
        popoverCoords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Reading session countdown goal"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: `max(var(--modal-safe-pad-t), ${popoverCoords.top}px)`,
              left: popoverCoords.left,
              width: 312,
            }}
            className={cn(
              "z-[130] border shadow-xl font-sans transition-colors",
              darkSurface
                ? "bg-[#181410] border-[#383027] text-[#f3ede3]"
                : "bg-[#dcc7a5] border-[#9b7d53] text-[#1b1109]",
            )}
          >
            {/* Header */}
            <div
              className={cn(
                "flex items-center justify-between px-4 py-3 border-b",
                darkSurface ? "border-[#2c251e]" : "border-[#ae926a]",
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Timer
                  className={cn(
                    "w-3.5 h-3.5 shrink-0",
                    darkSurface ? "text-[#d4a052]" : "text-[#9c6b27]",
                  )}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold uppercase tracking-[0.14em] truncate">
                  {t("sessionGoal")}
                </span>
              </div>
              <button
                type="button"
                aria-label={t("close")}
                onClick={() => setIsOpen(false)}
                className={cn(
                  "p-1 cursor-pointer transition-colors",
                  darkSurface
                    ? "text-[#9c9080] hover:text-white"
                    : "text-[#786b5c] hover:text-black",
                )}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Body */}
            {timer.status === "idle" ? (
              <form onSubmit={handleStartDraft} className="p-4 space-y-3.5">
                <p
                  className={cn(
                    "text-[11px] leading-relaxed",
                    darkSurface ? "text-[#a89b8b]" : "text-[#6e6050]",
                  )}
                >
                  {t("sessionGoalDesc")}
                </p>

                {/* Quick Presets */}
                <div>
                  <div
                    className={cn(
                      "text-[10px] uppercase tracking-[0.16em] font-semibold mb-1.5",
                      darkSurface ? "text-[#9c9080]" : "text-[#786b5c]",
                    )}
                  >
                    {t("quickPresets")}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {DURATION_PRESETS.map((mins) => {
                      const selected = draftMinutes === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setDraftMinutes(mins)}
                          className={cn(
                            "h-8 border text-xs font-mono tabular-nums cursor-pointer transition-colors",
                            selected
                              ? darkSurface
                                ? "border-[#d4a052] bg-[#d4a052]/18 text-[#f5d599] font-semibold"
                                : "border-[#9c6b27] bg-[#f4e8d2] text-[#5c3d14] font-semibold"
                              : darkSurface
                                ? "border-[#302820] bg-[#1e1a15] text-[#cfc5b7] hover:border-[#4d4134] hover:text-white"
                                : "border-[#a4875e] bg-[#decaa9] text-[#3d3328] hover:border-[#b8a993] hover:text-black",
                          )}
                        >
                          {mins}m
                        </button>
                      );
                    })}
                    {/* Custom Stepper Indicator */}
                    <div
                      className={cn(
                        "h-8 border flex items-center justify-center text-[10px] font-mono tabular-nums",
                        !DURATION_PRESETS.includes(
                          draftMinutes as (typeof DURATION_PRESETS)[number],
                        )
                          ? darkSurface
                            ? "border-[#d4a052] bg-[#d4a052]/15 text-[#f5d599]"
                            : "border-[#9c6b27] bg-[#f4e8d2] text-[#5c3d14]"
                          : darkSurface
                            ? "border-[#2a231c] bg-[#14110e] text-[#7a6f62]"
                            : "border-[#ebe3d5] bg-[#f5f1e9] text-[#8c7e6e]",
                      )}
                    >
                      {!DURATION_PRESETS.includes(
                        draftMinutes as (typeof DURATION_PRESETS)[number],
                      )
                        ? `${draftMinutes}m`
                        : t("custom")}
                    </div>
                  </div>
                </div>

                {/* Custom Minutes Stepper */}
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="session-goal-custom-minutes"
                    className={cn(
                      "text-[11px] font-medium",
                      darkSurface ? "text-[#cfc5b7]" : "text-[#3d3328]",
                    )}
                  >
                    {t("customMinutes")}
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Decrease by 5 minutes"
                      onClick={() =>
                        setDraftMinutes((m) => Math.max(1, m - 5))
                      }
                      className={cn(
                        "h-8 w-8 border flex items-center justify-center cursor-pointer transition-colors",
                        darkSurface
                          ? "border-[#302820] bg-[#1e1a15] text-[#cfc5b7] hover:text-white"
                          : "border-[#a4875e] bg-[#decaa9] text-[#3d3328] hover:text-black",
                      )}
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      id="session-goal-custom-minutes"
                      type="number"
                      min={1}
                      max={240}
                      value={draftMinutes}
                      onChange={(e) => {
                        const parsed = parseInt(e.target.value, 10);
                        if (Number.isNaN(parsed)) {
                          setDraftMinutes(1);
                        } else {
                          setDraftMinutes(Math.max(1, Math.min(240, parsed)));
                        }
                      }}
                      className={cn(
                        "h-8 w-16 border text-center text-xs font-mono font-semibold tabular-nums focus:outline-none",
                        darkSurface
                          ? "border-[#383027] bg-[#14110e] text-[#f3ede3] focus:border-[#d4a052]"
                          : "border-[#9b7d53] bg-[#decaa9] text-[#1b1109] focus:border-[#9c6b27]",
                      )}
                    />
                    <button
                      type="button"
                      aria-label="Increase by 5 minutes"
                      onClick={() =>
                        setDraftMinutes((m) => Math.min(240, m + 5))
                      }
                      className={cn(
                        "h-8 w-8 border flex items-center justify-center cursor-pointer transition-colors",
                        darkSurface
                          ? "border-[#302820] bg-[#1e1a15] text-[#cfc5b7] hover:text-white"
                          : "border-[#a4875e] bg-[#decaa9] text-[#3d3328] hover:text-black",
                      )}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Optional Session Note */}
                <div>
                  <label
                    htmlFor="session-goal-note"
                    className={cn(
                      "block text-[10px] uppercase tracking-[0.16em] font-semibold mb-1",
                      darkSurface ? "text-[#9c9080]" : "text-[#786b5c]",
                    )}
                  >
                    {t("goalNoteOptional")}
                  </label>
                  <input
                    id="session-goal-note"
                    type="text"
                    maxLength={48}
                    placeholder="e.g. Evening reading, Finish Chapter 5"
                    value={draftLabel}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    className={cn(
                      "w-full h-8 px-2.5 border text-xs focus:outline-none",
                      darkSurface
                        ? "border-[#302820] bg-[#14110e] text-[#f3ede3] placeholder:text-[#6e6458] focus:border-[#d4a052]"
                        : "border-[#a4875e] bg-[#decaa9] text-[#1b1109] placeholder:text-[#a29584] focus:border-[#9c6b27]",
                    )}
                  />
                </div>

                {/* Completion Preferences */}
                <div
                  className={cn(
                    "pt-2 border-t space-y-2",
                    darkSurface ? "border-[#2a231c]" : "border-[#ebe3d5]",
                  )}
                >
                  <label className="flex items-center justify-between gap-2 text-[11px] cursor-pointer">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5",
                        darkSurface ? "text-[#cfc5b7]" : "text-[#3d3328]",
                      )}
                    >
                      {timer.chimeEnabled ? (
                        <Bell className="w-3 h-3 text-[#d4a052]" />
                      ) : (
                        <BellOff className="w-3 h-3 opacity-60" />
                      )}
                      {t("gentleChime")}
                    </span>
                    <input
                      type="checkbox"
                      checked={timer.chimeEnabled}
                      onChange={(e) =>
                        setSessionGoalPreferences({
                          chimeEnabled: e.target.checked,
                        })
                      }
                      className="accent-[#b07a30] cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between gap-2 text-[11px] cursor-pointer">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5",
                        darkSurface ? "text-[#cfc5b7]" : "text-[#3d3328]",
                      )}
                    >
                      <VolumeX className="w-3 h-3 opacity-75" />
                      {t("pauseNarrationAtZero")}
                    </span>
                    <input
                      type="checkbox"
                      checked={timer.pauseAudioOnFinish}
                      onChange={(e) =>
                        setSessionGoalPreferences({
                          pauseAudioOnFinish: e.target.checked,
                        })
                      }
                      className="accent-[#b07a30] cursor-pointer"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  className={cn(
                    "w-full h-9 text-xs font-semibold uppercase tracking-[0.14em] flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
                    darkSurface
                      ? "bg-[#d4a052] text-[#14110e] hover:bg-[#e3b567]"
                      : "bg-[#1c1917] text-[#fbf9f5] hover:bg-[#332c25]",
                  )}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{t("startMinGoal", { minutes: draftMinutes })}</span>
                </button>
              </form>
            ) : (
              /* Active / Paused / Completed View */
              <div className="p-4 space-y-4">
                {/* Circular Countdown Dial */}
                <div className="flex flex-col items-center">
                  <div className="relative w-28 h-28 flex items-center justify-center">
                    <svg
                      viewBox="0 0 108 108"
                      className="w-full h-full -rotate-90"
                      aria-hidden="true"
                    >
                      <circle
                        cx="54"
                        cy="54"
                        r={ringRadius}
                        fill="none"
                        stroke={darkSurface ? "#2c251e" : "#e6ddd0"}
                        strokeWidth="3"
                      />
                      <circle
                        cx="54"
                        cy="54"
                        r={ringRadius}
                        fill="none"
                        stroke={
                          isCompleted
                            ? darkSurface
                              ? "#34d399"
                              : "#059669"
                            : isFinalMinute
                              ? "#f59e0b"
                              : darkSurface
                                ? "#d4a052"
                                : "#9c6b27"
                        }
                        strokeWidth="3"
                        strokeLinecap="butt"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={isCompleted ? 0 : ringOffset}
                        className="transition-[stroke-dashoffset] duration-300"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span
                        className={cn(
                          "font-mono text-2xl font-semibold tracking-tight tabular-nums",
                          isCompleted
                            ? darkSurface
                              ? "text-emerald-300"
                              : "text-emerald-700"
                            : darkSurface
                              ? "text-[#f5efe6]"
                              : "text-[#1b1109]",
                        )}
                      >
                        {formatCountdownClock(timer.remainingSeconds)}
                      </span>
                      <span
                        className={cn(
                          "text-[10px] uppercase tracking-[0.14em] mt-0.5",
                          darkSurface ? "text-[#9c9080]" : "text-[#786b5c]",
                        )}
                      >
                        {isCompleted
                          ? t("complete")
                          : isPaused
                            ? timer.pausedByReading
                              ? t("readingPaused")
                              : t("paused")
                            : `${t("of")} ${formatGoalDurationLabel(timer.targetSeconds)}`}
                      </span>
                    </div>
                  </div>

                  {timer.label && (
                    <p
                      className={cn(
                        "mt-2 text-xs font-serif italic text-center truncate max-w-full",
                        darkSurface ? "text-[#cfc5b7]" : "text-[#4c4033]",
                      )}
                    >
                      “{timer.label}”
                    </p>
                  )}
                </div>

                {/* Controls */}
                {isCompleted ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        addSessionGoalMinutes(5);
                        setIsOpen(false);
                      }}
                      className={cn(
                        "h-8 border text-xs font-semibold cursor-pointer transition-colors",
                        darkSurface
                          ? "border-[#d4a052]/50 bg-[#d4a052]/15 text-[#f5d599] hover:bg-[#d4a052]/25"
                          : "border-[#9c6b27] bg-[#f4e8d2] text-[#5c3d14] hover:bg-[#ebdab8]",
                      )}
                    >
                      +5 Min
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearSessionGoal();
                      }}
                      className={cn(
                        "h-8 text-xs font-semibold cursor-pointer transition-colors",
                        darkSurface
                          ? "bg-[#2c251e] text-[#f3ede3] hover:bg-[#3a3128]"
                          : "bg-[#1c1917] text-[#fbf9f5] hover:bg-[#332c25]",
                      )}
                    >
                      {t("newGoal")}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          isRunning ? pauseSessionGoal() : resumeSessionGoal()
                        }
                        className={cn(
                          "h-8 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors",
                          darkSurface
                            ? "bg-[#d4a052] text-[#14110e] hover:bg-[#e3b567]"
                            : "bg-[#1c1917] text-[#fbf9f5] hover:bg-[#332c25]",
                        )}
                      >
                        {isRunning ? (
                          <>
                            <Pause className="w-3.5 h-3.5" />
                            <span>{t("pause")}</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3.5 h-3.5" />
                            <span>{t("resume")}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => addSessionGoalMinutes(5)}
                        className={cn(
                          "h-8 border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors",
                          darkSurface
                            ? "border-[#383027] bg-[#1e1a15] text-[#e0d7ca] hover:bg-[#2a241e] hover:text-white"
                            : "border-[#a4875e] bg-[#decaa9] text-[#21150c] hover:bg-[#bca076]",
                        )}
                      >
                        <Plus className="w-3 h-3" />
                        <span>5 Min</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={resetSessionGoal}
                        className={cn(
                          "text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors",
                          darkSurface
                            ? "text-[#9c9080] hover:text-white"
                            : "text-[#786b5c] hover:text-black",
                        )}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{t("restart")}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          clearSessionGoal();
                          setIsOpen(false);
                        }}
                        className={cn(
                          "text-[11px] cursor-pointer transition-colors",
                          darkSurface
                            ? "text-red-300/80 hover:text-red-200"
                            : "text-red-700/80 hover:text-red-800",
                        )}
                      >
                        {t("cancelGoal")}
                      </button>
                    </div>
                  </div>
                )}

                {/* Live Completion Preferences */}
                <div
                  className={cn(
                    "pt-2.5 border-t flex items-center justify-between gap-2 text-[11px]",
                    darkSurface ? "border-[#2a231c]" : "border-[#ebe3d5]",
                  )}
                >
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={timer.chimeEnabled}
                      onChange={(e) =>
                        setSessionGoalPreferences({
                          chimeEnabled: e.target.checked,
                        })
                      }
                      className="accent-[#b07a30] cursor-pointer"
                    />
                    <span className={darkSurface ? "text-[#b8afa2]" : "text-[#3d2817]"}>
                      {t("chime")}
                    </span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={timer.pauseAudioOnFinish}
                      onChange={(e) =>
                        setSessionGoalPreferences({
                          pauseAudioOnFinish: e.target.checked,
                        })
                      }
                      className="accent-[#b07a30] cursor-pointer"
                    />
                    <span className={darkSurface ? "text-[#b8afa2]" : "text-[#3d2817]"}>
                      {t("pauseAudioAtZero")}
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};

export interface SessionGoalCompletionBannerProps {
  isDarkMode?: boolean;
}

export const SessionGoalCompletionBanner: React.FC<
  SessionGoalCompletionBannerProps
> = ({ isDarkMode = true }) => {
  const { t } = useLanguage();
  const timer = useSessionGoalTimer();
  const prefersReducedMotion = useReducedMotion();

  const shouldShow =
    timer.status === "completed" && !timer.bannerDismissed;

  return (
    <AnimatePresence>
      {shouldShow && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className={cn(
            "fixed top-[max(1rem,calc(env(safe-area-inset-top)+0.5rem))] left-1/2 -translate-x-1/2 z-[150] w-[calc(100vw-2rem)] max-w-md border shadow-2xl px-4 py-3.5 font-sans",
            isDarkMode
              ? "bg-[#1a1612]/96 border-[#d4a052]/55 text-[#f5efe6] backdrop-blur-md"
              : "bg-[#dcc7a5]/96 border-[#b88946] text-[#1b1109] backdrop-blur-md",
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={cn(
                  "mt-0.5 w-6 h-6 border flex items-center justify-center shrink-0",
                  isDarkMode
                    ? "border-emerald-500/45 bg-emerald-950/50 text-emerald-300"
                    : "border-emerald-600/40 bg-emerald-50 text-emerald-700",
                )}
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-serif font-semibold tracking-tight">
                  {t("sessionGoalComplete")}
                </p>
                <p
                  className={cn(
                    "text-xs mt-0.5 leading-snug",
                    isDarkMode ? "text-[#b8afa2]" : "text-[#3d2817]",
                  )}
                >
                  You reached your{" "}
                  <span className="font-semibold tabular-nums">
                    {formatGoalDurationLabel(timer.targetSeconds)}
                  </span>{" "}
                  reading goal
                  {timer.label ? ` — “${timer.label}”` : ""}.
                  {timer.pauseAudioOnFinish ? " Narration paused." : ""}
                </p>

                <div className="flex items-center gap-2 mt-2.5">
                  <button
                    type="button"
                    onClick={() => dismissSessionGoalBanner(true)}
                    className={cn(
                      "h-7 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] cursor-pointer transition-colors",
                      isDarkMode
                        ? "bg-[#d4a052] text-[#14110e] hover:bg-[#e3b567]"
                        : "bg-[#1c1917] text-[#fbf9f5] hover:bg-[#332c25]",
                    )}
                  >
                    {t("keepReading")}
                  </button>
                  <button
                    type="button"
                    onClick={() => addSessionGoalMinutes(5)}
                    className={cn(
                      "h-7 px-2.5 border text-[11px] font-semibold cursor-pointer transition-colors",
                      isDarkMode
                        ? "border-[#3a3128] bg-[#221d18] text-[#e0d7ca] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#21150c] hover:bg-[#bca076]",
                    )}
                  >
                    +5 Min
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              aria-label="Dismiss session goal notification"
              onClick={() => dismissSessionGoalBanner(false)}
              className={cn(
                "p-1 shrink-0 cursor-pointer transition-colors",
                isDarkMode
                  ? "text-[#9c9080] hover:text-white"
                  : "text-[#786b5c] hover:text-black",
              )}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
