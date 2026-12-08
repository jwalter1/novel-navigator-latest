import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  BookMarked,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Edit3,
  ExternalLink,
  ListPlus,
  Loader2,
  LogIn,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { NovelMetadata } from '../types';
import { User } from '../firebase';
import {
  addImportQueueItem,
  addImportQueueItemsBatch,
  buildImportSkillPrompt,
  canDeleteImportQueueItem,
  canModifyImportQueueItem,
  deleteImportQueueItem,
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  getImportQueueItems,
  getImportQueueSyncState,
  ImportQueueItem,
  ImportQueuePriority,
  ImportQueueStatus,
  sanitizeSafeHttpUrl,
  subscribeToImportQueue,
  syncImportQueueFromCloud,
  updateImportQueueItem,
} from '../services/importQueueService';
import { getNextGreatestBooksCandidates } from '../services/importQueueSuggestions';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import {
  getGreatestBooksScoreForBook,
  lookupGreatestBooksEntry,
} from '../data/greatestBooksScores';
import { ImportQueueAuthorBrowser } from './ImportQueueAuthorBrowser';
import { cleanImportQueueNote } from '../data/novelShortOverviews';

interface ImportQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  onLogin: () => void;
  isDarkMode?: boolean;
  novels: NovelMetadata[];
  onSelectNovel: (novelId: string) => void;
}

const CANONICAL_GENRES = [
  'Adventure',
  'Coming-of-Age',
  'Drama',
  'Dystopian',
  'Epic',
  'Expressionist',
  'Fantasy',
  'Folklore',
  'Gothic Fiction',
  'Historical Fiction',
  'Literary Fiction',
  'Modernist',
  'Mystery',
  'Mythology',
  'Nonfiction',
  'Philosophical Fiction',
  'Philosophy',
  'Poetry',
  'Political Science',
  'Psychological Fiction',
  'Religious',
  'Romance',
  'Russian Literature',
  'Satire',
  'Science Fiction',
  'Tragedy',
];

const STATUS_LABELS: Record<ImportQueueStatus, string> = {
  queued: 'Queued',
  in_progress: 'Queued',
  imported: 'Imported',
};

const PRIORITY_LABELS: Record<ImportQueuePriority, string> = {
  high: 'High priority',
  normal: 'Normal',
  low: 'Low priority',
};

function formatAddedDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: sameYear ? undefined : 'numeric',
  });
}

interface FormState {
  title: string;
  author: string;
  year: string;
  genre: string;
  priority: ImportQueuePriority;
  sourceUrl: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  title: '',
  author: '',
  year: '',
  genre: '',
  priority: 'normal',
  sourceUrl: '',
  notes: '',
};

