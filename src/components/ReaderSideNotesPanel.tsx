import React, { useState } from "react";
import {
  Sparkles,
  StickyNote,
  Bookmark as BookmarkIcon,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Copy,
  Check,
  Trash2,
  Loader2,
  RefreshCw,
  X,
  BookA,
  Share2,
} from "lucide-react";
import Markdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Bookmark,
  Highlight,
  BookChatSession,
} from "../services/cacheService";
import { extractSingleVocabWord } from "../lib/vocabularyExtractor";

export interface PendingCompanionQuery {
  text: string;
  isLoading: boolean;
  error?: string;
}

interface ReaderSideNotesPanelProps {
  isDarkMode: boolean;
  highlights: Highlight[];
  bookmarks: Bookmark[];
  chats: BookChatSession[];
  pendingQuery?: PendingCompanionQuery | null;
  copiedHighlightId: string | null;
  isCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  onRetryPendingCompanion?: () => void;
  onDismissPendingCompanion?: () => void;
  onEditHighlightNote: (highlight: Highlight) => void;
  onDeleteHighlight: (highlight: Highlight) => void;
  onCopyHighlight: (highlight: Highlight) => void;
  onShareHighlight?: (highlight: Highlight) => void;
  onAddHighlightToVocab?: (
    highlight: Highlight,
  ) => Promise<{ added?: boolean; alreadyExists?: boolean; error?: string } | void> | void;
  onEditBookmarkNote: (bookmark: Bookmark) => void;
  onOpenChat: (chatId: string) => void;
  onDeleteChat: (chat: BookChatSession) => void;
  embedded?: boolean;
  collapsedPositionClass?: string;
}

