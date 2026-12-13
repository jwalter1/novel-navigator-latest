import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { Gauge, Minus, Plus, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";

export const MIN_READING_SPEED = 0.5;
export const MAX_READING_SPEED = 2.5;
export const READING_SPEED_STEP = 0.05;

const SPEED_PRESETS = [0.6, 0.75, 0.85, 1.0, 1.2, 1.4, 1.6, 2.0] as const;

export function clampReadingSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1.0;
  const clamped = Math.max(MIN_READING_SPEED, Math.min(MAX_READING_SPEED, speed));
  return Math.round(clamped * 100) / 100;
}

export function formatReadingSpeed(speed: number): string {
  const safe = clampReadingSpeed(speed);
  const twoDecimals = safe.toFixed(2);
  if (twoDecimals.endsWith("0")) {
    return `${safe.toFixed(1)}x`;
  }
  return `${twoDecimals}x`;
}

function getPaceLabel(speed: number): string {
  if (speed <= 0.65) return "Slow & Reflective";
  if (speed <= 0.88) return "Measured";
  if (speed <= 1.08) return "Natural";
  if (speed <= 1.35) return "Brisk";
  if (speed <= 1.75) return "Fast";
  return "Speed Read";
}

export interface ReadingSpeedControlProps {
  readingSpeed: number;
  onChangeSpeed: (speed: number) => void;
  isAudioEnabled?: boolean;
  isDarkMode?: boolean;
  variant?: "footer" | "stage" | "toolbar";
  className?: string;
}

