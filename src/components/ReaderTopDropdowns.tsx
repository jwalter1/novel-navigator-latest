import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
} from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { ChevronDown, MoveHorizontal, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Chapter, Scene } from "../types";
import {
  searchChaptersAndScenes,
  splitHighlightSegments,
} from "../lib/quickJumpSearch";

interface ReaderTopDropdownsProps {
  chapters: Chapter[];
  currentChapter: Chapter;
  currentChapterIndex: number;
  currentScene: Scene | undefined;
  currentSceneIndex: number;
  isTopChapterMenuOpen: boolean;
  setIsTopChapterMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isTopSceneMenuOpen: boolean;
  setIsTopSceneMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onStopAudio: () => void;
  onSelectChapter: (chapterIndex: number) => void;
  onSelectScene: (sceneIndex: number) => void;
  onJumpTo: (chapterIndex: number, sceneIndex: number) => void;
}

const VIEWPORT_EDGE_MARGIN = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function armOneShotGlobalClickSuppressor() {
  const handler = (ev: MouseEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  window.addEventListener("click", handler, { capture: true, once: true });
  window.setTimeout(() => {
    window.removeEventListener("click", handler, { capture: true });
  }, 80);
}

function isQuickJumpInputEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest("[data-quick-jump-input='true']"));
}