export const ImportQueueModal: React.FC<ImportQueueModalProps> = ({
  isOpen,
  onClose,
  user,
  onLogin,
  isDarkMode = true,
  novels,
  onSelectNovel,
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const prefersReducedMotion = useReducedMotion();
  const [items, setItems] = useState<ImportQueueItem[]>(() => getImportQueueItems());
  const [syncState, setSyncState] = useState(() => getImportQueueSyncState());
  const [activeTab, setActiveTab] = useState<'queued' | 'imported' | 'author'>('queued');
  const [searchQuery, setSearchQuery] = useState('');
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAddingGreatestBatch, setIsAddingGreatestBatch] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const refresh = () => {
      setItems(getImportQueueItems());
      setSyncState(getImportQueueSyncState());
    };
    refresh();
    const unsub = subscribeToImportQueue(refresh);
    if (isOpen) {
      void syncImportQueueFromCloud({ force: true });
    }
    return unsub;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setConfirmDeleteId(null);
      setEditingId(null);
      setFeedbackError(null);
      setFeedbackNotice(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (editingId) {
          setEditingId(null);
        } else if (isAddFormOpen) {
          setIsAddFormOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, editingId, isAddFormOpen, onClose]);

  useEffect(() => {
    if (isOpen && isAddFormOpen) {
      const id = window.setTimeout(() => {
        titleInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(id);
    }
  }, [isOpen, isAddFormOpen]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const genreOptions = useMemo(() => {
    const set = new Set<string>(CANONICAL_GENRES);
    for (const novel of novels) {
      if (Array.isArray(novel.genre)) {
        novel.genre.forEach((g) => g && set.add(g));
      } else if (novel.genre) {
        set.add(novel.genre);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [novels]);

  const itemsWithMatch = useMemo(() => {
    return items.map((item) => {
      const matchedNovel =
        (item.importedNovelId
          ? novels.find((n) => n.id === item.importedNovelId) || null
          : null) || findMatchingLibraryNovel(item.title, item.author, novels);
      const isImported = item.status === 'imported' || Boolean(matchedNovel);
      return { item, matchedNovel, isImported };
    });
  }, [items, novels]);

  const counts = useMemo(() => {
    let queued = 0;
    let imported = 0;
    for (const entry of itemsWithMatch) {
      if (entry.isImported) {
        imported += 1;
      } else {
        queued += 1;
      }
    }
    return { queued, imported };
  }, [itemsWithMatch]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const priorityRank: Record<ImportQueuePriority, number> = {
      high: 0,
      normal: 1,
      low: 2,
    };
    return itemsWithMatch
      .filter(({ item, isImported }) => {
        if (activeTab === 'imported' ? !isImported : isImported) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.author.toLowerCase().includes(q) ||
          (item.genre || '').toLowerCase().includes(q) ||
          (item.year || '').toLowerCase().includes(q) ||
          (item.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aGb = lookupGreatestBooksEntry({
          importedNovelId: a.matchedNovel?.id ?? a.item.importedNovelId,
          title: a.item.title,
          author: a.item.author,
        });
        const bGb = lookupGreatestBooksEntry({
          importedNovelId: b.matchedNovel?.id ?? b.item.importedNovelId,
          title: b.item.title,
          author: b.item.author,
        });
        if (aGb.score !== null && bGb.score === null) return -1;
        if (aGb.score === null && bGb.score !== null) return 1;
        if (aGb.score !== null && bGb.score !== null) {
          if (aGb.score !== bGb.score) return bGb.score - aGb.score;
          if (aGb.rank !== bGb.rank) return aGb.rank - bGb.rank;
        }
        const pDiff = priorityRank[a.item.priority] - priorityRank[b.item.priority];
        if (pDiff !== 0) return pDiff;
        return b.item.createdAt - a.item.createdAt;
      });
  }, [itemsWithMatch, activeTab, searchQuery]);

  const matchedNovelForDraft = useMemo(
    () => findMatchingLibraryNovel(form.title, form.author, novels),
    [form.title, form.author, novels],
  );

  const duplicateForDraft = useMemo(
    () => findDuplicateQueueItem(form.title, form.author, items),
    [form.title, form.author, items],
  );

  const nextGreatestCandidates = useMemo(
    () => getNextGreatestBooksCandidates(novels, items, 20),
    [novels, items],
  );

  const handleAddNextGreatestBatch = async () => {
    setFeedbackError(null);
    setFeedbackNotice(null);

    const { nextBatch } = nextGreatestCandidates;
    if (nextBatch.length === 0) {
      setFeedbackNotice('All curated Greatest Books are already imported or in the queue.');
      return;
    }

    setIsAddingGreatestBatch(true);
    try {
      const { items: added, syncedToCloud } = await addImportQueueItemsBatch(
        nextBatch.map((book) => ({
          title: book.title,
          author: book.author,
          year: book.year,
          genre: book.genre,
          priority: book.priority,
          notes: book.notes,
        })),
      );

      if (added.length === 0) {
        setFeedbackNotice('Those Greatest Books are already in the queue.');
        return;
      }

      setActiveTab('queued');
      const scores = added
        .map((book) =>
          getGreatestBooksScoreForBook({ title: book.title, author: book.author }),
        )
        .filter((s): s is number => s !== null);
      const scoreSummary =
        scores.length > 0
          ? Math.max(...scores) === Math.min(...scores)
            ? ` (Greatest Books ${Math.max(...scores)})`
            : ` (Greatest Books ${Math.max(...scores)}–${Math.min(...scores)})`
          : '';
      const syncSuffix = syncedToCloud
        ? ''
        : ' Sign in to sync across devices.';

      setFeedbackNotice(
        `Added ${added.length} highest-rated ${added.length === 1 ? 'book' : 'books'} to the queue${scoreSummary}.${syncSuffix}`,
      );
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 7000);
    } catch (err) {
      setFeedbackError(
        err instanceof Error
          ? err.message
          : 'Unable to add the next batch of Greatest Books.',
      );
    } finally {
      setIsAddingGreatestBatch(false);
    }
  };

  const handleAuthorBatchAdded = ({
    count,
    author,
    syncedToCloud,
  }: {
    count: number;
    author: string;
    syncedToCloud: boolean;
  }) => {
    setFeedbackError(null);
    if (count === 0) {
      setFeedbackNotice(`Those works by ${author} are already in the queue.`);
    } else {
      const syncSuffix = syncedToCloud
        ? ''
        : ' Sign in to sync across devices.';
      setFeedbackNotice(
        `Added ${count} ${count === 1 ? 'book' : 'books'} by ${author} to the queue.${syncSuffix}`,
      );
    }
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setFeedbackNotice(null), 7000);
  };

  const handleCopyPrompt = async (item: ImportQueueItem) => {
    const prompt = buildImportSkillPrompt(item);
    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedId(item.id);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedId(null), 2200);
    } catch {
      setFeedbackError('Could not access clipboard. Please copy manually.');
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    const title = form.title.trim();
    const author = form.author.trim();
    if (!title || !author) {
      setFeedbackError('Enter both a book title and an author.');
      return;
    }
    if (form.sourceUrl.trim() && !sanitizeSafeHttpUrl(form.sourceUrl)) {
      setFeedbackError('Source link must be a valid http:// or https:// URL.');
      return;
    }
    if (duplicateForDraft) {
      setFeedbackError(`"${duplicateForDraft.title}" is already in the import queue.`);
      return;
    }

    setIsSubmitting(true);
    try {
      await addImportQueueItem({
        title,
        author,
        year: form.year.trim() || undefined,
        genre: form.genre.trim() || undefined,
        priority: form.priority,
        sourceUrl: form.sourceUrl.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      setForm(EMPTY_FORM);
      setIsAddFormOpen(false);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to add book to queue.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEditing = (item: ImportQueueItem) => {
    setFeedbackError(null);
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditForm({
      title: item.title,
      author: item.author,
      year: item.year || '',
      genre: item.genre || '',
      priority: item.priority,
      sourceUrl: item.sourceUrl || '',
      notes: item.notes || '',
    });
  };

  const handleEditSubmit = async (e: React.FormEvent, item: ImportQueueItem) => {
    e.preventDefault();
    setFeedbackError(null);
    const title = editForm.title.trim();
    const author = editForm.author.trim();
    if (!title || !author) {
      setFeedbackError('Book title and author are required.');
      return;
    }
    if (editForm.sourceUrl.trim() && !sanitizeSafeHttpUrl(editForm.sourceUrl)) {
      setFeedbackError('Source link must be a valid http:// or https:// URL.');
      return;
    }

    setBusyItemId(item.id);
    try {
      await updateImportQueueItem(item.id, {
        title,
        author,
        year: editForm.year.trim(),
        genre: editForm.genre.trim(),
        priority: editForm.priority,
        sourceUrl: editForm.sourceUrl.trim(),
        notes: editForm.notes.trim(),
      });
      setEditingId(null);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to update queued book.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleStatusChange = async (
    item: ImportQueueItem,
    nextStatus: ImportQueueStatus,
    matchedNovelId?: string,
  ) => {
    setFeedbackError(null);
    setBusyItemId(item.id);
    try {
      await updateImportQueueItem(item.id, {
        status: nextStatus,
        importedNovelId:
          nextStatus === 'imported'
            ? matchedNovelId || item.importedNovelId || ''
            : item.importedNovelId,
      });
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to update status.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDelete = async (item: ImportQueueItem) => {
    setFeedbackError(null);
    setBusyItemId(item.id);
    try {
      await deleteImportQueueItem(item.id);
      setConfirmDeleteId(null);
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to remove queued book.',
      );
    } finally {
      setBusyItemId(null);
    }
  };

  if (typeof document === 'undefined') return null;

  const surfaceBg = isDarkMode
    ? 'bg-[#161310] border-[#2e2822] text-[#ece6dd]'
    : 'bg-[#fcfbf8] border-[#ddd6ca] text-[#1a1a1a]';
  const subtleBg = isDarkMode
    ? 'bg-[#1d1915] border-[#2e2822]'
    : 'bg-[#f4f1ea] border-[#e5dfd4]';
  const mutedText = isDarkMode ? 'text-[#9c9284]' : 'text-[#665e53]';
  const inputClass = cn(
    'h-8.5 rounded-lg font-sans text-xs border shadow-none focus-visible:ring-1 focus-visible:ring-amber-500',
    isDarkMode
      ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd] placeholder:text-[#72685c]'
      : 'bg-white border-[#dcd4c7] text-[#1a1a1a] placeholder:text-[#8c8376]',
  );

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className={cn(
            'fixed inset-0 z-[220] flex items-center justify-center modal-safe-backdrop',
            isMaximized && 'modal-maximized-backdrop',
          )}
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-queue-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
          />

          {/* Modal Shell */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            className={cn(
              'relative z-10 w-full max-w-3xl max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col rounded-2xl border shadow-2xl overflow-hidden font-sans',
              surfaceBg,
              isMaximized && 'modal-maximized-panel',
            )}
          >
            {/* Header */}
            <div
              className={cn(
                'px-5 py-4 border-b flex items-start justify-between gap-4 shrink-0',
                isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
              )}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <ListPlus className="w-4.5 h-4.5 text-amber-500 shrink-0" />
                  <h2
                    id="import-queue-title"
                    className="font-serif font-bold text-lg tracking-tight leading-none"
                  >
                    Import Queue
                  </h2>
                </div>
                <p className={cn('text-xs mt-1.5 tabular-nums', mutedText)}>
                  {counts.queued} queued · {counts.imported} imported · Ordered by Greatest Books score
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    isAddingGreatestBatch ||
                    nextGreatestCandidates.totalRemaining === 0
                  }
                  onClick={() => void handleAddNextGreatestBatch()}
                  title={
                    nextGreatestCandidates.totalRemaining === 0
                      ? 'All curated Greatest Books are already imported or queued'
                      : `Add the next ${nextGreatestCandidates.nextBatch.length} highest-rated books not yet imported or queued (${nextGreatestCandidates.totalRemaining} remaining)`
                  }
                  className={cn(
                    'h-8 px-2.5 sm:px-3 rounded-lg text-xs font-medium gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45',
                    isDarkMode
                      ? 'bg-[#1f1b17] border-[#352e27] text-[#ece6dd] hover:bg-[#2a241e]'
                      : 'bg-white border-[#d9d2c5] text-[#26211b] hover:bg-[#f2ede4]',
                  )}
                >
                  {isAddingGreatestBatch ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500" />
                  ) : (
                    <ListPlus className="w-3.5 h-3.5 text-amber-500" />
                  )}
                  <span className="hidden sm:inline">
                    {nextGreatestCandidates.totalRemaining === 0
                      ? 'All Greatest Added'
                      : `Next ${nextGreatestCandidates.nextBatch.length} Greatest`}
                  </span>
                  <span className="sm:hidden">
                    {nextGreatestCandidates.totalRemaining === 0
                      ? 'All Added'
                      : `+${nextGreatestCandidates.nextBatch.length} Greatest`}
                  </span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFeedbackError(null);
                    setEditingId(null);
                    setIsAddFormOpen((prev) => !prev);
                  }}
                  className="h-8 px-3 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isAddFormOpen ? (
                    <>
                      <X className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Book</span>
                    </>
                  )}
                </Button>
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    'p-1.5 rounded-lg transition-colors',
                    isDarkMode
                      ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                      : 'text-[#665e53] hover:text-[#1a1a1a] hover:bg-black/5',
                  )}
                />
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Import Queue"
                  className={cn(
                    'p-1.5 rounded-lg transition-colors cursor-pointer',
                    isDarkMode
                      ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                      : 'text-[#665e53] hover:text-[#1a1a1a] hover:bg-black/5',
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Guest Cloud-Sync Notice (subtle, non-intrusive) */}
            {!user && (
              <div
                className={cn(
                  'px-5 py-2 border-b flex items-center justify-between gap-3 text-xs shrink-0',
                  isDarkMode
                    ? 'bg-[#1c1814] border-[#2a241e] text-[#bfb5a8]'
                    : 'bg-[#f6f2ea] border-[#e6e0d5] text-[#524a40]',
                )}
              >
                <span>
                  Viewing the shared queue. Sign in to sync new additions across devices.
                </span>
                <button
                  type="button"
                  onClick={onLogin}
                  className={cn(
                    'inline-flex items-center gap-1.5 font-semibold whitespace-nowrap shrink-0 underline-offset-4 hover:underline cursor-pointer',
                    isDarkMode ? 'text-amber-300' : 'text-amber-800',
                  )}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in</span>
                </button>
              </div>
            )}

            {/* Collapsible Add Book Form */}
            <AnimatePresence initial={false}>
              {isAddFormOpen && (
                <motion.div
                  initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden shrink-0"
                >
                  <form
                    onSubmit={handleAddSubmit}
                    className={cn(
                      'px-5 py-4 border-b space-y-3',
                      subtleBg,
                    )}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold">
                          Title <span className="text-amber-500">*</span>
                        </span>
                        <Input
                          ref={titleInputRef}
                          value={form.title}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, title: e.target.value }))
                          }
                          placeholder="e.g., The Brothers Karamazov"
                          maxLength={240}
                          required
                          className={inputClass}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold">
                          Author <span className="text-amber-500">*</span>
                        </span>
                        <Input
                          value={form.author}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, author: e.target.value }))
                          }
                          placeholder="e.g., Fyodor Dostoevsky"
                          maxLength={180}
                          required
                          className={inputClass}
                        />
                      </label>
                    </div>

                    {/* Live library / duplicate check */}
                    {matchedNovelForDraft && (
                      <div
                        className={cn(
                          'flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs',
                          isDarkMode
                            ? 'bg-emerald-950/30 border-emerald-700/40 text-emerald-200'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-900',
                        )}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                          <span className="truncate">
                            <strong>{matchedNovelForDraft.title}</strong> is already imported in the library.
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectNovel(matchedNovelForDraft.id);
                          }}
                          className="inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 underline-offset-4 hover:underline cursor-pointer"
                        >
                          <span>Open Book</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {duplicateForDraft && (
                      <div
                        className={cn(
                          'rounded-lg border px-3 py-2 text-xs',
                          isDarkMode
                            ? 'bg-amber-950/35 border-amber-600/40 text-amber-200'
                            : 'bg-amber-50 border-amber-300 text-amber-900',
                        )}
                      >
                        <strong>{duplicateForDraft.title}</strong> by {duplicateForDraft.author} is already in the queue ({STATUS_LABELS[duplicateForDraft.status]}).
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="block space-y-1">
                        <span className={cn('text-[11px] font-medium', mutedText)}>
                          Publication Year
                        </span>
                        <Input
                          value={form.year}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, year: e.target.value }))
                          }
                          placeholder="e.g., 1945 or c. 380 BCE"
                          maxLength={40}
                          className={inputClass}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className={cn('text-[11px] font-medium', mutedText)}>
                          Primary Genre
                        </span>
                        <select
                          value={form.genre}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, genre: e.target.value }))
                          }
                          className={cn(
                            'w-full h-8.5 px-2.5 rounded-lg font-sans text-xs border focus:outline-none focus:ring-1 focus:ring-amber-500',
                            isDarkMode
                              ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd]'
                              : 'bg-white border-[#dcd4c7] text-[#1a1a1a]',
                          )}
                        >
                          <option value="">Select genre (optional)</option>
                          {genreOptions.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className={cn('text-[11px] font-medium', mutedText)}>
                          Priority
                        </span>
                        <select
                          value={form.priority}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              priority: e.target.value as ImportQueuePriority,
                            }))
                          }
                          className={cn(
                            'w-full h-8.5 px-2.5 rounded-lg font-sans text-xs border focus:outline-none focus:ring-1 focus:ring-amber-500',
                            isDarkMode
                              ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd]'
                              : 'bg-white border-[#dcd4c7] text-[#1a1a1a]',
                          )}
                        >
                          <option value="high">High Priority</option>
                          <option value="normal">Normal</option>
                          <option value="low">Low Priority</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className={cn('text-[11px] font-medium', mutedText)}>
                          Source URL (optional)
                        </span>
                        <Input
                          value={form.sourceUrl}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, sourceUrl: e.target.value }))
                          }
                          placeholder="https://gutenberg.org/... or reference link"
                          maxLength={600}
                          className={inputClass}
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className={cn('text-[11px] font-medium', mutedText)}>
                          Notes / Edition Preference (optional)
                        </span>
                        <Input
                          value={form.notes}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, notes: e.target.value }))
                          }
                          placeholder="Preferred translation, focus, or voice notes"
                          maxLength={1500}
                          className={inputClass}
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setForm(EMPTY_FORM);
                          setIsAddFormOpen(false);
                        }}
                        className="h-8 px-3 text-xs cursor-pointer"
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={isSubmitting || Boolean(duplicateForDraft)}
                        className="h-8 px-4 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        {isSubmitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>Add to Queue</span>
                      </Button>
                    </div>
                  </form>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Filter & Search Toolbar */}
            <div
              className={cn(
                'px-5 py-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0',
                isDarkMode ? 'border-[#2a241e]' : 'border-[#e6e0d5]',
              )}
            >
              {/* Status tabs: Queued, Imported, By Author */}
              <div
                role="tablist"
                aria-label="Switch import queue view"
                className={cn(
                  'inline-flex items-center p-0.5 rounded-lg border text-xs tabular-nums self-start',
                  isDarkMode
                    ? 'bg-[#110f0c] border-[#2c2620]'
                    : 'bg-[#f1ede5] border-[#dfd8cc]',
                )}
              >
                {(
                  [
                    { key: 'queued', label: 'Queued', count: counts.queued },
                    { key: 'imported', label: 'Imported', count: counts.imported },
                    { key: 'author', label: 'By Author', count: null },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.key)}
                      className={cn(
                        'px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer',
                        active
                          ? isDarkMode
                            ? 'bg-[#26201a] text-[#ece6dd] shadow-xs'
                            : 'bg-white text-[#1a1a1a] shadow-xs'
                          : isDarkMode
                            ? 'text-[#9c9284] hover:text-[#ece6dd]'
                            : 'text-[#665e53] hover:text-[#1a1a1a]',
                      )}
                    >
                      {tab.label}
                      {tab.count !== null && (
                        <>
                          {' '}
                          <span className="opacity-65">{tab.count}</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Search (hidden in By Author tab, which has its own author & work filters) */}
              {activeTab !== 'author' && (
                <div className="relative w-full sm:w-56">
                  <Search
                    className={cn(
                      'w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none',
                      mutedText,
                    )}
                  />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter queue..."
                    aria-label="Filter queued books"
                    className={cn(inputClass, 'pl-8 pr-7 h-8')}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear filter"
                      className={cn(
                        'absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded cursor-pointer',
                        mutedText,
                      )}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Batch Confirmation Notice */}
            {feedbackNotice && (
              <div
                role="status"
                className={cn(
                  'px-5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0',
                  isDarkMode
                    ? 'bg-emerald-950/35 border-emerald-800/45 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900',
                )}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
                  <span>{feedbackNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setFeedbackNotice(null)}
                  className="p-0.5 cursor-pointer shrink-0"
                  aria-label="Dismiss notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Error Banner */}
            {(feedbackError || syncState.error) && (
              <div
                className={cn(
                  'px-5 py-2 border-b text-xs flex items-center justify-between gap-2 shrink-0',
                  isDarkMode
                    ? 'bg-red-950/40 border-red-900/50 text-red-200'
                    : 'bg-red-50 border-red-200 text-red-800',
                )}
              >
                <span>{feedbackError || syncState.error}</span>
                {feedbackError && (
                  <button
                    type="button"
                    onClick={() => setFeedbackError(null)}
                    className="p-0.5 cursor-pointer"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Modal Body: By Author Browser or Queue List */}
            {activeTab === 'author' ? (
              <ImportQueueAuthorBrowser
                novels={novels}
                queueItems={items}
                isDarkMode={isDarkMode}
                onSelectNovel={onSelectNovel}
                onCloseModal={onClose}
                onBatchAdded={handleAuthorBatchAdded}
                onError={(msg) => setFeedbackError(msg)}
              />
            ) : (
            <div className="flex-1 overflow-y-auto px-5 py-3">
              {!syncState.ready && items.length === 0 ? (
                <div className={cn('py-14 flex flex-col items-center justify-center gap-2 text-xs', mutedText)}>
                  <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
                  <span>Loading import queue…</span>
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="py-12 px-4 text-center max-w-md mx-auto">
                  <BookMarked className="w-8 h-8 mx-auto text-amber-500/70 mb-2.5" />
                  <h3 className="font-serif font-bold text-base">
                    {items.length === 0
                      ? 'Your import queue is empty'
                      : searchQuery.trim()
                        ? 'No matching books in this tab'
                        : activeTab === 'imported'
                          ? 'No imported books yet'
                          : 'No queued books remaining'}
                  </h3>
                  <p className={cn('text-xs mt-1 leading-relaxed', mutedText)}>
                    {items.length === 0
                      ? 'Keep track of classic works, philosophy, and nonfiction you want to import into the Visual Library next.'
                      : searchQuery.trim()
                        ? 'Try clearing your search or switching tabs.'
                        : activeTab === 'imported'
                          ? 'Books from the queue appear here automatically once they are imported into the library.'
                          : 'All queued books have been imported. Add a new book or check the Imported tab.'}
                  </p>
                  {(items.length === 0 || (activeTab === 'queued' && !searchQuery.trim())) && !isAddFormOpen && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setIsAddFormOpen(true)}
                      className="mt-4 h-8 px-4 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{items.length === 0 ? 'Add First Book' : 'Add Book'}</span>
                    </Button>
                  )}
                </div>
              ) : (
                <ul className={cn('divide-y', isDarkMode ? 'divide-[#26211c]' : 'divide-[#ebe5da]')}>
                  {filteredEntries.map(({ item, matchedNovel, isImported }) => {
                    const greatestBooksScore = getGreatestBooksScoreForBook({
                      importedNovelId: matchedNovel?.id ?? item.importedNovelId,
                      title: item.title,
                      author: item.author,
                    });
                    const safeHref = sanitizeSafeHttpUrl(item.sourceUrl);
                    const canEdit = canModifyImportQueueItem(item, user);
                    const canDelete = canDeleteImportQueueItem(item, user);
                    const isEditing = editingId === item.id;
                    const isBusy = busyItemId === item.id;
                    const isConfirmingDelete = confirmDeleteId === item.id;
                    const isCopied = copiedId === item.id;

                    if (isEditing) {
                      return (
                        <li key={item.id} className="py-3.5">
                          <form
                            onSubmit={(e) => handleEditSubmit(e, item)}
                            className={cn('rounded-xl border p-3.5 space-y-2.5', subtleBg)}
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <Input
                                value={editForm.title}
                                onChange={(e) =>
                                  setEditForm((prev) => ({ ...prev, title: e.target.value }))
                                }
                                placeholder="Book title"
                                maxLength={240}
                                required
                                className={inputClass}
                              />
                              <Input
                                value={editForm.author}
                                onChange={(e) =>
                                  setEditForm((prev) => ({ ...prev, author: e.target.value }))
                                }
                                placeholder="Author"
                                maxLength={180}
                                required
                                className={inputClass}
                              />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <Input
                                value={editForm.year}
                                onChange={(e) =>
                                  setEditForm((prev) => ({ ...prev, year: e.target.value }))
                                }
                                placeholder="Publication year"
                                maxLength={40}
                                className={inputClass}
                              />
                              <select
                                value={editForm.genre}
                                onChange={(e) =>
                                  setEditForm((prev) => ({ ...prev, genre: e.target.value }))
                                }
                                className={cn(
                                  'w-full h-8.5 px-2.5 rounded-lg font-sans text-xs border focus:outline-none focus:ring-1 focus:ring-amber-500',
                                  isDarkMode
                                    ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd]'
                                    : 'bg-white border-[#dcd4c7] text-[#1a1a1a]',
                                )}
                              >
                                <option value="">Genre (optional)</option>
                                {genreOptions.map((g) => (
                                  <option key={g} value={g}>
                                    {g}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={editForm.priority}
                                onChange={(e) =>
                                  setEditForm((prev) => ({
                                    ...prev,
                                    priority: e.target.value as ImportQueuePriority,
                                  }))
                                }
                                className={cn(
                                  'w-full h-8.5 px-2.5 rounded-lg font-sans text-xs border focus:outline-none focus:ring-1 focus:ring-amber-500',
                                  isDarkMode
                                    ? 'bg-[#12100d] border-[#312a23] text-[#ece6dd]'
                                    : 'bg-white border-[#dcd4c7] text-[#1a1a1a]',
                                )}
                              >
                                <option value="high">High Priority</option>
                                <option value="normal">Normal</option>
                                <option value="low">Low Priority</option>
                              </select>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <Input
                                value={editForm.sourceUrl}
                                onChange={(e) =>
                                  setEditForm((prev) => ({ ...prev, sourceUrl: e.target.value }))
                                }
                                placeholder="Source URL (https://...)"
                                maxLength={600}
                                className={inputClass}
                              />
                              <Input
                                value={editForm.notes}
                                onChange={(e) =>
                                  setEditForm((prev) => ({ ...prev, notes: e.target.value }))
                                }
                                placeholder="Notes or edition preference"
                                maxLength={1500}
                                className={inputClass}
                              />
                            </div>
                            <div className="flex items-center justify-end gap-2 pt-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setEditingId(null)}
                                className="h-7.5 px-3 text-xs cursor-pointer"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="submit"
                                size="sm"
                                disabled={isBusy}
                                className="h-7.5 px-3.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                              >
                                {isBusy ? 'Saving…' : 'Save Changes'}
                              </Button>
                            </div>
                          </form>
                        </li>
                      );
                    }

                    const statusColorClass = isImported
                      ? isDarkMode
                        ? 'text-emerald-400'
                        : 'text-emerald-700'
                      : mutedText;

                    const priorityColorClass =
                      item.priority === 'high'
                        ? isDarkMode
                          ? 'text-amber-300 font-semibold'
                          : 'text-amber-800 font-semibold'
                        : mutedText;

                    return (
                      <li key={item.id} className="py-3.5 flex flex-col gap-2">
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                              <h3 className="font-serif font-bold text-[15px] leading-snug">
                                {item.title}
                              </h3>
                              {item.year && (
                                <span className={cn('text-xs tabular-nums', mutedText)}>
                                  {item.year}
                                </span>
                              )}
                            </div>

                            {/* Clean unboxed inline metadata separated by interpuncts */}
                            <p className={cn('text-xs mt-0.5 leading-relaxed tabular-nums', mutedText)}>
                              <span className={isDarkMode ? 'text-[#d5ccc0]' : 'text-[#363029]'}>
                                {item.author}
                              </span>
                              {greatestBooksScore !== null && (
                                <>
                                  {' · '}
                                  <span
                                    className={cn(
                                      'font-semibold',
                                      isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                    )}
                                    title="Greatest Books of All Time score (0–100)"
                                  >
                                    Greatest Books {greatestBooksScore}
                                  </span>
                                </>
                              )}
                              {item.genre && (
                                <>
                                  {' · '}
                                  <span>{item.genre}</span>
                                </>
                              )}
                              {' · '}
                              <span className={priorityColorClass}>
                                {PRIORITY_LABELS[item.priority]}
                              </span>
                              {' · '}
                              <span className={cn('font-medium', statusColorClass)}>
                                {isImported ? 'Imported' : 'Queued'}
                              </span>
                              {' · '}
                              <span>Added {formatAddedDate(item.createdAt)}</span>
                              {item.localOnly && (
                                <>
                                  {' · '}
                                  <span>Local only</span>
                                </>
                              )}
                            </p>

                            {(() => {
                              const cleanedNote = cleanImportQueueNote(item.notes);
                              if (!cleanedNote) return null;
                              return (
                                <p
                                  className={cn(
                                    'text-xs mt-1.5 leading-relaxed line-clamp-2',
                                    isDarkMode ? 'text-[#b5aba0]' : 'text-[#524b42]',
                                  )}
                                >
                                  {cleanedNote}
                                </p>
                              );
                            })()}

                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={cn(
                                  'inline-flex items-center gap-1 text-[11px] mt-1.5 underline-offset-4 hover:underline',
                                  isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                                )}
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate max-w-md">{safeHref}</span>
                              </a>
                            )}
                          </div>

                          {/* Row Actions */}
                          <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                            {matchedNovel && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  onClose();
                                  onSelectNovel(matchedNovel.id);
                                }}
                                className={cn(
                                  'h-7.5 px-2.5 text-[11px] font-semibold rounded-lg gap-1 whitespace-nowrap cursor-pointer',
                                  isDarkMode
                                    ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-300 hover:bg-emerald-950/60'
                                    : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100',
                                )}
                              >
                                <span>Open in Library</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </Button>
                            )}

                            {!isImported && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => void handleCopyPrompt(item)}
                                title="Copy import prompt for the import skill"
                                className={cn(
                                  'h-7.5 px-2.5 text-[11px] font-medium rounded-lg gap-1.5 whitespace-nowrap cursor-pointer',
                                  isDarkMode
                                    ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd] hover:bg-[#2a241e]'
                                    : 'bg-white border-[#d9d2c5] text-[#26211b] hover:bg-[#f2ede4]',
                                )}
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-500" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <ClipboardCopy className="w-3 h-3 text-amber-500" />
                                    <span>Copy Prompt</span>
                                  </>
                                )}
                              </Button>
                            )}

                            {canEdit && !matchedNovel && (
                              <select
                                aria-label={`Status for ${item.title}`}
                                value={isImported ? 'imported' : 'queued'}
                                disabled={isBusy}
                                onChange={(e) =>
                                  void handleStatusChange(
                                    item,
                                    e.target.value as ImportQueueStatus,
                                    matchedNovel?.id,
                                  )
                                }
                                className={cn(
                                  'h-7.5 px-2 rounded-lg text-[11px] font-medium border focus:outline-none focus:ring-1 focus:ring-amber-500 cursor-pointer',
                                  isDarkMode
                                    ? 'bg-[#1f1b17] border-[#342d26] text-[#ece6dd]'
                                    : 'bg-white border-[#d9d2c5] text-[#26211b]',
                                )}
                              >
                                <option value="queued">Queued</option>
                                <option value="imported">Imported</option>
                              </select>
                            )}

                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => startEditing(item)}
                                disabled={isBusy}
                                title="Edit book details"
                                aria-label={`Edit ${item.title}`}
                                className={cn(
                                  'p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40',
                                  isDarkMode
                                    ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                                    : 'text-[#665e53] hover:text-[#1a1a1a] hover:bg-black/5',
                                )}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {canDelete && (
                              isConfirmingDelete ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleDelete(item)}
                                    disabled={isBusy}
                                    className="h-7 px-2 rounded-md text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white whitespace-nowrap cursor-pointer"
                                  >
                                    {isBusy ? 'Removing…' : 'Remove'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className={cn(
                                      'h-7 px-2 rounded-md text-[11px] font-medium cursor-pointer',
                                      mutedText,
                                    )}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(item.id)}
                                  disabled={isBusy}
                                  title="Remove from queue"
                                  aria-label={`Remove ${item.title} from queue`}
                                  className={cn(
                                    'p-1.5 rounded-lg transition-colors cursor-pointer disabled:opacity-40',
                                    isDarkMode
                                      ? 'text-[#9c9284] hover:text-red-400 hover:bg-red-950/40'
                                      : 'text-[#665e53] hover:text-red-700 hover:bg-red-50',
                                  )}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
};
