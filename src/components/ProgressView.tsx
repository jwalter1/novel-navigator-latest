import { motion } from 'motion/react';
import { X, CheckCircle2, Circle, Trash2, AlertCircle, RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { getSceneCompletion, getChapterCompletion, getBookCompletion, markChapterComplete, markNovelComplete, resetChapterProgress, subscribeToProgress } from '../services/progressService';
import { cn } from '@/lib/utils';
import { Chapter, BookVersion } from '../types';
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import { useLanguage } from '../contexts/LanguageContext';
import { useNovelOutlineTranslation } from '../hooks/useTranslatedTexts';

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
  const { t } = useLanguage();
  const tr = useNovelOutlineTranslation({
    chapters,
    enabled: true,
    includeAllChapters: true,
  });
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
    if (percent === 0) return 'bg-[#efe7d8] text-[#7a6650] border-[#ddd0bc]';
    if (percent < 25) return 'bg-[#faece8] text-[#a33d2e] border-[#e8c6be]';
    if (percent < 50) return 'bg-[#fbf0e1] text-[#a45a1a] border-[#ead0ad]';
    if (percent < 75) return 'bg-[#faf4dc] text-[#8c6412] border-[#e6d59e]';
    if (percent < 100) return 'bg-[#e9f1f7] text-[#2b5f87] border-[#bdd4e5]';
    return 'bg-[#e8f3ea] text-[#256039] border-[#b7d6be]';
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
            : "bg-[#faf6ee] text-[#2a1f14] border border-[#ddd0bc]",
          isMaximized && "modal-maximized-panel",
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "p-3 md:py-3.5 md:px-4 border-b flex flex-col shrink-0 gap-2.5",
            isDarkMode
              ? "bg-[#1f1a16] border-[#352c23]"
              : "bg-[#f4ede0] border-[#dfd2be]",
          )}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className={cn(
                    "text-base md:text-lg font-serif font-bold truncate",
                    isDarkMode ? "text-[#ece6dd]" : "text-[#24190e]",
                  )}
                >
                  Reading Progress
                </h2>
                <div className="hidden md:block relative w-44 lg:w-52">
                  <Search className={cn("absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5", isDarkMode ? "text-[#9c9284]" : "text-[#8d765c]")} />
                  <Input 
                    placeholder="Search chapters or scenes..."
                    className={cn(
                      "pl-8 h-7 focus:ring-amber-500 rounded-lg text-xs",
                      isDarkMode
                        ? "bg-[#141210] border-[#383027] text-[#ece6dd] placeholder:text-[#8c8173]"
                        : "bg-[#fcfaf5] border-[#d8cab4] text-[#2a1f14] placeholder:text-[#9b866d] focus-visible:border-[#b08346]",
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
                      : "bg-[#eae0cf] border-[#d8cab4]",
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
                          : "bg-[#fdfbf7] text-[#2a1f14] shadow-xs"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-[#725d46] hover:text-[#2a1f14]",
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
                          : "bg-[#fdfbf7] text-[#8f5616] shadow-xs"
                        : isDarkMode
                          ? "text-[#9c9284] hover:text-[#ece6dd]"
                          : "text-[#725d46] hover:text-[#2a1f14]",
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
                      "uppercase tracking-widest text-[9px] h-4.5 py-0 px-1.5 font-bold",
                      isDarkMode
                        ? "border-[#383027] text-[#b8afa2]"
                        : "border-[#d6c6ad] bg-[#efe5d4] text-[#6d563c]",
                    )}
                  >
                    {version}
                  </Badge>
                )}
                <div className="flex items-center gap-2 min-w-0 flex-1 max-w-[230px]">
                  <span className={cn("text-[11px] font-medium shrink-0", isDarkMode ? "text-[#a89b8b]" : "text-[#735d44]")}>
                    Overall:
                  </span>
                  <div
                    className={cn(
                      "h-1.5 flex-1 rounded-full overflow-hidden",
                      isDarkMode ? "bg-[#2c251e]" : "bg-[#e3d7c3]",
                    )}
                  >
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500",
                        bookCompletion === 100
                          ? isDarkMode
                            ? "bg-emerald-500"
                            : "bg-[#2f7d4b]"
                          : isDarkMode
                            ? "bg-amber-400"
                            : "bg-gradient-to-r from-[#b87d32] to-[#9a631f]",
                      )}
                      style={{ width: `${bookCompletion}%` }}
                    />
                  </div>
                  <span className={cn("text-xs font-bold tabular-nums shrink-0", isDarkMode ? "text-[#e3b567]" : "text-[#9a631f]")}>
                    {bookCompletion}%
                  </span>
                </div>
              </div>
            </div>
            
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="hidden sm:flex items-center gap-1.5">
                {isConfirmingReset ? (
                  <div
                    className={cn(
                      "flex items-center gap-2 p-1 px-2 border rounded-md",
                      isDarkMode
                        ? "bg-red-950/50 border-red-800/60"
                        : "bg-[#f9ece9] border-[#e3bdb6]",
                    )}
                  >
                    <AlertCircle className={cn("w-3.5 h-3.5 animate-bounce", isDarkMode ? "text-red-500" : "text-[#a8382f]")} />
                    <span className={cn("text-[9px] font-bold uppercase", isDarkMode ? "text-red-300" : "text-[#8e2d25]")}>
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
                      className={cn("h-6 text-[9px] px-1.5 uppercase tracking-wider", isDarkMode ? "text-[#a89b8b] hover:text-white" : "text-[#6b5640] hover:text-[#2a1f14]")}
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
                        : "bg-[#ebf3ea] border-[#b7d3b9]",
                    )}
                  >
                    <CheckCircle2 className={cn("w-3.5 h-3.5 shrink-0", isDarkMode ? "text-emerald-500" : "text-[#2d7446]")} />
                    <span className={cn("text-[9px] font-bold uppercase", isDarkMode ? "text-emerald-300" : "text-[#235c37]")}>
                      Complete all?
                    </span>
                    <Button
                      variant="default"
                      size="sm"
                      className={cn(
                        "h-6 text-[9px] px-2 uppercase tracking-wider font-bold text-white",
                        isDarkMode ? "bg-emerald-600 hover:bg-emerald-700" : "bg-[#2f7d4b] hover:bg-[#26673d]",
                      )}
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
                      className={cn("h-6 text-[9px] px-1.5 uppercase tracking-wider", isDarkMode ? "text-[#a89b8b] hover:text-white" : "text-[#6b5640] hover:text-[#2a1f14]")}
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
                          : "bg-[#edf4ec] text-[#285e3a] border-[#bdd5be] hover:bg-[#e1eee0] hover:text-[#1f4d2f] hover:border-[#9fc2a2]",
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
                          : "bg-[#fbf0ee] text-[#9b352c] border-[#e6c3bc] hover:bg-[#f6e3df] hover:text-[#7f261e] hover:border-[#d9a89f]",
                      )}
                      onClick={() => setIsConfirmingReset(true)}
                    >
                      <Trash2 className="w-3 h-3" />
                      Reset All
                    </Button>
                  </div>
                )}
              </div>
              <ModalMaximizeButton
                isMaximized={isMaximized}
                onToggle={toggleMaximize}
                className={cn(
                  "rounded-full w-8 h-8 shrink-0",
                  isDarkMode
                    ? "text-[#bfb3a2] hover:text-white hover:bg-white/10"
                    : "text-[#6b5640] hover:text-[#2a1f14] hover:bg-[#e8dcc8]",
                )}
                iconClassName="w-3.5 h-3.5"
              />
              <ModalCloseButton
                onClick={onClose}
                isDarkMode={isDarkMode}
                shape="pill"
                ariaLabel="Close Reading Progress"
              />
            </div>
          </div>
          {/* Mobile Action Bar (Complete All / Reset All) */}
          <div className="sm:hidden flex items-center gap-2 w-full">
            {isConfirmingReset ? (
              <div
                className={cn(
                  "flex items-center justify-between gap-2 p-1.5 px-2.5 border rounded-lg w-full",
                  isDarkMode
                    ? "bg-red-950/50 border-red-800/60"
                    : "bg-[#f9ece9] border-[#e3bdb6]",
                )}
              >
                <span className={cn("text-xs font-semibold flex items-center gap-1.5", isDarkMode ? "text-red-300" : "text-[#8e2d25]")}>
                  <AlertCircle className={cn("w-3.5 h-3.5", isDarkMode ? "text-red-500" : "text-[#a8382f]")} />
                  Reset all progress?
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-7 text-[11px] px-2.5 font-bold"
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
                    className={cn("h-7 text-[11px] px-2", isDarkMode ? "text-[#a89b8b]" : "text-[#6b5640] hover:text-[#2a1f14]")}
                    onClick={() => setIsConfirmingReset(false)}
                  >
                    No
                  </Button>
                </div>
              </div>
            ) : isConfirmingComplete ? (
              <div
                className={cn(
                  "flex items-center justify-between gap-2 p-1.5 px-2.5 border rounded-lg w-full",
                  isDarkMode
                    ? "bg-emerald-950/50 border-emerald-800/60"
                    : "bg-[#ebf3ea] border-[#b7d3b9]",
                )}
              >
                <span className={cn("text-xs font-semibold flex items-center gap-1.5", isDarkMode ? "text-emerald-300" : "text-[#235c37]")}>
                  <CheckCircle2 className={cn("w-3.5 h-3.5", isDarkMode ? "text-emerald-500" : "text-[#2d7446]")} />
                  Mark entire book complete?
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="default"
                    size="sm"
                    className={cn(
                      "h-7 text-[11px] px-2.5 font-bold text-white",
                      isDarkMode ? "bg-emerald-600 hover:bg-emerald-700" : "bg-[#2f7d4b] hover:bg-[#26673d]",
                    )}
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
                    className={cn("h-7 text-[11px] px-2", isDarkMode ? "text-[#a89b8b]" : "text-[#6b5640] hover:text-[#2a1f14]")}
                    onClick={() => setIsConfirmingComplete(false)}
                  >
                    No
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "flex-1 h-8.5 text-[11px] uppercase tracking-wider gap-1.5 px-2.5 font-semibold rounded-lg",
                    isDarkMode
                      ? "bg-emerald-950/40 text-emerald-300 border-emerald-800/60 hover:bg-emerald-900/50"
                      : "bg-[#edf4ec] text-[#285e3a] border-[#bdd5be] hover:bg-[#e1eee0] hover:text-[#1f4d2f] disabled:opacity-50",
                  )}
                  onClick={() => setIsConfirmingComplete(true)}
                  disabled={bookCompletion === 100}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Complete All
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    "flex-1 h-8.5 text-[11px] uppercase tracking-wider gap-1.5 px-2.5 font-semibold rounded-lg",
                    isDarkMode
                      ? "bg-red-950/40 text-red-300 border-red-800/60 hover:bg-red-900/50"
                      : "bg-[#fbf0ee] text-[#9b352c] border-[#e6c3bc] hover:bg-[#f6e3df] hover:text-[#7f261e]",
                  )}
                  onClick={() => setIsConfirmingReset(true)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Reset All
                </Button>
              </>
            )}
          </div>
          {/* Mobile Search & Filter */}
          <div className="md:hidden flex items-center gap-2 w-full">
            <div className="relative flex-1 min-w-0">
              <Search className={cn("absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5", isDarkMode ? "text-[#9c9284]" : "text-[#8d765c]")} />
              <Input 
                placeholder="Search chapters or scenes..."
                className={cn(
                  "pl-8 h-8.5 focus:ring-amber-500 rounded-lg text-xs",
                  isDarkMode
                    ? "bg-[#141210] border-[#383027] text-[#ece6dd] placeholder:text-[#8c8173]"
                    : "bg-[#fcfaf5] border-[#d8cab4] text-[#2a1f14] placeholder:text-[#9b866d] focus-visible:border-[#b08346]",
                )}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <div
              role="group"
              aria-label="Filter progress by completion"
              className={cn(
                "inline-flex items-center rounded-lg border p-0.5 h-8.5 shrink-0",
                isDarkMode
                  ? "bg-[#141210] border-[#383027]"
                  : "bg-[#eae0cf] border-[#d8cab4]",
              )}
            >
              <button
                type="button"
                aria-pressed={!showIncompleteOnly}
                onClick={() => setShowIncompleteOnly(false)}
                className={cn(
                  "px-2.5 h-full rounded-md text-[11px] font-medium transition-colors cursor-pointer",
                  !showIncompleteOnly
                    ? isDarkMode
                      ? "bg-[#2c251e] text-[#ece6dd] shadow-sm"
                      : "bg-[#fdfbf7] text-[#2a1f14] shadow-xs"
                    : isDarkMode
                      ? "text-[#9c9284] hover:text-[#ece6dd]"
                      : "text-[#725d46] hover:text-[#2a1f14]",
                )}
              >
                All
              </button>
              <button
                type="button"
                aria-pressed={showIncompleteOnly}
                onClick={() => setShowIncompleteOnly(true)}
                className={cn(
                  "px-2.5 h-full rounded-md text-[11px] font-medium transition-colors inline-flex items-center gap-1 cursor-pointer tabular-nums",
                  showIncompleteOnly
                    ? isDarkMode
                      ? "bg-amber-950/70 text-amber-300 shadow-sm"
                      : "bg-[#fdfbf7] text-[#8f5616] shadow-xs"
                    : isDarkMode
                      ? "text-[#9c9284] hover:text-[#ece6dd]"
                      : "text-[#725d46] hover:text-[#2a1f14]",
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
            isDarkMode ? "sidebar-scrollbar-dark bg-[#141210]" : "custom-scrollbar bg-[#faf6ee]",
          )}
        >
          <div className="p-3 md:p-4 space-y-4">
            <div className="grid gap-4">
            {filteredChapters.length === 0 ? (
              <div className={cn("flex flex-col items-center justify-center py-16 text-center px-4", isDarkMode ? "text-[#9c9284]" : "text-[#857058]")}>
                {searchQuery.trim() ? (
                  <>
                    <Search className="w-10 h-10 mb-2 opacity-25" />
                    <p className="text-sm font-serif">
                      {showIncompleteOnly
                        ? `No incomplete results found for "${searchQuery}"`
                        : `No results found for "${searchQuery}"`}
                    </p>
                    <div className="flex items-center gap-3 mt-1">
                      <Button 
                        variant="link" 
                        className={cn("text-xs", isDarkMode ? "text-amber-400 hover:text-amber-300" : "text-[#9a631f] hover:text-[#7a4d16]")}
                        onClick={() => setSearchQuery('')}
                      >
                        Clear search
                      </Button>
                      {showIncompleteOnly && (
                        <Button
                          variant="link"
                          className={cn("text-xs", isDarkMode ? "text-amber-400 hover:text-amber-300" : "text-[#9a631f] hover:text-[#7a4d16]")}
                          onClick={() => setShowIncompleteOnly(false)}
                        >
                          Show all
                        </Button>
                      )}
                    </div>
                  </>
                ) : showIncompleteOnly ? (
                  <>
                    <CheckCircle2 className={cn("w-10 h-10 mb-2", isDarkMode ? "text-emerald-400/70" : "text-[#2f7d4b]/80")} />
                    <p className={cn("text-sm font-serif", isDarkMode ? "text-[#ece6dd]" : "text-[#3b2d1f]")}>
                      All chapters and scenes are complete!
                    </p>
                    <Button
                      variant="link"
                      className={cn("text-xs mt-1", isDarkMode ? "text-amber-400 hover:text-amber-300" : "text-[#9a631f] hover:text-[#7a4d16]")}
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
                  <div key={chapter.id} className="space-y-2">
                    {/* Consistent Sticky Header */}
                    <div
                      className={cn(
                        "flex flex-row items-center justify-between sticky top-0 backdrop-blur-sm py-1.5 z-10 border-b gap-3",
                        isDarkMode
                          ? "bg-[#141210]/95 border-[#2c251e]"
                          : "bg-[#faf6ee]/95 border-[#e3d7c3]",
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex flex-col min-w-0">
                          <span className={cn("text-[9px] uppercase tracking-widest font-bold leading-none", isDarkMode ? "text-amber-500/80" : "text-[#966a35]")}>
                            {t('chapter')} {cIdx + 1}
                          </span>
                          <h3 className={cn("text-sm font-serif font-bold truncate mt-0.5", isDarkMode ? "text-[#ece6dd]" : "text-[#251b11]")}>
                            {tr(chapter.title)}
                          </h3>
                        </div>
                        <Badge className={cn("font-bold text-[9px] px-1.5 py-0 h-4 md:h-4.5 shrink-0 border", getCompletionColor(chapterPercent))}>
                          {chapterPercent}%
                        </Badge>
                      </div>
                      
                      <div className="flex items-center gap-1.5 shrink-0">
                        {chapterPercent < 100 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className={cn(
                              "h-6.5 text-[9px] uppercase tracking-wider gap-1 px-1.5 border border-transparent",
                              isDarkMode
                                ? "text-emerald-400 hover:text-emerald-300 hover:bg-emerald-950/60 hover:border-emerald-800/60"
                                : "text-[#2c6640] hover:text-[#1e4d2e] hover:bg-[#e8f3ea] hover:border-[#bdd6c2]",
                            )}
                            onClick={() => {
                              markChapterComplete(novelId, cIdx, chapter, uid, version, chapters);
                            }}
                          >
                            <CheckCircle2 className="w-3 h-3 sm:w-2.5 sm:h-2.5" />
                            <span className="hidden sm:inline">{t('complete')}</span>
                          </Button>
                        )}
                        {chapterPercent > 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className={cn(
                              "h-6.5 text-[9px] uppercase tracking-wider gap-1 px-1.5 border border-transparent",
                              isDarkMode
                                ? "text-red-400 hover:text-red-300 hover:bg-red-950/60 hover:border-red-800/60"
                                : "text-[#9e3a31] hover:text-[#7f2820] hover:bg-[#faece8] hover:border-[#e7c4bc]",
                            )}
                            onClick={() => {
                              resetChapterProgress(novelId, cIdx, chapter, uid, version, chapters);
                            }}
                          >
                            <RotateCcw className="w-3 h-3 sm:w-2.5 sm:h-2.5" />
                            <span className="hidden sm:inline">{t('reset')}</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    <div
                      className={cn(
                        "grid gap-2 sm:gap-1.5",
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
                            title={`${t('scene')} ${sIdx}: ${tr(scene.title)} (${scenePercent}%)`}
                            className={cn(
                              "px-2.5 py-1.5 sm:px-2 rounded-lg sm:rounded-md border text-left transition-all duration-150 flex items-center gap-1.5 h-9 sm:h-8 group relative overflow-hidden cursor-pointer",
                              isDarkMode
                                ? scenePercent === 100
                                  ? "bg-emerald-950/30 border-emerald-800/50 hover:border-emerald-700"
                                  : scenePercent > 0
                                    ? "bg-sky-950/30 border-sky-800/50 hover:border-sky-700"
                                    : "bg-[#211c18] border-[#352c23] hover:border-[#524538]"
                                : scenePercent === 100
                                  ? "bg-[#ecf5ee] border-[#bfd8c4] hover:border-[#9bc2a4] shadow-[0_1px_2px_rgba(37,96,57,0.05)]"
                                  : scenePercent > 0
                                    ? "bg-[#edf3f8] border-[#c4d6e5] hover:border-[#9ebcd5] shadow-[0_1px_2px_rgba(43,95,135,0.05)]"
                                    : "bg-[#f3ece0] border-[#dfd3bf] hover:bg-[#efe6d6] hover:border-[#c8b596] shadow-[0_1px_2px_rgba(68,46,20,0.04)]"
                            )}
                          >
                            {/* Horizontal Slim Progress Bar Line at Very Bottom */}
                            <div className={cn("absolute bottom-0 left-0 h-[2px] w-full", isDarkMode ? "bg-[#2e2822]" : "bg-[#e4d9c7]")}>
                              <div
                                className={cn(
                                  "h-full transition-all duration-500",
                                  scenePercent === 100
                                    ? isDarkMode
                                      ? "bg-green-500"
                                      : "bg-[#2f7d4b]"
                                    : isDarkMode
                                      ? "bg-blue-500"
                                      : "bg-[#3b77a8]"
                                )}
                                style={{ width: `${scenePercent}%` }}
                              />
                            </div>

                            <span className="shrink-0 flex items-center justify-center w-3">
                              {scenePercent === 100 ? (
                                <CheckCircle2 className={cn("w-2.5 h-2.5", isDarkMode ? "text-green-500" : "text-[#2f7d4b]")} />
                              ) : scenePercent > 0 ? (
                                <span className={cn("w-1.5 h-1.5 rounded-full animate-pulse animate-duration-1000", isDarkMode ? "bg-blue-500" : "bg-[#3b77a8]")} />
                              ) : (
                                <Circle className={cn("w-2.5 h-2.5", isDarkMode ? "text-[#4a3f35]" : "text-[#b9a58b]")} />
                              )}
                            </span>

                            <span
                              className={cn(
                                "text-[10px] sm:text-[9px] font-bold tabular-nums shrink-0",
                                isDarkMode
                                  ? "text-[#8f8476]"
                                  : scenePercent === 100
                                    ? "text-[#4a7659]"
                                    : scenePercent > 0
                                      ? "text-[#4d7291]"
                                      : "text-[#8a755c]",
                              )}
                            >
                              {sIdx}
                            </span>

                            <span
                              className={cn(
                                "text-[11.5px] sm:text-[11px] font-medium truncate leading-none min-w-0 flex-1",
                                isDarkMode
                                  ? "text-[#dfd7ca] group-hover:text-white"
                                  : scenePercent === 100
                                    ? "text-[#1e3d29] group-hover:text-[#132b1c]"
                                    : scenePercent > 0
                                      ? "text-[#1e3447] group-hover:text-[#122434]"
                                      : "text-[#3b2d1f] group-hover:text-[#1f160d]",
                              )}
                            >
                              {tr(scene.title)}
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
            "p-2.5 border-t flex items-center justify-center gap-5 text-[9.5px] font-semibold tracking-wider uppercase shrink-0",
            isDarkMode ? "bg-[#1f1a16] border-[#352c23]" : "bg-[#f4ede0] border-[#dfd2be]",
          )}
        >
          <div className="flex items-center gap-1.5">
            <div className={cn("w-2.5 h-2.5 rounded-full", isDarkMode ? "bg-[#5c5042]" : "bg-[#c5b399]")} />
            <span className={isDarkMode ? "text-[#b8afa2]" : "text-[#6d5943]"}>Not Started</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className={cn("w-2.5 h-2.5 rounded-full animate-pulse", isDarkMode ? "bg-blue-400" : "bg-[#3b77a8]")} />
            <span className={isDarkMode ? "text-[#b8afa2]" : "text-[#6d5943]"}>In Progress</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className={cn("w-2.5 h-2.5 rounded-full", isDarkMode ? "bg-green-500" : "bg-[#2f7d4b]")} />
            <span className={isDarkMode ? "text-[#b8afa2]" : "text-[#6d5943]"}>Completed</span>
          </div>
        </div>
      </Card>
    </motion.div>
  );
}
