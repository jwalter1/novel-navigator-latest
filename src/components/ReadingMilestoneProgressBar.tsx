import React, { useMemo, useState, useRef, useCallback } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Compass, Flag, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { Chapter } from "../types";
import { countWords } from "../services/readingStatsService";

function countDialogueWords(dialogue?: Array<{ text?: string }>): number {
  if (!Array.isArray(dialogue) || dialogue.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < dialogue.length; i++) {
    total += countWords(dialogue[i]?.text || "");
  }
  return total;
}

export interface ChapterSpan {
  chapterIndex: number;
  chapterNumber: number;
  title: string;
  cleanTitle: string;
  weight: number;
  startPct: number;
  endPct: number;
  midPct: number;
}

export interface ReadingMilestoneNode {
  id: string;
  key: "start" | "quarter" | "halfway" | "three_quarters" | "final_stretch" | "complete";
  percent: number;
  chapterIndex: number;
  chapterNumber: number;
  chapterPrefix: string;
  chapterTitle: string;
  shortLabel: string;
  phrase: string;
  headline: string;
  reached: boolean;
  isCurrent: boolean;
}

export interface ComputedReadingMilestones {
  percent: number;
  roundedPercent: number;
  activeChapterIndex: number;
  activeChapterNumber: number;
  activeChapterPrefix: string;
  activeChapterTitle: string;
  activePhaseLabel: string;
  headline: string;
  isAtMajorMilestone: boolean;
  nextMilestone: {
    chapterIndex: number;
    chapterNumber: number;
    chapterPrefix: string;
    shortLabel: string;
    phrase: string;
    percent: number;
    remainingPercent: number;
  } | null;
  chapterSpans: ChapterSpan[];
  milestones: ReadingMilestoneNode[];
}

function stripLeadingChapterPrefix(rawTitle: string): string {
  if (!rawTitle) return "";
  const cleaned = rawTitle
    .replace(
      /^(?:chapter|ch\.?|part|book|act|section|letter)\s+(?:[ivxlcdm]+|\d+)\s*[:.\-—–]?\s*/i,
      "",
    )
    .trim();
  return cleaned || rawTitle.trim();
}

function formatChapterPrefix(
  chapterIndex: number,
  chapterTitle: string,
  hideChapterNumbering?: boolean,
): string {
  if (hideChapterNumbering && chapterTitle) {
    const trimmed = chapterTitle.trim();
    if (trimmed.length <= 24) return trimmed;
    return `${trimmed.slice(0, 22).trimEnd()}…`;
  }
  return `Chapter ${chapterIndex + 1}`;
}

function resolvePhaseLabel(
  percent: number,
  chapterIndex: number,
  totalChapters: number,
): { label: string; isMajor: boolean } {
  if (percent <= 0) {
    return { label: "Ready to begin", isMajor: false };
  }
  if (percent >= 100) {
    return { label: "Finished", isMajor: true };
  }
  if (percent < 8) {
    return { label: "Just getting started", isMajor: false };
  }
  if (percent < 21) {
    return { label: "Early chapters", isMajor: false };
  }
  if (percent < 30) {
    return { label: "Quarter of the way", isMajor: true };
  }
  if (percent < 45) {
    return { label: "Building momentum", isMajor: false };
  }
  if (percent <= 55) {
    return { label: "Halfway through", isMajor: true };
  }
  if (percent < 71) {
    return { label: "Past the midpoint", isMajor: false };
  }
  if (percent < 80) {
    return { label: "Three quarters through", isMajor: true };
  }
  if (percent < 93) {
    if (totalChapters > 1 && chapterIndex === totalChapters - 1) {
      return { label: "Final chapter", isMajor: true };
    }
    return { label: "Final stretch", isMajor: true };
  }
  return { label: "Nearly finished", isMajor: false };
}

