import React, { useState, useEffect, useRef } from "react";
import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { motion, AnimatePresence } from "motion/react";
import Markdown from "react-markdown";
import {
  X,
  Send,
  Sparkles,
  MessageSquare,
  History,
  Plus,
  Trash2,
  BookmarkCheck,
  BookmarkPlus,
  Copy,
  Check,
  Highlighter,
  Loader2,
  BookOpen,
  Edit3,
  ChevronLeft,
  ChevronRight,
  WifiOff,
} from "lucide-react";
import { useOfflineMode } from "../hooks/useOfflineMode";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  BookChatSession,
  ChatMessage,
  saveBookChat,
  deleteBookChat,
} from "../services/cacheService";
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from "./ModalMaximizeButton";

export interface ReadingChatContext {
  novelId: string;
  novelTitle: string;
  author?: string;
  version?: string;
  chapterIndex: number;
  chapterTitle: string;
  sceneIndex: number;
  sceneTitle: string;
  sceneDescription?: string;
  dialogueIndex: number;
  speaker?: string;
  currentLine: string;
  surroundingLines: Array<{ speaker?: string; text: string }>;
  charactersSummary?: string;
}

interface ReaderChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  context: ReadingChatContext;
  isDarkMode: boolean;
  uid?: string;
  savedChats: BookChatSession[];
  onChatsUpdated: (chats: BookChatSession[]) => void;
  onSaveToHighlights?: (passageText: string, aiAnswer: string) => void;
  initialChatId?: string | null;
  onClearInitialChatId?: () => void;
}