export function ReaderSideNotesPanel({
  isDarkMode,
  highlights,
  bookmarks,
  chats,
  pendingQuery = null,
  copiedHighlightId,
  isCollapsed: controlledCollapsed,
  onCollapsedChange,
  onRetryPendingCompanion,
  onDismissPendingCompanion,
  onEditHighlightNote,
  onDeleteHighlight,
  onCopyHighlight,
  onShareHighlight,
  onAddHighlightToVocab,
  onEditBookmarkNote,
  onOpenChat,
  onDeleteChat,
  embedded = false,
  collapsedPositionClass = "fixed right-0 top-[calc(env(safe-area-inset-top)+6.5rem)] sm:top-[calc(env(safe-area-inset-top)+6.75rem)] md:top-[calc(env(safe-area-inset-top)+8rem)] z-[85] border-y border-l",
}: ReaderSideNotesPanelProps) {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [addingVocabId, setAddingVocabId] = useState<string | null>(null);
  const [addedVocabIds, setAddedVocabIds] = useState<Set<string>>(() => new Set());

  const isCollapsed = controlledCollapsed ?? internalCollapsed;
  const setCollapsed = (next: boolean) => {
    if (onCollapsedChange) {
      onCollapsedChange(next);
    } else {
      setInternalCollapsed(next);
    }
  };

  const savedCount = highlights.length + chats.length + bookmarks.length;
  const totalCount = savedCount + (pendingQuery ? 1 : 0);

  if (totalCount === 0) return null;

  const stopProp = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const panelSurfaceClass = isDarkMode
    ? "bg-[#141210] border-[#2e261f] text-[#ece6dd]"
    : "bg-[#fbf9f5] border-[#ded5c6] text-[#2c241a]";

  const headerSurfaceClass = isDarkMode
    ? "bg-[#191512] border-[#2e261f]"
    : "bg-[#f4efe5] border-[#ded5c6]";

  const mutedTextClass = isDarkMode ? "text-[#b6a897]" : "text-[#6b5b49]";
  const actionBtnClass = isDarkMode
    ? "text-[#cfc3b3] hover:text-white hover:bg-[#2a231c] dark:hover:bg-[#2a231c] dark:hover:text-white"
    : "text-[#5c4e3e] hover:text-[#1a140f] hover:bg-[#ebe2d3] dark:hover:bg-[#ebe2d3] dark:hover:text-[#1a140f]";

  const renderMarkdownBlock = (markdownText: string) => {
    return (
      <div
        className={cn(
          "text-xs md:text-[13px] leading-relaxed font-sans break-words [&_p]:my-1.5 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:my-0.5 [&_strong]:font-semibold",
          isDarkMode ? "text-[#ece6dd]" : "text-[#2c241a]",
        )}
      >
        <Markdown>{markdownText}</Markdown>
      </div>
    );
  };

  const renderItemsList = () => (
    <div className="divide-y divide-[#d4c5b0]/50 dark:divide-[#3d342b]/80">
      {/* In-progress or failed AI Companion query */}
      {pendingQuery && (
        <div className="py-4 first:pt-1 last:pb-1 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-sans font-semibold tracking-wide min-w-0">
              {pendingQuery.isLoading ? (
                <Loader2
                  className={cn(
                    "w-3.5 h-3.5 shrink-0 animate-spin",
                    isDarkMode ? "text-amber-300" : "text-amber-700",
                  )}
                />
              ) : (
                <Sparkles
                  className={cn(
                    "w-3.5 h-3.5 shrink-0",
                    isDarkMode ? "text-amber-300" : "text-amber-700",
                  )}
                />
              )}
              <span className="truncate">
                {pendingQuery.isLoading
                  ? "AI Companion · Analyzing"
                  : "AI Companion"}
              </span>
            </div>
            {onDismissPendingCompanion && !pendingQuery.isLoading && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(
                  "h-7 w-7 rounded-none cursor-pointer shrink-0",
                  actionBtnClass,
                )}
                onClick={onDismissPendingCompanion}
                title="Dismiss"
                aria-label="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>

          <p
            className={cn(
              "text-xs italic font-serif line-clamp-3",
              mutedTextClass,
            )}
          >
            "{pendingQuery.text}"
          </p>

          {pendingQuery.isLoading ? (
            <p className={cn("text-xs font-sans", mutedTextClass)}>
              Analyzing passage and literary context...
            </p>
          ) : pendingQuery.error ? (
            <div className="space-y-2">
              <p
                className={cn(
                  "text-xs font-sans",
                  isDarkMode ? "text-red-300" : "text-red-700",
                )}
              >
                {pendingQuery.error}
              </p>
              {onRetryPendingCompanion && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onRetryPendingCompanion}
                  className={cn(
                    "h-7 px-2.5 text-[11px] rounded-none gap-1.5 cursor-pointer font-sans whitespace-nowrap shrink-0",
                    isDarkMode
                      ? "bg-transparent border-[#4a3e34] text-[#ece6dd] hover:bg-[#2a231c] hover:text-white"
                      : "bg-transparent border-[#d4c5b0] text-[#2c241a] hover:bg-[#efe6d8] hover:text-[#1a140f]",
                  )}
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </Button>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* Saved Highlights with AI Companion Insights, Notes, or Tags */}
      {highlights.map((highlight) => {
        const hasInsight = Boolean(highlight.aiInsight?.trim());
        const hasNote = Boolean(highlight.note?.trim());
        const hasTags = Boolean(highlight.tags && highlight.tags.length > 0);
        const isCompanionItem = hasInsight || highlight.source === "companion";
        const typeLabel = hasInsight
          ? hasNote
            ? "AI Companion · Note"
            : "AI Companion"
          : highlight.source === "companion"
            ? "AI Companion"
            : "Reading Note";

        return (
          <div
            key={highlight.id}
            className="py-4 first:pt-1 last:pb-1 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-sans font-semibold tracking-wide min-w-0">
                {isCompanionItem ? (
                  <Sparkles
                    className={cn(
                      "w-3.5 h-3.5 shrink-0",
                      isDarkMode ? "text-amber-300" : "text-amber-700",
                    )}
                  />
                ) : (
                  <StickyNote
                    className={cn(
                      "w-3.5 h-3.5 shrink-0",
                      isDarkMode ? "text-amber-300" : "text-amber-700",
                    )}
                  />
                )}
                <span className="truncate">{typeLabel}</span>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                {onAddHighlightToVocab &&
                  Boolean(extractSingleVocabWord(highlight.text)) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={addingVocabId === highlight.id}
                      className={cn(
                        "h-7 w-7 rounded-none cursor-pointer",
                        actionBtnClass,
                      )}
                      onClick={async () => {
                        setAddingVocabId(highlight.id);
                        try {
                          const res = await onAddHighlightToVocab(highlight);
                          if (!res || !res.error || res.added || res.alreadyExists) {
                            setAddedVocabIds((prev) => {
                              const next = new Set(prev);
                              next.add(highlight.id);
                              return next;
                            });
                          }
                        } finally {
                          setAddingVocabId(null);
                        }
                      }}
                      title={
                        addedVocabIds.has(highlight.id)
                          ? "In Vocabulary Builder"
                          : "Add highlighted word to Vocabulary Builder"
                      }
                      aria-label="Add highlighted word to Vocabulary Builder"
                    >
                      {addingVocabId === highlight.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : addedVocabIds.has(highlight.id) ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <BookA className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-7 w-7 rounded-none cursor-pointer",
                    actionBtnClass,
                  )}
                  onClick={() => onEditHighlightNote(highlight)}
                  title={hasNote ? "Edit note & tags" : "Add note & tags"}
                  aria-label={hasNote ? "Edit note & tags" : "Add note & tags"}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-7 w-7 rounded-none cursor-pointer",
                    actionBtnClass,
                  )}
                  onClick={() => onCopyHighlight(highlight)}
                  title={isCompanionItem ? "Copy highlight & insight" : "Copy note"}
                  aria-label={isCompanionItem ? "Copy highlight & insight" : "Copy note"}
                >
                  {copiedHighlightId === highlight.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </Button>
                {onShareHighlight && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={cn(
                      "h-7 w-7 rounded-none cursor-pointer",
                      actionBtnClass,
                    )}
                    onClick={() => onShareHighlight(highlight)}
                    title="Share Quote Image (Instagram, X, Pinterest)"
                    aria-label="Share quote image"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-7 w-7 rounded-none cursor-pointer",
                    isDarkMode
                      ? "text-[#cfc3b3] hover:text-red-300 hover:bg-red-950/40 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                      : "text-[#5c4e3e] hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-50 dark:hover:text-red-700",
                  )}
                  onClick={() => onDeleteHighlight(highlight)}
                  title="Delete highlight"
                  aria-label="Delete highlight"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {isCompanionItem && (
              <p
                className={cn(
                  "text-xs italic font-serif line-clamp-3",
                  mutedTextClass,
                )}
              >
                "{highlight.text}"
              </p>
            )}

            {hasNote && (
              <p
                className={cn(
                  "text-xs md:text-[13px] leading-relaxed font-sans whitespace-pre-wrap break-words",
                  isDarkMode ? "text-[#f2ece1]" : "text-[#2c241a]",
                )}
              >
                {highlight.note}
              </p>
            )}

            {hasInsight && renderMarkdownBlock(highlight.aiInsight!)}

            {hasTags && (
              <div
                className={cn(
                  "text-[11px] font-sans flex flex-wrap gap-x-2 gap-y-0.5",
                  mutedTextClass,
                )}
              >
                {highlight.tags!.map((tag) => (
                  <span key={tag}>#{tag}</span>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Saved Book Chat Sessions pinned to this page */}
      {chats.map((chat) => {
        const lastUser = [...chat.messages]
          .reverse()
          .find((m) => m.role === "user");
        const lastModel = [...chat.messages]
          .reverse()
          .find((m) => m.role === "model");
        if (!lastModel) return null;

        return (
          <div
            key={chat.id}
            className="py-4 first:pt-1 last:pb-1 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-sans font-semibold tracking-wide min-w-0">
                <MessageSquare
                  className={cn(
                    "w-3.5 h-3.5 shrink-0",
                    isDarkMode ? "text-amber-300" : "text-amber-700",
                  )}
                />
                <span className="truncate">Book Chat · {chat.title}</span>
              </div>
              <div className="flex items-center gap-0.5 shrink-0 font-sans">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={cn(
                    "h-7 px-2 rounded-none text-[11px] cursor-pointer whitespace-nowrap shrink-0",
                    actionBtnClass,
                  )}
                  onClick={() => onOpenChat(chat.id)}
                >
                  Open
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    "h-7 w-7 rounded-none cursor-pointer",
                    isDarkMode
                      ? "text-[#cfc3b3] hover:text-red-300 hover:bg-red-950/40 dark:hover:bg-red-950/40 dark:hover:text-red-300"
                      : "text-[#5c4e3e] hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-50 dark:hover:text-red-700",
                  )}
                  onClick={() => onDeleteChat(chat)}
                  title="Delete chat session"
                  aria-label="Delete chat session"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {lastUser && (
              <p
                className={cn(
                  "text-xs italic font-serif line-clamp-2",
                  mutedTextClass,
                )}
              >
                Q: {lastUser.text}
              </p>
            )}

            {renderMarkdownBlock(lastModel.text)}
          </div>
        );
      })}

      {/* Saved Bookmarks on this page with notes or tags */}
      {bookmarks.map((bookmark) => (
        <div
          key={bookmark.id}
          className="py-4 first:pt-1 last:pb-1 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-sans font-semibold tracking-wide min-w-0">
              <BookmarkIcon
                className={cn(
                  "w-3.5 h-3.5 shrink-0",
                  isDarkMode ? "text-amber-300" : "text-amber-700",
                )}
              />
              <span className="truncate">Bookmark Note</span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-7 w-7 rounded-none cursor-pointer shrink-0",
                actionBtnClass,
              )}
              onClick={() => onEditBookmarkNote(bookmark)}
              title="Edit bookmark note & tags"
              aria-label="Edit bookmark note & tags"
            >
              <Pencil className="w-3.5 h-3.5" />
            </Button>
          </div>

          {bookmark.note?.trim() && (
            <p
              className={cn(
                "text-xs md:text-[13px] leading-relaxed font-sans whitespace-pre-wrap",
                isDarkMode ? "text-[#f2ece1]" : "text-[#2c241a]",
              )}
            >
              {bookmark.note}
            </p>
          )}

          {bookmark.tags && bookmark.tags.length > 0 && (
            <div
              className={cn(
                "text-[11px] font-sans flex flex-wrap gap-x-2 gap-y-0.5",
                mutedTextClass,
              )}
            >
              {bookmark.tags.map((tag) => (
                <span key={tag}>#{tag}</span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );

  if (isCollapsed) {
    return (
      <button
        type="button"
        data-side-notes-ui="true"
        onPointerDown={stopProp}
        onPointerUp={stopProp}
        onTouchStart={stopProp}
        onTouchEnd={stopProp}
        onClick={(e) => {
          e.stopPropagation();
          setCollapsed(false);
        }}
        title="Open Companion & Notes side panel"
        aria-label="Open Companion & Notes side panel"
        className={cn(
          "flex items-center gap-2 px-2.5 sm:px-3 py-2.5 bg-[#16120e]/90 hover:bg-[#241e18] text-[#ece6dd] hover:text-white border-[#d4c5b0]/30 backdrop-blur-md shadow-xl cursor-pointer transition-colors font-sans whitespace-nowrap",
          collapsedPositionClass,
        )}
      >
        <ChevronLeft className="w-4 h-4 text-[#d4c5b0] shrink-0" />
        <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
        <span className="hidden sm:inline text-xs font-semibold tracking-wide tabular-nums">
          Companion & Notes · {totalCount}
        </span>
        <span className="sm:hidden text-[11px] font-semibold tabular-nums">
          {totalCount}
        </span>
      </button>
    );
  }

  return (
    <aside
      data-side-notes-ui="true"
      aria-label="Companion and Notes"
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onTouchStart={stopProp}
      onTouchEnd={stopProp}
      onClick={stopProp}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={cn(
        embedded
          ? "w-full flex-1 min-h-0 overflow-hidden flex flex-col transition-colors duration-300"
          : "fixed inset-y-0 right-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0 w-[min(85vw,320px)] sm:relative sm:inset-auto sm:w-[300px] md:w-[340px] lg:w-[380px] xl:w-[400px] h-full max-h-full min-h-0 overflow-hidden flex flex-col shrink-0 border-l z-[80] pointer-events-auto no-touch-callout transition-colors duration-300",
        panelSurfaceClass,
      )}
    >
      <div
        className={cn(
          "px-4 sm:px-5 py-3.5 sm:py-4 border-b flex items-center justify-between gap-3 shrink-0",
          headerSurfaceClass,
        )}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles
              className={cn(
                "w-4 h-4 shrink-0",
                isDarkMode ? "text-amber-300" : "text-amber-700",
              )}
            />
            <h2 className="text-sm font-serif font-bold tracking-wide truncate">
              Companion & Notes
            </h2>
            <span
              className={cn(
                "text-xs font-mono tabular-nums shrink-0",
                mutedTextClass,
              )}
            >
              · {totalCount}
            </span>
          </div>
          <p className={cn("text-[11px] font-sans mt-0.5 truncate", mutedTextClass)}>
            Literary insights & annotations for this passage
          </p>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setCollapsed(true)}
          title="Collapse side panel"
          aria-label="Collapse side panel"
          className={cn(
            "h-8 w-8 rounded-none shrink-0 cursor-pointer",
            actionBtnClass,
          )}
        >
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>

      <div
        className={cn(
          "flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain px-4 sm:px-5 py-4 touch-pan-y",
          isDarkMode ? "sidebar-scrollbar-dark" : "sidebar-scrollbar-light",
        )}
      >
        {renderItemsList()}
      </div>
    </aside>
  );
}