export function computeReadingMilestones(
  chapters: Chapter[],
  currentChapterIndex: number,
  currentSceneIndex: number,
  currentDialogueIndex: number,
  options?: {
    overridePercent?: number;
    hideChapterNumbering?: boolean;
    preferPercentChapter?: boolean;
  },
): ComputedReadingMilestones {
  const safeChapters = chapters ?? [];
  const totalChapters = safeChapters.length;

  if (totalChapters === 0) {
    return {
      percent: 0,
      roundedPercent: 0,
      activeChapterIndex: 0,
      activeChapterNumber: 1,
      activeChapterPrefix: "Chapter 1",
      activeChapterTitle: "",
      activePhaseLabel: "Ready to begin",
      headline: "Chapter 1: Ready to begin",
      isAtMajorMilestone: false,
      nextMilestone: null,
      chapterSpans: [],
      milestones: [],
    };
  }

  // Compute word/page-weighted span for every chapter
  const chapterWeights = safeChapters.map((ch) => {
    const words = (ch.scenes ?? []).reduce(
      (sum, scene) => sum + countDialogueWords(scene.dialogue),
      0,
    );
    if (words > 0) return words;
    const count = (ch.scenes ?? []).reduce(
      (sum, scene) => sum + Math.max(0, scene.dialogue?.length ?? 0),
      0,
    );
    return Math.max(1, count);
  });
  const totalWeight = chapterWeights.reduce((sum, w) => sum + w, 0) || 1;

  let cursor = 0;
  const chapterSpans: ChapterSpan[] = safeChapters.map((ch, idx) => {
    const weight = chapterWeights[idx];
    const startPct = (cursor / totalWeight) * 100;
    cursor += weight;
    const endPct = (cursor / totalWeight) * 100;
    return {
      chapterIndex: idx,
      chapterNumber: idx + 1,
      title: ch.title || `Chapter ${idx + 1}`,
      cleanTitle: stripLeadingChapterPrefix(ch.title || ""),
      weight,
      startPct,
      endPct,
      midPct: (startPct + endPct) / 2,
    };
  });

  const findChapterAtPercent = (targetPct: number): ChapterSpan => {
    const clamped = Math.max(0, Math.min(100, targetPct));
    if (clamped >= 100) return chapterSpans[chapterSpans.length - 1];
    if (clamped <= 0) return chapterSpans[0];
    const found = chapterSpans.find(
      (span) => clamped >= span.startPct && clamped < span.endPct,
    );
    return found ?? chapterSpans[chapterSpans.length - 1];
  };

  // Compute exact percentage
  let exactPercent: number;
  if (
    typeof options?.overridePercent === "number" &&
    Number.isFinite(options.overridePercent)
  ) {
    exactPercent = Math.max(0, Math.min(100, options.overridePercent));
  } else {
    const safeChIdx = Math.max(0, Math.min(totalChapters - 1, currentChapterIndex));
    let elapsed = 0;
    for (let c = 0; c < safeChIdx; c++) {
      elapsed += chapterWeights[c];
    }
    const chScenes = safeChapters[safeChIdx]?.scenes ?? [];
    const safeScIdx = Math.max(0, Math.min(Math.max(0, chScenes.length - 1), currentSceneIndex));
    for (let s = 0; s < safeScIdx; s++) {
      const scWords = countDialogueWords(chScenes[s]?.dialogue);
      elapsed += scWords > 0 ? scWords : chScenes[s]?.dialogue?.length ?? 0;
    }
    const activeSceneDialogue = chScenes[safeScIdx]?.dialogue ?? [];
    const activeSceneLen = activeSceneDialogue.length;
    const clampedDial =
      activeSceneLen > 0
        ? Math.max(0, Math.min(activeSceneLen - 1, currentDialogueIndex))
        : 0;
    if (activeSceneLen > 0) {
      let activeElapsedWords = 0;
      for (let d = 0; d <= clampedDial; d++) {
        activeElapsedWords += countWords(activeSceneDialogue[d]?.text || "");
      }
      elapsed += activeElapsedWords > 0 ? activeElapsedWords : clampedDial + 1;
    }
    exactPercent = Math.max(0, Math.min(100, (elapsed / totalWeight) * 100));
  }

  const roundedPercent =
    exactPercent > 0 && exactPercent < 1
      ? 1
      : Math.max(0, Math.min(100, Math.round(exactPercent)));

  // Active chapter resolution
  const activeSpan = options?.preferPercentChapter
    ? findChapterAtPercent(exactPercent)
    : chapterSpans[
        Math.max(0, Math.min(totalChapters - 1, currentChapterIndex))
      ] ?? chapterSpans[0];

  const activeChapterPrefix = formatChapterPrefix(
    activeSpan.chapterIndex,
    activeSpan.title,
    options?.hideChapterNumbering,
  );
  const { label: activePhaseLabel, isMajor: isAtMajorMilestone } =
    resolvePhaseLabel(roundedPercent, activeSpan.chapterIndex, totalChapters);

  const headline = `${activeChapterPrefix}: ${activePhaseLabel}`;

  // Construct canonical reading milestones mapped to real book chapters
  type RawMilestoneSpec = {
    key: ReadingMilestoneNode["key"];
    percent: number;
    shortLabel: string;
    phrase: string;
    chapterSpan: ChapterSpan;
  };

  const rawSpecs: RawMilestoneSpec[] = [
    {
      key: "start",
      percent: 0,
      shortLabel: "Start",
      phrase: "Beginning",
      chapterSpan: chapterSpans[0],
    },
    {
      key: "quarter",
      percent: 25,
      shortLabel: "25%",
      phrase: "Quarter of the way",
      chapterSpan: findChapterAtPercent(25),
    },
    {
      key: "halfway",
      percent: 50,
      shortLabel: "Halfway",
      phrase: "Halfway through",
      chapterSpan: findChapterAtPercent(50),
    },
    {
      key: "three_quarters",
      percent: 75,
      shortLabel: "75%",
      phrase: "Three quarters through",
      chapterSpan: findChapterAtPercent(75),
    },
    {
      key: "complete",
      percent: 100,
      shortLabel: "Finish",
      phrase: "Finished",
      chapterSpan: chapterSpans[chapterSpans.length - 1],
    },
  ];

  // If the book has >= 5 chapters and the final chapter starts cleanly between 84% and 95%,
  // surface a "Final chapter" milestone only when it won't crowd 75% or 100%.
  const lastSpan = chapterSpans[chapterSpans.length - 1];
  if (
    totalChapters >= 5 &&
    lastSpan.startPct >= 85 &&
    lastSpan.startPct <= 94 &&
    lastSpan.chapterIndex !== findChapterAtPercent(75).chapterIndex
  ) {
    rawSpecs.splice(4, 0, {
      key: "final_stretch",
      percent: Math.round(lastSpan.startPct),
      shortLabel: "Final",
      phrase: "Final stretch",
      chapterSpan: lastSpan,
    });
  }

  // Determine which milestone is closest / currently active
  let currentMilestoneIdx = 0;
  for (let i = 0; i < rawSpecs.length; i++) {
    if (exactPercent >= rawSpecs[i].percent - 1.5) {
      currentMilestoneIdx = i;
    }
  }

  const milestones: ReadingMilestoneNode[] = rawSpecs.map((spec, idx) => {
    const prefix = formatChapterPrefix(
      spec.chapterSpan.chapterIndex,
      spec.chapterSpan.title,
      options?.hideChapterNumbering,
    );
    const reached =
      spec.percent === 0
        ? exactPercent > 0
        : exactPercent >= spec.percent - 0.5;
    return {
      id: `milestone-${spec.key}`,
      key: spec.key,
      percent: spec.percent,
      chapterIndex: spec.chapterSpan.chapterIndex,
      chapterNumber: spec.chapterSpan.chapterNumber,
      chapterPrefix: prefix,
      chapterTitle: spec.chapterSpan.cleanTitle || spec.chapterSpan.title,
      shortLabel: spec.shortLabel,
      phrase: spec.phrase,
      headline: `${prefix}: ${spec.phrase}`,
      reached,
      isCurrent: idx === currentMilestoneIdx && exactPercent > 0,
    };
  });

  // Next upcoming unreached milestone
  const nextRaw = milestones.find(
    (m) => m.percent > 0 && !m.reached && m.percent > exactPercent,
  );
  const nextMilestone = nextRaw
    ? {
        chapterIndex: nextRaw.chapterIndex,
        chapterNumber: nextRaw.chapterNumber,
        chapterPrefix: nextRaw.chapterPrefix,
        shortLabel: nextRaw.shortLabel,
        phrase: nextRaw.phrase,
        percent: nextRaw.percent,
        remainingPercent: Math.max(1, Math.round(nextRaw.percent - exactPercent)),
      }
    : null;

  return {
    percent: exactPercent,
    roundedPercent,
    activeChapterIndex: activeSpan.chapterIndex,
    activeChapterNumber: activeSpan.chapterNumber,
    activeChapterPrefix,
    activeChapterTitle: activeSpan.cleanTitle || activeSpan.title,
    activePhaseLabel,
    headline,
    isAtMajorMilestone,
    nextMilestone,
    chapterSpans,
    milestones,
  };
}

