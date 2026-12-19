import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { LANGUAGE_META_BY_CODE, type SupportedLanguage } from '../i18n/translations';
import { useTranslatedTexts } from '../hooks/useTranslatedTexts';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { BookVersion, Novel } from '../types';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  buildUnicodeWordRegex,
  VocabCandidate,
  VocabEntry,
  VocabOccurrence,
  VocabStudyStatus,
} from '../lib/vocabularyExtractor';
import {
  enrichWordDetailsOnFirstView,
  loadBookVocabularyWorkspace,
  lookupAndAddBookWord,
  persistUserVocabEntry,
  persistVocabCatalogSnapshot,
  removeBookVocabWord,
  scanNextVocabBatch,
  UserVocabProgressRecord,
} from '../services/vocabularyService';
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

interface VocabularyBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  novel: Novel | null;
  version: BookVersion;
  uid?: string;
  isDarkMode?: boolean;
  onJumpToPassage?: (
    chapterIndex: number,
    sceneIndex: number,
    dialogueIndex: number,
  ) => void;
  onCatalogUpdated?: (summary: { total: number; mastered: number; saved: number }) => void;
  onVocabEntriesUpdated?: (novelId: string, version: BookVersion, entries: VocabEntry[]) => void;
  initialWordId?: string | null;
}

type StatusFilter = 'all' | 'saved' | 'learning' | 'mastered';
type ActiveMode = 'catalog' | 'flashcards';
type FlashcardDeckFilter = 'study' | 'all' | 'unreviewed';
type ScanStatus = 'idle' | 'scanning' | 'paused' | 'completed';

function renderHighlightedPassage(
  occ: VocabOccurrence,
  isDarkMode: boolean,
  cloakWord = false,
): React.ReactNode {
  const text = occ.lineText || '';
  if (!text) return null;

  let start = occ.matchStart;
  let end = occ.matchEnd;
  const candidateSlice = text.slice(start, end);
  if (
    start < 0 ||
    end <= start ||
    candidateSlice.toLowerCase() !== occ.matchedForm.toLowerCase()
  ) {
    const regex = buildUnicodeWordRegex(occ.matchedForm, 'iu');
    const match = regex.exec(text);
    if (match) {
      start = match.index;
      end = match.index + match[0].length;
    } else {
      return text;
    }
  }

  const before = text.slice(0, start);
  const matched = text.slice(start, end);
  const after = text.slice(end);

  return (
    <>
      {before}
      {cloakWord ? (
        <span
          className={cn(
            'inline-block px-2 py-0.5 mx-0.5 border border-dashed font-sans text-xs tracking-wider uppercase align-baseline',
            isDarkMode
              ? 'border-amber-400/50 bg-amber-500/10 text-amber-200'
              : 'border-amber-700/40 bg-amber-100/70 text-amber-900',
          )}
        >
          [ target word ]
        </span>
      ) : (
        <mark
          className={cn(
            'px-1 py-0.5 font-semibold rounded-[2px]',
            isDarkMode
              ? 'bg-amber-500/25 text-amber-200'
              : 'bg-amber-200/80 text-[#1b1109]',
          )}
        >
          {matched}
        </mark>
      )}
      {after}
    </>
  );
}