export const ReaderChatModal: React.FC<ReaderChatModalProps> = ({
  isOpen,
  onClose,
  context,
  isDarkMode,
  uid,
  savedChats,
  onChatsUpdated,
  onSaveToHighlights,
  initialChatId,
  onClearInitialChatId,
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [chatTitle, setChatTitle] = useState<string>("");
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const { isOffline } = useOfflineMode();
  const [isContextExpanded, setIsContextExpanded] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Reset active thread when switching to a different novel
  useEffect(() => {
    setActiveChatId(null);
    setChatTitle("");
    setMessages([]);
    setError(null);
    setIsEditingTitle(false);
  }, [context.novelId]);

  // Open a requested saved chat session when launched from ReaderSideNotesPanel
  useEffect(() => {
    if (!isOpen || !initialChatId) return;
    const target = savedChats.find((c) => c.id === initialChatId);
    if (target) {
      setActiveChatId(target.id);
      setChatTitle(target.title);
      setMessages(target.messages || []);
      setError(null);
      setIsEditingTitle(false);
      setShowHistoryMobile(false);
      onClearInitialChatId?.();
    }
  }, [isOpen, initialChatId, savedChats, onClearInitialChatId]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 60);
    }
  }, [isOpen, messages.length, isSending]);

  const stopProp = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const formatTimestamp = (ts: number) => {
    try {
      return new Date(ts).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };

  const deriveTitle = (firstUserText: string) => {
    const cleaned = firstUserText.trim().replace(/\s+/g, " ");
    if (!cleaned) return `${context.chapterTitle} Discussion`;
    return cleaned.length > 56 ? `${cleaned.slice(0, 53)}...` : cleaned;
  };

  const persistSession = async (
    nextMessages: ChatMessage[],
    overrideId?: string,
    overrideTitle?: string,
  ) => {
    if (nextMessages.length === 0) return;

    const now = Date.now();
    const existing = overrideId
      ? savedChats.find((c) => c.id === overrideId)
      : activeChatId
        ? savedChats.find((c) => c.id === activeChatId)
        : undefined;

    const sessionId =
      overrideId ||
      activeChatId ||
      `chat-${now}-${Math.random().toString(36).slice(2, 7)}`;

    const firstUserMsg = nextMessages.find((m) => m.role === "user")?.text || "";
    const resolvedTitle =
      (overrideTitle !== undefined ? overrideTitle : chatTitle).trim() ||
      existing?.title ||
      deriveTitle(firstUserMsg);

    const session: BookChatSession = {
      id: sessionId,
      novelId: context.novelId,
      ...(uid ? { uid } : {}),
      title: resolvedTitle,
      chapterIndex: existing?.chapterIndex ?? context.chapterIndex,
      sceneIndex: existing?.sceneIndex ?? context.sceneIndex,
      dialogueIndex: existing?.dialogueIndex ?? context.dialogueIndex,
      chapterTitle: existing?.chapterTitle ?? context.chapterTitle,
      sceneTitle: existing?.sceneTitle ?? context.sceneTitle,
      contextExcerpt:
        existing?.contextExcerpt ??
        (context.currentLine ? context.currentLine.slice(0, 500) : undefined),
      messages: nextMessages,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    setActiveChatId(sessionId);
    setChatTitle(resolvedTitle);

    await saveBookChat(session, uid);
    const updatedList = [
      session,
      ...savedChats.filter((c) => c.id !== sessionId),
    ].sort((a, b) => b.updatedAt - a.updatedAt);
    onChatsUpdated(updatedList);

    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  const handleSend = async (promptOverride?: string) => {
    const textToSend = (promptOverride ?? input).trim();
    if (!textToSend || isSending) return;
    if (isOffline) {
      setError(
        "AI Reader Companion requires an internet connection. Your saved chats remain readable offline.",
      );
      return;
    }

    setError(null);
    if (!promptOverride) setInput("");

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: "user",
      text: textToSend,
      timestamp: Date.now(),
      contextLabel: `Ch. ${context.chapterIndex + 1}: ${context.chapterTitle}`,
    };

    const messagesWithUser = [...messages, userMsg];
    setMessages(messagesWithUser);
    setIsSending(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: textToSend,
          history: messages.map((m) => ({ role: m.role, text: m.text })),
          context: {
            novelTitle: context.novelTitle,
            author: context.author,
            version: context.version,
            chapterIndex: context.chapterIndex,
            chapterTitle: context.chapterTitle,
            sceneIndex: context.sceneIndex,
            sceneTitle: context.sceneTitle,
            sceneDescription: context.sceneDescription,
            speaker: context.speaker,
            currentLine: context.currentLine,
            surroundingLines: context.surroundingLines,
            charactersSummary: context.charactersSummary,
          },
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.text) {
        throw new Error(
          data?.message || data?.error || "Failed to get a response from Gemini.",
        );
      }

      const modelMsg: ChatMessage = {
        id: `msg-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: "model",
        text: data.text,
        timestamp: Date.now(),
      };

      const updatedMessages = [...messagesWithUser, modelMsg];
      setMessages(updatedMessages);

      await persistSession(updatedMessages);
    } catch (err: any) {
      console.error("Reader chat error:", err);
      setError(
        err?.message || "Something went wrong reaching Gemini. Please try again.",
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleNewChat = () => {
    setActiveChatId(null);
    setChatTitle("");
    setMessages([]);
    setError(null);
    setIsEditingTitle(false);
    setShowHistoryMobile(false);
    setTimeout(() => textareaRef.current?.focus(), 50);
  };

  const handleLoadChat = (session: BookChatSession) => {
    setActiveChatId(session.id);
    setChatTitle(session.title);
    setMessages(session.messages || []);
    setError(null);
    setIsEditingTitle(false);
    setShowHistoryMobile(false);
  };

  const handleDeleteChat = async (
    e: React.MouseEvent,
    session: BookChatSession,
  ) => {
    e.stopPropagation();
    await deleteBookChat(session.id, session.novelId, uid);
    const updatedList = savedChats.filter((c) => c.id !== session.id);
    onChatsUpdated(updatedList);
    if (activeChatId === session.id) {
      handleNewChat();
    }
  };

  const handleSaveTitle = async () => {
    setIsEditingTitle(false);
    if (messages.length > 0) {
      await persistSession(messages, activeChatId || undefined, chatTitle);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch (e) {
      console.error("Copy failed:", e);
    }
  };

  const handleCopyTranscript = async () => {
    if (messages.length === 0) return;
    const header = `${context.novelTitle} — ${chatTitle || "Book Discussion"}\n(${context.chapterTitle} • ${context.sceneTitle})\n\n`;
    const body = messages
      .map((m) => `${m.role === "user" ? "Reader" : "Gemini"}:\n${m.text}`)
      .join("\n\n---\n\n");
    await handleCopyTranscriptWrite(header + body);
  };

  const handleCopyTranscriptWrite = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId("transcript");
      setTimeout(() => setCopiedId(null), 1800);
    } catch (e) {
      console.error("Failed to copy transcript:", e);
    }
  };

  const speakerLabel =
    context.speaker && context.speaker !== "Narrator" ? context.speaker : null;

  const starterPrompts = [
    "Explain what is happening in this scene so far.",
    "What is the deeper meaning or symbolism of the current passage?",
    speakerLabel
      ? `What is motivating ${speakerLabel} at this moment?`
      : "Summarize the key ideas and themes up to this point.",
    "Clarify any challenging wording, allusions, or historical context here.",
  ];

  const isSavedInHistory = Boolean(
    activeChatId && savedChats.some((c) => c.id === activeChatId),
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className={cn(
            "fixed inset-0 z-[200] flex items-center justify-center modal-safe-backdrop font-sans",
            isMaximized && "modal-maximized-backdrop",
          )}
          onPointerDown={stopProp}
          onPointerUp={stopProp}
          onClick={stopProp}
          onTouchStart={stopProp}
          onTouchEnd={stopProp}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/65 backdrop-blur-sm"
            onClick={onClose}
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ duration: 0.2 }}
            className={cn(
              "relative w-full max-w-5xl h-[88vh] max-h-[min(820px,var(--modal-safe-max-h))] rounded-xl shadow-2xl border flex flex-col overflow-hidden",
              isDarkMode
                ? "bg-[#141210] border-[#3d342b] text-[#ece6dd]"
                : "bg-[#decaa9] border-[#96784e] text-[#21150c]",
              isMaximized && "modal-maximized-panel",
            )}
          >
            {/* Top Header */}
            <div
              className={cn(
                "px-4 sm:px-6 py-3.5 border-b flex items-center justify-between gap-3 shrink-0",
                isDarkMode
                  ? "bg-[#1a1613] border-[#352c23]"
                  : "bg-[#f6efe4] border-[#a78a61]",
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "w-9 h-9 rounded-full flex items-center justify-center shrink-0 border",
                    isDarkMode
                      ? "bg-[#2c241a] border-[#4a3f35] text-amber-300"
                      : "bg-[#e8ded1] border-[#96784e] text-[#5c4934]",
                  )}
                >
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base sm:text-lg font-bold font-serif truncate">
                      Ask Gemini About This Book
                    </h2>
                    <span
                      className={cn(
                        "hidden sm:inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded",
                        isDarkMode
                          ? "bg-amber-950/60 text-amber-300 border border-amber-700/40"
                          : "bg-amber-100 text-amber-900 border border-amber-300/60",
                      )}
                    >
                      Context-Aware
                    </span>
                  </div>
                  <p
                    className={cn(
                      "text-xs truncate",
                      isDarkMode ? "text-[#b8afa2]" : "text-[#6d5c49]",
                    )}
                  >
                    {context.novelTitle}
                    {context.author ? ` · ${context.author}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowHistoryMobile(!showHistoryMobile)}
                  className={cn(
                    "md:hidden h-8 px-2.5 text-xs gap-1.5",
                    isDarkMode
                      ? "text-[#ece6dd] hover:bg-white/10"
                      : "text-[#21150c] hover:bg-black/5",
                  )}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>History ({savedChats.length})</span>
                </Button>

                {messages.length > 0 && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleCopyTranscript}
                      className={cn(
                        "hidden sm:flex h-8 px-2.5 text-xs gap-1.5",
                        isDarkMode
                          ? "text-[#cfc3b3] hover:bg-white/10"
                          : "text-[#5c4934] hover:bg-black/5",
                      )}
                      title="Copy full conversation"
                    >
                      {copiedId === "transcript" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {copiedId === "transcript" ? "Copied" : "Copy Chat"}
                      </span>
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => persistSession(messages)}
                      className={cn(
                        "h-8 px-2.5 text-xs gap-1.5 cursor-pointer",
                        isSavedInHistory || justSaved
                          ? isDarkMode
                            ? "border-emerald-700/60 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-950/60"
                            : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                          : isDarkMode
                            ? "border-[#4a3f35] text-[#ece6dd] hover:bg-white/10"
                            : "border-[#96784e] text-[#21150c] hover:bg-[#efe6d8]",
                      )}
                      title="Save conversation to history"
                    >
                      {isSavedInHistory || justSaved ? (
                        <>
                          <BookmarkCheck className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="hidden sm:inline">
                            {justSaved ? "Saved!" : "Saved"}
                          </span>
                        </>
                      ) : (
                        <>
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Save Chat</span>
                        </>
                      )}
                    </Button>
                  </>
                )}

                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    "h-8 w-8 rounded-full",
                    isDarkMode
                      ? "text-[#b8afa2] hover:text-white hover:bg-white/10"
                      : "text-[#6d5c49] hover:text-black hover:bg-black/5",
                  )}
                />

                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="pill"
                  ariaLabel="Close chat"
                  title="Close chat"
                />
              </div>
            </div>

            {/* Body Split Layout: History Sidebar + Active Chat */}
            <div className="flex-1 flex min-h-0 overflow-hidden relative">
              {/* Saved Conversation History Sidebar */}
              <aside
                className={cn(
                  "w-full md:w-72 shrink-0 border-r flex flex-col min-h-0 transition-all",
                  isDarkMode
                    ? "bg-[#181512] border-[#352c23]"
                    : "bg-[#d4bc97] border-[#a78a61]",
                  showHistoryMobile
                    ? "flex absolute inset-0 z-20 md:static"
                    : "hidden md:flex",
                )}
              >
                <div
                  className={cn(
                    "p-3 border-b flex items-center justify-between gap-2",
                    isDarkMode ? "border-[#352c23]" : "border-[#a78a61]",
                  )}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    {showHistoryMobile && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowHistoryMobile(false)}
                        className={cn(
                          "h-7 px-1.5 -ml-1 md:hidden gap-1 text-xs shrink-0",
                          isDarkMode
                            ? "text-[#ece6dd] hover:bg-white/10 hover:text-white dark:hover:bg-white/10 dark:hover:text-white"
                            : "text-[#21150c] hover:bg-black/5 hover:text-black",
                        )}
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>Back</span>
                      </Button>
                    )}
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider opacity-75 truncate">
                      <History className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Saved Conversations ({savedChats.length})</span>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={handleNewChat}
                    className={cn(
                      "h-7 px-2.5 text-xs gap-1 cursor-pointer",
                      isDarkMode
                        ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]"
                        : "bg-[#2c241a] text-[#fdfbf7] hover:bg-[#463a2b]",
                    )}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New</span>
                  </Button>
                </div>

                <div className="flex-1 overflow-y-auto p-2 space-y-1.5 custom-scrollbar">
                  {savedChats.length === 0 ? (
                    <div className="px-3 py-8 text-center space-y-2 opacity-60">
                      <MessageSquare className="w-7 h-7 mx-auto opacity-50" />
                      <p className="text-xs leading-relaxed">
                        No saved conversations yet for this book. Ask a question
                        to start — your conversations save automatically.
                      </p>
                    </div>
                  ) : (
                    savedChats.map((session) => {
                      const isSelected = session.id === activeChatId;
                      return (
                        <div
                          key={session.id}
                          onClick={() => handleLoadChat(session)}
                          className={cn(
                            "group p-2.5 rounded-lg border cursor-pointer transition-all relative",
                            isSelected
                              ? isDarkMode
                                ? "bg-[#262019] border-[#8b7355] shadow-sm"
                                : "bg-[#efe5d5] border-[#b09777] shadow-sm"
                              : isDarkMode
                                ? "bg-[#1e1a16]/60 border-[#2f271f] hover:border-[#4a3f35]"
                                : "bg-[#decaa9]/70 border-[#e7dfd3] hover:border-[#c8b8a2]",
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold line-clamp-2 leading-snug">
                              {session.title}
                            </p>
                            <button
                              onClick={(e) => handleDeleteChat(e, session)}
                              className={cn(
                                "p-1 rounded opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0",
                                isDarkMode
                                  ? "text-red-400 hover:bg-red-950/50"
                                  : "text-red-600 hover:bg-red-50",
                              )}
                              title="Delete conversation"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div
                            className={cn(
                              "mt-1.5 flex items-center justify-between text-[10px]",
                              isDarkMode ? "text-[#a09485]" : "text-[#7a6957]",
                            )}
                          >
                            <span className="truncate max-w-[140px]">
                              Ch. {session.chapterIndex + 1} ·{" "}
                              {session.messages?.length || 0} msgs
                            </span>
                            <span>{formatTimestamp(session.updatedAt)}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </aside>

              {/* Main Chat Pane */}
              <div className="flex-1 flex flex-col min-w-0 min-h-0">
                {/* Active Reading Context & Editable Chat Title Bar */}
                <div
                  className={cn(
                    "px-4 sm:px-5 py-2.5 border-b text-xs shrink-0 space-y-1.5",
                    isDarkMode
                      ? "bg-[#191613] border-[#302820]"
                      : "bg-[#d9c3a0] border-[#e7dfd3]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <BookOpen className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span className="font-semibold truncate">
                        Ch. {context.chapterIndex + 1}: {context.chapterTitle}
                      </span>
                      <ChevronRight className="w-3 h-3 opacity-40 shrink-0" />
                      <span
                        className={cn(
                          "truncate",
                          isDarkMode ? "text-[#cfc3b3]" : "text-[#5c4934]",
                        )}
                      >
                        {context.sceneTitle}
                      </span>
                    </div>

                    {messages.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        {isEditingTitle ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={chatTitle}
                              onChange={(e) => setChatTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") handleSaveTitle();
                                if (e.key === "Escape") setIsEditingTitle(false);
                              }}
                              onBlur={handleSaveTitle}
                              autoFocus
                              placeholder="Conversation title..."
                              className={cn(
                                "px-2 py-0.5 text-xs rounded border outline-none w-44 sm:w-56",
                                isDarkMode
                                  ? "bg-[#141210] border-[#6b5842] text-[#ece6dd]"
                                  : "bg-[#decaa9] border-[#b09777] text-[#21150c]",
                              )}
                            />
                          </div>
                        ) : (
                          <button
                            onClick={() => setIsEditingTitle(true)}
                            className={cn(
                              "flex items-center gap-1 text-[11px] px-2 py-0.5 rounded transition-colors max-w-[220px]",
                              isDarkMode
                                ? "text-[#b8afa2] hover:bg-white/10"
                                : "text-[#6d5c49] hover:bg-black/5",
                            )}
                            title="Rename saved conversation"
                          >
                            <Edit3 className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {chatTitle || "Untitled Chat"}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {context.currentLine && (
                    <div
                      onClick={() => setIsContextExpanded(!isContextExpanded)}
                      className={cn(
                        "px-2.5 py-1.5 rounded border-l-2 cursor-pointer transition-colors",
                        isDarkMode
                          ? "bg-[#211c17] border-[#8b7355] text-[#cfc3b3] hover:bg-[#27211b]"
                          : "bg-[#f3ece1] border-[#b09777] text-[#4a3f35] hover:bg-[#ede3d4]",
                      )}
                      title="Click to expand/collapse current passage"
                    >
                      <span className="font-semibold uppercase tracking-wider text-[10px] mr-1.5 opacity-75">
                        {context.speaker || "Current Line"}:
                      </span>
                      <span
                        className={cn(
                          "italic font-serif",
                          !isContextExpanded && "line-clamp-1",
                        )}
                      >
                        "{context.currentLine}"
                      </span>
                    </div>
                  )}
                </div>

                {/* Messages Scroll Area */}
                <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 custom-scrollbar">
                  {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center max-w-xl mx-auto text-center py-6 space-y-5">
                      <div
                        className={cn(
                          "w-12 h-12 rounded-full flex items-center justify-center border",
                          isDarkMode
                            ? "bg-[#211c17] border-[#4a3f35] text-amber-300"
                            : "bg-[#f3ece1] border-[#96784e] text-[#5c4934]",
                        )}
                      >
                        <MessageSquare className="w-6 h-6" />
                      </div>
                      <div className="space-y-1.5">
                        <h3 className="text-lg font-serif font-bold">
                          Discuss "{context.novelTitle}" with Gemini
                        </h3>
                        <p
                          className={cn(
                            "text-xs sm:text-sm leading-relaxed",
                            isDarkMode ? "text-[#b8afa2]" : "text-[#6d5c49]",
                          )}
                        >
                          Gemini already knows you are reading{" "}
                          <span className="font-semibold">
                            Chapter {context.chapterIndex + 1} ({context.sceneTitle})
                          </span>{" "}
                          and avoids spoiling later chapters unless you ask.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full pt-1">
                        {starterPrompts.map((promptText, i) => (
                          <button
                            key={i}
                            onClick={() => handleSend(promptText)}
                            className={cn(
                              "text-left p-3 rounded-lg border text-xs leading-snug transition-all cursor-pointer",
                              isDarkMode
                                ? "bg-[#1b1713] border-[#352c23] hover:border-[#8b7355] hover:bg-[#231e19] text-[#ece6dd]"
                                : "bg-[#decaa9] border-[#a78a61] hover:border-[#b09777] hover:bg-[#faf4ea] text-[#21150c]",
                            )}
                          >
                            <span className="text-amber-600 font-bold mr-1.5">
                              →
                            </span>
                            {promptText}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isUser = msg.role === "user";
                      return (
                        <div
                          key={msg.id}
                          className={cn(
                            "flex flex-col",
                            isUser ? "items-end" : "items-start",
                          )}
                        >
                          <div
                            className={cn(
                              "max-w-[88%] sm:max-w-[82%] rounded-xl px-4 py-3 text-sm shadow-sm",
                              isUser
                                ? isDarkMode
                                  ? "bg-[#3d3022] text-[#fdfbf7] border border-[#5c4934]"
                                  : "bg-[#2c241a] text-[#fdfbf7]"
                                : isDarkMode
                                  ? "bg-[#1d1915] text-[#ece6dd] border border-[#352c23]"
                                  : "bg-[#decaa9] text-[#21150c] border border-[#a78a61]",
                            )}
                          >
                            {isUser ? (
                              <p className="whitespace-pre-wrap leading-relaxed">
                                {msg.text}
                              </p>
                            ) : (
                              <div
                                className={cn(
                                  "prose prose-sm max-w-none leading-relaxed",
                                  isDarkMode
                                    ? "prose-invert text-[#ece6dd]"
                                    : "prose-stone text-[#21150c]",
                                )}
                              >
                                <Markdown>{msg.text}</Markdown>
                              </div>
                            )}

                            {!isUser && (
                              <div
                                className={cn(
                                  "mt-2.5 pt-2 border-t flex items-center justify-end gap-2 text-[11px]",
                                  isDarkMode
                                    ? "border-[#2e261e] text-[#a09485]"
                                    : "border-[#efe8dc] text-[#7a6957]",
                                )}
                              >
                                <button
                                  onClick={() => handleCopyText(msg.id, msg.text)}
                                  className="inline-flex items-center gap-1 hover:opacity-100 opacity-80 transition-opacity cursor-pointer"
                                  title="Copy answer"
                                >
                                  {copiedId === msg.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-500" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>

                                {onSaveToHighlights && context.currentLine && (
                                  <button
                                    onClick={() => {
                                      onSaveToHighlights(
                                        context.currentLine,
                                        msg.text,
                                      );
                                      setHighlightedId(msg.id);
                                      setTimeout(
                                        () => setHighlightedId(null),
                                        2000,
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 hover:opacity-100 opacity-80 transition-opacity cursor-pointer"
                                    title="Save insight to Highlights"
                                  >
                                    {highlightedId === msg.id ? (
                                      <>
                                        <Check className="w-3 h-3 text-emerald-500" />
                                        <span className="text-emerald-500">
                                          Saved to Highlights
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Highlighter className="w-3 h-3 text-amber-500" />
                                        <span>Save Highlight</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          <span
                            className={cn(
                              "text-[10px] mt-1 px-1 opacity-55",
                              isDarkMode ? "text-[#b8afa2]" : "text-[#6d5c49]",
                            )}
                          >
                            {isUser ? "You" : "Gemini"} ·{" "}
                            {formatTimestamp(msg.timestamp)}
                          </span>
                        </div>
                      );
                    })
                  )}

                  {isSending && (
                    <div className="flex items-start">
                      <div
                        className={cn(
                          "rounded-xl px-4 py-3 text-xs flex items-center gap-2 border",
                          isDarkMode
                            ? "bg-[#1d1915] border-[#352c23] text-[#cfc3b3]"
                            : "bg-[#decaa9] border-[#a78a61] text-[#5c4934]",
                        )}
                      >
                        <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                        <span>Thinking with passage context...</span>
                      </div>
                    </div>
                  )}

                  {error && (
                    <div
                      className={cn(
                        "p-3 rounded-lg border text-xs flex items-center justify-between gap-3",
                        isDarkMode
                          ? "bg-red-950/40 border-red-800/60 text-red-200"
                          : "bg-red-50 border-red-200 text-red-800",
                      )}
                    >
                      <span>{error}</span>
                      <button
                        onClick={() => setError(null)}
                        className="underline shrink-0 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* Input Area */}
                <div
                  className={cn(
                    "p-3 sm:p-4 border-t shrink-0 space-y-2",
                    isDarkMode
                      ? "bg-[#191613] border-[#352c23]"
                      : "bg-[#d4bc97] border-[#a78a61]",
                  )}
                >
                  {isOffline && (
                    <div
                      role="status"
                      className={cn(
                        "flex items-center gap-2 px-3 py-2 rounded-lg border text-xs",
                        isDarkMode
                          ? "bg-amber-950/35 border-amber-700/50 text-amber-200"
                          : "bg-amber-100/80 border-amber-500/60 text-amber-950",
                      )}
                    >
                      <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>
                        Offline Mode active — saved conversations are still readable, and new AI responses resume once you reconnect.
                      </span>
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={textareaRef}
                      rows={2}
                      value={input}
                      disabled={isOffline}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          handleSend();
                        }
                      }}
                      placeholder={
                        isOffline
                          ? "Reconnect to the internet to ask new questions..."
                          : `Ask a question about "${context.novelTitle}" or this scene...`
                      }
                      className={cn(
                        "flex-1 resize-none rounded-lg border px-3.5 py-2.5 text-sm outline-none transition-colors disabled:opacity-60 disabled:cursor-not-allowed",
                        isDarkMode
                          ? "bg-[#120f0d] border-[#3d342b] text-[#ece6dd] placeholder:text-[#7c7063] focus:border-[#8b7355]"
                          : "bg-[#decaa9] border-[#96784e] text-[#21150c] placeholder:text-[#9c8c78] focus:border-[#8b7355]",
                      )}
                    />
                    <Button
                      onClick={() => handleSend()}
                      disabled={isOffline || !input.trim() || isSending}
                      className={cn(
                        "h-11 px-4 rounded-lg gap-1.5 cursor-pointer shrink-0",
                        isDarkMode
                          ? "bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5] disabled:opacity-40"
                          : "bg-[#2c241a] text-[#fdfbf7] hover:bg-[#463a2b] disabled:opacity-40",
                      )}
                    >
                      {isSending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      <span className="hidden sm:inline">Ask</span>
                    </Button>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] opacity-60 px-0.5">
                    <span>Enter to send · Shift+Enter for new line</span>
                    <span>
                      {uid
                        ? "Synced to your account & device"
                        : "Saved locally on this device"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
