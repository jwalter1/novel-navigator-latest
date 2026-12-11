import { motion } from 'motion/react';
import { X, CheckCircle2, Circle, Trash2, AlertCircle, RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { getSceneCompletion, getChapterCompletion, getBookCompletion, markChapterComplete, markNovelComplete, resetChapterProgress, subscribeToProgress } from '../services/progressService';
import { cn } from '@/lib/utils';
import { Chapter, BookVersion } from '../types';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

import { useState, useEffect, useMemo } from 'react';


interface ProgressViewProps {
  novelId: string;
  chapters: Chapter[];
  version?: BookVersion;
  uid?: string;
  isDarkMode?: boolean;
  hideChapterNumbering?: boolean;
  onClose: () => void;
  onJumpTo: (chapterIndex: number, sceneIndex: number) => void;
  onReset: () => void;
}

export function ProgressView({
  novelId,
  chapters,
  version,
  uid,
  isDarkMode = true,
  onClose,
  onJumpTo,
  onReset,
}: ProgressViewProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(true);
  const [isConfirmingReset, setIsConfirmingReset] = useState(false);
  const [isConfirmingComplete, setIsConfirmingComplete] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showIncompleteOnly, setShowIncompleteOnly] = useState(false);
  const [statsVersion, setForceUpdate] = useState(0);

  useEffect(() => {
    const unsubProgress = subscribeToProgress(() => {
      setForceUpdate(prev => prev + 1);
    });
    return () => {
      unsubProgress();
    };
  }, []);

  const bookCompletion = getBookCompletion(novelId, chapters, version);

  const { filteredChapters, incompleteScenesCount } = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    let incompleteCount = 0;
    const result: Array<{
      chapter: Chapter;
      cIdx: number;
      chapterPercent: number;
      scenes: Array<{
        scene: Chapter['scenes'][number];
        sIdx: number;
        scenePercent: number;
      }>;
    }> = [];

    chapters.forEach((chapter, cIdx) => {
      const chapterMatches = query ? chapter.title.toLowerCase().includes(query) : true;
      const matchedScenes: Array<{
        scene: Chapter['scenes'][number];
        sIdx: number;
        scenePercent: number;
      }> = [];

      chapter.scenes.forEach((scene, sIdx) => {
        const scenePercent = getSceneCompletion(
          novelId,
          cIdx,
          sIdx,
          scene.dialogue.length,
          version,
          scene.dialogue,
        );
        const isIncomplete = scenePercent < 100;
        if (isIncomplete) {
          incompleteCount += 1;
        }

        if (showIncompleteOnly && !isIncomplete) {
          return;
        }

        if (!query || chapterMatches || scene.title.toLowerCase().includes(query)) {
          matchedScenes.push({ scene, sIdx, scenePercent });
        }
      });

      if (matchedScenes.length > 0 || (!showIncompleteOnly && chapter.scenes.length === 0 && chapterMatches)) {
        result.push({
          chapter,
          cIdx,
          chapterPercent: getChapterCompletion(novelId, cIdx, chapters, version),
          scenes: matchedScenes,
        });
      }
    });

    return { filteredChapters: result, incompleteScenesCount: incompleteCount };
  }, [chapters, novelId, version, searchQuery, showIncompleteOnly, statsVersion]);

  const getCompletionColor = (percent: number) => {
    if (isDarkMode) {
      if (percent === 0) return 'bg-[#2a231c] text-[#9c9284] border-[#383027]';
      if (percent < 25) return 'bg-red-950/60 text-red-300 border-red-800/60';
      if (percent < 50) return 'bg-orange-950/60 text-orange-300 border-orange-800/60';
      if (percent < 75) return 'bg-amber-950/60 text-amber-300 border-amber-800/60';
      if (percent < 100) return 'bg-sky-950/60 text-sky-300 border-sky-800/60';
      return 'bg-emerald-950/60 text-emerald-300 border-emerald-800/60';
    }
    if (percent === 0) return 'bg-[#c8af89] text-gray-400';
    if (percent < 25) return 'bg-red-100 text-red-600 border-red-200';
    if (percent < 50) return 'bg-orange-100 text-orange-600 border-orange-200';
    if (percent < 75) return 'bg-yellow-100 text-yellow-600 border-yellow-200';
    if (percent < 100) return 'bg-blue-100 text-blue-600 border-blue-200';
    return 'bg-green-100 text-green-600 border-green-200';
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className={cn(
        "fixed inset-0 z-[100] bg-black/65 backdrop-blur-md flex items-center justify-center modal-safe-backdrop",
        isMaximized && "modal-maximized-backdrop",
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={onClose}
    >
      <Card
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "w-full max-w-4xl h-[85vh] max-h-[var(--modal-safe-max-h)] shadow-2xl flex flex-col overflow-hidden relative min-h-0 transition-colors",
          isDarkMode
            ? "bg-[#191613] text-[#ece6dd] border border-[#3d342b]"
            : "bg-[#fdfcfb] text-gray-900 border-none",
          isMaximized && "modal-maximized-panel",
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "p-3 md:py-3.5 md:px-4 border-b flex flex-col shrink-0 gap-2.5",
            isDarkMode
              ? "bg-[#1f1a16] border-[#352c23]"
              : "bg-white/50 border-[#b39770]",
          )}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className={cn(
                    "text-base md:text-lg font-serif font-bold truncate",
                    isDarkMode ? "text-[#ece6dd]" : "text-gray-900",
                  )}
                >
                  Reading Progress
                </h2>
                <div className="hidden md:block relative w-44 lg:w-52">
                  <Search className={cn("absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5", isDarkMode ? "text-[#9c9284]" : "text-gray-400")} />
                  <Input 
                    placeholder="Search chapters or scenes..."
                    className={cn(
                      "pl-8 h-7 focus:ring-amber-500 rounded-lg text-xs",
                      isDarkMode
                        ? "bg-[#141210] border-[#383027] text-[#ece6dd] placeholder:text-[#8c8173]"
                        : "bg-[#decaa9]/80 border-[#a4875e]",
                    )}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <div
                  role="group"
                  aria-label="Filter progress by completion"
                  className={cn(
                    "hidden md:inline-flex items-center rounded-lg border p-0.5 h-7 shrink-0",
                    isDarkMode
                      ? "bg-[#141210] border-[#383027]"
                      : "bg-[#c8af89]/80 border-[#a4875e]",
                  )}
                >
                  <button
                    type="button"
                    aria-pressed={!showIncompleteOnly}
                    onClick={() => setShowIncompleteOnly(false)}
                    className={cn(
                      "px-2 h-full rounded-md text-[11px] font-medium transition-colors cursor-pointer",
                      !showIncompleteOnly
                        ? isDarkMode
                          ? "bg-[#2c251e] text-[#ece6dd] shadow-sm"
                          : "bg-[#decaa9] text-gray-900 shadow-sm"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-gray-500 hover:text-gray-900",
                    )}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    aria-pressed={showIncompleteOnly}
                    onClick={() => setShowIncompleteOnly(true)}
                    className={cn(
                      "px-2 h-full rounded-md text-[11px] font-medium transition-colors inline-flex items-center gap-1 cursor-pointer tabular-nums",
                      showIncompleteOnly
                        ? isDarkMode
                          ? "bg-amber-950/70 text-amber-300 shadow-sm"
                          : "bg-[#d5bb90] text-amber-800 shadow-sm"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-gray-500 hover:text-gray-900",
                    )}
                  >
                    <span>Incomplete</span>
                    <span className="opacity-75 text-[10px]">({incompleteScenesCount})</span>
                  </button>
                </div>
              </div>
              <div className="flex flex-row items-center gap-2 mt-1">
                {version && (
                  <Badge
                    variant="outline"
                    className={cn(
                      "uppercase tracking-widest text-[9px] h-4.5 py-0 px-1 font-bold",
                      isDarkMode
                        ? "border-[#383027] text-[#b8afa2]"
                        : "border-[#a4875e] text-gray-400",
                    )}
                  >
                    {version}
                  </Badge>
                )}
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={cn("text-[11px] font-medium", isDarkMode ? "text-[#a89b8b]" : "text-gray-500")}>
                    Overall Progress:
                  </span>
                  <span className={cn("text-xs font-bold tabular-nums", isDarkMode ? "text-[#e3b567]" : "text-[#9c6b27]")}>
                    {bookCompletion}%
                  </span>
                </div>
              </div>
            </div>
            
            <div className="flex items-center gap-1.5 shrink-0">
              {isConfirmingReset ? (
                <div
                  className={cn(
                    "flex items-center gap-2 p-1 px-2 border rounded-md",
                    isDarkMode
                      ? "bg-red-950/50 border-red-800/60"
                      : "bg-red-50 border-red-200",
                  )}
                >
                  <AlertCircle className="w-3.5 h-3.5 text-red-500 animate-bounce" />
                  <span className={cn("text-[9px] font-bold uppercase hidden sm:inline", isDarkMode ? "text-red-300" : "text-red-700")}>
                    Reset?
                  </span>
                  <Button 
                    variant="destructive" 
                    size="sm" 
                    className="h-6 text-[9px] px-2 uppercase tracking-wider font-bold"
                    onClick={() => {
                      onReset();
                      setIsConfirmingReset(false);
                    }}
                  >
                    Yes
                  </Button>
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className={cn("h-6 text-[9px] px-1.5 uppercase tracking-wider", isDarkMode ? "text-[#a89b8b] hover:text-white" : "text-gray-400")}
                    onClick={() => setIsConfirmingReset(false)}
                  >
                    No
                  </Button>
                </div>
              ) : isConfirmingComplete ? (
                <div
                  className={cn(
                    "flex items-center gap-2 p-1 px-2 border rounded-md",
                    isDarkMode
                      ? "bg-emerald-950/50 border-emerald-800/60"
                      : "bg-emerald-50 border-emerald-200",
                  )}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className={cn("text-[9px] font-bold uppercase hidden sm:inline", isDarkMode ? "text-emerald-300" : "text-emerald-700")}>
                    Complete all?
                  </span>
                  <Button
                    variant="default"
                    size="sm"
                    className="h-6 text-[9px] px-2 uppercase tracking-wider font-bold bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => {
                      markNovelComplete(novelId, chapters, uid, version);
                      setIsConfirmingComplete(false);
                    }}
                  >
                    Yes
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn("h-6 text-[9px] px-1.5 uppercase tracking-wider", isDarkMode ? "text-[#a89b8b] hover:text-white" : "text-gray-400")}
                    onClick={() => setIsConfirmingComplete(false)}
                  >
                    No
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Button 
                    variant="outline" 
                    size="sm"
                    className={cn(
                      "h-7 text-[9px] uppercase tracking-widest gap-1 px-2 font-bold",
                      isDarkMode
                        ? "bg-emerald-950/40 text-emerald-300 border-emerald-800/60 hover:bg-emerald-900/50 hover:text-emerald-200"
                        : "text-green-600 border-green-200 hover:bg-green-50 hover:text-green-700 hover:border-green-300",
                    )}
                    onClick={() => setIsConfirmingComplete(true)}
                    disabled={bookCompletion === 100}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Complete All
                  </Button>
                  <Button 
                    variant="outline" 
                    size="sm"
                    className={cn(
                      "h-7 text-[9px] uppercase tracking-widest gap-1 px-2 font-bold",
                      isDarkMode
                        ? "bg-red-950/40 text-red-300 border-red-800/60 hover:bg-red-900/50 hover:text-red-200"
                        : "text-red-500 border-red-200 hover:bg-red-50 hover:text-red-700 hover:border-red-300",
                    )}
                    onClick={() => setIsConfirmingReset(true)}
                  >
                    <Trash2 className="w-3 h-3" />
                    Reset All
                  </Button>
                </div>
              )}
              <ModalMaximizeButton
                isMaximized={isMaximized}
                onToggle={toggleMaximize}
                className={cn(
                  "rounded-full w-7 h-7 shrink-0",
                  isDarkMode
                    ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                    : "hover:bg-[#bca076] text-gray-500",
                )}
                iconClassName="w-3.5 h-3.5"
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className={cn(
                  "rounded-full w-7 h-7 shrink-0",
                  isDarkMode
                    ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                    : "hover:bg-[#bca076] text-gray-500",
                )}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>
          {/* Mobile Search & Filter */}
          <div className="md:hidden flex items-center gap-2 w-full mt-0.5">
            <div className="relative flex-1 min-w-0">
              <Search className={cn("absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5", isDarkMode ? "text-[#9c9284]" : "text-gray-400")} />
              <Input 
                placeholder="Search chapters or scenes..."
                className={cn(
                  "pl-8 h-8 focus:ring-amber-500 rounded-lg text-xs",
                  isDarkMode
                    ? "bg-[#141210] border-[#383027] text-[#ece6dd] placeholder:text-[#8c8173]"
                    : "bg-[#decaa9]/80 border-[#a4875e]",
                )}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div
              role="group"
              aria-label="Filter progress by completion"
              className={cn(
                "inline-flex items-center rounded-lg border p-0.5 h-8 shrink-0",
                isDarkMode
                  ? "bg-[#141210] border-[#383027]"
                  : "bg-[#c8af89]/80 border-[#a4875e]",
              )}
            >
              <button
                type="button"
                aria-pressed={!showIncompleteOnly}
                onClick={() => setShowIncompleteOnly(false)}
                className={cn(
                  "px-2 h-full rounded-md text-[11px] font-medium transition-colors cursor-pointer",
                  !showIncompleteOnly
                    ? isDarkMode
                      ? "bg-[#2c251e] text-[#ece6dd] shadow-sm"
                      : "bg-[#decaa9] text-gray-900 shadow-sm"
                    : isDarkMode
                      ? "text-[#9c9284] hover:text-[#ece6dd]"
                      : "text-gray-500 hover:text-gray-900",
                )}
              >
                All
              </button>
              <button
                type="button"
                aria-pressed={showIncompleteOnly}
                onClick={() => setShowIncompleteOnly(true)}
                className={cn(
                  "px-2 h-full rounded-md text-[11px] font-medium transition-colors inline-flex items-center gap-1 cursor-pointer tabular-nums",
                  showIncompleteOnly
                    ? isDarkMode
                      ? "bg-amber-950/70 text-amber-300 shadow-sm"
                      : "bg-[#d5bb90] text-amber-800 shadow-sm"
                    : isDarkMode
                      ? "text-[#9c9284] hover:text-[#ece6dd]"
                      : "text-gray-500 hover:text-gray-900",
                )}
              >
                <span>Incomplete</span>
                <span className="opacity-75 text-[10px]">({incompleteScenesCount})</span>
              </button>
            </div>
          </div>
        </div>

        {/* Content */}
        <div
          className={cn(
            "flex-1 overflow-y-auto min-h-0 touch-auto",
            isDarkMode ? "sidebar-scrollbar-dark bg-[#141210]" : "custom-scrollbar bg-white/30",
          )}
        >
          <div className="p-3 md:p-4 space-y-3.5">
            <div className="grid gap-3.5">
            {filteredChapters.length === 0 ? (
              <div className={cn("flex flex-col items-center justify-center py-16 text-center px-4", isDarkMode ? "text-[#9c9284]" : "text-gray-400")}>
                {searchQuery.trim() ? (
                  <>
                    <Search className="w-10 h-10 mb-2 opacity-20" />
                    <p className="text-sm font-serif">
                      {showIncompleteOnly
                        ? `No incomplete results found for "${searchQuery}"`
                        : `No results found for "${searchQuery}"`}
                    </p>
                    <div className="flex items-center gap-3 mt-1">
                      <Button 
                        variant="link" 
                        className={cn("text-xs", isDarkMode ? "text-amber-400 hover:text-amber-300" : "text-amber-600 hover:text-amber-700")}
                        onClick={() => setSearchQuery('')}
                      >
                        Clear search
                      </Button>
                      {showIncompleteOnly && (
                        <Button
                          variant="link"
                          className={cn("text-xs", isDarkMode ? "text-amber-400 hover:text-amber-300" : "text-amber-600 hover:text-amber-700")}
                          onClick={() => setShowIncompleteOnly(false)}
                        >
                          Show all
                        </Button>
                      )}
                    </div>
                  </>
                ) : showIncompleteOnly ? (
                  <>
                    <CheckCircle2 className={cn("w-10 h-10 mb-2", isDarkMode ? "text-emerald-400/70" : "text-emerald-500/70")} />
                    <p className={cn("text-sm font-serif", isDarkMode ? "text-[#ece6dd]" : "text-gray-700")}>
                      All chapters and scenes are complete!
                    </p>
                    <Button
                      variant="link"
                      className={cn("text-xs mt-1", isDarkMode ? "text-amber-400 hover:text-amber-300" : "text-amber-600 hover:text-amber-700")}
                      onClick={() => setShowIncompleteOnly(false)}
                    >
                      Show all chapters
                    </Button>
                  </>
                ) : (
                  <p className="text-sm font-serif">No chapters available</p>
                )}
              </div>
            ) : (
              filteredChapters.map(({ chapter, cIdx, chapterPercent, scenes }) => {
                return (
                  <div key={chapter.id} className="space-y-1.5">
                    {/* Consistent Sticky Header */}
                    <div
                      className={cn(
                        "flex flex-row items-center justify-between sticky top-0 backdrop-blur-sm py-1 z-10 border-b gap-3",
                        isDarkMode
                          ? "bg-[#141210]/95 border-[#2c251e]"
                          : "bg-[#fdfcfb]/95 border-[#b39770]/50",
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex flex-col min-w-0">
                          <span className={cn("text-[9px] uppercase tracking-widest font-bold leading-none", isDarkMode ? "text-amber-500/80" : "text-[#d4c5b0]")}>
                            Chapter {cIdx + 1}
                          </span>
                          <h3 className={cn("text-sm font-serif font-bold truncate mt-0.5", isDarkMode ? "text-[#ece6dd]" : "text-gray-800")}>
                            {chapter.title}
                          </h3>
                        </div>
                        <Badge className={cn("font-bold text-[9px] px-1.5 py-0 h-4 md:h-4.5 shrink-0", getCompletionColor(chapterPercent))}>
                          {chapterPercent}%
                        </Badge>
                      </div>
                      
                      <div className="flex items-center gap-1.5 shrink-0">
                        {chapterPercent < 100 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className={cn(
                              "h-6 text-[9px] uppercase tracking-wider gap-1 px-1.5 border border-transparent",
                              isDarkMode
                                ? "text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/60 hover:border-emerald-800/60"
                                : "text-green-600 hover:text-green-700 hover:bg-green-50/70 hover:border-green-100",
                            )}
                            onClick={() => {
                              markChapterComplete(novelId, cIdx, chapter, uid, version, chapters);
                            }}
                          >
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span className="hidden sm:inline">Complete</span>
                          </Button>
                        )}
                        {chapterPercent > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className={cn(
                              "h-6 text-[9px] uppercase tracking-wider gap-1 px-1.5 border border-transparent",
                              isDarkMode
                                ? "text-red-400 hover:text-red-300 hover:bg-red-950/60 hover:border-red-800/60"
                                : "text-red-500 hover:text-red-700 hover:bg-red-50/70 hover:border-red-100",
                            )}
                            onClick={() => {
                              resetChapterProgress(novelId, cIdx, chapter, uid, version, chapters);
                            }}
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span className="hidden sm:inline">Reset</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    <div
                      className={cn(
                        "grid gap-1.5",
                        isMaximized
                          ? "grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7"
                          : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5",
                      )}
                    >
                      {scenes.map(({ scene, sIdx, scenePercent }) => {
                        return (
                          <motion.button
                            key={scene.id}
                            whileHover={{ scale: 1.01 }}
                            whileTap={{ scale: 0.99 }}
                            onClick={() => onJumpTo(cIdx, sIdx)}
                            title={`Scene ${sIdx}: ${scene.title} (${scenePercent}%)`}
                            className={cn(
                              "px-2 py-1.5 rounded-md border text-left transition-all duration-150 flex items-center gap-1.5 h-8 group relative overflow-hidden cursor-pointer",
                              isDarkMode
                                ? scenePercent === 100
                                  ? "bg-emerald-950/30 border-emerald-800/50 hover:border-emerald-700"
                                  : scenePercent > 0
                                    ? "bg-sky-950/30 border-sky-800/50 hover:border-sky-700"
                                    : "bg-[#211c18] border-[#352c23] hover:border-[#524538]"
                                : scenePercent === 100
                                  ? "bg-green-50/60 border-green-200 hover:border-green-300"
                                  : scenePercent > 0
                                    ? "bg-blue-50/60 border-blue-200 hover:border-blue-300"
                                    : "bg-[#decaa9] border-[#a4875e]/80 hover:border-gray-300"
                            )}
                          >
                            {/* Horizontal Slim Progress Bar Line at Very Bottom */}
                            <div className={cn("absolute bottom-0 left-0 h-[2px] w-full", isDarkMode ? "bg-[#2e2822]" : "bg-[#c8af89]/70")}>
                              <div
                                className={cn(
                                  "h-full transition-all duration-500",
                                  scenePercent === 100 ? "bg-green-500" : "bg-blue-500"
                                )}
                                style={{ width: `${scenePercent}%` }}
                              />
                            </div>

                            <span className="shrink-0 flex items-center justify-center w-3">
                              {scenePercent === 100 ? (
                                <CheckCircle2 className="w-2.5 h-2.5 text-green-500" />
                              ) : scenePercent > 0 ? (
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse animate-duration-1000" />
                              ) : (
                                <Circle className={cn("w-2.5 h-2.5", isDarkMode ? "text-[#4a3f35]" : "text-gray-300")} />
                              )}
                            </span>

                            <span
                              className={cn(
                                "text-[9px] font-bold tabular-nums shrink-0",
                                isDarkMode ? "text-[#8f8476]" : "text-gray-400",
                              )}
                            >
                              {sIdx}
                            </span>

                            <span
                              className={cn(
                                "text-[11px] font-medium truncate leading-none min-w-0 flex-1",
                                isDarkMode
                                  ? "text-[#dfd7ca] group-hover:text-white"
                                  : "text-gray-700 group-hover:text-gray-900",
                              )}
                            >
                              {scene.title}
                            </span>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
            </div>
          </div>
        </div>

        {/* Legend */}
        <div
          className={cn(
            "p-2.5 border-t flex items-center justify-center gap-5 text-[9px] font-bold tracking-wider uppercase shrink-0",
            isDarkMode ? "bg-[#1f1a16] border-[#352c23]" : "bg-[#d7c09c] border-[#b39770]",
          )}
        >
          <div className="flex items-center gap-1.5">
            <div className={cn("w-2.5 h-2.5 rounded-full", isDarkMode ? "bg-[#5c5042]" : "bg-gray-300")} />
            <span className={isDarkMode ? "text-[#b8afa2]" : "text-gray-500"}>Not Started</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full bg-blue-400 animate-pulse" />
            <span className={isDarkMode ? "text-[#b8afa2]" : "text-gray-500"}>In Progress</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full bg-green-500" />
            <span className={isDarkMode ? "text-[#b8afa2]" : "text-gray-500"}>Completed</span>
          </div>
        </div>
      </Card>
    </motion.div>
  );
}