export function VocabularyBuilderModal({
  isOpen,
  onClose,
  novel,
  version,
  uid,
  isDarkMode = true,
  onJumpToPassage,
  onCatalogUpdated,
  onVocabEntriesUpdated,
  initialWordId,
}: VocabularyBuilderModalProps) {
  const { language, isNonEnglish, t } = useLanguage();
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [entries, setEntries] = useState<VocabEntry[]>([]);
  const [totalBookWords, setTotalBookWords] = useState(0);
  const [candidates, setCandidates] = useState<VocabCandidate[]>([]);
  const [extractedLanguage, setExtractedLanguage] = useState<SupportedLanguage>('en');
  const [scannedCandidateIds, setScannedCandidateIds] = useState<string[]>([]);
  const [userMap, setUserMap] = useState<Record<string, UserVocabProgressRecord>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [scanStatus, setScanStatus] = useState<ScanStatus>('idle');
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const [mode, setMode] = useState<ActiveMode>('catalog');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [chapterFilter, setChapterFilter] = useState<number | 'all'>('all');
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  const [selectedOccIndex, setSelectedOccIndex] = useState(0);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  // Lazy first-view detail generation (etymology & modern usage example)
  const [detailLoadingIds, setDetailLoadingIds] = useState<Set<string>>(() => new Set());
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});

  // Word lookup in book
  const [isLookupOpen, setIsLookupOpen] = useState(false);
  const [lookupInput, setLookupInput] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState<string | null>(null);

  // Personal study note draft
  const [noteDraft, setNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [noteSavedFlag, setNoteSavedFlag] = useState(false);

  // Flashcard study mode state
  const [deckFilter, setDeckFilter] = useState<FlashcardDeckFilter>('study');
  const [cardIndex, setCardIndex] = useState(0);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [cloakWordInPassage, setCloakWordInPassage] = useState(false);
  const [sessionReviewedCount, setSessionReviewedCount] = useState(0);
  const [sessionMasteredCount, setSessionMasteredCount] = useState(0);

  // Audio pronunciation state
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Refs for controllable scan loop and concurrent lazy detail requests
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanControlRef = useRef<'run' | 'pause' | 'end'>('end');
  const scanSessionActiveRef = useRef(false);
  const entriesRef = useRef<VocabEntry[]>([]);
  const scannedIdsRef = useRef<string[]>([]);
  const userMapRef = useRef<Record<string, UserVocabProgressRecord>>({});
  const detailInFlightRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  useEffect(() => {
    scannedIdsRef.current = scannedCandidateIds;
  }, [scannedCandidateIds]);

  useEffect(() => {
    userMapRef.current = userMap;
  }, [userMap]);

  const novelId = novel?.metadata?.id || '';
  const novelTitle = novel?.metadata?.title || 'Literary Archive';
  const novelAuthor = novel?.metadata?.author;
  const novelYear = novel?.metadata?.year;

  // Load local/cached catalog and candidate pool when modal opens (user explicitly controls Start/Pause/End Scan)
  useEffect(() => {
    if (!isOpen || !novel) return;
    let cancelled = false;

    scanControlRef.current = 'end';
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    scanSessionActiveRef.current = false;

    setMode('catalog');
    setSearchQuery('');
    setStatusFilter('all');
    setChapterFilter('all');
    setAiNotice(null);
    setLookupFeedback(null);
    setIsLookupOpen(false);
    setLookupInput('');
    setMobileShowDetail(false);
    setIsCardFlipped(false);
    setCardIndex(0);
    setSessionReviewedCount(0);
    setSessionMasteredCount(0);
    setDetailLoadingIds(new Set());
    setDetailErrors({});
    detailInFlightRef.current.clear();

    const run = async () => {
      setIsLoading(true);
      try {
        const result = await loadBookVocabularyWorkspace(novel, version, uid, language);
        if (cancelled) return;
        entriesRef.current = result.entries;
        scannedIdsRef.current = result.scannedCandidateIds;
        userMapRef.current = result.userMap;

        setEntries(result.entries);
        setTotalBookWords(result.totalBookWords);
        setCandidates(result.candidates);
        setExtractedLanguage(result.extractedLanguage);
        setScannedCandidateIds(result.scannedCandidateIds);
        setUserMap(result.userMap);

        const isFullyScanned =
          result.candidates.length > 0 &&
          result.scannedCandidateIds.length >= result.candidates.length;
        setScanStatus(isFullyScanned ? 'completed' : 'idle');

        if (result.entries.length > 0) {
          const initialMatch =
            initialWordId &&
            result.entries.find((e) => e.id === initialWordId);
          setSelectedWordId((prev) =>
            initialMatch
              ? initialMatch.id
              : prev && result.entries.some((e) => e.id === prev)
                ? prev
                : result.entries[0].id,
          );
          if (initialMatch) {
            setMobileShowDetail(true);
          }
          setSelectedOccIndex(0);
        } else {
          setSelectedWordId(null);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      scanControlRef.current = 'end';
      scanAbortRef.current?.abort();
      scanAbortRef.current = null;
      scanSessionActiveRef.current = false;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isOpen, novel, version, uid, initialWordId, language]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const counts = useMemo(() => {
    let saved = 0;
    let learning = 0;
    let mastered = 0;
    for (const e of entries) {
      if (e.isSaved) saved += 1;
      if (e.status === 'learning') learning += 1;
      if (e.status === 'mastered') mastered += 1;
    }
    return { all: entries.length, saved, learning, mastered };
  }, [entries]);

  // Sync summary counts & loaded entries to parent only after commit (never inside render or state updaters)
  useEffect(() => {
    if (!isOpen || !novelId || isLoading) return;
    onCatalogUpdated?.({
      total: counts.all,
      mastered: counts.mastered,
      saved: counts.saved,
    });
    onVocabEntriesUpdated?.(novelId, version, entries);
  }, [
    isOpen,
    novelId,
    version,
    isLoading,
    counts.all,
    counts.mastered,
    counts.saved,
    entries,
    onCatalogUpdated,
    onVocabEntriesUpdated,
  ]);

  const chapterOptions = useMemo(() => {
    const seen = new Map<number, string>();
    entries.forEach((e) => {
      e.occurrences.forEach((occ) => {
        if (!seen.has(occ.chapterIndex)) {
          seen.set(occ.chapterIndex, occ.chapterTitle);
        }
      });
    });
    return Array.from(seen.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([index, title]) => ({ index, title }));
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (statusFilter === 'saved' && !entry.isSaved) return false;
      if (statusFilter === 'learning' && entry.status !== 'learning') return false;
      if (statusFilter === 'mastered' && entry.status !== 'mastered') return false;
      if (
        chapterFilter !== 'all' &&
        !entry.occurrences.some((o) => o.chapterIndex === chapterFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        entry.word.toLowerCase().includes(q) ||
        (entry.definition || '').toLowerCase().includes(q) ||
        (entry.etymology || '').toLowerCase().includes(q) ||
        (entry.synonyms || []).some((s) => s.toLowerCase().includes(q)) ||
        entry.occurrences.some((o) => o.lineText.toLowerCase().includes(q))
      );
    });
  }, [entries, statusFilter, chapterFilter, searchQuery]);

  // Keep selectedWordId aligned with visible filtered entries
  useEffect(() => {
    if (!isOpen || filteredEntries.length === 0) return;
    if (!selectedWordId || !filteredEntries.some((e) => e.id === selectedWordId)) {
      setSelectedWordId(filteredEntries[0].id);
      setSelectedOccIndex(0);
    }
  }, [filteredEntries, selectedWordId, isOpen]);

  const activeEntry = useMemo(() => {
    if (!selectedWordId) return filteredEntries[0] || null;
    return (
      filteredEntries.find((e) => e.id === selectedWordId) ||
      entries.find((e) => e.id === selectedWordId) ||
      filteredEntries[0] ||
      null
    );
  }, [filteredEntries, entries, selectedWordId]);

  useEffect(() => {
    setNoteDraft(activeEntry?.note || '');
    setNoteSavedFlag(false);
    setSelectedOccIndex(0);
  }, [activeEntry?.id]);

  const activeOccurrence = useMemo(() => {
    if (!activeEntry || activeEntry.occurrences.length === 0) return null;
    const bounded = Math.min(selectedOccIndex, activeEntry.occurrences.length - 1);
    return activeEntry.occurrences[Math.max(0, bounded)] || null;
  }, [activeEntry, selectedOccIndex]);

  const speakWord = useCallback(
    (word: string, entryLanguage?: SupportedLanguage) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(word);
        const targetLang = entryLanguage || language;
        utterance.lang = LANGUAGE_META_BY_CODE[targetLang]?.bcp47 || 'en-US';
        utterance.rate = 0.88;
        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utterance);
      } catch {
        setIsSpeaking(false);
      }
    },
    [language],
  );

  const updateEntryState = useCallback(
    async (
      target: VocabEntry,
      patch: Partial<Pick<VocabEntry, 'status' | 'isSaved' | 'note'>>,
    ) => {
      if (!novelId) return;
      const optimistic: VocabEntry = {
        ...target,
        ...patch,
        updatedAt: Date.now(),
      };
      setEntries((prev) => {
        const next = prev.map((e) => (e.id === target.id ? optimistic : e));
        entriesRef.current = next;
        return next;
      });
      await persistUserVocabEntry(novelId, optimistic, uid);
    },
    [novelId, uid],
  );

  const handleToggleSaved = useCallback(
    (entry: VocabEntry) => {
      void updateEntryState(entry, { isSaved: !entry.isSaved });
    },
    [updateEntryState],
  );

  const handleSetStatus = useCallback(
    (entry: VocabEntry, status: VocabStudyStatus) => {
      void updateEntryState(entry, { status });
    },
    [updateEntryState],
  );

  const handleSaveNote = useCallback(async () => {
    if (!activeEntry) return;
    setIsSavingNote(true);
    try {
      const trimmed = noteDraft.trim();
      await updateEntryState(activeEntry, {
        note: trimmed.length > 0 ? trimmed : undefined,
      });
      setNoteSavedFlag(true);
      window.setTimeout(() => setNoteSavedFlag(false), 1800);
    } finally {
      setIsSavingNote(false);
    }
  }, [activeEntry, noteDraft, updateEntryState]);

  const triggerFirstViewDetails = useCallback(
    async (entry: VocabEntry) => {
      if (!novel) return;
      if (entry.etymology && entry.exampleSentence && entry.definition) return;
      if (detailInFlightRef.current.has(entry.id)) return;

      detailInFlightRef.current.add(entry.id);
      setDetailLoadingIds((prev) => {
        const next = new Set(prev);
        next.add(entry.id);
        return next;
      });
      setDetailErrors((prev) => {
        if (!prev[entry.id]) return prev;
        const next = { ...prev };
        delete next[entry.id];
        return next;
      });

      try {
        const res = await enrichWordDetailsOnFirstView(
          novel,
          version,
          entry,
          entriesRef.current,
          uid,
          language,
        );
        if (res.entry) {
          setEntries((prev) => {
            const next = prev.map((item) =>
              item.id === res.entry.id
                ? {
                    ...item,
                    partOfSpeech: res.entry.partOfSpeech || item.partOfSpeech,
                    phonetic: res.entry.phonetic || item.phonetic,
                    difficulty: res.entry.difficulty || item.difficulty,
                    definition: res.entry.definition || item.definition,
                    etymology: res.entry.etymology || item.etymology,
                    exampleSentence: res.entry.exampleSentence || item.exampleSentence,
                    synonyms:
                      res.entry.synonyms && res.entry.synonyms.length > 0
                        ? res.entry.synonyms
                        : item.synonyms,
                    enrichedByAi: res.entry.enrichedByAi || item.enrichedByAi,
                    updatedAt: Math.max(item.updatedAt, res.entry.updatedAt),
                  }
                : item,
            );
            entriesRef.current = next;
            return next;
          });
        }
        if (res.error) {
          setDetailErrors((prev) => ({ ...prev, [entry.id]: res.error! }));
        }
      } finally {
        detailInFlightRef.current.delete(entry.id);
        setDetailLoadingIds((prev) => {
          const next = new Set(prev);
          next.delete(entry.id);
          return next;
        });
      }
    },
    [novel, version, uid],
  );

  // Automatically generate Origin & Etymology and Modern Usage Example when a word is first viewed
  useEffect(() => {
    if (!isOpen || mode !== 'catalog' || !activeEntry) return;
    if (activeEntry.etymology && activeEntry.exampleSentence && activeEntry.definition) return;
    if (detailErrors[activeEntry.id] || detailInFlightRef.current.has(activeEntry.id)) return;
    void triggerFirstViewDetails(activeEntry);
  }, [isOpen, mode, activeEntry, detailErrors, triggerFirstViewDetails]);

  const handleEnrichSingleWord = useCallback(
    async (entry: VocabEntry) => {
      setDetailErrors((prev) => {
        if (!prev[entry.id]) return prev;
        const next = { ...prev };
        delete next[entry.id];
        return next;
      });
      await triggerFirstViewDetails(entry);
    },
    [triggerFirstViewDetails],
  );

  const runScanLoop = useCallback(async () => {
    if (!novel || scanSessionActiveRef.current) return;
    if (candidates.length === 0) {
      setScanStatus('completed');
      return;
    }

    scanSessionActiveRef.current = true;
    scanControlRef.current = 'run';
    setScanStatus('scanning');
    setAiNotice(null);

    try {
      while (scanControlRef.current === 'run') {
        const controller = new AbortController();
        scanAbortRef.current = controller;

        const res = await scanNextVocabBatch({
          novel,
          version,
          totalBookWords,
          candidates,
          scannedCandidateIds: scannedIdsRef.current,
          existingEntries: entriesRef.current,
          userMap: userMapRef.current,
          batchSize: 20,
          signal: controller.signal,
          language,
          wordLanguage: extractedLanguage,
        });

        if (res.aborted || scanControlRef.current !== 'run') {
          break;
        }

        if (res.aiError) {
          setAiNotice(res.aiError);
          scanControlRef.current = 'pause';
          setScanStatus('paused');
          break;
        }

        scannedIdsRef.current = res.scannedCandidateIds;
        setScannedCandidateIds(res.scannedCandidateIds);

        setEntries((prev) => {
          const prevById = new Map(prev.map((e) => [e.id, e]));
          const next = res.entries.map((e) => {
            const existing = prevById.get(e.id);
            return existing
              ? {
                  ...e,
                  etymology: e.etymology || existing.etymology,
                  exampleSentence: e.exampleSentence || existing.exampleSentence,
                  definition: e.definition || existing.definition,
                  status: existing.status !== 'unreviewed' ? existing.status : e.status,
                  isSaved: existing.isSaved || e.isSaved,
                  note: existing.note ?? e.note,
                }
              : e;
          });
          entriesRef.current = next;
          return next;
        });

        if (res.entries.length > 0) {
          setSelectedWordId((prev) => prev || res.entries[0].id);
        }

        if (res.done) {
          scanControlRef.current = 'end';
          setScanStatus('completed');
          setAiNotice(
            `Scan complete · ${entriesRef.current.length} advanced ${entriesRef.current.length === 1 ? 'word' : 'words'} cataloged.`,
          );
          break;
        }
      }
    } finally {
      scanAbortRef.current = null;
      scanSessionActiveRef.current = false;
    }
  }, [novel, version, totalBookWords, candidates, language, extractedLanguage]);

  const handleStartOrResumeScan = useCallback(() => {
    void runScanLoop();
  }, [runScanLoop]);

  const handlePauseScan = useCallback(() => {
    scanControlRef.current = 'pause';
    scanAbortRef.current?.abort();
    setScanStatus('paused');
    if (novelId) {
      void persistVocabCatalogSnapshot(
        novelId,
        version,
        totalBookWords,
        candidates.length,
        scannedIdsRef.current,
        entriesRef.current,
        true,
        undefined,
        language,
      );
    }
  }, [novelId, version, totalBookWords, candidates.length, language]);

  const handleEndScan = useCallback(() => {
    scanControlRef.current = 'end';
    scanAbortRef.current?.abort();
    const isComplete =
      candidates.length > 0 && scannedIdsRef.current.length >= candidates.length;
    setScanStatus(isComplete ? 'completed' : 'idle');
    if (novelId) {
      void persistVocabCatalogSnapshot(
        novelId,
        version,
        totalBookWords,
        candidates.length,
        scannedIdsRef.current,
        entriesRef.current,
        true,
        undefined,
        language,
      );
    }
    setAiNotice(
      `Scan ended · ${entriesRef.current.length} ${entriesRef.current.length === 1 ? 'word' : 'words'} cataloged (${scannedIdsRef.current.length} of ${candidates.length} candidates scanned).`,
    );
  }, [novelId, version, totalBookWords, candidates.length, language]);

  const handleLookupSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!novel || !lookupInput.trim() || isLookingUp) return;
      setIsLookingUp(true);
      setLookupFeedback(null);
      try {
        const res = await lookupAndAddBookWord(
          novel,
          version,
          lookupInput.trim(),
          entriesRef.current,
          uid,
          language,
        );
        entriesRef.current = res.entries;
        setEntries(res.entries);
        if (res.entry) {
          setSelectedWordId(res.entry.id);
          setSelectedOccIndex(0);
          setMobileShowDetail(true);
          setStatusFilter('all');
          setChapterFilter('all');
          setSearchQuery('');
          setLookupInput('');
          setLookupFeedback(
            res.alreadyExists
              ? `"${res.entry.word}" is already in your catalog.`
              : `Added "${res.entry.word}" with full passage context.`,
          );
        } else if (res.error) {
          setLookupFeedback(res.error);
        }
      } finally {
        setIsLookingUp(false);
      }
    },
    [novel, version, lookupInput, uid, isLookingUp],
  );

  // Flashcards deck
  const flashcardDeck = useMemo(() => {
    if (deckFilter === 'all') return entries;
    if (deckFilter === 'unreviewed') {
      return entries.filter((e) => e.status === 'unreviewed');
    }
    const studySet = entries.filter((e) => e.isSaved || e.status === 'learning');
    return studySet.length > 0 ? studySet : entries.filter((e) => e.status !== 'mastered');
  }, [entries, deckFilter]);

  const activeFlashcard = flashcardDeck[cardIndex] || null;

  const handleFlashcardDecision = useCallback(
    async (status: 'learning' | 'mastered') => {
      if (!activeFlashcard) return;
      await updateEntryState(activeFlashcard, { status });
      setSessionReviewedCount((c) => c + 1);
      if (status === 'mastered') setSessionMasteredCount((c) => c + 1);
      setIsCardFlipped(false);
      setCardIndex((prev) => prev + 1);
    },
    [activeFlashcard, updateEntryState],
  );

  const handleRemoveWord = useCallback(
    async (entry: VocabEntry) => {
      if (!novelId) return;

      const prevFilteredIndex = filteredEntries.findIndex((e) => e.id === entry.id);
      const nextEntries = entriesRef.current.filter((e) => e.id !== entry.id);
      entriesRef.current = nextEntries;
      setEntries(nextEntries);

      setDetailLoadingIds((prev) => {
        if (!prev.has(entry.id)) return prev;
        const next = new Set(prev);
        next.delete(entry.id);
        return next;
      });
      setDetailErrors((prev) => {
        if (!prev[entry.id]) return prev;
        const next = { ...prev };
        delete next[entry.id];
        return next;
      });

      if (selectedWordId === entry.id) {
        const remainingVisible = filteredEntries.filter((e) => e.id !== entry.id);
        if (remainingVisible.length > 0) {
          const fallbackIdx = Math.min(
            Math.max(0, prevFilteredIndex),
            remainingVisible.length - 1,
          );
          setSelectedWordId(remainingVisible[fallbackIdx].id);
          setSelectedOccIndex(0);
        } else {
          setSelectedWordId(nextEntries[0]?.id || null);
          setSelectedOccIndex(0);
          setMobileShowDetail(false);
        }
      }

      if (mode === 'flashcards') {
        const remainingDeckCount = Math.max(0, flashcardDeck.length - 1);
        setIsCardFlipped(false);
        if (remainingDeckCount === 0) {
          setCardIndex(0);
        } else if (cardIndex >= remainingDeckCount) {
          setCardIndex(remainingDeckCount - 1);
        }
      }

      const res = await removeBookVocabWord({
        novelId,
        version,
        entry,
        existingEntries: nextEntries,
        uid,
        totalBookWords,
        candidatePoolCount: candidates.length,
        scannedCandidateIds: scannedIdsRef.current,
        language,
      });

      onCatalogUpdated?.(res.summary);
      setAiNotice(`Removed "${entry.word}" from vocabulary.`);
    },
    [
      novelId,
      version,
      uid,
      totalBookWords,
      candidates.length,
      filteredEntries,
      selectedWordId,
      mode,
      flashcardDeck.length,
      cardIndex,
      onCatalogUpdated,
    ],
  );

  const modalTextsToTranslate = useMemo(() => {
    if (!isOpen || !isNonEnglish) return [] as string[];
    const list: string[] = [];
    if (novelTitle) list.push(novelTitle);
    if (activeOccurrence?.chapterTitle) list.push(activeOccurrence.chapterTitle);
    if (activeOccurrence?.sceneTitle) list.push(activeOccurrence.sceneTitle);
    return list;
  }, [isOpen, isNonEnglish, novelTitle, activeOccurrence?.chapterTitle, activeOccurrence?.sceneTitle]);
  const trModal = useTranslatedTexts(modalTextsToTranslate, {
    enabled: isOpen && isNonEnglish,
  });

  const getDifficultyLabel = (diff?: string) => {
    if (diff === 'Arcane') return t('vocabDiffArcane');
    if (diff === 'Elevated') return t('vocabDiffElevated');
    if (diff === 'Literary') return t('vocabDiffLiterary');
    return diff;
  };

  if (!isOpen || !novel) return null;

  const totalCandidates = candidates.length;
  const scannedCount = Math.min(scannedCandidateIds.length, totalCandidates);
  const remainingCandidateCount = Math.max(0, totalCandidates - scannedCount);
  const scanProgressPercent =
    totalCandidates > 0 ? Math.min(100, Math.round((scannedCount / totalCandidates) * 100)) : 0;

  const selectedListIndex = activeEntry
    ? filteredEntries.findIndex((e) => e.id === activeEntry.id)
    : -1;

  const handleStepWord = (delta: number) => {
    if (filteredEntries.length === 0) return;
    const base = selectedListIndex >= 0 ? selectedListIndex : 0;
    const nextIdx = (base + delta + filteredEntries.length) % filteredEntries.length;
    setSelectedWordId(filteredEntries[nextIdx].id);
    setSelectedOccIndex(0);
  };

  return (
    <AnimatePresence>
      <div
        className={cn(
          'fixed inset-0 z-[250] flex items-center justify-center modal-safe-backdrop overflow-hidden',
          isMaximized && 'modal-maximized-backdrop',
        )}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="absolute inset-0 bg-black/75 backdrop-blur-md"
          onClick={onClose}
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.98, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98, y: 12 }}
          transition={{ duration: 0.2 }}
          role="dialog"
          aria-modal="true"
          aria-label={`${t('vocabBuilderTitle')} — ${trModal(novelTitle)}`}
          className={cn(
            'relative w-full max-w-6xl h-[92vh] max-h-[min(880px,var(--modal-safe-max-h))] flex flex-col overflow-hidden border shadow-2xl',
            isDarkMode
              ? 'bg-[#141210] border-[#2c241c] text-[#ece6dd]'
              : 'bg-[#dcc7a5] border-[#dcd3c4] text-[#1b1109]',
            isMaximized && 'modal-maximized-panel',
          )}
        >
          {/* Editorial Lexicon Header */}
          <header
            className={cn(
              'px-3.5 sm:px-7 py-3 sm:py-4 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 shrink-0',
              isDarkMode
                ? 'border-[#2c241c] bg-[#191613]'
                : 'border-[#ae926a] bg-[#d0ba97]',
            )}
          >
            <div className="flex items-start justify-between gap-2.5 min-w-0 flex-1">
              <div className="min-w-0 flex-1">
                <div
                  className={cn(
                    'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs uppercase tracking-widest font-sans',
                    isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                  )}
                >
                  <span>{t('vocabBuilderTitle')}</span>
                  {novelAuthor && (
                    <span className="hidden sm:inline-flex items-center gap-2">
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{novelAuthor}</span>
                    </span>
                  )}
                  {novelYear && (
                    <span className="hidden sm:inline-flex items-center gap-2">
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{novelYear}</span>
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {counts.all} {counts.all === 1 ? 'Word' : 'Words'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{t('vocabMasteredCount', { count: counts.mastered })}</span>
                </div>
                <h2 className="text-lg sm:text-2xl font-serif font-bold tracking-tight truncate mt-0.5">
                  {trModal(novelTitle)}
                </h2>
              </div>

              {/* Mobile-pinned Close button */}
              <div className="sm:hidden shrink-0">
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="square"
                  ariaLabel="Close Vocabulary Builder"
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {/* Interactive Catalog / Flashcards Mode Switcher */}
              <div
                className={cn(
                  'grid grid-cols-2 w-full sm:w-auto sm:inline-flex p-1 border font-sans',
                  isDarkMode
                    ? 'bg-[#120f0d] border-[#2c241c]'
                    : 'bg-[#ebe6dc] border-[#dcd3c4]',
                )}
              >
                <button
                  type="button"
                  onClick={() => setMode('catalog')}
                  className={cn(
                    'h-9 sm:h-8 px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                    mode === 'catalog'
                      ? isDarkMode
                        ? 'bg-[#2a231d] text-[#ece6dd] shadow-xs'
                        : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                      : isDarkMode
                        ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                        : 'text-[#665949] hover:text-[#241910]',
                  )}
                >
                  {t('vocabWordCatalog')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('flashcards');
                    setCardIndex(0);
                    setIsCardFlipped(false);
                  }}
                  disabled={entries.length === 0}
                  className={cn(
                    'h-9 sm:h-8 px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                    mode === 'flashcards'
                      ? isDarkMode
                        ? 'bg-[#2a231d] text-[#ece6dd] shadow-xs'
                        : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                      : isDarkMode
                        ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                        : 'text-[#665949] hover:text-[#241910]',
                  )}
                >
                  {t('vocabFlashcardPractice')}
                </button>
              </div>

              <ModalMaximizeButton
                isMaximized={isMaximized}
                onToggle={toggleMaximize}
                className={cn(
                  'h-10 w-10 rounded-none transition-colors',
                  isDarkMode
                    ? 'text-[#c9beae] hover:bg-[#26201b] hover:text-[#ece6dd]'
                    : 'text-[#4a3f35] hover:bg-[#b4976c] hover:text-[#241910]',
                )}
              />

              <div className="hidden sm:block shrink-0">
                <ModalCloseButton
                  onClick={onClose}
                  isDarkMode={isDarkMode}
                  shape="square"
                  className="sm:h-10 sm:w-10"
                  iconClassName="sm:w-5 sm:h-5"
                  ariaLabel="Close Vocabulary Builder"
                />
              </div>
            </div>
          </header>

          {/* Book Scan Control Bar & Progress Indicator */}
          {!isLoading && (
            <div
              className={cn(
                'px-5 sm:px-7 py-3 border-b shrink-0 space-y-2',
                isDarkMode
                  ? 'border-[#2c241c] bg-[#161310]'
                  : 'border-[#ae926a] bg-[#c7ae87]',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-sans">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider',
                      scanStatus === 'scanning'
                        ? isDarkMode
                          ? 'text-amber-300'
                          : 'text-amber-800'
                        : scanStatus === 'completed'
                          ? isDarkMode
                            ? 'text-emerald-400'
                            : 'text-emerald-800'
                          : isDarkMode
                            ? 'text-[#dcd3c4]'
                            : 'text-[#3f372e]',
                    )}
                  >
                    {scanStatus === 'scanning' && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    )}
                    {scanStatus === 'completed' && (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {scanStatus === 'scanning'
                        ? t('vocabScanningBook')
                        : scanStatus === 'paused'
                          ? t('vocabScanPaused')
                          : scanStatus === 'completed'
                            ? t('vocabScanComplete')
                            : scannedCount > 0
                              ? t('vocabScanStopped')
                              : t('vocabReadyToScan')}
                    </span>
                  </span>
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                  <span
                    className={cn(
                      'tabular-nums font-medium',
                      isDarkMode ? 'text-[#c9beae]' : 'text-[#4a3f35]',
                    )}
                  >
                    {scanProgressPercent}%
                  </span>
                  <span aria-hidden="true" className="opacity-40">
                    ·
                  </span>
                  <span
                    className={cn(
                      'tabular-nums',
                      isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                    )}
                  >
                    {scannedCount} of {totalCandidates} candidates processed · {entries.length}{' '}
                    {entries.length === 1 ? 'word' : 'words'} cataloged
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0 font-sans">
                  {scanStatus === 'scanning' ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handlePauseScan}
                        className={cn(
                          'h-8 px-3 rounded-none text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                          isDarkMode
                            ? 'border-[#4a3f35] bg-[#221d18] text-amber-200 hover:bg-[#2c251e]'
                            : 'border-[#c9beae] bg-[#decaa9] text-[#1b1109] hover:bg-[#b4976c]',
                        )}
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>{t('vocabPauseScan')}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleEndScan}
                        className={cn(
                          'h-8 px-3 rounded-none text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                          isDarkMode
                            ? 'border-[#4a3f35] text-[#d9d0c3] hover:bg-[#2b1e1c] hover:text-red-200'
                            : 'border-[#c9beae] bg-[#decaa9] text-[#4a3f35] hover:bg-red-50 hover:text-red-800',
                        )}
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>{t('vocabEndScan')}</span>
                      </Button>
                    </>
                  ) : scanStatus === 'paused' ? (
                    <>
                      <Button
                        type="button"
                        onClick={handleStartOrResumeScan}
                        disabled={remainingCandidateCount === 0}
                        className={cn(
                          'h-8 px-3.5 rounded-none text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                          isDarkMode
                            ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                            : 'bg-[#1c1917] text-white hover:bg-stone-800',
                        )}
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{t('vocabResumeScan')}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleEndScan}
                        className={cn(
                          'h-8 px-3 rounded-none text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                          isDarkMode
                            ? 'border-[#4a3f35] text-[#d9d0c3] hover:bg-[#2b1e1c] hover:text-red-200'
                            : 'border-[#c9beae] bg-[#decaa9] text-[#4a3f35] hover:bg-red-50 hover:text-red-800',
                        )}
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>{t('vocabEndScan')}</span>
                      </Button>
                    </>
                  ) : remainingCandidateCount > 0 ? (
                    <Button
                      type="button"
                      onClick={handleStartOrResumeScan}
                      className={cn(
                        'h-8 px-3.5 rounded-none text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                        isDarkMode
                          ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                          : 'bg-[#1c1917] text-white hover:bg-stone-800',
                      )}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{t('vocabStartScan')}</span>
                    </Button>
                  ) : (
                    <span
                      className={cn(
                        'text-xs font-medium px-2.5 py-1 border',
                        isDarkMode
                          ? 'border-emerald-700/50 bg-emerald-900/20 text-emerald-300'
                          : 'border-emerald-700/30 bg-emerald-50 text-emerald-800',
                      )}
                    >
                      All {totalCandidates} Candidates Scanned
                    </span>
                  )}
                </div>
              </div>

              {/* Scan Progress Track */}
              <div
                role="progressbar"
                aria-label="Vocabulary scan progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={scanProgressPercent}
                className={cn(
                  'w-full h-1.5 overflow-hidden',
                  isDarkMode ? 'bg-[#26201a]' : 'bg-[#e2dad0]',
                )}
              >
                <div
                  className={cn(
                    'h-full transition-all duration-300 ease-out',
                    scanStatus === 'completed'
                      ? isDarkMode
                        ? 'bg-emerald-500'
                        : 'bg-emerald-700'
                      : isDarkMode
                        ? 'bg-amber-400'
                        : 'bg-amber-700',
                  )}
                  style={{ width: `${scanProgressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Optional AI / Offline Status Banner */}
          {aiNotice && (
            <div
              className={cn(
                'px-5 sm:px-7 py-2 border-b text-xs font-sans flex items-center justify-between gap-3 shrink-0',
                isDarkMode
                  ? 'bg-[#1a1612] border-[#2c241c] text-amber-200/90'
                  : 'bg-[#c7ae87] border-[#ae926a] text-[#5a4632]',
              )}
            >
              <span>{aiNotice}</span>
              <button
                type="button"
                onClick={() => setAiNotice(null)}
                aria-label="Dismiss notice"
                className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main Body */}
          {isLoading ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <Loader2
                className={cn(
                  'w-8 h-8 animate-spin mb-4',
                  isDarkMode ? 'text-amber-300' : 'text-amber-700',
                )}
              />
              <h3 className="text-lg font-serif font-semibold">
                Preparing Vocabulary Index for {novelTitle}
              </h3>
              <p
                className={cn(
                  'text-sm font-sans mt-1.5 max-w-md',
                  isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                )}
              >
                Loading any saved catalog and detecting rare words across the book...
              </p>
            </div>
          ) : mode === 'flashcards' ? (
            /* Flashcard Study Mode */
            <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-8 flex flex-col items-center">
              <div className="w-full max-w-3xl space-y-6">
                {/* Deck Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4 border-[#ae926a] dark:border-[#2c241c]">
                  <div
                    className={cn(
                      'inline-flex p-1 border font-sans',
                      isDarkMode
                        ? 'bg-[#120f0d] border-[#2c241c]'
                        : 'bg-[#ebe6dc] border-[#dcd3c4]',
                    )}
                  >
                    {(
                      [
                        { key: 'study', label: t('vocabDeckStudy') },
                        { key: 'unreviewed', label: t('vocabDeckUnreviewed') },
                        { key: 'all', label: 'All Words' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setDeckFilter(opt.key);
                          setCardIndex(0);
                          setIsCardFlipped(false);
                        }}
                        className={cn(
                          'h-8 px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                          deckFilter === opt.key
                            ? isDarkMode
                              ? 'bg-[#2a231d] text-[#ece6dd]'
                              : 'bg-[#decaa9] text-[#1b1109]'
                            : isDarkMode
                              ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                              : 'text-[#665949] hover:text-[#241910]',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-3 font-sans text-xs">
                    <button
                      type="button"
                      onClick={() => setCloakWordInPassage((v) => !v)}
                      className={cn(
                        'h-8 px-3 border inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                        isDarkMode
                          ? 'border-[#332a22] text-[#cfc5b7] hover:bg-[#221d18]'
                          : 'border-[#9b7d53] text-[#4a3f35] hover:bg-[#bca076]',
                      )}
                    >
                      {cloakWordInPassage ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {cloakWordInPassage ? 'Reveal Word in Quote' : 'Hide Word in Quote'}
                      </span>
                    </button>

                    <span
                      className={cn(
                        'tabular-nums',
                        isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                      )}
                    >
                      {flashcardDeck.length > 0
                        ? `Card ${Math.min(cardIndex + 1, flashcardDeck.length)} of ${flashcardDeck.length}`
                        : '0 cards'}
                    </span>
                  </div>
                </div>

                {flashcardDeck.length === 0 ? (
                  <div className="py-16 text-center space-y-3">
                    <p className="font-serif text-lg">No words match this study deck yet.</p>
                    <Button
                      variant="outline"
                      onClick={() => setDeckFilter('all')}
                      className="rounded-none"
                    >
                      Study All Words
                    </Button>
                  </div>
                ) : !activeFlashcard ? (
                  <div
                    className={cn(
                      'p-8 sm:p-10 border text-center space-y-4',
                      isDarkMode
                        ? 'bg-[#181512] border-[#2c241c]'
                        : 'bg-[#decaa9] border-[#ae926a]',
                    )}
                  >
                    <CheckCircle2
                      className={cn(
                        'w-10 h-10 mx-auto',
                        isDarkMode ? 'text-emerald-400' : 'text-emerald-700',
                      )}
                    />
                    <h3 className="text-2xl font-serif font-bold">Practice Round Complete</h3>
                    <p
                      className={cn(
                        'text-sm font-sans tabular-nums',
                        isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                      )}
                    >
                      Reviewed {sessionReviewedCount}{' '}
                      {sessionReviewedCount === 1 ? 'word' : 'words'} · Marked{' '}
                      {t('vocabReviewedCount', { count: sessionMasteredCount })}
                    </p>
                    <div className="flex items-center justify-center gap-3 pt-2">
                      <Button
                        onClick={() => {
                          setCardIndex(0);
                          setIsCardFlipped(false);
                        }}
                        className={cn(
                          'rounded-none h-10 px-5 font-sans text-xs uppercase tracking-wider cursor-pointer',
                          isDarkMode
                            ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                            : 'bg-[#1c1917] text-white hover:bg-stone-800',
                        )}
                      >
                        <RotateCcw className="w-3.5 h-3.5 mr-2" />
                        Practice Again
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setMode('catalog')}
                        className="rounded-none h-10 px-5 font-sans text-xs uppercase tracking-wider cursor-pointer"
                      >
                        {t('vocabBackToCatalog')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={cn(
                      'border p-6 sm:p-9 space-y-6',
                      isDarkMode
                        ? 'bg-[#181512] border-[#2c241c]'
                        : 'bg-[#decaa9] border-[#dcd3c4]',
                    )}
                  >
                    {/* Front: Word + Passage Context */}
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div
                          className={cn(
                            'text-xs uppercase tracking-widest font-sans mb-2 flex flex-wrap items-center gap-2',
                            isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {activeFlashcard.difficulty && (
                            <span>{activeFlashcard.difficulty}</span>
                          )}
                          {activeFlashcard.partOfSpeech && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{activeFlashcard.partOfSpeech}</span>
                            </>
                          )}
                          {activeFlashcard.phonetic && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="lowercase">{activeFlashcard.phonetic}</span>
                            </>
                          )}
                        </div>
                        <h3 className="text-3xl sm:text-4xl font-serif font-bold tracking-tight">
                          {cloakWordInPassage && !isCardFlipped
                            ? '________'
                            : activeFlashcard.word}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => speakWord(activeFlashcard.word, activeFlashcard.language)}
                          className={cn(
                            'h-9 px-3.5 rounded-none text-xs font-sans inline-flex items-center gap-2 cursor-pointer',
                            isDarkMode
                              ? 'border-[#383027] text-[#ece6dd] hover:bg-[#26201b]'
                              : 'border-[#9b7d53] text-[#1b1109] hover:bg-[#bca076]',
                          )}
                        >
                          <Volume2 className={cn('w-3.5 h-3.5', isSpeaking && 'text-amber-500')} />
                          <span>{t('vocabPronounce')}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void handleRemoveWord(activeFlashcard)}
                          aria-label={`Remove ${activeFlashcard.word} from vocabulary`}
                          className={cn(
                            'h-9 px-3 rounded-none text-xs font-sans inline-flex items-center gap-1.5 cursor-pointer',
                            isDarkMode
                              ? 'border-[#383027] text-[#b8ab98] hover:bg-[#2b1e1c] hover:text-red-200'
                              : 'border-[#9b7d53] text-[#6e5f4d] hover:bg-red-50 hover:text-red-800',
                          )}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </Button>
                      </div>
                    </div>

                    {/* Verbatim Passage Context */}
                    {activeFlashcard.occurrences[0] && (
                      <div
                        className={cn(
                          'py-4 border-y space-y-2.5',
                          isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                        )}
                      >
                        <div
                          className={cn(
                            'text-xs font-sans uppercase tracking-wider',
                            isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {activeFlashcard.occurrences[0].chapterTitle} ·{' '}
                          {activeFlashcard.occurrences[0].sceneTitle}
                        </div>

                        {activeFlashcard.occurrences[0].prevLines.slice(-1).map((pl) => (
                          <p
                            key={`fc-prev-${pl.dialogueIndex}`}
                            className={cn(
                              'text-sm font-serif italic opacity-65 leading-relaxed',
                            )}
                          >
                            <span className="font-sans not-italic text-xs uppercase tracking-wider mr-2 opacity-80">
                              {pl.speakerName}:
                            </span>
                            {pl.text}
                          </p>
                        ))}

                        <p className="text-base sm:text-lg font-serif leading-relaxed">
                          <span
                            className={cn(
                              'font-sans text-xs uppercase tracking-wider mr-2',
                              isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                            )}
                          >
                            {activeFlashcard.occurrences[0].speakerName}:
                          </span>
                          {renderHighlightedPassage(
                            activeFlashcard.occurrences[0],
                            isDarkMode,
                            cloakWordInPassage && !isCardFlipped,
                          )}
                        </p>

                        {activeFlashcard.occurrences[0].nextLines.slice(0, 1).map((nl) => (
                          <p
                            key={`fc-next-${nl.dialogueIndex}`}
                            className={cn(
                              'text-sm font-serif italic opacity-65 leading-relaxed',
                            )}
                          >
                            <span className="font-sans not-italic text-xs uppercase tracking-wider mr-2 opacity-80">
                              {nl.speakerName}:
                            </span>
                            {nl.text}
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Reveal / Answer */}
                    {!isCardFlipped ? (
                      <div className="pt-2 flex items-center justify-between gap-3">
                        <Button
                          type="button"
                          onClick={() => setIsCardFlipped(true)}
                          className={cn(
                            'h-10 px-6 rounded-none text-xs uppercase tracking-widest font-sans font-semibold cursor-pointer',
                            isDarkMode
                              ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                              : 'bg-[#1c1917] text-white hover:bg-stone-800',
                          )}
                        >
                          {t('vocabRevealMeaning')}
                        </Button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCardFlipped(false);
                            setCardIndex((prev) => prev + 1);
                          }}
                          className={cn(
                            'text-xs font-sans hover:underline cursor-pointer',
                            isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {t('vocabSkipForNow')}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-4 pt-1">
                        {activeFlashcard.definition ? (
                          <div>
                            <div
                              className={cn(
                                'text-xs uppercase tracking-widest font-sans mb-1',
                                isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                              )}
                            >
                              Definition
                            </div>
                            <p className="text-base font-serif leading-relaxed max-w-prose">
                              {activeFlashcard.definition}
                            </p>
                          </div>
                        ) : (
                          <p
                            className={cn(
                              'text-sm font-sans',
                              isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                            )}
                          >
                            AI definition not yet loaded for this word.
                          </p>
                        )}

                        {activeFlashcard.synonyms && activeFlashcard.synonyms.length > 0 && (
                          <div className="text-xs font-sans">
                            <span
                              className={cn(
                                'uppercase tracking-wider mr-2',
                                isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                              )}
                            >
                              {t('vocabSynonyms')}:
                            </span>
                            <span>{activeFlashcard.synonyms.join(' · ')}</span>
                          </div>
                        )}

                        <div className="pt-3 flex flex-wrap items-center gap-3 border-t border-[#ae926a] dark:border-[#2c241c]">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void handleFlashcardDecision('learning')}
                            className={cn(
                              'h-10 px-5 rounded-none text-xs font-sans font-semibold cursor-pointer',
                              isDarkMode
                                ? 'border-[#383027] text-amber-200 hover:bg-[#26201b]'
                                : 'border-[#c9beae] text-amber-900 hover:bg-[#c5a87a]',
                            )}
                          >
                            {t('vocabStillLearning')}
                          </Button>
                          <Button
                            type="button"
                            onClick={() => void handleFlashcardDecision('mastered')}
                            className={cn(
                              'h-10 px-5 rounded-none text-xs font-sans font-semibold inline-flex items-center gap-1.5 cursor-pointer',
                              isDarkMode
                                ? 'bg-emerald-700 hover:bg-emerald-600 text-white'
                                : 'bg-emerald-800 hover:bg-emerald-900 text-white',
                            )}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t('vocabMarkMastered')}</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Two-Column Curatorial Catalog View */
            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[310px_1fr] lg:grid-cols-[340px_1fr]">
              {/* Left Directory Sidebar */}
              <aside
                className={cn(
                  'flex flex-col min-h-0 border-b md:border-b-0 md:border-r',
                  isDarkMode
                    ? 'border-[#2c241c] bg-[#171411]'
                    : 'border-[#ae926a] bg-[#cbb38e]',
                  mobileShowDetail ? 'hidden md:flex' : 'flex',
                )}
              >
                {/* Search & Segmented Filters */}
                <div
                  className={cn(
                    'p-4 space-y-2.5 border-b shrink-0',
                    isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                  )}
                >
                  <div className="relative">
                    <Search
                      className={cn(
                        'w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none',
                        isDarkMode ? 'text-[#8c7d6b]' : 'text-[#786b59]',
                      )}
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter words, meanings, or quotes..."
                      aria-label="Filter cataloged vocabulary"
                      className={cn(
                        'w-full h-9 pl-9 pr-8 text-sm font-sans border outline-none transition-colors',
                        isDarkMode
                          ? 'bg-[#120f0d] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59] focus:border-[#8b7355]'
                          : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109] placeholder:text-[#8c7d6b] focus:border-[#6e5f4d]',
                      )}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className={cn(
                          'absolute right-2.5 top-1/2 -translate-y-1/2 p-1 cursor-pointer',
                          isDarkMode
                            ? 'text-[#8c7d6b] hover:text-[#ece6dd]'
                            : 'text-[#786b59] hover:text-[#241910]',
                        )}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Study Status Filter Tabs */}
                  <div
                    className={cn(
                      'grid grid-cols-4 gap-1 p-1 border',
                      isDarkMode
                        ? 'bg-[#120f0d] border-[#2c241c]'
                        : 'bg-[#ebe6dc] border-[#dcd3c4]',
                    )}
                  >
                    {(
                      [
                        { key: 'all', label: `All (${counts.all})` },
                        { key: 'saved', label: `${t('vocabFilterSaved')} (${counts.saved})` },
                        { key: 'learning', label: `Study (${counts.learning})` },
                        { key: 'mastered', label: `Known (${counts.mastered})` },
                      ] as const
                    ).map((tab) => {
                      const active = statusFilter === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setStatusFilter(tab.key)}
                          className={cn(
                            'h-7 px-1.5 text-[11px] font-sans font-medium whitespace-nowrap shrink-0 truncate tabular-nums transition-colors cursor-pointer',
                            active
                              ? isDarkMode
                                ? 'bg-[#2a231d] text-[#ece6dd] shadow-xs'
                                : 'bg-[#decaa9] text-[#1b1109] shadow-xs'
                              : isDarkMode
                                ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                                : 'text-[#665949] hover:text-[#241910]',
                          )}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Chapter Filter + Look Up Word Trigger */}
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Filter by chapter"
                      value={chapterFilter === 'all' ? 'all' : String(chapterFilter)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setChapterFilter(val === 'all' ? 'all' : Number(val));
                      }}
                      className={cn(
                        'flex-1 min-w-0 h-8 px-2.5 text-xs font-sans border outline-none truncate',
                        isDarkMode
                          ? 'bg-[#120f0d] border-[#332a22] text-[#d9d0c3]'
                          : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109]',
                      )}
                    >
                      <option value="all">{t('vocabAllChapters')}</option>
                      {chapterOptions.map((ch) => (
                        <option key={ch.index} value={String(ch.index)}>
                          {ch.title}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setIsLookupOpen((v) => !v);
                        setLookupFeedback(null);
                      }}
                      title={t('vocabLookUpTooltip')}
                      className={cn(
                        'h-8 px-2.5 border text-xs font-sans font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors',
                        isLookupOpen
                          ? isDarkMode
                            ? 'bg-[#2a231d] border-[#8b7355] text-amber-200'
                            : 'bg-[#ebe6dc] border-[#6e5f4d] text-[#1b1109]'
                          : isDarkMode
                            ? 'bg-[#120f0d] border-[#332a22] text-[#cfc5b7] hover:bg-[#221d18]'
                            : 'bg-[#decaa9] border-[#9b7d53] text-[#4a3f35] hover:bg-[#bca076]',
                      )}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Look Up</span>
                    </button>
                  </div>

                  {/* Custom Book Word Lookup Drawer */}
                  {isLookupOpen && (
                    <form onSubmit={handleLookupSubmit} className="pt-1 space-y-1.5">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={lookupInput}
                          onChange={(e) => setLookupInput(e.target.value)}
                          placeholder="Find any word in this book..."
                          className={cn(
                            'flex-1 min-w-0 h-8 px-2.5 text-xs font-sans border outline-none',
                            isDarkMode
                              ? 'bg-[#120f0d] border-[#332a22] text-[#ece6dd] placeholder:text-[#786b59]'
                              : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109]',
                          )}
                        />
                        <Button
                          type="submit"
                          disabled={isLookingUp || !lookupInput.trim()}
                          className={cn(
                            'h-8 px-3 rounded-none text-xs font-sans whitespace-nowrap shrink-0 cursor-pointer',
                            isDarkMode
                              ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                              : 'bg-[#1c1917] text-white hover:bg-stone-800',
                          )}
                        >
                          {isLookingUp ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            'Add'
                          )}
                        </Button>
                      </div>
                      {lookupFeedback && (
                        <p
                          className={cn(
                            'text-[11px] font-sans',
                            isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                          )}
                        >
                          {lookupFeedback}
                        </p>
                      )}
                    </form>
                  )}
                </div>

                {/* Scrollable Word List */}
                <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[#e6dfd3] dark:divide-[#2c241c]">
                  {filteredEntries.length === 0 ? (
                    <div className="p-6 text-center text-xs font-sans opacity-70">
                      No vocabulary entries match the current filters.
                    </div>
                  ) : (
                    filteredEntries.map((entry) => {
                      const isActive = activeEntry?.id === entry.id;
                      return (
                        <div
                          key={entry.id}
                          className={cn(
                            'group w-full transition-colors flex items-center gap-1 pr-2',
                            isActive
                              ? isDarkMode
                                ? 'bg-[#26201a] text-[#f5efe6]'
                                : 'bg-[#decaa9] text-[#1b1109]'
                              : isDarkMode
                                ? 'hover:bg-[#1f1b17] text-[#dcd3c4]'
                                : 'hover:bg-[#ede7dc] text-[#292524]',
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedWordId(entry.id);
                              setSelectedOccIndex(0);
                              setMobileShowDetail(true);
                            }}
                            className="flex-1 min-w-0 pl-4 pr-1 py-3 text-left cursor-pointer flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-2">
                                <span className="font-serif font-semibold text-base truncate">
                                  {entry.word}
                                </span>
                                {entry.partOfSpeech && (
                                  <span
                                    className={cn(
                                      'text-[11px] font-sans italic truncate',
                                      isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                                    )}
                                  >
                                    {entry.partOfSpeech}
                                  </span>
                                )}
                              </div>
                              <p
                                className={cn(
                                  'text-xs font-sans truncate mt-0.5',
                                  isDarkMode ? 'text-[#a89985]' : 'text-[#665949]',
                                )}
                              >
                                {entry.definition || entry.occurrences[0]?.lineText || ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 font-sans text-[11px] tabular-nums">
                              {entry.status === 'mastered' && (
                                <CheckCircle2
                                  className={cn(
                                    'w-3.5 h-3.5 shrink-0',
                                    isDarkMode ? 'text-emerald-400' : 'text-emerald-700',
                                  )}
                                  aria-label="Mastered"
                                />
                              )}
                              {entry.isSaved && (
                                <Bookmark
                                  className={cn(
                                    'w-3.5 h-3.5 fill-current shrink-0',
                                    isDarkMode ? 'text-amber-400' : 'text-amber-700',
                                  )}
                                  aria-label="Saved for review"
                                />
                              )}
                              <span
                                className={cn(
                                  isDarkMode ? 'text-[#8c7d6b]' : 'text-[#786b59]',
                                )}
                              >
                                {entry.frequency}×
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleRemoveWord(entry);
                            }}
                            aria-label={`Remove ${entry.word} from vocabulary`}
                            title={`Remove "${entry.word}"`}
                            className={cn(
                              'h-7 w-7 shrink-0 inline-flex items-center justify-center transition-all cursor-pointer opacity-70 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 focus:opacity-100',
                              isActive && 'md:opacity-75',
                              isDarkMode
                                ? 'text-[#9e8f7c] hover:bg-[#2b1e1c] hover:text-red-300'
                                : 'text-[#786b59] hover:bg-red-50 hover:text-red-700',
                            )}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Scan Progress Footer */}
                <div
                  className={cn(
                    'px-4 py-2.5 border-t shrink-0 flex items-center justify-between gap-2 text-[11px] font-sans tabular-nums',
                    isDarkMode
                      ? 'border-[#2c241c] text-[#9e8f7c]'
                      : 'border-[#ae926a] text-[#6e5f4d]',
                  )}
                >
                  <span>
                    {entries.length} {entries.length === 1 ? 'word' : 'words'} cataloged
                  </span>
                  <span>
                    {remainingCandidateCount > 0
                      ? `${remainingCandidateCount} left to scan`
                      : 'Pool complete'}
                  </span>
                </div>
              </aside>

              {/* Right Curatorial Detail Canvas */}
              <section
                className={cn(
                  'min-h-0 overflow-y-auto flex flex-col',
                  isDarkMode ? 'bg-[#141210]' : 'bg-[#dcc7a5]',
                  !mobileShowDetail ? 'hidden md:flex' : 'flex',
                )}
              >
                {!activeEntry ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-md mx-auto space-y-4">
                    {scanStatus === 'scanning' ? (
                      <>
                        <Loader2
                          className={cn(
                            'w-8 h-8 animate-spin',
                            isDarkMode ? 'text-amber-300' : 'text-amber-700',
                          )}
                        />
                        <div className="space-y-1.5">
                          <h3 className="font-serif text-xl font-semibold">
                            Scanning {novelTitle}…
                          </h3>
                          <p
                            className={cn(
                              'text-sm font-sans',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                            )}
                          >
                            Analyzing rare candidate words and grounding definitions in exact book passages.
                          </p>
                        </div>
                      </>
                    ) : entries.length === 0 && remainingCandidateCount > 0 ? (
                      <>
                        <BookOpen className="w-10 h-10 opacity-25" />
                        <div className="space-y-1.5">
                          <h3 className="font-serif text-xl font-semibold">
                            Ready to Scan {novelTitle}
                          </h3>
                          <p
                            className={cn(
                              'text-sm font-sans',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                            )}
                          >
                            Detected {totalCandidates} advanced candidate words outside the 100,000 most common English words. Start a scan to catalog them with full passage context.
                          </p>
                        </div>
                        <Button
                          type="button"
                          onClick={handleStartOrResumeScan}
                          className={cn(
                            'h-10 px-5 rounded-none text-xs font-sans font-semibold uppercase tracking-wider inline-flex items-center gap-2 cursor-pointer',
                            isDarkMode
                              ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                              : 'bg-[#1c1917] text-white hover:bg-stone-800',
                          )}
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>{t('vocabStartScan')}</span>
                        </Button>
                      </>
                    ) : (
                      <>
                        <BookOpen className="w-9 h-9 opacity-20" />
                        <p className="font-serif text-lg">
                          {entries.length === 0
                            ? 'No rare words outside the 100,000 common word threshold were found. Use Look Up to analyze any word from this book.'
                            : 'Select a word to inspect its full context'}
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="p-6 sm:p-8 lg:p-10 space-y-7 max-w-3xl">
                    {/* Mobile Back + Desktop Word Stepper */}
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setMobileShowDetail(false)}
                        className={cn(
                          'md:hidden inline-flex items-center gap-1.5 text-xs font-sans uppercase tracking-wider cursor-pointer',
                          isDarkMode ? 'text-[#cfc5b7]' : 'text-[#4a3f35]',
                        )}
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>{t('vocabWordList')}</span>
                      </button>

                      <div className="ml-auto flex items-center gap-1.5 font-sans text-xs">
                        <span
                          className={cn(
                            'tabular-nums mr-1',
                            isDarkMode ? 'text-[#9e8f7c]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {selectedListIndex >= 0 ? selectedListIndex + 1 : 1} of{' '}
                          {filteredEntries.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleStepWord(-1)}
                          aria-label="Previous word"
                          disabled={filteredEntries.length <= 1}
                          className={cn(
                            'h-8 w-8 border inline-flex items-center justify-center cursor-pointer disabled:opacity-40',
                            isDarkMode
                              ? 'border-[#332a22] hover:bg-[#221d18]'
                              : 'border-[#9b7d53] hover:bg-[#b99d73]',
                          )}
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStepWord(1)}
                          aria-label="Next word"
                          disabled={filteredEntries.length <= 1}
                          className={cn(
                            'h-8 w-8 border inline-flex items-center justify-center cursor-pointer disabled:opacity-40',
                            isDarkMode
                              ? 'border-[#332a22] hover:bg-[#221d18]'
                              : 'border-[#9b7d53] hover:bg-[#b99d73]',
                          )}
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Headword + Metadata + Study Actions */}
                    <div className="space-y-4">
                      <div>
                        <div
                          className={cn(
                            'flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-sans uppercase tracking-widest mb-1.5',
                            isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {activeEntry.difficulty && <span>{getDifficultyLabel(activeEntry.difficulty)}</span>}
                          {activeEntry.partOfSpeech && (
                            <>
                              {activeEntry.difficulty && <span aria-hidden="true">·</span>}
                              <span>{activeEntry.partOfSpeech}</span>
                            </>
                          )}
                          {activeEntry.phonetic && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="lowercase tracking-normal">
                                {activeEntry.phonetic}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {activeEntry.frequency === 1
                              ? t('vocabAppearsOnce')
                              : t('vocabAppearsTimes', { count: activeEntry.frequency })}
                          </span>
                        </div>

                        <h3 className="text-3xl sm:text-4xl font-serif font-bold tracking-tight">
                          {activeEntry.word}
                        </h3>
                      </div>

                      {/* Functional Interactive Controls Row */}
                      <div className="flex flex-wrap items-center gap-2 font-sans">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => speakWord(activeEntry.word, activeEntry.language)}
                          className={cn(
                            'h-9 px-3.5 rounded-none text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                            isDarkMode
                              ? 'border-[#383027] text-[#ece6dd] hover:bg-[#26201b]'
                              : 'border-[#c9beae] bg-[#decaa9] text-[#1b1109] hover:bg-[#bca076]',
                          )}
                        >
                          <Volume2 className={cn('w-3.5 h-3.5', isSpeaking && 'text-amber-500')} />
                          <span>{t('vocabPronounce')}</span>
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => handleToggleSaved(activeEntry)}
                          className={cn(
                            'h-9 px-3.5 rounded-none text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                            activeEntry.isSaved
                              ? isDarkMode
                                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                                : 'border-amber-700/40 bg-amber-100/80 text-amber-900 hover:bg-amber-200/70'
                              : isDarkMode
                                ? 'border-[#383027] text-[#ece6dd] hover:bg-[#26201b]'
                                : 'border-[#c9beae] bg-[#decaa9] text-[#1b1109] hover:bg-[#bca076]',
                          )}
                        >
                          <Bookmark
                            className={cn('w-3.5 h-3.5', activeEntry.isSaved && 'fill-current')}
                          />
                          <span>{activeEntry.isSaved ? t('vocabSavedForReview') : t('vocabSaveForReview')}</span>
                        </Button>

                        {/* Study Status Segmented Selector */}
                        <div
                          className={cn(
                            'inline-flex p-0.5 border',
                            isDarkMode
                              ? 'bg-[#120f0d] border-[#2c241c]'
                              : 'bg-[#ebe6dc] border-[#dcd3c4]',
                          )}
                        >
                          {(
                            [
                              { key: 'unreviewed', label: t('vocabFilterNew') },
                              { key: 'learning', label: t('vocabFilterLearning') },
                              { key: 'mastered', label: t('vocabFilterMastered') },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.key}
                              type="button"
                              onClick={() => handleSetStatus(activeEntry, st.key)}
                              className={cn(
                                'h-7.5 px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer',
                                activeEntry.status === st.key
                                  ? st.key === 'mastered'
                                    ? isDarkMode
                                      ? 'bg-emerald-800/80 text-white'
                                      : 'bg-emerald-800 text-white'
                                    : isDarkMode
                                      ? 'bg-[#2a231d] text-[#ece6dd]'
                                      : 'bg-[#decaa9] text-[#1b1109]'
                                  : isDarkMode
                                    ? 'text-[#9e8f7c] hover:text-[#ece6dd]'
                                    : 'text-[#665949] hover:text-[#241910]',
                              )}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => void handleRemoveWord(activeEntry)}
                          aria-label={`Remove ${activeEntry.word} from vocabulary`}
                          className={cn(
                            'h-9 px-3 rounded-none text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                            isDarkMode
                              ? 'border-[#383027] text-[#b8ab98] hover:bg-[#2b1e1c] hover:text-red-200 hover:border-red-900/60'
                              : 'border-[#c9beae] bg-[#decaa9] text-[#6e5f4d] hover:bg-red-50 hover:text-red-800 hover:border-red-200',
                          )}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </Button>
                      </div>
                    </div>

                    {/* Definition */}
                    <div
                      className={cn(
                        'pt-5 border-t space-y-4',
                        isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                      )}
                    >
                      {activeEntry.definition ? (
                        <div>
                          <h4
                            className={cn(
                              'text-xs uppercase tracking-widest font-sans mb-1.5',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                            )}
                          >
                            Definition
                          </h4>
                          <p className="text-base sm:text-lg font-serif leading-relaxed max-w-prose">
                            {activeEntry.definition}
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <p
                            className={cn(
                              'text-sm font-sans',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                            )}
                          >
                            {detailLoadingIds.has(activeEntry.id)
                              ? 'Generating definition, origin, and modern usage example...'
                              : 'Full book passage context is shown below. Generate definition, origin, and modern usage example.'}
                          </p>
                          <Button
                            type="button"
                            onClick={() => void handleEnrichSingleWord(activeEntry)}
                            disabled={detailLoadingIds.has(activeEntry.id)}
                            className={cn(
                              'h-9 px-4 rounded-none text-xs font-sans font-semibold cursor-pointer',
                              isDarkMode
                                ? 'bg-[#d4c5b0] text-[#141210] hover:bg-[#e5d8c5]'
                                : 'bg-[#1c1917] text-white hover:bg-stone-800',
                            )}
                          >
                            {detailLoadingIds.has(activeEntry.id) ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                            )}
                            <span>{t('vocabEnrichEntry')}</span>
                          </Button>
                        </div>
                      )}
                    </div>

                    {/* Full Book Context Section */}
                    {activeOccurrence && (
                      <div
                        className={cn(
                          'pt-5 border-t space-y-4',
                          isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h4
                              className={cn(
                                'text-xs uppercase tracking-widest font-sans',
                                isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                              )}
                            >
                              {t('vocabFullPassageContext')}
                            </h4>
                            <p
                              className={cn(
                                'text-xs font-sans mt-0.5',
                                isDarkMode ? 'text-[#d9d0c3]' : 'text-[#443c32]',
                              )}
                            >
                              {trModal(activeOccurrence.chapterTitle)} · {trModal(activeOccurrence.sceneTitle)}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 font-sans">
                            {activeEntry.occurrences.length > 1 && (
                              <div className="flex items-center gap-1 mr-1">
                                <button
                                  type="button"
                                  aria-label="Previous occurrence in book"
                                  onClick={() =>
                                    setSelectedOccIndex(
                                      (prev) =>
                                        (prev - 1 + activeEntry.occurrences.length) %
                                        activeEntry.occurrences.length,
                                    )
                                  }
                                  className={cn(
                                    'h-8 w-8 border inline-flex items-center justify-center cursor-pointer',
                                    isDarkMode
                                      ? 'border-[#332a22] hover:bg-[#221d18]'
                                      : 'border-[#9b7d53] hover:bg-[#b99d73]',
                                  )}
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                </button>
                                <span
                                  className={cn(
                                    'text-xs tabular-nums px-1.5',
                                    isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                                  )}
                                >
                                  {selectedOccIndex + 1} / {activeEntry.occurrences.length}
                                </span>
                                <button
                                  type="button"
                                  aria-label="Next occurrence in book"
                                  onClick={() =>
                                    setSelectedOccIndex(
                                      (prev) => (prev + 1) % activeEntry.occurrences.length,
                                    )
                                  }
                                  className={cn(
                                    'h-8 w-8 border inline-flex items-center justify-center cursor-pointer',
                                    isDarkMode
                                      ? 'border-[#332a22] hover:bg-[#221d18]'
                                      : 'border-[#9b7d53] hover:bg-[#b99d73]',
                                  )}
                                >
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}

                            {onJumpToPassage && (
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                  onJumpToPassage(
                                    activeOccurrence.chapterIndex,
                                    activeOccurrence.sceneIndex,
                                    activeOccurrence.dialogueIndex,
                                  );
                                }}
                                className={cn(
                                  'h-8 px-3 rounded-none text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer',
                                  isDarkMode
                                    ? 'border-[#4a3f35] text-amber-200 hover:bg-[#26201b]'
                                    : 'border-[#b8ab98] bg-[#decaa9] text-amber-900 hover:bg-[#bca076]',
                                )}
                              >
                                <span>{t('vocabOpenInReader')}</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Surrounding Scene Context Lines */}
                        <div
                          className={cn(
                            'p-5 border space-y-3',
                            isDarkMode
                              ? 'bg-[#181512] border-[#2c241c]'
                              : 'bg-[#decaa9] border-[#ae926a]',
                          )}
                        >
                          {activeOccurrence.prevLines.map((pl) => (
                            <div
                              key={`prev-${pl.dialogueIndex}`}
                              className={cn(
                                'text-sm font-serif leading-relaxed',
                                isDarkMode ? 'text-[#9e9284]' : 'text-[#6e655b]',
                              )}
                            >
                              <span className="font-sans text-[11px] uppercase tracking-wider mr-2 opacity-80">
                                {pl.speakerName}:
                              </span>
                              <span>{pl.text}</span>
                            </div>
                          ))}

                          <div
                            className={cn(
                              'py-3 text-base sm:text-lg font-serif leading-relaxed',
                              activeOccurrence.prevLines.length > 0 &&
                                'border-t border-[#ae926a] dark:border-[#2c241c]',
                              activeOccurrence.nextLines.length > 0 &&
                                'border-b border-[#ae926a] dark:border-[#2c241c]',
                            )}
                          >
                            <span
                              className={cn(
                                'font-sans text-xs uppercase tracking-wider font-semibold mr-2',
                                isDarkMode ? 'text-amber-300' : 'text-amber-800',
                              )}
                            >
                              {activeOccurrence.speakerName}:
                            </span>
                            <span>{renderHighlightedPassage(activeOccurrence, isDarkMode)}</span>
                          </div>

                          {activeOccurrence.nextLines.map((nl) => (
                            <div
                              key={`next-${nl.dialogueIndex}`}
                              className={cn(
                                'text-sm font-serif leading-relaxed',
                                isDarkMode ? 'text-[#9e9284]' : 'text-[#6e655b]',
                              )}
                            >
                              <span className="font-sans text-[11px] uppercase tracking-wider mr-2 opacity-80">
                                {nl.speakerName}:
                              </span>
                              <span>{nl.text}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Etymology, Synonyms & Modern Example (Etymology & Modern Example generated on first view) */}
                    <div
                      className={cn(
                        'pt-5 border-t grid grid-cols-1 sm:grid-cols-2 gap-6',
                        isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                      )}
                    >
                      <div>
                        <h4
                          className={cn(
                            'text-xs uppercase tracking-widest font-sans mb-1.5',
                            isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {t('vocabOriginEtymology')}
                        </h4>
                        {activeEntry.etymology ? (
                          <p
                            className={cn(
                              'text-sm font-sans leading-relaxed',
                              isDarkMode ? 'text-[#d9d0c3]' : 'text-[#3f372e]',
                            )}
                          >
                            {activeEntry.etymology}
                          </p>
                        ) : detailLoadingIds.has(activeEntry.id) ? (
                          <p
                            className={cn(
                              'text-xs font-sans inline-flex items-center gap-2',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                            )}
                          >
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span>{t('vocabGeneratingDetails')}</span>
                          </p>
                        ) : detailErrors[activeEntry.id] ? (
                          <div className="space-y-2">
                            <p
                              className={cn(
                                'text-xs font-sans',
                                isDarkMode ? 'text-amber-300/90' : 'text-amber-800',
                              )}
                            >
                              {detailErrors[activeEntry.id]}
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => void handleEnrichSingleWord(activeEntry)}
                              className={cn(
                                'h-7 px-2.5 rounded-none text-xs font-sans cursor-pointer',
                                isDarkMode
                                  ? 'border-[#383027] text-[#ece6dd] hover:bg-[#26201b]'
                                  : 'border-[#c9beae] bg-[#decaa9] text-[#1b1109] hover:bg-[#bca076]',
                              )}
                            >
                              Retry
                            </Button>
                          </div>
                        ) : (
                          <p
                            className={cn(
                              'text-xs font-sans',
                              isDarkMode ? 'text-[#8c7d6b]' : 'text-[#786b59]',
                            )}
                          >
                            Pending generation...
                          </p>
                        )}
                      </div>

                      {activeEntry.synonyms && activeEntry.synonyms.length > 0 && (
                        <div>
                          <h4
                            className={cn(
                              'text-xs uppercase tracking-widest font-sans mb-1.5',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                            )}
                          >
                            {t('vocabRelatedSynonyms')}
                          </h4>
                          <p
                            className={cn(
                              'text-sm font-serif leading-relaxed',
                              isDarkMode ? 'text-[#d9d0c3]' : 'text-[#3f372e]',
                            )}
                          >
                            {activeEntry.synonyms.join(' · ')}
                          </p>
                        </div>
                      )}

                      <div className="sm:col-span-2">
                        <h4
                          className={cn(
                            'text-xs uppercase tracking-widest font-sans mb-1.5',
                            isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {t('vocabModernUsageExample')}
                        </h4>
                        {activeEntry.exampleSentence ? (
                          <p
                            className={cn(
                              'text-sm sm:text-base font-serif italic leading-relaxed max-w-prose',
                              isDarkMode ? 'text-[#d9d0c3]' : 'text-[#3f372e]',
                            )}
                          >
                            “{activeEntry.exampleSentence}”
                          </p>
                        ) : detailLoadingIds.has(activeEntry.id) ? (
                          <p
                            className={cn(
                              'text-xs font-sans inline-flex items-center gap-2',
                              isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                            )}
                          >
                            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            <span>Generating modern usage example...</span>
                          </p>
                        ) : !detailErrors[activeEntry.id] ? (
                          <p
                            className={cn(
                              'text-xs font-sans',
                              isDarkMode ? 'text-[#8c7d6b]' : 'text-[#786b59]',
                            )}
                          >
                            Pending generation...
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {/* Personal Study Note */}
                    <div
                      className={cn(
                        'pt-5 border-t space-y-2.5',
                        isDarkMode ? 'border-[#2c241c]' : 'border-[#ae926a]',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="vocab-study-note"
                          className={cn(
                            'text-xs uppercase tracking-widest font-sans',
                            isDarkMode ? 'text-[#a89985]' : 'text-[#6e5f4d]',
                          )}
                        >
                          {t('vocabPersonalStudyNote')}
                        </label>
                        {noteSavedFlag && (
                          <span
                            className={cn(
                              'text-xs font-sans',
                              isDarkMode ? 'text-emerald-400' : 'text-emerald-700',
                            )}
                          >
                            Saved
                          </span>
                        )}
                      </div>
                      <textarea
                        id="vocab-study-note"
                        rows={2}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder={t('vocabNotePlaceholder')}
                        className={cn(
                          'w-full p-3 text-sm font-sans border outline-none resize-y',
                          isDarkMode
                            ? 'bg-[#120f0d] border-[#2c241c] text-[#ece6dd] placeholder:text-[#786b59] focus:border-[#8b7355]'
                            : 'bg-[#decaa9] border-[#9b7d53] text-[#1b1109] placeholder:text-[#8c7d6b] focus:border-[#6e5f4d]',
                        )}
                      />
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={
                            isSavingNote ||
                            noteDraft.trim() === (activeEntry.note || '').trim()
                          }
                          onClick={() => void handleSaveNote()}
                          className={cn(
                            'h-8 px-4 rounded-none text-xs font-sans font-medium cursor-pointer',
                            isDarkMode
                              ? 'border-[#383027] text-[#ece6dd] hover:bg-[#26201b]'
                              : 'border-[#c9beae] bg-[#decaa9] text-[#1b1109] hover:bg-[#bca076]',
                          )}
                        >
                          {isSavingNote ? t('vocabSaving') : t('vocabSaveNote')}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