export interface ReadingMilestoneProgressBarProps {
  chapters: Chapter[];
  currentChapterIndex: number;
  currentSceneIndex?: number;
  currentDialogueIndex?: number;
  /** Optional override (e.g. overall book completion % on Book Menu / Progress modal). */
  overridePercent?: number;
  /** When true, resolves the headline chapter from overridePercent instead of currentChapterIndex. */
  preferPercentChapter?: boolean;
  hideChapterNumbering?: boolean;
  /** Optional supplemental text such as "142 / 280 pages". */
  metaLabel?: string;
  isDarkMode?: boolean;
  variant?: "expanded" | "compact" | "stage";
  onJumpToChapter?: (chapterIndex: number) => void;
  onOpenProgress?: () => void;
  className?: string;
}

export const ReadingMilestoneProgressBar: React.FC<
  ReadingMilestoneProgressBarProps
> = ({
  chapters,
  currentChapterIndex,
  currentSceneIndex = 0,
  currentDialogueIndex = 0,
  overridePercent,
  preferPercentChapter = false,
  hideChapterNumbering = false,
  metaLabel,
  isDarkMode = true,
  variant = "compact",
  onJumpToChapter,
  onOpenProgress,
  className,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [hoveredMilestoneId, setHoveredMilestoneId] = useState<string | null>(
    null,
  );
  const [railHover, setRailHover] = useState<{
    percent: number;
    chapterIndex: number;
    chapterPrefix: string;
    chapterTitle: string;
  } | null>(null);

  const computed = useMemo(
    () =>
      computeReadingMilestones(
        chapters,
        currentChapterIndex,
        currentSceneIndex,
        currentDialogueIndex,
        {
          overridePercent,
          hideChapterNumbering,
          preferPercentChapter,
        },
      ),
    [
      chapters,
      currentChapterIndex,
      currentSceneIndex,
      currentDialogueIndex,
      overridePercent,
      hideChapterNumbering,
      preferPercentChapter,
    ],
  );

  // Subtle chapter boundary ticks along the track (avoid visual clutter on 100+ chapter works)
  const chapterDividerPercents = useMemo(() => {
    const spans = computed.chapterSpans;
    if (spans.length <= 1) return [];
    const maxTicks = variant === "expanded" ? 28 : 18;
    const step =
      spans.length - 1 > maxTicks
        ? Math.ceil((spans.length - 1) / maxTicks)
        : 1;
    const ticks: number[] = [];
    for (let i = 1; i < spans.length; i += step) {
      const pct = spans[i].startPct;
      // Avoid drawing a vertical tick directly underneath a milestone diamond
      const nearMilestone = computed.milestones.some(
        (m) => Math.abs(m.percent - pct) < 1.8,
      );
      if (!nearMilestone && pct > 2 && pct < 98) {
        ticks.push(pct);
      }
    }
    return ticks;
  }, [computed.chapterSpans, computed.milestones, variant]);

  const resolveChapterFromClientX = useCallback(
    (clientX: number) => {
      const trackEl = trackRef.current;
      if (!trackEl || computed.chapterSpans.length === 0) return null;
      const rect = trackEl.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const pct = ratio * 100;
      const span =
        computed.chapterSpans.find((s) => pct >= s.startPct && pct <= s.endPct) ??
        computed.chapterSpans[computed.chapterSpans.length - 1];
      return {
        percent: Math.round(pct),
        chapterIndex: span.chapterIndex,
        chapterPrefix: formatChapterPrefix(
          span.chapterIndex,
          span.title,
          hideChapterNumbering,
        ),
        chapterTitle: span.cleanTitle || span.title,
      };
    },
    [computed.chapterSpans, hideChapterNumbering],
  );

  const handleTrackMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!onJumpToChapter && !onOpenProgress) return;
      const info = resolveChapterFromClientX(e.clientX);
      setRailHover(info);
    },
    [onJumpToChapter, onOpenProgress, resolveChapterFromClientX],
  );

  const handleTrackClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const info = resolveChapterFromClientX(e.clientX);
      if (info && onJumpToChapter) {
        onJumpToChapter(info.chapterIndex);
      } else if (onOpenProgress) {
        onOpenProgress();
      }
    },
    [onJumpToChapter, onOpenProgress, resolveChapterFromClientX],
  );

  if (chapters.length === 0) {
    return null;
  }

  const isStage = variant === "stage";
  const isExpanded = variant === "expanded";
  const darkSurface = isStage || isDarkMode;

  const hoveredMilestone = hoveredMilestoneId
    ? computed.milestones.find((m) => m.id === hoveredMilestoneId) ?? null
    : null;

  // Tooltip horizontal alignment helper to avoid clipping at 0% / 100% edges
  const getPopoverAlignClass = (pct: number) => {
    if (pct <= 12) return "left-0 translate-x-0";
    if (pct >= 88) return "right-0 translate-x-0";
    return "left-1/2 -translate-x-1/2";
  };

  const trackBgClass = isStage
    ? "bg-white/15"
    : darkSurface
      ? "bg-[#2d261f]"
      : "bg-[#b4976c]";

  const fillGradientClass = isStage
    ? "bg-gradient-to-r from-amber-600/95 via-amber-400 to-amber-200"
    : darkSurface
      ? "bg-gradient-to-r from-[#a8752d] via-[#d29d4c] to-[#ecc47c]"
      : "bg-gradient-to-r from-[#8b5e21] via-[#b07a30] to-[#cc9544]";

  const transitionSpec = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.45, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <div
      className={cn(
        "w-full select-none",
        isExpanded &&
          cn(
            "px-3 md:px-5 py-3.5 border-b",
            darkSurface
              ? "bg-[#1a1612] border-[#302820]"
              : "bg-[#faf7f1] border-[#ab8e65]",
          ),
        isStage &&
          "px-3 sm:px-6 pt-2 pb-2.5 bg-[#120f0c]/78 backdrop-blur-md border-t border-white/10",
        className,
      )}
    >
      <div className={cn(isStage ? "max-w-6xl mx-auto" : "w-full")}>
        {/* Header Row: Live Milestone Headline + Context */}
        <div
          className={cn(
            "flex items-baseline justify-between gap-3",
            isExpanded ? "mb-3" : "mb-1.5",
          )}
        >
          <div className="flex items-baseline gap-2 min-w-0">
            {isExpanded && (
              <Compass
                className={cn(
                  "w-3.5 h-3.5 shrink-0 translate-y-[2px]",
                  darkSurface ? "text-[#d4a052]" : "text-[#9c6b27]",
                )}
                aria-hidden="true"
              />
            )}
            {onOpenProgress ? (
              <button
                type="button"
                onClick={onOpenProgress}
                className={cn(
                  "text-left truncate cursor-pointer transition-colors focus-visible:outline-none focus-visible:underline",
                  isExpanded
                    ? "text-sm sm:text-[15px] font-serif font-semibold tracking-tight"
                    : "text-[11px] sm:text-xs font-medium",
                  isStage
                    ? "text-[#f5efe6] hover:text-amber-200"
                    : darkSurface
                      ? "text-[#f3ede3] hover:text-amber-300"
                      : "text-[#1b1109] hover:text-[#8b5e21]",
                )}
                title="Open full reading progress & milestones"
              >
                <span className="font-semibold">{computed.headline}</span>
                {computed.activeChapterTitle &&
                  computed.activeChapterTitle.toLowerCase() !==
                    computed.activeChapterPrefix.toLowerCase() && (
                    <span
                      className={cn(
                        "hidden md:inline font-normal ml-1.5",
                        isStage
                          ? "text-white/55"
                          : darkSurface
                            ? "text-[#9c9080]"
                            : "text-[#786b5c]",
                      )}
                    >
                      · {computed.activeChapterTitle}
                    </span>
                  )}
              </button>
            ) : (
              <span
                className={cn(
                  "truncate",
                  isExpanded
                    ? "text-sm sm:text-[15px] font-serif font-semibold tracking-tight"
                    : "text-[11px] sm:text-xs font-medium",
                  isStage
                    ? "text-[#f5efe6]"
                    : darkSurface
                      ? "text-[#f3ede3]"
                      : "text-[#1b1109]",
                )}
              >
                <span className="font-semibold">{computed.headline}</span>
                {computed.activeChapterTitle &&
                  computed.activeChapterTitle.toLowerCase() !==
                    computed.activeChapterPrefix.toLowerCase() && (
                    <span
                      className={cn(
                        "hidden sm:inline font-normal ml-1.5",
                        isStage
                          ? "text-white/55"
                          : darkSurface
                            ? "text-[#9c9080]"
                            : "text-[#786b5c]",
                      )}
                    >
                      · {computed.activeChapterTitle}
                    </span>
                  )}
              </span>
            )}
          </div>

          <div className="flex items-baseline gap-2 shrink-0 tabular-nums">
            {computed.nextMilestone && (
              <span
                className={cn(
                  "hidden sm:inline text-[10px] tracking-wide truncate max-w-[230px]",
                  isStage
                    ? "text-white/55"
                    : darkSurface
                      ? "text-[#9d9181]"
                      : "text-[#786b5c]",
                )}
              >
                Next: {computed.nextMilestone.chapterPrefix} ·{" "}
                {computed.nextMilestone.shortLabel}
              </span>
            )}
            {!computed.nextMilestone && computed.roundedPercent >= 100 && (
              <span
                className={cn(
                  "hidden sm:inline-flex items-center gap-1 text-[10px] font-medium tracking-wide",
                  darkSurface ? "text-emerald-300" : "text-emerald-700",
                )}
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                Complete
              </span>
            )}
            {metaLabel && (
              <span
                className={cn(
                  "text-[10px] hidden sm:inline",
                  isStage
                    ? "text-white/45"
                    : darkSurface
                      ? "text-[#8e8273]"
                      : "text-[#857766]",
                )}
              >
                · {metaLabel}
              </span>
            )}
            <span
              className={cn(
                "font-mono font-semibold",
                isExpanded ? "text-xs" : "text-[11px]",
                isStage
                  ? "text-amber-300"
                  : darkSurface
                    ? "text-[#e3b567]"
                    : "text-[#9c6b27]",
              )}
            >
              {computed.roundedPercent}%
            </span>
          </div>
        </div>

        {/* Interactive Milestone Track */}
        <div
          className={cn(
            "relative flex items-center",
            isExpanded ? "h-6" : "h-4",
          )}
        >
          {/* Floating Hover / Focus Popover for Milestone Diamond or Scrubber */}
          {(hoveredMilestone || railHover) && (
            <div
              role="tooltip"
              style={{
                left: `${hoveredMilestone ? hoveredMilestone.percent : railHover!.percent}%`,
              }}
              className={cn(
                "pointer-events-none absolute -top-9 z-30 whitespace-nowrap px-2.5 py-1 border shadow-md text-[11px] font-sans transition-opacity",
                getPopoverAlignClass(
                  hoveredMilestone ? hoveredMilestone.percent : railHover!.percent,
                ),
                darkSurface
                  ? "bg-[#191511] border-[#453a2d] text-[#f3ede3]"
                  : "bg-[#fffdf9] border-[#d6c9b4] text-[#1b1109]",
              )}
            >
              {hoveredMilestone ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-semibold">
                    {hoveredMilestone.headline}
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[10px] tabular-nums",
                      darkSurface ? "text-[#d9ab5d]" : "text-[#9c6b27]",
                    )}
                  >
                    · {hoveredMilestone.percent}%
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-semibold">
                    {railHover!.chapterPrefix}
                  </span>
                  {railHover!.chapterTitle &&
                    railHover!.chapterTitle.toLowerCase() !==
                      railHover!.chapterPrefix.toLowerCase() && (
                      <span
                        className={cn(
                          "max-w-[160px] truncate",
                          darkSurface ? "text-[#a89c8c]" : "text-[#6e6050]",
                        )}
                      >
                        · {railHover!.chapterTitle}
                      </span>
                    )}
                  <span
                    className={cn(
                      "font-mono text-[10px] tabular-nums",
                      darkSurface ? "text-[#d9ab5d]" : "text-[#9c6b27]",
                    )}
                  >
                    · {railHover!.percent}%
                  </span>
                </span>
              )}
            </div>
          )}

          {/* Base Progress Rail (clickable to jump to chapter) */}
          <div
            ref={trackRef}
            onMouseMove={handleTrackMouseMove}
            onMouseLeave={() => setRailHover(null)}
            onClick={handleTrackClick}
            role="progressbar"
            aria-label="Reading milestone progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={computed.roundedPercent}
            aria-valuetext={`${computed.headline} (${computed.roundedPercent}%)`}
            className={cn(
              "relative w-full overflow-hidden",
              isExpanded ? "h-[5px]" : "h-[3px]",
              trackBgClass,
              (onJumpToChapter || onOpenProgress) && "cursor-pointer",
            )}
          >
            {/* Chapter boundary hairline ticks */}
            {chapterDividerPercents.map((tickPct, idx) => (
              <span
                key={`ch-tick-${idx}`}
                aria-hidden="true"
                style={{ left: `${tickPct}%` }}
                className={cn(
                  "absolute top-0 bottom-0 w-px z-10 pointer-events-none",
                  isStage
                    ? "bg-black/45"
                    : darkSurface
                      ? "bg-[#14110e]/70"
                      : "bg-[#dcc7a5]/85",
                )}
              />
            ))}

            {/* Burnished progress fill */}
            <motion.div
              className={cn("h-full origin-left", fillGradientClass)}
              initial={false}
              animate={{ scaleX: Math.max(0, Math.min(1, computed.percent / 100)) }}
              transition={transitionSpec}
              style={{ width: "100%" }}
            />
          </div>

          {/* Current position needle (subtle hairline indicator when between milestones) */}
          {computed.percent > 1.5 && computed.percent < 98.5 && (
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{ left: `${computed.percent}%` }}
              transition={transitionSpec}
              className={cn(
                "pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-10",
                isExpanded ? "w-[2px] h-3.5" : "w-[2px] h-2.5",
                isStage
                  ? "bg-amber-200 shadow-[0_0_6px_rgba(251,191,36,0.65)]"
                  : darkSurface
                    ? "bg-[#f3d18d]"
                    : "bg-[#7a4f16]",
              )}
            />
          )}

          {/* Diamond Milestone Markers */}
          {computed.milestones.map((milestone) => {
            const isHovered = hoveredMilestoneId === milestone.id;
            const isInteractive = Boolean(onJumpToChapter || onOpenProgress);
            return (
              <button
                key={milestone.id}
                type="button"
                disabled={!isInteractive}
                onMouseEnter={() => {
                  setHoveredMilestoneId(milestone.id);
                  setRailHover(null);
                }}
                onMouseLeave={() => setHoveredMilestoneId(null)}
                onFocus={() => setHoveredMilestoneId(milestone.id)}
                onBlur={() => setHoveredMilestoneId(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (onJumpToChapter) {
                    onJumpToChapter(milestone.chapterIndex);
                  } else if (onOpenProgress) {
                    onOpenProgress();
                  }
                }}
                aria-label={`${milestone.headline} (${milestone.percent}%)${onJumpToChapter ? " — jump to chapter" : ""}`}
                style={{ left: `${milestone.percent}%` }}
                className={cn(
                  "absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 flex items-center justify-center focus-visible:outline-none group",
                  isExpanded ? "w-6 h-6" : "w-5 h-5",
                  isInteractive ? "cursor-pointer" : "cursor-default",
                )}
              >
                <span
                  className={cn(
                    "block rotate-45 border transition-transform duration-150 group-focus-visible:ring-2 group-focus-visible:ring-amber-400/80",
                    isExpanded
                      ? milestone.isCurrent
                        ? "w-2.5 h-2.5"
                        : "w-2 h-2"
                      : milestone.isCurrent
                        ? "w-2 h-2"
                        : "w-1.5 h-1.5",
                    isHovered && "scale-125",
                    milestone.reached || milestone.isCurrent
                      ? isStage
                        ? "bg-amber-300 border-[#120f0c]"
                        : darkSurface
                          ? "bg-[#e3b567] border-[#171411]"
                          : "bg-[#9c6b27] border-[#fbf9f5]"
                      : isStage
                        ? "bg-[#1a1510] border-white/45 group-hover:border-amber-200"
                        : darkSurface
                          ? "bg-[#191511] border-[#645748] group-hover:border-[#d4a052]"
                          : "bg-[#dcc7a5] border-[#bfaE96] group-hover:border-[#9c6b27]",
                  )}
                />
              </button>
            );
          })}
        </div>

        {/* Expanded Milestone Labels Underneath Track (ProgressView Modal) */}
        {isExpanded && (
          <div className="mt-2 grid grid-cols-5 gap-1.5 sm:gap-2">
            {computed.milestones
              .filter((m) => m.key !== "final_stretch")
              .map((milestone, idx, arr) => {
                const alignClass =
                  idx === 0
                    ? "text-left items-start"
                    : idx === arr.length - 1
                      ? "text-right items-end"
                      : "text-center items-center";
                const isInteractive = Boolean(onJumpToChapter);
                return (
                  <button
                    key={`label-${milestone.id}`}
                    type="button"
                    disabled={!isInteractive}
                    onMouseEnter={() => setHoveredMilestoneId(milestone.id)}
                    onMouseLeave={() => setHoveredMilestoneId(null)}
                    onClick={() => onJumpToChapter?.(milestone.chapterIndex)}
                    className={cn(
                      "flex flex-col min-w-0 py-0.5 transition-colors focus-visible:outline-none focus-visible:underline",
                      alignClass,
                      isInteractive ? "cursor-pointer" : "cursor-default",
                    )}
                  >
                    <span
                      className={cn(
                        "text-[10px] sm:text-[11px] font-semibold tracking-tight truncate max-w-full inline-flex items-center gap-1",
                        milestone.isCurrent
                          ? darkSurface
                            ? "text-[#ecc47c]"
                            : "text-[#8b5e21]"
                          : milestone.reached
                            ? darkSurface
                              ? "text-[#dfd5c7]"
                              : "text-[#21150c]"
                            : darkSurface
                              ? "text-[#867b6d] hover:text-[#cfc5b7]"
                              : "text-[#857766] hover:text-[#2d1f13]",
                      )}
                    >
                      {milestone.key === "complete" && (
                        <Flag className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {milestone.chapterPrefix}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "text-[9px] sm:text-[10px] leading-tight truncate max-w-full tabular-nums",
                        milestone.isCurrent
                          ? darkSurface
                            ? "text-[#d4a052]"
                            : "text-[#9c6b27] font-medium"
                          : darkSurface
                            ? "text-[#7a6f62]"
                            : "text-[#8c7e6e]",
                      )}
                    >
                      {milestone.key === "halfway"
                        ? "Halfway through"
                        : milestone.key === "quarter"
                          ? "Quarter way"
                          : milestone.key === "three_quarters"
                            ? "Three quarters"
                            : milestone.key === "start"
                              ? "Beginning"
                              : "Finished"}
                    </span>
                  </button>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
};