export const ReadingSpeedControl: React.FC<ReadingSpeedControlProps> = ({
  readingSpeed,
  onChangeSpeed,
  isAudioEnabled = true,
  isDarkMode = true,
  variant = "footer",
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [popoverCoords, setPopoverCoords] = useState<{
    top: number;
    left: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const darkSurface = variant === "stage" || isDarkMode;
  const isCustomSpeed = Math.abs(readingSpeed - 1.0) >= 0.02;
  const formattedSpeed = formatReadingSpeed(readingSpeed);
  const estimatedWpm = Math.round(205 * clampReadingSpeed(readingSpeed));

  const updatePopoverPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const popoverWidth = 288;
    const popoverEstHeight = 258;
    const margin = 12;

    let left = rect.right - popoverWidth;
    if (left < margin) {
      left = Math.min(rect.left, window.innerWidth - popoverWidth - margin);
    }
    if (left < margin) left = margin;

    // Prefer opening above when sitting in bottom footer, below when sitting in top header
    let top: number;
    if (variant === "footer") {
      const aboveTop = rect.top - popoverEstHeight - 8;
      top =
        aboveTop >= margin
          ? aboveTop
          : Math.min(
              rect.bottom + 8,
              window.innerHeight - popoverEstHeight - margin,
            );
    } else {
      const belowTop = rect.bottom + 8;
      top =
        belowTop + popoverEstHeight <= window.innerHeight - margin
          ? belowTop
          : Math.max(margin, rect.top - popoverEstHeight - 8);
    }

    setPopoverCoords({ top, left });
  }, [variant]);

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
    const handlePointerDown = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target instanceof Element &&
        target.closest("[data-speed-backdrop='true']")
      ) {
        return;
      }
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
    document.addEventListener("pointerdown", handlePointerDown);

    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isOpen, updatePopoverPosition]);

  const nudgeSpeed = (delta: number) => {
    onChangeSpeed(clampReadingSpeed(readingSpeed + delta));
  };

  const triggerClasses =
    variant === "stage"
      ? cn(
          "bg-[#16120e]/70 border backdrop-blur-md px-3 py-1 tracking-wider text-[10px] h-auto rounded-none flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors font-mono tabular-nums cursor-pointer",
          isCustomSpeed
            ? "border-amber-400/50 text-amber-200 hover:bg-[#241e18]/90"
            : "border-[#96784e]/25 text-[#ece6dd]/90 hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45",
        )
      : variant === "toolbar"
        ? cn(
            "h-7 px-2 rounded-none border text-[11px] font-mono font-semibold tabular-nums inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors",
            isCustomSpeed
              ? isDarkMode
                ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                : "border-[#9c7840] bg-[#cfb282] text-[#5c3d14]"
              : isDarkMode
                ? "border-[#332b23] bg-[#1b1714] text-[#d6cdc0] hover:bg-[#28221c] hover:text-white"
                : "light-vellum-btn",
          )
        : cn(
            "h-8 px-2.5 border text-xs font-mono font-semibold tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors",
            isCustomSpeed
              ? darkSurface
                ? "border-amber-500/45 bg-amber-500/12 text-amber-200 hover:bg-amber-500/20"
                : "border-[#b88946] bg-[#d2b688] text-[#5c3d14] hover:bg-[#eddcc0]"
              : darkSurface
                ? "border-[#332b23] bg-[#1b1714] text-[#ece6dd] hover:bg-[#28221c]"
                : "border-[#a4875e] bg-[#decaa9] text-[#21150c] hover:bg-[#bca076]",
          );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={`Adjust Read One-by-One speed (${formattedSpeed})`}
        title={`Read One-by-One Speed: ${formattedSpeed} (Click to adjust, or press [ / ])`}
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        className={cn(triggerClasses, className)}
      >
        <Gauge
          className={cn(
            "shrink-0",
            variant === "stage"
              ? "w-3 h-3 text-[#d4c5b0]"
              : variant === "toolbar"
                ? "w-3 h-3 opacity-80"
                : "w-3.5 h-3.5 opacity-80",
          )}
          aria-hidden="true"
        />
        <span>{formattedSpeed}</span>
      </button>

      {isOpen &&
        popoverCoords &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              data-speed-backdrop="true"
              aria-hidden="true"
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(false);
              }}
              className="sm:hidden fixed inset-0 z-[125] bg-black/30 backdrop-blur-[1px]"
            />
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Adjust Read One-by-One speed"
              onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: `max(var(--modal-safe-pad-t), ${popoverCoords.top}px)`,
              left: popoverCoords.left,
              width: 288,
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
                "flex items-center justify-between px-3.5 py-2.5 border-b",
                darkSurface ? "border-[#2c251e]" : "border-[#ae926a]",
              )}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Gauge
                  className={cn(
                    "w-3.5 h-3.5 shrink-0",
                    darkSurface ? "text-[#d4a052]" : "text-[#9c6b27]",
                  )}
                  aria-hidden="true"
                />
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] truncate">
                  Reading Speed
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isCustomSpeed && (
                  <button
                    type="button"
                    onClick={() => onChangeSpeed(1.0)}
                    className={cn(
                      "text-[10px] uppercase tracking-wider font-semibold inline-flex items-center gap-1 px-1.5 py-0.5 cursor-pointer transition-colors",
                      darkSurface
                        ? "text-[#e3b567] hover:text-white"
                        : "text-[#9c6b27] hover:text-black",
                    )}
                    title="Reset to 1.0x"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>1.0x</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close reading speed control"
                  onClick={() => setIsOpen(false)}
                  className={cn(
                    "h-8 w-8 sm:h-6 sm:w-6 inline-flex items-center justify-center rounded-md border sm:border-0 touch-manipulation cursor-pointer transition-colors",
                    darkSurface
                      ? "border-[#383027] bg-[#241e18] sm:bg-transparent text-[#ece6dd] sm:text-[#9c9080] hover:text-white"
                      : "border-[#9b7d53] bg-[#e6d5b9] sm:bg-transparent text-[#21150c] sm:text-[#786b5c] hover:text-black",
                  )}
                >
                  <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-3.5 space-y-3.5">
              {/* Live Speed Readout */}
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xl font-semibold tracking-tight tabular-nums">
                    {formattedSpeed}
                  </span>
                  <span
                    className={cn(
                      "text-xs font-medium",
                      darkSurface ? "text-[#b8afa2]" : "text-[#6e6050]",
                    )}
                  >
                    {getPaceLabel(readingSpeed)}
                  </span>
                </div>
                <span
                  className={cn(
                    "text-[10px] font-mono tabular-nums",
                    darkSurface ? "text-[#8e8273]" : "text-[#857766]",
                  )}
                >
                  {isAudioEnabled ? "Live audio" : `~${estimatedWpm} wpm`}
                </span>
              </div>

              {/* Fine Slider with - / + Stepper */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Decrease reading speed by 0.1x"
                  disabled={readingSpeed <= MIN_READING_SPEED}
                  onClick={() => nudgeSpeed(-0.1)}
                  className={cn(
                    "h-7 w-7 border flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors",
                    darkSurface
                      ? "border-[#332b23] bg-[#1e1a15] text-[#dfd5c7] hover:text-white hover:border-[#4f4235]"
                      : "border-[#a4875e] bg-[#decaa9] text-[#3d3328] hover:text-black hover:border-[#bba992]",
                  )}
                >
                  <Minus className="w-3 h-3" />
                </button>

                <input
                  type="range"
                  aria-label="Read One-by-One speed slider"
                  min={MIN_READING_SPEED}
                  max={MAX_READING_SPEED}
                  step={READING_SPEED_STEP}
                  value={clampReadingSpeed(readingSpeed)}
                  onChange={(e) =>
                    onChangeSpeed(clampReadingSpeed(parseFloat(e.target.value)))
                  }
                  className={cn(
                    "w-full h-1.5 appearance-none cursor-pointer",
                    darkSurface
                      ? "bg-[#2e2720] accent-[#d4a052]"
                      : "bg-[#e2d8c8] accent-[#9c6b27]",
                  )}
                />

                <button
                  type="button"
                  aria-label="Increase reading speed by 0.1x"
                  disabled={readingSpeed >= MAX_READING_SPEED}
                  onClick={() => nudgeSpeed(0.1)}
                  className={cn(
                    "h-7 w-7 border flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors",
                    darkSurface
                      ? "border-[#332b23] bg-[#1e1a15] text-[#dfd5c7] hover:text-white hover:border-[#4f4235]"
                      : "border-[#a4875e] bg-[#decaa9] text-[#3d3328] hover:text-black hover:border-[#bba992]",
                  )}
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              {/* Direct Presets Grid */}
              <div className="grid grid-cols-4 gap-1.5">
                {SPEED_PRESETS.map((preset) => {
                  const isActive = Math.abs(readingSpeed - preset) < 0.025;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onChangeSpeed(preset)}
                      className={cn(
                        "h-7 border text-[11px] font-mono tabular-nums cursor-pointer transition-colors",
                        isActive
                          ? darkSurface
                            ? "border-[#d4a052] bg-[#d4a052]/18 text-[#f5d599] font-semibold"
                            : "border-[#9c6b27] bg-[#f4e8d2] text-[#5c3d14] font-semibold"
                          : darkSurface
                            ? "border-[#302820] bg-[#1e1a15] text-[#cfc5b7] hover:border-[#4d4134] hover:text-white"
                            : "border-[#a4875e] bg-[#decaa9] text-[#3d3328] hover:border-[#b8a993] hover:text-black",
                      )}
                    >
                      {formatReadingSpeed(preset)}
                    </button>
                  );
                })}
              </div>

              {/* Footer hint */}
              <div
                className={cn(
                  "pt-2 border-t flex items-center justify-between text-[10px]",
                  darkSurface
                    ? "border-[#2a231c] text-[#8a7f71]"
                    : "border-[#ebe3d5] text-[#857766]",
                )}
              >
                <span>0.5x – 2.5x · adjusts live</span>
                <span className="font-mono">[ slower · ] faster</span>
              </div>
            </div>
          </div>
          </>,
          document.body,
        )}
    </>
  );
};