function useMenuHorizontalTouchDrag(
  isOpen: boolean,
  menuRef: React.RefObject<HTMLDivElement | null>,
  boundsRef: React.MutableRefObject<{
    overflowRight: number;
    minDragX: number;
    maxDragX: number;
  }>,
  dragXRef: React.MutableRefObject<number>,
  didDragMenuRef: React.MutableRefObject<boolean>,
  setDragX: React.Dispatch<React.SetStateAction<number>>,
) {
  useEffect(() => {
    if (!isOpen) return;
    const el = menuRef.current;
    if (!el) return;

    let startX = 0;
    let startY = 0;
    let startDragX = 0;
    let lockedAxis: "x" | "y" | null = null;
    let ignoreGesture = false;

    const onTouchStart = (ev: TouchEvent) => {
      if (isQuickJumpInputEventTarget(ev.target)) {
        ignoreGesture = true;
        lockedAxis = null;
        return;
      }
      ignoreGesture = false;
      if (boundsRef.current.overflowRight <= 0 || ev.touches.length !== 1) {
        lockedAxis = null;
        return;
      }
      startX = ev.touches[0].clientX;
      startY = ev.touches[0].clientY;
      startDragX = dragXRef.current;
      lockedAxis = null;
    };

    const onTouchMove = (ev: TouchEvent) => {
      if (ignoreGesture) return;
      const bounds = boundsRef.current;
      if (bounds.overflowRight <= 0 || ev.touches.length !== 1) return;

      const dx = ev.touches[0].clientX - startX;
      const dy = ev.touches[0].clientY - startY;

      if (lockedAxis === null) {
        if (Math.hypot(dx, dy) < 6) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          lockedAxis = "x";
          didDragMenuRef.current = true;
        } else {
          lockedAxis = "y";
        }
      }

      if (lockedAxis === "x") {
        if (ev.cancelable) ev.preventDefault();
        const next = clamp(startDragX + dx, bounds.minDragX, bounds.maxDragX);
        setDragX(next);
      }
    };

    const onTouchEnd = () => {
      if (lockedAxis === "x") {
        window.setTimeout(() => {
          didDragMenuRef.current = false;
        }, 80);
      }
      lockedAxis = null;
      ignoreGesture = false;
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [isOpen, menuRef, boundsRef, dragXRef, didDragMenuRef, setDragX]);
}

export const ReaderTopDropdowns: React.FC<ReaderTopDropdownsProps> = ({
  chapters,
  currentChapter,
  currentChapterIndex,
  currentScene,
  currentSceneIndex,
  isTopChapterMenuOpen,
  setIsTopChapterMenuOpen,
  isTopSceneMenuOpen,
  setIsTopSceneMenuOpen,
  onStopAudio,
  onSelectChapter,
  onSelectScene,
  onJumpTo,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const chapterBtnRef = useRef<HTMLButtonElement>(null);
  const sceneBtnRef = useRef<HTMLButtonElement>(null);
  const chapterMenuRef = useRef<HTMLDivElement>(null);
  const sceneMenuRef = useRef<HTMLDivElement>(null);
  const chapterInputRef = useRef<HTMLInputElement>(null);
  const sceneInputRef = useRef<HTMLInputElement>(null);

  const [stripHasOverflow, setStripHasOverflow] = useState(false);

  // Quick Jump search queries inside the opened Chapter and Scene dropdowns
  const [chapterQuery, setChapterQuery] = useState("");
  const [sceneQuery, setSceneQuery] = useState("");

  // Anchor X offsets relative to wrapperRef so opened menus aren't clipped by stripRef's overflow-x-auto
  const [chapterAnchorLeft, setChapterAnchorLeft] = useState(0);
  const [sceneAnchorLeft, setSceneAnchorLeft] = useState(0);

  // Horizontal drag state for opened Chapter & Scene dropdown panels when they run off the right side
  const [chapterMenuDragX, setChapterMenuDragX] = useState(0);
  const [sceneMenuDragX, setSceneMenuDragX] = useState(0);
  const [chapterBounds, setChapterBounds] = useState<{
    overflowRight: number;
    minDragX: number;
    maxDragX: number;
  }>({ overflowRight: 0, minDragX: 0, maxDragX: 0 });
  const [sceneBounds, setSceneBounds] = useState<{
    overflowRight: number;
    minDragX: number;
    maxDragX: number;
  }>({ overflowRight: 0, minDragX: 0, maxDragX: 0 });

  const chapterDragXRef = useRef(0);
  const sceneDragXRef = useRef(0);
  const chapterBoundsRef = useRef(chapterBounds);
  const sceneBoundsRef = useRef(sceneBounds);

  chapterDragXRef.current = chapterMenuDragX;
  sceneDragXRef.current = sceneMenuDragX;
  chapterBoundsRef.current = chapterBounds;
  sceneBoundsRef.current = sceneBounds;

  const didDragStripRef = useRef(false);
  const didDragMenuRef = useRef(false);

  const chapterSearchMatches = useMemo(() => {
    if (!chapterQuery.trim()) return [];
    return searchChaptersAndScenes(chapters, chapterQuery, {
      filter: "all",
      boostChapterIndex: currentChapterIndex,
    });
  }, [chapters, chapterQuery, currentChapterIndex]);

  const sceneSearchMatches = useMemo(() => {
    if (!sceneQuery.trim()) return [];
    return searchChaptersAndScenes(chapters, sceneQuery, {
      filter: "all",
      boostChapterIndex: currentChapterIndex,
    });
  }, [chapters, sceneQuery, currentChapterIndex]);

  const updateStripOverflow = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    setStripHasOverflow(strip.scrollWidth > strip.clientWidth + 2);
  }, []);

  const computeButtonAnchor = useCallback(
    (btn: HTMLButtonElement | null): number => {
      const wrapper = wrapperRef.current;
      if (!wrapper || !btn) return 0;
      const wrapperRect = wrapper.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      return Math.round(btnRect.left - wrapperRect.left);
    },
    [],
  );

  const computeMenuBounds = useCallback(
    (menuEl: HTMLDivElement | null, anchorLeft: number) => {
      const wrapper = wrapperRef.current;
      if (!wrapper || !menuEl || typeof window === "undefined") {
        return { overflowRight: 0, minDragX: 0, maxDragX: 0 };
      }
      const wrapperRect = wrapper.getBoundingClientRect();
      const baseLeft = wrapperRect.left + anchorLeft;
      const menuWidth = menuEl.offsetWidth;
      const viewportW = window.innerWidth;

      const overflowRight = Math.max(
        0,
        Math.ceil(baseLeft + menuWidth - (viewportW - VIEWPORT_EDGE_MARGIN)),
      );

      if (overflowRight <= 0) {
        return { overflowRight: 0, minDragX: 0, maxDragX: 0 };
      }

      const dragToRightEdge =
        viewportW - VIEWPORT_EDGE_MARGIN - (baseLeft + menuWidth);
      const dragToLeftEdge = VIEWPORT_EDGE_MARGIN - baseLeft;
      const minDragX = Math.min(0, dragToRightEdge, dragToLeftEdge);
      const maxDragX = Math.max(0, VIEWPORT_EDGE_MARGIN - baseLeft);

      return { overflowRight, minDragX, maxDragX };
    },
    [],
  );

  const syncPositionsAndBounds = useCallback(() => {
    updateStripOverflow();

    if (isTopChapterMenuOpen) {
      const nextAnchor = computeButtonAnchor(chapterBtnRef.current);
      setChapterAnchorLeft((prev) => (prev === nextAnchor ? prev : nextAnchor));
      const bounds = computeMenuBounds(chapterMenuRef.current, nextAnchor);
      setChapterBounds((prev) =>
        prev.overflowRight === bounds.overflowRight &&
        prev.minDragX === bounds.minDragX &&
        prev.maxDragX === bounds.maxDragX
          ? prev
          : bounds,
      );
      setChapterMenuDragX((prev) =>
        bounds.overflowRight > 0
          ? clamp(prev, bounds.minDragX, bounds.maxDragX)
          : 0,
      );
    }

    if (isTopSceneMenuOpen) {
      const nextAnchor = computeButtonAnchor(sceneBtnRef.current);
      setSceneAnchorLeft((prev) => (prev === nextAnchor ? prev : nextAnchor));
      const bounds = computeMenuBounds(sceneMenuRef.current, nextAnchor);
      setSceneBounds((prev) =>
        prev.overflowRight === bounds.overflowRight &&
        prev.minDragX === bounds.minDragX &&
        prev.maxDragX === bounds.maxDragX
          ? prev
          : bounds,
      );
      setSceneMenuDragX((prev) =>
        bounds.overflowRight > 0
          ? clamp(prev, bounds.minDragX, bounds.maxDragX)
          : 0,
      );
    }
  }, [
    computeButtonAnchor,
    computeMenuBounds,
    isTopChapterMenuOpen,
    isTopSceneMenuOpen,
    updateStripOverflow,
  ]);

  useLayoutEffect(() => {
    syncPositionsAndBounds();
  }, [
    syncPositionsAndBounds,
    currentChapter?.title,
    currentScene?.title,
    chapters.length,
    currentChapter?.scenes?.length,
  ]);

  useEffect(() => {
    const handleResize = () => syncPositionsAndBounds();
    window.addEventListener("resize", handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && stripRef.current) {
      observer = new ResizeObserver(() => syncPositionsAndBounds());
      observer.observe(stripRef.current);
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      observer?.disconnect();
    };
  }, [syncPositionsAndBounds]);

  // Reset drag offset and search query whenever a menu closes
  useEffect(() => {
    if (!isTopChapterMenuOpen) {
      setChapterMenuDragX(0);
      setChapterQuery("");
    }
  }, [isTopChapterMenuOpen]);

  useEffect(() => {
    if (!isTopSceneMenuOpen) {
      setSceneMenuDragX(0);
      setSceneQuery("");
    }
  }, [isTopSceneMenuOpen]);

  // Mouse drag-to-scroll on the Row 1 trigger button strip (when buttons run off the right side on mobile)
  const handleStripMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const strip = stripRef.current;
    if (!strip || strip.scrollWidth <= strip.clientWidth + 2) return;

    const startX = e.clientX;
    const startScrollLeft = strip.scrollLeft;
    let dragging = false;

    const handleMouseMove = (moveEv: MouseEvent) => {
      const dx = moveEv.clientX - startX;
      if (!dragging && Math.abs(dx) > 5) {
        dragging = true;
        didDragStripRef.current = true;
      }
      if (dragging) {
        moveEv.preventDefault();
        strip.scrollLeft = startScrollLeft - dx;
      }
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      if (dragging) {
        armOneShotGlobalClickSuppressor();
        window.setTimeout(() => {
          didDragStripRef.current = false;
        }, 50);
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  useMenuHorizontalTouchDrag(
    isTopChapterMenuOpen,
    chapterMenuRef,
    chapterBoundsRef,
    chapterDragXRef,
    didDragMenuRef,
    setChapterMenuDragX,
  );

  useMenuHorizontalTouchDrag(
    isTopSceneMenuOpen,
    sceneMenuRef,
    sceneBoundsRef,
    sceneDragXRef,
    didDragMenuRef,
    setSceneMenuDragX,
  );

  // Mouse pointer horizontal drag on opened dropdown panels (for mobile viewport mode / narrow windows)
  const createMenuMouseDownHandler = (
    boundsRef: React.MutableRefObject<{
      overflowRight: number;
      minDragX: number;
      maxDragX: number;
    }>,
    dragXRef: React.MutableRefObject<number>,
    setDragX: React.Dispatch<React.SetStateAction<number>>,
  ) => {
    return (e: React.MouseEvent<HTMLDivElement>) => {
      if (isQuickJumpInputEventTarget(e.target)) return;
      if (e.button !== 0 || boundsRef.current.overflowRight <= 0) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const startDragX = dragXRef.current;
      let lockedAxis: "x" | "y" | null = null;

      const handleMouseMove = (moveEv: MouseEvent) => {
        const bounds = boundsRef.current;
        if (bounds.overflowRight <= 0) return;

        const dx = moveEv.clientX - startX;
        const dy = moveEv.clientY - startY;

        if (lockedAxis === null) {
          if (Math.hypot(dx, dy) < 5) return;
          lockedAxis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
          if (lockedAxis === "x") {
            didDragMenuRef.current = true;
          }
        }

        if (lockedAxis === "x") {
          moveEv.preventDefault();
          const next = clamp(startDragX + dx, bounds.minDragX, bounds.maxDragX);
          setDragX(next);
        }
      };

      const handleMouseUp = () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        if (lockedAxis === "x") {
          armOneShotGlobalClickSuppressor();
          window.setTimeout(() => {
            didDragMenuRef.current = false;
          }, 80);
        }
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
    };
  };

  const handleChapterMenuMouseDown = createMenuMouseDownHandler(
    chapterBoundsRef,
    chapterDragXRef,
    setChapterMenuDragX,
  );

  const handleSceneMenuMouseDown = createMenuMouseDownHandler(
    sceneBoundsRef,
    sceneDragXRef,
    setSceneMenuDragX,
  );

  const renderHighlighted = (text: string, query: string) => {
    return splitHighlightSegments(text, query).map((seg, idx) =>
      seg.highlight ? (
        <mark
          key={idx}
          className="bg-amber-400/35 text-amber-100 rounded-xs px-0.5 font-semibold"
        >
          {seg.text}
        </mark>
      ) : (
        <React.Fragment key={idx}>{seg.text}</React.Fragment>
      ),
    );
  };

  return (
    <div
      ref={wrapperRef}
      className="relative flex-1 min-w-0"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Draggable Trigger Strip: scrolls horizontally on mobile if Chapter + Scene buttons run off the right side */}
      <div
        ref={stripRef}
        onScroll={syncPositionsAndBounds}
        onMouseDown={handleStripMouseDown}
        onClickCapture={(e) => {
          if (didDragStripRef.current) {
            e.preventDefault();
            e.stopPropagation();
            didDragStripRef.current = false;
          }
        }}
        className={cn(
          "flex items-center gap-2 w-full md:w-auto overflow-x-auto md:overflow-visible no-scrollbar touch-pan-x select-none",
          stripHasOverflow && "cursor-grab active:cursor-grabbing md:cursor-default",
        )}
      >
        {/* Chapter Dropdown Trigger */}
        <Button
          ref={chapterBtnRef}
          variant="ghost"
          className={cn(
            "bg-[#16120e]/70 text-[#ece6dd]/95 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center gap-2 transition-colors flex-1 shrink-0 md:flex-initial md:w-48 justify-between touch-pan-x",
            isTopChapterMenuOpen && "bg-[#241e18]/95 border-[#96784e]/55 text-white",
          )}
          title={`${currentChapter?.title || "Chapter"} — Select Chapter (Quick Jump: Ctrl/Cmd+K)`}
          onClick={() => {
            onStopAudio();
            const nextOpen = !isTopChapterMenuOpen;
            if (nextOpen) {
              setChapterAnchorLeft(computeButtonAnchor(chapterBtnRef.current));
              setChapterMenuDragX(0);
            }
            setIsTopChapterMenuOpen(nextOpen);
            setIsTopSceneMenuOpen(false);
          }}
        >
          <span className="truncate">{currentChapter?.title}</span>
          <ChevronDown
            className={cn(
              "w-3 h-3 shrink-0 text-[#d4c5b0] transition-transform duration-200",
              isTopChapterMenuOpen && "rotate-180",
            )}
          />
        </Button>

        {/* Scene Dropdown Trigger */}
        <Button
          ref={sceneBtnRef}
          variant="ghost"
          className={cn(
            "bg-[#16120e]/70 text-[#ece6dd]/95 border border-[#96784e]/25 backdrop-blur-md px-3 py-1 uppercase tracking-widest text-[10px] h-auto rounded-none hover:bg-[#241e18]/90 hover:text-white hover:border-[#bfa580]/45 dark:hover:bg-[#241e18]/90 dark:hover:text-white flex items-center gap-2 transition-colors flex-1 shrink-0 md:flex-initial md:w-64 justify-between touch-pan-x",
            isTopSceneMenuOpen && "bg-[#241e18]/95 border-[#96784e]/55 text-white",
          )}
          title={`${currentScene?.title || "Scene"} — Select Scene (Quick Jump: Ctrl/Cmd+K)`}
          onClick={() => {
            onStopAudio();
            const nextOpen = !isTopSceneMenuOpen;
            if (nextOpen) {
              setSceneAnchorLeft(computeButtonAnchor(sceneBtnRef.current));
              setSceneMenuDragX(0);
            }
            setIsTopSceneMenuOpen(nextOpen);
            setIsTopChapterMenuOpen(false);
          }}
        >
          <span className="truncate">
            {currentScene?.title || "Loading..."}
          </span>
          <ChevronDown
            className={cn(
              "w-3 h-3 shrink-0 text-[#d4c5b0] transition-transform duration-200",
              isTopSceneMenuOpen && "rotate-180",
            )}
          />
        </Button>
      </div>

      {/* Mobile Tap-Away Backdrop for Chapter / Scene Dropdowns */}
      {(isTopChapterMenuOpen || isTopSceneMenuOpen) &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            aria-hidden="true"
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsTopChapterMenuOpen(false);
              setIsTopSceneMenuOpen(false);
            }}
            className="sm:hidden fixed inset-0 z-[95] bg-black/35 backdrop-blur-[1px]"
          />,
          document.body,
        )}

      {/* Opened Chapter Dropdown Menu (rendered outside overflow-x-auto strip to prevent clipping) */}
      <AnimatePresence>
        {isTopChapterMenuOpen && (
          <motion.div
            ref={chapterMenuRef}
            initial={{ opacity: 0, y: -10, x: chapterAnchorLeft }}
            animate={{
              opacity: 1,
              y: 0,
              x: chapterAnchorLeft + chapterMenuDragX,
            }}
            exit={{
              opacity: 0,
              y: -10,
              x: chapterAnchorLeft + chapterMenuDragX,
            }}
            transition={{
              opacity: { duration: 0.15 },
              y: { duration: 0.15 },
              x: { duration: 0 },
            }}
            onMouseDown={handleChapterMenuMouseDown}
            onClickCapture={(e) => {
              if (didDragMenuRef.current) {
                e.preventDefault();
                e.stopPropagation();
                didDragMenuRef.current = false;
              }
            }}
            className={cn(
              "absolute top-full left-0 mt-2 w-[90vw] sm:w-[512px] bg-[#1a1a1a] shadow-2xl border border-white/20 overflow-hidden z-[100]",
              chapterBounds.overflowRight > 0 &&
                "cursor-grab active:cursor-grabbing select-none",
            )}
          >
            {/* Mobile Header Bar with Prominent Close Button */}
            <div className="sm:hidden flex items-center justify-between px-3 py-2 bg-[#141414] border-b border-white/15">
              <span className="text-[11px] font-semibold uppercase tracking-widest text-white/80">
                Select Chapter
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsTopChapterMenuOpen(false);
                }}
                aria-label="Close chapter list"
                className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-semibold border border-white/20 bg-white/10 text-white active:bg-white/20 touch-manipulation cursor-pointer transition-colors"
              >
                <span>Close</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {chapterBounds.overflowRight > 0 && (
              <div className="flex items-center justify-between px-3 py-1.5 bg-white/5 border-b border-white/10 text-[11px] text-white/60 select-none md:hidden">
                <span>Drag horizontally to view full menu</span>
                <MoveHorizontal className="w-3.5 h-3.5 text-white/50 shrink-0" />
              </div>
            )}

            {/* Quick Jump Search Input */}
            <div
              data-quick-jump-input="true"
              className="p-2 border-b border-white/15 bg-[#141414]"
            >
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-white/45 absolute left-3 pointer-events-none" />
                <input
                  ref={chapterInputRef}
                  type="text"
                  value={chapterQuery}
                  onChange={(e) => setChapterQuery(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") {
                      if (chapterQuery) {
                        setChapterQuery("");
                      } else {
                        setIsTopChapterMenuOpen(false);
                      }
                    } else if (
                      e.key === "Enter" &&
                      chapterQuery.trim() &&
                      chapterSearchMatches.length > 0
                    ) {
                      e.preventDefault();
                      const first = chapterSearchMatches[0];
                      onJumpTo(first.chapterIndex, first.sceneIndex);
                      setIsTopChapterMenuOpen(false);
                    }
                  }}
                  placeholder="Quick Jump: Search chapters or scenes..."
                  aria-label="Quick Jump chapters or scenes"
                  className="w-full h-9 pl-8 pr-8 bg-white/8 border border-white/15 focus:border-amber-400/60 text-white placeholder:text-white/45 text-xs font-sans outline-none transition-colors"
                />
                {chapterQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setChapterQuery("");
                      chapterInputRef.current?.focus();
                    }}
                    title="Clear search (Esc)"
                    aria-label="Clear search"
                    className="absolute right-2 p-1 text-white/50 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="relative h-72 overflow-y-auto custom-scrollbar-light">
              {chapterQuery.trim() ? (
                <div className="p-2 space-y-1">
                  {chapterSearchMatches.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs font-sans text-white/50">
                      No chapters or scenes matching &ldquo;{chapterQuery}&rdquo;
                    </div>
                  ) : (
                    chapterSearchMatches.map((match) => {
                      const isCurrent =
                        match.kind === "chapter"
                          ? match.chapterIndex === currentChapterIndex &&
                            currentSceneIndex === 0
                          : match.chapterIndex === currentChapterIndex &&
                            match.sceneIndex === currentSceneIndex;
                      const title =
                        match.kind === "chapter"
                          ? match.chapterTitle
                          : match.sceneTitle || "";
                      return (
                        <Button
                          key={match.id}
                          variant="ghost"
                          className={cn(
                            "w-full justify-start text-left h-auto py-3 px-4 rounded-none bg-white/5 hover:bg-white/15 hover:text-white dark:hover:bg-white/15 dark:hover:text-white text-white transition-colors",
                            isCurrent &&
                              "bg-white/25 hover:bg-white/30 dark:hover:bg-white/30 font-bold",
                          )}
                          onClick={() => {
                            onJumpTo(match.chapterIndex, match.sceneIndex);
                            setIsTopChapterMenuOpen(false);
                          }}
                        >
                          <div className="flex flex-col min-w-0 flex-1">
                            <span className="text-[10px] font-sans opacity-60 mb-0.5 truncate tabular-nums leading-tight">
                              {match.kind === "chapter"
                                ? `Chapter ${match.chapterNumber}`
                                : `Chapter ${match.chapterNumber} · Scene ${match.sceneIndex} · ${match.chapterTitle}`}
                            </span>
                            <span className="text-base leading-snug md:text-sm font-serif font-medium line-clamp-2 md:truncate">
                              {renderHighlighted(title, chapterQuery)}
                            </span>
                          </div>
                        </Button>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="p-2 space-y-1">
                  {chapters.map((chapter, index) => (
                    <Button
                      key={chapter.id}
                      variant="ghost"
                      className={cn(
                        "w-full justify-start text-left h-auto py-3 px-4 rounded-none bg-white/5 hover:bg-white/15 hover:text-white dark:hover:bg-white/15 dark:hover:text-white text-white transition-colors",
                        index === currentChapterIndex &&
                          "bg-white/25 hover:bg-white/30 dark:hover:bg-white/30 font-bold top-chapter-selected",
                      )}
                      onClick={() => {
                        onSelectChapter(index);
                      }}
                    >
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="text-[10px] uppercase tracking-wider md:tracking-widest opacity-55 mb-0.5 leading-tight tabular-nums">
                          Chapter {chapter?.id || index + 1}
                        </span>
                        <span className="text-base leading-snug md:text-sm font-serif font-medium line-clamp-2 md:truncate">
                          {chapter.title}
                        </span>
                      </div>
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Opened Scene Dropdown Menu (rendered outside overflow-x-auto strip to prevent clipping) */}
      <AnimatePresence>
        {isTopSceneMenuOpen && (
          <motion.div
            ref={sceneMenuRef}
            initial={{ opacity: 0, y: -10, x: sceneAnchorLeft }}
            animate={{
              opacity: 1,
              y: 0,
              x: sceneAnchorLeft + sceneMenuDragX,
            }}
            exit={{
              opacity: 0,
              y: -10,
              x: sceneAnchorLeft + sceneMenuDragX,
            }}
            transition={{
              opacity: { duration: 0.15 },
              y: { duration: 0.15 },
              x: { duration: 0 },
            }}
            onMouseDown={handleSceneMenuMouseDown}
            onClickCapture={(e) => {
              if (didDragMenuRef.current) {
                e.preventDefault();
                e.stopPropagation();
                didDragMenuRef.current = false;
              }
            }}
            className={cn(
              "absolute top-full left-0 mt-2 w-[90vw] sm:w-[576px] bg-[#1a1a1a] shadow-2xl border border-white/20 overflow-hidden z-[100]",
              sceneBounds.overflowRight > 0 &&
                "cursor-grab active:cursor-grabbing select-none",
            )}
          >
            {/* Mobile Header Bar with Prominent Close Button */}
            <div className="sm:hidden flex items-center justify-between px-3 py-2 bg-[#141414] border-b border-white/15">
              <span className="text-[11px] font-semibold uppercase tracking-widest text-white/80">
                Select Scene
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsTopSceneMenuOpen(false);
                }}
                aria-label="Close scene list"
                className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-semibold border border-white/20 bg-white/10 text-white active:bg-white/20 touch-manipulation cursor-pointer transition-colors"
              >
                <span>Close</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {sceneBounds.overflowRight > 0 && (
              <div className="flex items-center justify-between px-3 py-1.5 bg-white/5 border-b border-white/10 text-[11px] text-white/60 select-none md:hidden">
                <span>Drag horizontally to view full menu</span>
                <MoveHorizontal className="w-3.5 h-3.5 text-white/50 shrink-0" />
              </div>
            )}

            {/* Quick Jump Search Input */}
            <div
              data-quick-jump-input="true"
              className="p-2 border-b border-white/15 bg-[#141414]"
            >
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-white/45 absolute left-3 pointer-events-none" />
                <input
                  ref={sceneInputRef}
                  type="text"
                  value={sceneQuery}
                  onChange={(e) => setSceneQuery(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") {
                      if (sceneQuery) {
                        setSceneQuery("");
                      } else {
                        setIsTopSceneMenuOpen(false);
                      }
                    } else if (
                      e.key === "Enter" &&
                      sceneQuery.trim() &&
                      sceneSearchMatches.length > 0
                    ) {
                      e.preventDefault();
                      const first = sceneSearchMatches[0];
                      onJumpTo(first.chapterIndex, first.sceneIndex);
                      setIsTopSceneMenuOpen(false);
                    }
                  }}
                  placeholder="Quick Jump: Search scenes or chapters..."
                  aria-label="Quick Jump scenes or chapters"
                  className="w-full h-9 pl-8 pr-8 bg-white/8 border border-white/15 focus:border-amber-400/60 text-white placeholder:text-white/45 text-xs font-sans outline-none transition-colors"
                />
                {sceneQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSceneQuery("");
                      sceneInputRef.current?.focus();
                    }}
                    title="Clear search (Esc)"
                    aria-label="Clear search"
                    className="absolute right-2 p-1 text-white/50 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="relative max-h-72 overflow-y-auto custom-scrollbar-light">
              {sceneQuery.trim() ? (
                <div className="p-2 space-y-1">
                  {sceneSearchMatches.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs font-sans text-white/50">
                      No scenes or chapters matching &ldquo;{sceneQuery}&rdquo;
                    </div>
                  ) : (
                    sceneSearchMatches.map((match) => {
                      const isCurrent =
                        match.kind === "chapter"
                          ? match.chapterIndex === currentChapterIndex &&
                            currentSceneIndex === 0
                          : match.chapterIndex === currentChapterIndex &&
                            match.sceneIndex === currentSceneIndex;
                      const title =
                        match.kind === "chapter"
                          ? match.chapterTitle
                          : match.sceneTitle || "";
                      return (
                        <Button
                          key={match.id}
                          variant="ghost"
                          className={cn(
                            "w-full justify-start text-left h-auto py-3 px-4 rounded-none bg-white/5 hover:bg-white/15 hover:text-white dark:hover:bg-white/15 dark:hover:text-white text-white transition-colors",
                            isCurrent &&
                              "bg-white/25 hover:bg-white/30 dark:hover:bg-white/30 font-bold",
                          )}
                          onClick={() => {
                            onJumpTo(match.chapterIndex, match.sceneIndex);
                            setIsTopSceneMenuOpen(false);
                          }}
                        >
                          <div className="flex flex-col min-w-0 flex-1">
                            <span className="text-[10px] font-sans opacity-60 mb-0.5 truncate tabular-nums leading-tight">
                              {match.kind === "chapter"
                                ? `Chapter ${match.chapterNumber}`
                                : `Chapter ${match.chapterNumber} · Scene ${match.sceneIndex} · ${match.chapterTitle}`}
                            </span>
                            <span className="text-base leading-snug md:text-sm font-serif font-medium line-clamp-2 md:truncate">
                              {renderHighlighted(title, sceneQuery)}
                            </span>
                          </div>
                        </Button>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="p-2 space-y-1">
                  {currentChapter.scenes.map((scene, index) => (
                    <Button
                      key={scene.id}
                      variant="ghost"
                      className={cn(
                        "w-full justify-start text-left h-auto py-3 px-4 rounded-none bg-white/5 hover:bg-white/15 hover:text-white dark:hover:bg-white/15 dark:hover:text-white text-white transition-colors",
                        index === currentSceneIndex &&
                          "bg-white/25 hover:bg-white/30 dark:hover:bg-white/30 font-bold top-scene-selected",
                      )}
                      onClick={() => {
                        onSelectScene(index);
                      }}
                    >
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="text-[10px] uppercase tracking-wider md:tracking-widest opacity-55 mb-0.5 leading-tight tabular-nums">
                          Scene {index}
                        </span>
                        <span className="text-base leading-snug md:text-sm font-serif font-medium line-clamp-2 md:truncate">
                          {scene.title}
                        </span>
                      </div>
                    </Button>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
