import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  History,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { BookVersion, NovelMetadata } from '../types';
import { NOVELS_METADATA } from '../data/novels/metadata';
import { getDynamicCatalogRecord } from '../lib/dynamicCatalog';
import {
  clearAllReadingHistory,
  clearReadingHistoryDay,
  deleteReadingHistoryEntries,
  deleteReadingHistoryEntry,
  fetchReadingHistoryForUser,
  getReadingHistoryEntries,
  ReadingHistoryEntry,
  subscribeToReadingHistory,
} from '../services/readingHistoryService';
import {
  formatUserLabel,
  type RegisteredUserProfile,
} from '../services/adminUsersService';
import { getLocalDateKey, shiftLocalDateKey } from '../services/readingStatsService';
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import { AnchoredDropdownPortal, type AnchoredDropdownAlign } from './AnchoredDropdownPortal';
import { SearchableBookDropdown } from './SearchableBookDropdown';

export interface ReadingHistoryJumpTarget {
  novelId: string;
  version: BookVersion;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  matchText?: string;
}

interface ReadingHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  uid?: string | null;
  isDarkMode?: boolean;
  novels?: NovelMetadata[];
  activeNovelId?: string | null;
  activeNovelTitle?: string;
  initialScope?: 'all' | 'current';
  isAdmin?: boolean;
  registeredUsers?: RegisteredUserProfile[];
  newUserIds?: string[];
  initialTargetUid?: string | null;
  onRefreshUsers?: () => Promise<void> | void;
  onJumpToDialogue: (target: ReadingHistoryJumpTarget) => void;
  anchorEl?: HTMLElement | null;
  anchorAlign?: AnchoredDropdownAlign;
}

interface ConsecutiveDialogGroup {
  id: string;
  dateKey: string;
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: BookVersion;
  versions: BookVersion[];
  chapterIndex: number;
  sceneIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  locationLine: string;
  locationTooltip: string;
  hasMultipleLocations: boolean;
  hasMultipleVersions: boolean;
  /** Entries ordered in natural reading order */
  items: ReadingHistoryEntry[];
  /** Most recently read entry in this group (default jump target) */
  latestEntry: ReadingHistoryEntry;
  earliestReadAt: number;
  latestReadAt: number;
}

type DayWindowFilter = 'today' | '7d' | '30d' | 'all';

const GROUPS_PAGE_SIZE = 40;
const WORDS_PER_PAGE = 250;

function formatPageNumber(words: number): { value: string; isSingular: boolean } {
  const rounded = Math.round(Math.max(0, words) / WORDS_PER_PAGE);
  return {
    value: rounded.toLocaleString(),
    isSingular: rounded === 1,
  };
}

function formatPageCountLabel(words: number): string {
  const { value, isSingular } = formatPageNumber(words);
  return `${value} ${isSingular ? 'page' : 'pages'}`;
}

function formatCompactPageCount(words: number): string {
  const { value } = formatPageNumber(words);
  return `${value}p`;
}

interface DailyTimelineItem {
  dateKey: string;
  label: string;
  monthKey: string;
  monthLabel: string;
  dialogCount: number;
  wordCount: number;
  inWindow: boolean;
}

function parseDateKeyLocal(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

function formatDayHeading(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftLocalDateKey(todayKey, -1)) return 'Yesterday';
  const date = parseDateKeyLocal(dateKey);
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  });
}

function formatTimelineDayLabel(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftLocalDateKey(todayKey, -1)) return 'Yesterday';
  const date = parseDateKeyLocal(dateKey);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function formatMonthHeading(dateKey: string): string {
  const date = parseDateKeyLocal(dateKey);
  return date.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
}

function formatReadTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatTimeRange(earliestReadAt: number, latestReadAt: number): string {
  const start = formatReadTime(earliestReadAt);
  const end = formatReadTime(latestReadAt);
  return start === end ? end : `${start} – ${end}`;
}

function formatCompactTime(earliestReadAt: number, latestReadAt: number): string {
  const start = formatReadTime(earliestReadAt);
  const end = formatReadTime(latestReadAt);
  if (start === end) return end;
  // Strip repeated AM/PM from start when both share the same meridian
  const startMeridian = start.slice(-2);
  const endMeridian = end.slice(-2);
  if (
    (startMeridian === 'AM' || startMeridian === 'PM') &&
    startMeridian === endMeridian
  ) {
    return `${start.slice(0, -2).trim()}–${end}`;
  }
  return `${start}–${end}`;
}

function isNarratorSpeaker(speakerName?: string, characterId?: string): boolean {
  const id = (characterId || '').trim().toLowerCase();
  const name = (speakerName || '').trim().toLowerCase();
  return !name || id === 'narrator' || name === 'narrator';
}

function formatEntryLocation(entry: ReadingHistoryEntry): string {
  return [entry.chapterTitle, entry.sceneTitle].filter(Boolean).join(' · ');
}

function canAppendToConsecutiveGroup(
  group: ConsecutiveDialogGroup,
  entry: ReadingHistoryEntry,
): boolean {
  return group.dateKey === entry.dateKey && group.novelId === entry.novelId;
}

function buildConsecutiveGroups(
  entries: ReadingHistoryEntry[],
): ConsecutiveDialogGroup[] {
  const groups: ConsecutiveDialogGroup[] = [];

  for (const entry of entries) {
    const current = groups[groups.length - 1];
    if (current && canAppendToConsecutiveGroup(current, entry)) {
      current.items.push(entry);
      if (entry.readAt < current.earliestReadAt) {
        current.earliestReadAt = entry.readAt;
      }
      if (entry.readAt > current.latestReadAt) {
        current.latestReadAt = entry.readAt;
        current.latestEntry = entry;
      }
      if (!current.chapterTitle && entry.chapterTitle) {
        current.chapterTitle = entry.chapterTitle;
      }
      if (!current.sceneTitle && entry.sceneTitle) {
        current.sceneTitle = entry.sceneTitle;
      }
    } else {
      groups.push({
        id: entry.id,
        dateKey: entry.dateKey,
        novelId: entry.novelId,
        novelTitle: entry.novelTitle,
        novelAuthor: entry.novelAuthor,
        version: entry.version,
        versions: [entry.version],
        chapterIndex: entry.chapterIndex,
        sceneIndex: entry.sceneIndex,
        chapterTitle: entry.chapterTitle,
        sceneTitle: entry.sceneTitle,
        locationLine: formatEntryLocation(entry),
        locationTooltip: formatEntryLocation(entry) || entry.version,
        hasMultipleLocations: false,
        hasMultipleVersions: false,
        items: [entry],
        latestEntry: entry,
        earliestReadAt: entry.readAt,
        latestReadAt: entry.readAt,
      });
    }
  }

  for (const group of groups) {
    const sceneKeys = new Set<string>();
    const chapterKeys = new Set<number>();
    const versionSet = new Set<BookVersion>();
    for (const item of group.items) {
      sceneKeys.add(`${item.chapterIndex}:${item.sceneIndex}`);
      chapterKeys.add(item.chapterIndex);
      versionSet.add(item.version);
    }

    const hasMultipleLocations = sceneKeys.size > 1;
    const hasMultipleVersions = versionSet.size > 1;

    if (group.items.length > 1) {
      if (!hasMultipleLocations && !hasMultipleVersions) {
        group.items.sort(
          (a, b) => a.dialogueIndex - b.dialogueIndex || a.readAt - b.readAt,
        );
      } else {
        group.items.sort(
          (a, b) =>
            a.readAt - b.readAt ||
            a.chapterIndex - b.chapterIndex ||
            a.sceneIndex - b.sceneIndex ||
            a.dialogueIndex - b.dialogueIndex,
        );
      }
      group.id = `${group.items[0].id}__${group.items[group.items.length - 1].id}`;
    }

    group.versions = Array.from(versionSet);
    group.version = group.latestEntry.version;
    group.chapterIndex = group.latestEntry.chapterIndex;
    group.sceneIndex = group.latestEntry.sceneIndex;
    group.chapterTitle = group.latestEntry.chapterTitle;
    group.sceneTitle = group.latestEntry.sceneTitle;
    group.hasMultipleLocations = hasMultipleLocations;
    group.hasMultipleVersions = hasMultipleVersions;

    const firstItem = group.items[0];
    const lastItem = group.items[group.items.length - 1];
    const firstLoc = formatEntryLocation(firstItem);
    const lastLoc = formatEntryLocation(lastItem);

    if (!hasMultipleLocations) {
      const singleLoc = formatEntryLocation(group.latestEntry);
      group.locationLine = singleLoc;
      group.locationTooltip = singleLoc
        ? `${singleLoc} (${group.version})`
        : group.version;
    } else if (chapterKeys.size === 1) {
      const chapterLabel =
        group.latestEntry.chapterTitle ||
        firstItem.chapterTitle ||
        `Chapter ${group.latestEntry.chapterIndex + 1}`;
      group.locationLine = `${chapterLabel} · ${sceneKeys.size} scenes`;
      group.locationTooltip =
        firstLoc && lastLoc && firstLoc !== lastLoc
          ? `${firstLoc} → ${lastLoc}`
          : group.locationLine;
    } else {
      const firstChap =
        firstItem.chapterTitle || `Chapter ${firstItem.chapterIndex + 1}`;
      const lastChap =
        lastItem.chapterTitle || `Chapter ${lastItem.chapterIndex + 1}`;
      group.locationLine =
        firstChap !== lastChap
          ? `${firstChap} → ${lastChap}`
          : `${lastChap} · ${chapterKeys.size} chapters`;
      group.locationTooltip =
        firstLoc && lastLoc && firstLoc !== lastLoc
          ? `${firstLoc} → ${lastLoc}`
          : group.locationLine;
    }
  }

  return groups;
}

export const ReadingHistoryModal: React.FC<ReadingHistoryModalProps> = ({
  isOpen,
  onClose,
  uid,
  isDarkMode = true,
  novels = [],
  activeNovelId = null,
  activeNovelTitle,
  initialScope = 'all',
  isAdmin = false,
  registeredUsers = [],
  newUserIds = [],
  initialTargetUid = null,
  onRefreshUsers,
  onJumpToDialogue,
  anchorEl = null,
  anchorAlign = 'right',
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const prefersReducedMotion = useReducedMotion();
  const [ownEntries, setOwnEntries] = useState<ReadingHistoryEntry[]>(() =>
    getReadingHistoryEntries(uid),
  );
  const [selectedUserUid, setSelectedUserUid] = useState<string | null>(
    () => (isAdmin && initialTargetUid ? initialTargetUid : uid ?? null),
  );
  const [otherUserEntries, setOtherUserEntries] = useState<ReadingHistoryEntry[]>([]);
  const [isLoadingOtherUser, setIsLoadingOtherUser] = useState(false);
  const [otherUserError, setOtherUserError] = useState<string | null>(null);
  const [otherUserRefreshToken, setOtherUserRefreshToken] = useState(0);
  const [isRefreshingUsers, setIsRefreshingUsers] = useState(false);

  const [scope, setScope] = useState<'all' | 'current'>(() =>
    activeNovelId && initialScope === 'current' ? 'current' : 'all',
  );
  const [windowFilter, setWindowFilter] = useState<DayWindowFilter>('today');
  const [pendingScrollDateKey, setPendingScrollDateKey] = useState<string | null>(null);
  const [visibleTopDateKey, setVisibleTopDateKey] = useState<string | null>(null);
  const [selectedBookId, setSelectedBookId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleGroupCount, setVisibleGroupCount] = useState(GROUPS_PAGE_SIZE);
  const [expandedEntryIds, setExpandedEntryIds] = useState<Record<string, boolean>>({});
  const [expandedGroupIds, setExpandedGroupIds] = useState<Record<string, boolean>>({});
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmClearDay, setConfirmClearDay] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const timelineListRef = useRef<HTMLDivElement | null>(null);
  const mobileTimelineScrollRef = useRef<HTMLDivElement | null>(null);
  const lastSyncedMobileDayRef = useRef<string | null>(null);
  const spineFillRef = useRef<HTMLDivElement | null>(null);
  const spineTipRef = useRef<HTMLSpanElement | null>(null);

  const isViewingOtherUser = Boolean(
    isAdmin && selectedUserUid && selectedUserUid !== uid,
  );
  const rawEntries = isViewingOtherUser ? otherUserEntries : ownEntries;
  const novelMetaById = useMemo(() => {
    const map = new Map<string, NovelMetadata>();
    for (const meta of NOVELS_METADATA) {
      if (meta.id) map.set(meta.id, meta);
    }
    for (const meta of novels) {
      if (meta.id) map.set(meta.id, meta);
    }
    return map;
  }, [novels]);
  const entries = useMemo(
    () =>
      rawEntries.map((entry) => {
        const meta =
          novelMetaById.get(entry.novelId) ||
          getDynamicCatalogRecord(entry.novelId)?.metadata;
        if (!meta) return entry;
        const nextTitle = meta.title || entry.novelTitle;
        const nextAuthor = meta.author || entry.novelAuthor;
        if (nextTitle === entry.novelTitle && nextAuthor === entry.novelAuthor) {
          return entry;
        }
        return { ...entry, novelTitle: nextTitle, novelAuthor: nextAuthor };
      }),
    [rawEntries, novelMetaById],
  );

  const otherRegisteredUsers = useMemo(
    () => registeredUsers.filter((u) => u.uid !== uid),
    [registeredUsers, uid],
  );
  const newUserIdSet = useMemo(() => new Set(newUserIds), [newUserIds]);
  const selectedUserProfile = useMemo(
    () => registeredUsers.find((u) => u.uid === selectedUserUid) || null,
    [registeredUsers, selectedUserUid],
  );

  useEffect(() => {
    setOwnEntries(getReadingHistoryEntries(uid));
    return subscribeToReadingHistory(() => {
      setOwnEntries(getReadingHistoryEntries(uid));
    });
  }, [uid]);

  useEffect(() => {
    if (!isOpen) return;
    setOwnEntries(getReadingHistoryEntries(uid));
    const targetUid =
      isAdmin && initialTargetUid && initialTargetUid !== uid
        ? initialTargetUid
        : uid ?? null;
    setSelectedUserUid(targetUid);
    const targetingOther = Boolean(isAdmin && targetUid && targetUid !== uid);
    setScope(
      !targetingOther && activeNovelId && initialScope === 'current'
        ? 'current'
        : 'all',
    );
    setWindowFilter(targetingOther ? 'all' : 'today');
    setPendingScrollDateKey(null);
    setVisibleTopDateKey(null);
    setSelectedBookId('all');
    setSearchQuery('');
    setVisibleGroupCount(GROUPS_PAGE_SIZE);
    setExpandedGroupIds({});
    setConfirmClearAll(false);
    setConfirmClearDay(null);
    setMobileFiltersOpen(false);
    lastSyncedMobileDayRef.current = null;
    if (isAdmin && onRefreshUsers) {
      void onRefreshUsers();
    }
  }, [isOpen, uid, activeNovelId, initialScope, isAdmin, initialTargetUid]);

  useEffect(() => {
    if (!isOpen || !isViewingOtherUser || !selectedUserUid) {
      setIsLoadingOtherUser(false);
      setOtherUserError(null);
      return;
    }

    let cancelled = false;
    setIsLoadingOtherUser(true);
    setOtherUserError(null);
    setOtherUserEntries([]);

    fetchReadingHistoryForUser(selectedUserUid)
      .then((loaded) => {
        if (cancelled) return;
        setOtherUserEntries(loaded);
      })
      .catch((err) => {
        if (cancelled) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to load reading history for this user.';
        setOtherUserError(msg);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingOtherUser(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, isViewingOtherUser, selectedUserUid, otherUserRefreshToken]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!pendingScrollDateKey) {
      setVisibleGroupCount(GROUPS_PAGE_SIZE);
    }
  }, [scope, windowFilter, selectedBookId, searchQuery, selectedUserUid]);

  const handleSelectUserChange = (nextUidValue: string) => {
    const nextUid = nextUidValue === '__self__' ? (uid ?? null) : nextUidValue;
    setSelectedUserUid(nextUid);
    setPendingScrollDateKey(null);
    setVisibleTopDateKey(null);
    setSelectedBookId('all');
    setSearchQuery('');
    setExpandedGroupIds({});
    setConfirmClearAll(false);
    setConfirmClearDay(null);
    if (nextUid && nextUid !== uid) {
      setScope('all');
      setWindowFilter('all');
    } else {
      setWindowFilter('today');
    }
  };

  const handleAdminRefresh = async () => {
    setIsRefreshingUsers(true);
    try {
      if (onRefreshUsers) {
        await onRefreshUsers();
      }
      if (isViewingOtherUser) {
        setOtherUserRefreshToken((n) => n + 1);
      }
    } finally {
      setIsRefreshingUsers(false);
    }
  };

  const todayKey = useMemo(() => getLocalDateKey(new Date()), [entries.length, isOpen]);
  const sevenDayCutoff = useMemo(() => shiftLocalDateKey(todayKey, -6), [todayKey]);
  const thirtyDayCutoff = useMemo(() => shiftLocalDateKey(todayKey, -29), [todayKey]);

  const novelAccentMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of novels) {
      if (n.accentColor) map.set(n.id, n.accentColor);
    }
    return map;
  }, [novels]);

  const distinctBooks = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const item of entries) {
      const existing = map.get(item.novelId);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(item.novelId, {
          id: item.novelId,
          title: item.novelTitle,
          count: 1,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.title.localeCompare(b.title),
    );
  }, [entries]);

  const baseScopedEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (scope === 'current' && activeNovelId && entry.novelId !== activeNovelId) {
        return false;
      }
      if (scope === 'all' && selectedBookId !== 'all' && entry.novelId !== selectedBookId) {
        return false;
      }
      if (q) {
        const hay = [
          entry.text,
          entry.novelTitle,
          entry.novelAuthor || '',
          entry.speakerName || '',
          entry.chapterTitle || '',
          entry.sceneTitle || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, scope, activeNovelId, selectedBookId, searchQuery]);

  const allScopedGroups = useMemo(
    () => buildConsecutiveGroups(baseScopedEntries),
    [baseScopedEntries],
  );

  const dailyTimeline = useMemo<DailyTimelineItem[]>(() => {
    const byDay = new Map<
      string,
      {
        dialogCount: number;
        wordCount: number;
      }
    >();

    for (const entry of baseScopedEntries) {
      const existing = byDay.get(entry.dateKey);
      if (existing) {
        existing.dialogCount += 1;
        existing.wordCount += entry.wordCount;
      } else {
        byDay.set(entry.dateKey, {
          dialogCount: 1,
          wordCount: entry.wordCount,
        });
      }
    }

    return Array.from(byDay.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([dateKey, agg]) => {
        const inWindow =
          windowFilter === 'all'
            ? true
            : windowFilter === 'today'
              ? dateKey === todayKey
              : windowFilter === '7d'
                ? dateKey >= sevenDayCutoff
                : dateKey >= thirtyDayCutoff;

        return {
          dateKey,
          label: formatTimelineDayLabel(dateKey, todayKey),
          monthKey: dateKey.slice(0, 7),
          monthLabel: formatMonthHeading(dateKey),
          dialogCount: agg.dialogCount,
          wordCount: agg.wordCount,
          inWindow,
        };
      });
  }, [baseScopedEntries, windowFilter, todayKey, sevenDayCutoff, thirtyDayCutoff]);

  const maxDailyDialogs = useMemo(
    () => dailyTimeline.reduce((max, day) => Math.max(max, day.dialogCount), 1),
    [dailyTimeline],
  );

  const showMultipleMonths = useMemo(() => {
    const months = new Set(dailyTimeline.map((d) => d.monthKey));
    return months.size > 1;
  }, [dailyTimeline]);

  const filteredEntries = useMemo(() => {
    return baseScopedEntries.filter((entry) => {
      if (windowFilter === 'today' && entry.dateKey !== todayKey) {
        return false;
      }
      if (windowFilter === '7d' && entry.dateKey < sevenDayCutoff) {
        return false;
      }
      if (windowFilter === '30d' && entry.dateKey < thirtyDayCutoff) {
        return false;
      }
      return true;
    });
  }, [
    baseScopedEntries,
    windowFilter,
    todayKey,
    sevenDayCutoff,
    thirtyDayCutoff,
  ]);

  const allConsecutiveGroups = useMemo(() => {
    return allScopedGroups.filter((group) => {
      if (windowFilter === 'today' && group.dateKey !== todayKey) {
        return false;
      }
      if (windowFilter === '7d' && group.dateKey < sevenDayCutoff) {
        return false;
      }
      if (windowFilter === '30d' && group.dateKey < thirtyDayCutoff) {
        return false;
      }
      return true;
    });
  }, [allScopedGroups, windowFilter, todayKey, sevenDayCutoff, thirtyDayCutoff]);

  const summaryStats = useMemo(() => {
    const bookIds = new Set<string>();
    const dayKeys = new Set<string>();
    let totalWords = 0;
    for (const item of filteredEntries) {
      bookIds.add(item.novelId);
      dayKeys.add(item.dateKey);
      totalWords += item.wordCount;
    }
    return {
      dialogs: filteredEntries.length,
      groups: allConsecutiveGroups.length,
      books: bookIds.size,
      days: dayKeys.size,
      words: totalWords,
    };
  }, [filteredEntries, allConsecutiveGroups.length]);

  const visibleGroups = useMemo(
    () => allConsecutiveGroups.slice(0, visibleGroupCount),
    [allConsecutiveGroups, visibleGroupCount],
  );

  const groupedByDay = useMemo(() => {
    const dayList: {
      dateKey: string;
      heading: string;
      dialogCount: number;
      groups: ConsecutiveDialogGroup[];
    }[] = [];
    const byDate = new Map<string, ConsecutiveDialogGroup[]>();
    for (const group of visibleGroups) {
      const existing = byDate.get(group.dateKey);
      if (existing) {
        existing.push(group);
      } else {
        byDate.set(group.dateKey, [group]);
      }
    }
    for (const [dateKey, groups] of byDate.entries()) {
      const dialogCount = groups.reduce((acc, g) => acc + g.items.length, 0);
      dayList.push({
        dateKey,
        heading: formatDayHeading(dateKey, todayKey),
        dialogCount,
        groups,
      });
    }
    return dayList;
  }, [visibleGroups, todayKey]);

  const syncTimelineWithFeedScroll = useCallback(() => {
    const container = feedScrollRef.current;
    if (!container) return;
    const sections = container.querySelectorAll<HTMLElement>('[data-day-key]');
    if (sections.length === 0) {
      if (spineFillRef.current) {
        spineFillRef.current.style.height = '0px';
      }
      if (spineTipRef.current) {
        spineTipRef.current.style.opacity = '0';
      }
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const containerTop = containerRect.top;
    const maxFeedScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const feedRatio =
      maxFeedScroll > 0
        ? Math.min(1, Math.max(0, container.scrollTop / maxFeedScroll))
        : 0;

    let activeSection = sections[0];
    for (const sec of sections) {
      const topDelta = sec.getBoundingClientRect().top - containerTop;
      if (topDelta <= 44) {
        activeSection = sec;
      } else {
        break;
      }
    }

    const currentKey = activeSection.dataset.dayKey || null;
    if (currentKey) {
      setVisibleTopDateKey((prev) => (prev === currentKey ? prev : currentKey));
    }

    const activeRect = activeSection.getBoundingClientRect();
    const dayProgress =
      maxFeedScroll === 0
        ? 0
        : feedRatio >= 0.995
          ? 1
          : Math.min(
              1,
              Math.max(0, (containerTop - activeRect.top + 16) / Math.max(1, activeRect.height)),
            );

    const listEl = timelineListRef.current;
    const scrollEl = timelineScrollRef.current;
    if (listEl && currentKey) {
      const activeBtn = listEl.querySelector<HTMLElement>(
        `button[data-timeline-day="${currentKey}"]`,
      );
      if (activeBtn) {
        const markerY = activeBtn.offsetTop + 13 + dayProgress * Math.max(0, activeBtn.offsetHeight - 13);
        const fillHeight = Math.max(0, markerY - 10);
        if (spineFillRef.current) {
          spineFillRef.current.style.height = `${fillHeight}px`;
        }
        if (spineTipRef.current) {
          spineTipRef.current.style.opacity = '1';
          spineTipRef.current.style.transform = `translate3d(0, ${fillHeight}px, 0)`;
        }
        if (scrollEl) {
          const maxTimelineScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
          if (maxTimelineScroll > 0) {
            const targetTop = Math.min(
              maxTimelineScroll,
              Math.max(0, markerY - scrollEl.clientHeight * 0.38),
            );
            scrollEl.scrollTop = feedRatio <= 0.005 ? 0 : targetTop;
          }
        }
      }
    }

    const mobileStrip = mobileTimelineScrollRef.current;
    if (
      mobileStrip &&
      currentKey &&
      mobileStrip.offsetParent !== null &&
      lastSyncedMobileDayRef.current !== currentKey
    ) {
      lastSyncedMobileDayRef.current = currentKey;
      const activeChip = mobileStrip.querySelector<HTMLElement>(
        `button[data-mobile-timeline-day="${currentKey}"]`,
      );
      if (activeChip) {
        const targetLeft =
          activeChip.offsetLeft -
          mobileStrip.clientWidth / 2 +
          activeChip.offsetWidth / 2;
        const maxLeft = Math.max(0, mobileStrip.scrollWidth - mobileStrip.clientWidth);
        mobileStrip.scrollTo({
          left: Math.max(0, Math.min(maxLeft, targetLeft)),
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }
    }
  }, [prefersReducedMotion]);

  useEffect(() => {
    if (groupedByDay.length > 0) {
      setVisibleTopDateKey((prev) =>
        prev && groupedByDay.some((d) => d.dateKey === prev)
          ? prev
          : groupedByDay[0].dateKey,
      );
    } else {
      setVisibleTopDateKey(null);
    }
    const rafId = window.requestAnimationFrame(() => {
      syncTimelineWithFeedScroll();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, groupedByDay, dailyTimeline, syncTimelineWithFeedScroll]);

  useEffect(() => {
    if (!pendingScrollDateKey) return;
    const container = feedScrollRef.current;
    if (!container) return;

    const existingSection = container.querySelector<HTMLElement>(
      `[data-day-key="${pendingScrollDateKey}"]`,
    );
    if (existingSection) {
      const containerRect = container.getBoundingClientRect();
      const targetTop =
        existingSection.getBoundingClientRect().top -
        containerRect.top +
        container.scrollTop -
        36;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
      setVisibleTopDateKey(pendingScrollDateKey);
      setPendingScrollDateKey(null);
      return;
    }

    // Expand visibleGroupCount if the target day is further down in the current window
    let lastIndexForDay = -1;
    for (let i = 0; i < allConsecutiveGroups.length; i++) {
      if (allConsecutiveGroups[i].dateKey === pendingScrollDateKey) {
        lastIndexForDay = i;
      }
    }
    if (lastIndexForDay >= 0) {
      const neededCount = Math.max(visibleGroupCount, lastIndexForDay + 1);
      if (neededCount > visibleGroupCount) {
        setVisibleGroupCount(neededCount);
        return;
      }
    }
    // Day wasn't found in the current list after expansion — stop waiting
    setPendingScrollDateKey(null);
  }, [
    pendingScrollDateKey,
    allConsecutiveGroups,
    visibleGroupCount,
    prefersReducedMotion,
  ]);

  const handleTimelineDayClick = useCallback(
    (dateKey: string) => {
      // Automatically widen windowFilter if the clicked day falls outside the active window
      if (windowFilter === 'today' && dateKey !== todayKey) {
        if (dateKey >= sevenDayCutoff) {
          setWindowFilter('7d');
        } else if (dateKey >= thirtyDayCutoff) {
          setWindowFilter('30d');
        } else {
          setWindowFilter('all');
        }
      } else if (windowFilter === '7d' && dateKey < sevenDayCutoff) {
        if (dateKey >= thirtyDayCutoff) {
          setWindowFilter('30d');
        } else {
          setWindowFilter('all');
        }
      } else if (windowFilter === '30d' && dateKey < thirtyDayCutoff) {
        setWindowFilter('all');
      }
      setPendingScrollDateKey(dateKey);
    },
    [windowFilter, todayKey, sevenDayCutoff, thirtyDayCutoff],
  );

  const hasMoreGroups = visibleGroupCount < allConsecutiveGroups.length;
  const isSearching = searchQuery.trim().length > 0;
  const activeMobileFilterCount =
    (isSearching ? 1 : 0) +
    (activeNovelId && scope === 'current' ? 1 : 0) +
    (scope === 'all' && selectedBookId !== 'all' ? 1 : 0);
  const showTimelineSidebar =
    dailyTimeline.length > 0 && !(isViewingOtherUser && (isLoadingOtherUser || otherUserError));
  const windowSubtitle =
    windowFilter === 'today'
      ? 'Today'
      : windowFilter === '7d'
        ? 'Last 7 days'
        : windowFilter === '30d'
          ? 'Last 30 days'
          : 'All time';

  const handleJump = (entry: ReadingHistoryEntry) => {
    onJumpToDialogue({
      novelId: entry.novelId,
      version: entry.version,
      chapterIndex: entry.chapterIndex,
      sceneIndex: entry.sceneIndex,
      dialogueIndex: entry.dialogueIndex,
      chapterTitle: entry.chapterTitle,
      sceneTitle: entry.sceneTitle,
      matchText: entry.text.slice(0, 140),
    });
    onClose();
  };

  const panelBody = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={cn(
        anchorEl
          ? 'w-full h-full max-h-full flex flex-col rounded-xl border shadow-2xl overflow-hidden min-h-0'
          : 'w-full sm:max-w-[min(95vw,1380px)] h-[100dvh] sm:h-auto sm:max-h-[min(92vh,var(--modal-safe-max-h))] flex flex-col rounded-none sm:rounded-xl border-0 sm:border shadow-2xl overflow-hidden',
        isDarkMode
          ? 'bg-[#15171c] border-[#2b2f3a] text-slate-100'
          : 'bg-[#fcfcfb] border-[#a4875e] text-slate-900',
        isMaximized && 'modal-maximized-panel',
      )}
    >
            {/* Compact Header & Controls */}
            <div
              className={cn(
                'px-3 sm:px-4 pt-[max(0.5rem,calc(env(safe-area-inset-top)+0.35rem))] sm:pt-2.5 pb-2 border-b shrink-0',
                isDarkMode ? 'border-[#262a34]' : 'border-[#a4875e]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <History className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <h2
                      id="reading-history-title"
                      className="text-base sm:text-lg font-serif font-bold tracking-tight whitespace-nowrap"
                    >
                      Reading History
                    </h2>
                  </div>
                  <p
                    className={cn(
                      'text-[11px] sm:text-xs font-sans flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums',
                      isDarkMode ? 'text-slate-400' : 'text-slate-600',
                    )}
                  >
                    <span>{windowSubtitle}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {summaryStats.dialogs.toLocaleString()}{' '}
                      {summaryStats.dialogs === 1 ? 'dialog' : 'dialogs'}
                    </span>
                    {summaryStats.books > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {summaryStats.books}{' '}
                          {summaryStats.books === 1 ? 'book' : 'books'}
                        </span>
                      </>
                    )}
                    {summaryStats.words > 0 && (
                      <>
                        <span className="hidden md:inline" aria-hidden="true">·</span>
                        <span className="hidden md:inline">
                          {summaryStats.words.toLocaleString()} words
                        </span>
                        <span className="hidden md:inline" aria-hidden="true">·</span>
                        <span
                          className="hidden md:inline"
                          title="Estimated at 250 words per page"
                        >
                          {formatPageCountLabel(summaryStats.words)}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {/* Inline Admin Reader Switcher on sm+ */}
                  {isAdmin && (
                    <div
                      className={cn(
                        'hidden sm:flex items-center gap-1.5 px-1.5 py-0.5 rounded-md border text-[11px] font-sans mr-1',
                        isViewingOtherUser
                          ? isDarkMode
                            ? 'bg-amber-500/10 border-amber-500/35 text-amber-100'
                            : 'bg-[#d5bb90] border-amber-300/80 text-amber-950'
                          : isDarkMode
                            ? 'bg-[#101216] border-[#262a34] text-slate-300'
                            : 'bg-slate-100/80 border-[#a4875e] text-slate-700',
                      )}
                    >
                      <Users
                        className={cn(
                          'w-3 h-3 shrink-0',
                          isViewingOtherUser
                            ? isDarkMode
                              ? 'text-amber-300'
                              : 'text-amber-700'
                            : isDarkMode
                              ? 'text-slate-400'
                              : 'text-slate-500',
                        )}
                        aria-hidden="true"
                      />
                      <select
                        id="reading-history-user-select"
                        aria-label="Select reader reading history"
                        value={isViewingOtherUser && selectedUserUid ? selectedUserUid : '__self__'}
                        onChange={(e) => handleSelectUserChange(e.target.value)}
                        className={cn(
                          'h-6 px-1.5 rounded border text-[11px] font-sans max-w-[170px] truncate cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-500',
                          isDarkMode
                            ? 'bg-[#15171c] border-[#2e3340] text-slate-100'
                            : 'bg-[#decaa9] border-[#96784e] text-slate-900',
                        )}
                      >
                        <option value="__self__">My History</option>
                        {otherRegisteredUsers.map((u) => {
                          const isNew = newUserIdSet.has(u.uid);
                          return (
                            <option key={u.uid} value={u.uid}>
                              {formatUserLabel(u)}
                              {isNew ? ' • New' : ''}
                            </option>
                          );
                        })}
                      </select>
                      {isViewingOtherUser && (
                        <button
                          type="button"
                          onClick={() => handleSelectUserChange('__self__')}
                          title="Return to My History (currently viewing read-only)"
                          className={cn(
                            'text-[10.5px] font-medium underline underline-offset-2 cursor-pointer whitespace-nowrap',
                            isDarkMode
                              ? 'text-amber-300 hover:text-amber-200'
                              : 'text-amber-800 hover:text-amber-950',
                          )}
                        >
                          Mine
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleAdminRefresh()}
                        disabled={isRefreshingUsers || isLoadingOtherUser}
                        title="Refresh users and history"
                        aria-label="Refresh users and history"
                        className={cn(
                          'p-0.5 rounded transition-colors cursor-pointer disabled:opacity-50',
                          isDarkMode
                            ? 'text-slate-400 hover:text-white hover:bg-white/10'
                            : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200/70',
                        )}
                      >
                        <RefreshCw
                          className={cn(
                            'w-3 h-3',
                            (isRefreshingUsers || isLoadingOtherUser) && 'animate-spin',
                          )}
                        />
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setMobileFiltersOpen((prev) => !prev)}
                    aria-expanded={mobileFiltersOpen}
                    aria-label={
                      mobileFiltersOpen
                        ? 'Hide search and filters'
                        : 'Show search and filters'
                    }
                    className={cn(
                      'sm:hidden relative h-8 min-w-[34px] px-2 rounded-md inline-flex items-center justify-center gap-1 text-xs font-sans font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                      mobileFiltersOpen || activeMobileFilterCount > 0
                        ? isDarkMode
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-amber-100/80 text-amber-900'
                        : isDarkMode
                          ? 'text-slate-300 hover:text-white hover:bg-white/10'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-[#bca076]',
                    )}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    {activeMobileFilterCount > 0 && (
                      <span className="tabular-nums font-semibold">
                        {activeMobileFilterCount}
                      </span>
                    )}
                  </button>

                  <ModalMaximizeButton
                    isMaximized={isMaximized}
                    onToggle={toggleMaximize}
                    className={cn(
                      'hidden sm:inline-flex h-7 w-7 rounded-md shrink-0',
                      isDarkMode
                        ? 'text-slate-400 hover:text-white hover:bg-white/10'
                        : 'text-slate-500 hover:text-slate-900 hover:bg-[#bca076]',
                    )}
                    iconClassName="w-3.5 h-3.5"
                  />

                  <ModalCloseButton
                    onClick={onClose}
                    isDarkMode={isDarkMode}
                    className="sm:h-7 sm:w-7"
                    ariaLabel="Close reading history"
                  />
                </div>
              </div>

              {/* Mobile-only Admin User Switcher */}
              {isAdmin && (
                <div
                  className={cn(
                    'sm:hidden mt-1.5 px-2 py-1 rounded-md border flex items-center justify-between gap-1.5 text-[11px] font-sans',
                    isViewingOtherUser
                      ? isDarkMode
                        ? 'bg-amber-500/10 border-amber-500/35 text-amber-100'
                        : 'bg-[#d5bb90] border-amber-300/80 text-amber-950'
                      : isDarkMode
                        ? 'bg-[#101216] border-[#262a34] text-slate-300'
                        : 'bg-slate-100/80 border-[#a4875e] text-slate-700',
                  )}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <Users className="w-3 h-3 shrink-0 opacity-75" aria-hidden="true" />
                    <select
                      aria-label="Select reader reading history"
                      value={isViewingOtherUser && selectedUserUid ? selectedUserUid : '__self__'}
                      onChange={(e) => handleSelectUserChange(e.target.value)}
                      className={cn(
                        'h-6 px-1.5 rounded border text-[11px] font-sans min-w-0 flex-1 truncate cursor-pointer focus:outline-none',
                        isDarkMode
                          ? 'bg-[#15171c] border-[#2e3340] text-slate-100'
                          : 'bg-[#decaa9] border-[#96784e] text-slate-900',
                      )}
                    >
                      <option value="__self__">My History</option>
                      {otherRegisteredUsers.map((u) => {
                        const isNew = newUserIdSet.has(u.uid);
                        return (
                          <option key={u.uid} value={u.uid}>
                            {formatUserLabel(u)}
                            {isNew ? ' • New' : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isViewingOtherUser && (
                      <button
                        type="button"
                        onClick={() => handleSelectUserChange('__self__')}
                        className="text-[11px] font-medium underline underline-offset-2 cursor-pointer whitespace-nowrap"
                      >
                        Mine
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleAdminRefresh()}
                      disabled={isRefreshingUsers || isLoadingOtherUser}
                      aria-label="Refresh users and history"
                      className="p-0.5 rounded cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={cn(
                          'w-3 h-3',
                          (isRefreshingUsers || isLoadingOtherUser) && 'animate-spin',
                        )}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* Compact Filter Toolbar */}
              <div className="mt-1.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5">
                {/* Date Window Segmented Control — always visible, full-width 4-col grid on mobile */}
                <div
                  className={cn(
                    'grid grid-cols-4 sm:inline-flex items-center p-0.5 rounded-md border text-[11px] font-sans w-full sm:w-auto sm:shrink-0 sm:order-2',
                    isDarkMode
                      ? 'bg-[#101216] border-[#262a34]'
                      : 'bg-slate-100 border-[#a4875e]',
                  )}
                >
                  {(
                    [
                      ['today', 'Today'],
                      ['7d', '7 Days'],
                      ['30d', '30 Days'],
                      ['all', 'All Time'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setPendingScrollDateKey(null);
                        setWindowFilter(value);
                        if (feedScrollRef.current) {
                          feedScrollRef.current.scrollTop = 0;
                        }
                      }}
                      className={cn(
                        'px-2 py-1 sm:py-0.5 rounded font-medium transition-colors cursor-pointer whitespace-nowrap text-center',
                        windowFilter === value
                          ? isDarkMode
                            ? 'bg-[#252934] text-white'
                            : 'bg-[#decaa9] text-slate-900 shadow-xs'
                          : isDarkMode
                            ? 'text-slate-400 hover:text-slate-200'
                            : 'text-slate-600 hover:text-slate-900',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Secondary Filters & Search — collapsible on mobile, always inline on sm+ */}
                <div
                  className={cn(
                    'flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5 sm:flex-1 sm:order-3',
                    mobileFiltersOpen ? 'flex' : 'hidden sm:flex',
                  )}
                >
                  {activeNovelId && (
                    <div
                      className={cn(
                        'grid grid-cols-2 sm:inline-flex items-center p-0.5 rounded-md border text-[11px] font-sans w-full sm:w-auto sm:shrink-0',
                        isDarkMode
                          ? 'bg-[#101216] border-[#262a34]'
                          : 'bg-slate-100 border-[#a4875e]',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setScope('current')}
                        className={cn(
                          'px-2 py-1 sm:py-0.5 rounded font-medium transition-colors cursor-pointer whitespace-nowrap text-center',
                          scope === 'current'
                            ? isDarkMode
                              ? 'bg-[#252934] text-white'
                              : 'bg-[#decaa9] text-slate-900 shadow-xs'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-600 hover:text-slate-900',
                        )}
                        title={
                          activeNovelTitle
                            ? `Filter to ${activeNovelTitle}`
                            : 'Filter to current book'
                        }
                      >
                        This Book
                      </button>
                      <button
                        type="button"
                        onClick={() => setScope('all')}
                        className={cn(
                          'px-2 py-1 sm:py-0.5 rounded font-medium transition-colors cursor-pointer whitespace-nowrap text-center',
                          scope === 'all'
                            ? isDarkMode
                              ? 'bg-[#252934] text-white'
                              : 'bg-[#decaa9] text-slate-900 shadow-xs'
                            : isDarkMode
                              ? 'text-slate-400 hover:text-slate-200'
                              : 'text-slate-600 hover:text-slate-900',
                        )}
                      >
                        All Books
                      </button>
                    </div>
                  )}

                  {scope === 'all' && distinctBooks.length > 1 && (
                    <SearchableBookDropdown
                      value={selectedBookId}
                      onChange={setSelectedBookId}
                      isDarkMode={isDarkMode}
                      ariaLabel="Filter reading history by book"
                      placeholder="Search books…"
                      allOption={{
                        value: 'all',
                        label: 'All books',
                        count: distinctBooks.length,
                      }}
                      options={distinctBooks.map((book) => ({
                        value: book.id,
                        label: book.title,
                        count: book.count,
                      }))}
                      className="w-full sm:w-auto sm:max-w-[200px]"
                      triggerClassName={cn(
                        'h-8 sm:h-7 px-2 text-xs sm:text-[11px]',
                        selectedBookId === 'all' &&
                          (isDarkMode
                            ? 'bg-[#101216] border-[#2a2f3b] text-slate-200'
                            : 'bg-[#decaa9] border-[#a4875e] text-slate-800'),
                      )}
                    />
                  )}

                  <div className="relative flex-1 min-w-0 sm:min-w-[170px]">
                    <Search
                      className={cn(
                        'w-3.5 h-3.5 sm:w-3 sm:h-3 absolute left-2.5 sm:left-2 top-1/2 -translate-y-1/2 pointer-events-none',
                        isDarkMode ? 'text-slate-500' : 'text-slate-400',
                      )}
                    />
                    <Input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search read dialogs, speakers, chapters..."
                      aria-label="Search reading history"
                      className={cn(
                        'h-8 sm:h-7 pl-8 sm:pl-7 pr-7 text-xs sm:text-[11px] font-sans rounded-md',
                        isDarkMode
                          ? 'bg-[#101216] border-[#2a2f3b] text-slate-100 placeholder:text-slate-500'
                          : 'bg-[#decaa9] border-[#a4875e] text-slate-900 placeholder:text-slate-400',
                      )}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className={cn(
                          'absolute right-1.5 top-1/2 -translate-y-1/2 p-1 sm:p-0.5 rounded cursor-pointer',
                          isDarkMode
                            ? 'text-slate-400 hover:text-white'
                            : 'text-slate-400 hover:text-slate-700',
                        )}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Mobile Horizontal Scroll-Synced Daily Scrubber (< sm) */}
            {showTimelineSidebar && (
              <div
                ref={mobileTimelineScrollRef}
                role="navigation"
                aria-label="Daily dialog timeline"
                className={cn(
                  'sm:hidden shrink-0 border-b flex items-center gap-1.5 px-2.5 py-1.5 overflow-x-auto no-scrollbar touch-pan-x overscroll-x-contain',
                  isDarkMode
                    ? 'bg-[#121419] border-[#262a34]'
                    : 'bg-[#f7f6f2] border-[#a4875e]',
                )}
              >
                {dailyTimeline.map((day) => {
                  const isActive = visibleTopDateKey === day.dateKey;
                  const widthPct = Math.max(
                    12,
                    Math.round((day.dialogCount / maxDailyDialogs) * 100),
                  );
                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      data-mobile-timeline-day={day.dateKey}
                      onClick={() => handleTimelineDayClick(day.dateKey)}
                      aria-current={isActive ? 'location' : undefined}
                      aria-label={`${day.label}, ${day.dialogCount} ${day.dialogCount === 1 ? 'dialog' : 'dialogs'}`}
                      className={cn(
                        'shrink-0 min-w-[70px] min-h-[34px] px-2 py-1 rounded-md border text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                        isActive
                          ? isDarkMode
                            ? 'bg-amber-500/15 border-amber-500/45 text-slate-50'
                            : 'bg-amber-100/80 border-amber-400/70 text-slate-950'
                          : day.inWindow
                            ? isDarkMode
                              ? 'bg-[#171a21] border-[#262a34] text-slate-200'
                              : 'bg-[#decaa9] border-[#a4875e] text-slate-800'
                            : isDarkMode
                              ? 'bg-transparent border-[#222630] text-slate-400'
                              : 'bg-transparent border-[#a4875e]/70 text-slate-500',
                      )}
                    >
                      <div className="flex items-baseline justify-between gap-2 text-[11px] font-sans leading-none whitespace-nowrap">
                        <span className={isActive ? 'font-semibold' : 'font-medium'}>
                          {day.label}
                        </span>
                        <span
                          className={cn(
                            'tabular-nums font-semibold',
                            isActive
                              ? isDarkMode
                                ? 'text-amber-300'
                                : 'text-amber-900'
                              : isDarkMode
                                ? 'text-slate-400'
                                : 'text-slate-600',
                          )}
                        >
                          {day.dialogCount.toLocaleString()}
                        </span>
                      </div>
                      <div
                        className={cn(
                          'mt-1.5 h-1 w-full rounded-xs overflow-hidden',
                          isDarkMode ? 'bg-[#222632]' : 'bg-slate-200/90',
                        )}
                      >
                        <div
                          className={cn(
                            'h-full rounded-xs',
                            isActive
                              ? 'bg-amber-500'
                              : day.inWindow
                                ? isDarkMode
                                  ? 'bg-amber-400/65'
                                  : 'bg-amber-600/70'
                                : isDarkMode
                                  ? 'bg-slate-600/70'
                                  : 'bg-slate-400/70',
                          )}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Body: Scroll-Synchronized Compact Left Timeline Parallel to Scrollable Passages */}
            <div className="flex-1 flex flex-row min-h-0 overflow-hidden">
              {showTimelineSidebar && (
                <aside
                  aria-label="Daily dialog timeline"
                  onWheel={(e) => {
                    const scrollEl = timelineScrollRef.current;
                    const feedEl = feedScrollRef.current;
                    if (!scrollEl || !feedEl) return;
                    const canScrollTimeline = scrollEl.scrollHeight > scrollEl.clientHeight + 1;
                    if (!canScrollTimeline) {
                      feedEl.scrollTop += e.deltaY;
                    }
                  }}
                  className={cn(
                    'hidden sm:flex sm:w-[138px] lg:w-[152px] shrink-0 border-r flex-col min-h-0',
                    isDarkMode
                      ? 'bg-[#121419] border-[#262a34]'
                      : 'bg-[#f7f6f2] border-[#a4875e]',
                  )}
                >
                  <div
                    className={cn(
                      'px-2.5 py-1.5 border-b shrink-0 flex items-baseline justify-between gap-1 text-[10.5px] font-sans',
                      isDarkMode ? 'border-[#232732]' : 'border-[#a4875e]/90',
                    )}
                  >
                    <span
                      className={cn(
                        'font-semibold',
                        isDarkMode ? 'text-slate-300' : 'text-slate-700',
                      )}
                    >
                      Dialogs
                    </span>
                    <span
                      className={cn(
                        'tabular-nums',
                        isDarkMode ? 'text-slate-500' : 'text-slate-400',
                      )}
                    >
                      {dailyTimeline.length}d
                    </span>
                  </div>

                  <div
                    ref={timelineScrollRef}
                    className="flex-1 min-h-0 overflow-y-auto px-2 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                  >
                    <div ref={timelineListRef} className="relative">
                      {/* Continuous Vertical Timeline Spine (top to bottom) */}
                      <div
                        aria-hidden="true"
                        className={cn(
                          'absolute left-[8px] top-2.5 bottom-2.5 w-px pointer-events-none',
                          isDarkMode ? 'bg-[#2a2f3c]' : 'bg-slate-300/80',
                        )}
                      />
                      {/* Scroll-Synchronized Progress Fill along Vertical Spine */}
                      <div
                        ref={spineFillRef}
                        aria-hidden="true"
                        className={cn(
                          'absolute left-[7.5px] top-2.5 w-[2px] rounded-full pointer-events-none',
                          isDarkMode ? 'bg-amber-400/90' : 'bg-amber-600',
                        )}
                        style={{ height: '0px' }}
                      />
                      {/* Live Scroll Position Marker on Spine */}
                      <span
                        ref={spineTipRef}
                        aria-hidden="true"
                        className={cn(
                          'absolute left-[5.5px] top-[7px] w-[6px] h-[6px] rounded-full pointer-events-none',
                          isDarkMode ? 'bg-amber-400' : 'bg-amber-600',
                        )}
                        style={{ opacity: 0, transform: 'translate3d(0, 0px, 0)' }}
                      />

                      <div className="space-y-0.5">
                        {dailyTimeline.map((day, idx) => {
                          const prevDay = idx > 0 ? dailyTimeline[idx - 1] : null;
                          const showMonthHeader =
                            showMultipleMonths &&
                            (!prevDay || prevDay.monthKey !== day.monthKey);
                          const isActive = visibleTopDateKey === day.dateKey;
                          const widthPct = Math.max(
                            8,
                            Math.round((day.dialogCount / maxDailyDialogs) * 100),
                          );

                          return (
                            <React.Fragment key={day.dateKey}>
                              {showMonthHeader && (
                                <div
                                  className={cn(
                                    'pl-4 pr-1 pt-1.5 pb-0.5 text-[10px] font-sans font-medium truncate',
                                    idx > 0 && 'mt-0.5',
                                    isDarkMode ? 'text-slate-500' : 'text-slate-500',
                                  )}
                                >
                                  {day.monthLabel}
                                </div>
                              )}

                              <button
                                type="button"
                                data-timeline-day={day.dateKey}
                                onClick={() => handleTimelineDayClick(day.dateKey)}
                                aria-current={isActive ? 'location' : undefined}
                                aria-label={`${day.label}, ${day.dialogCount} ${day.dialogCount === 1 ? 'dialog' : 'dialogs'}`}
                                title={
                                  day.wordCount > 0
                                    ? `${day.label}: ${day.dialogCount.toLocaleString()} ${day.dialogCount === 1 ? 'dialog' : 'dialogs'} · ${day.wordCount.toLocaleString()} words · ${formatPageCountLabel(day.wordCount)}`
                                    : `${day.label}: ${day.dialogCount.toLocaleString()} ${day.dialogCount === 1 ? 'dialog' : 'dialogs'}`
                                }
                                className={cn(
                                  'group relative w-full text-left pl-4 pr-1.5 py-1.5 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                                  isActive
                                    ? isDarkMode
                                      ? 'bg-amber-500/14 text-slate-50'
                                      : 'bg-amber-100/75 text-slate-950'
                                    : isDarkMode
                                      ? 'text-slate-300 hover:bg-white/[0.04]'
                                      : 'text-slate-700 hover:bg-white/80',
                                )}
                              >
                                {/* Vertical Series Node */}
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    'absolute left-[5px] top-[10px] w-[7px] h-[7px] rounded-full border transition-colors',
                                    isActive
                                      ? 'bg-amber-500 border-amber-400'
                                      : day.inWindow
                                        ? isDarkMode
                                          ? 'bg-[#121419] border-amber-400/75 group-hover:border-amber-300'
                                          : 'bg-[#f7f6f2] border-amber-700/75 group-hover:border-amber-700'
                                        : isDarkMode
                                          ? 'bg-[#121419] border-[#3d4354] group-hover:border-slate-400'
                                          : 'bg-[#f7f6f2] border-slate-400/80 group-hover:border-slate-600',
                                  )}
                                />

                                {/* Day Label & Dialog Count */}
                                <div className="flex items-baseline justify-between gap-1.5">
                                  <span
                                    className={cn(
                                      'text-[11px] font-sans truncate',
                                      isActive
                                        ? 'font-semibold'
                                        : day.inWindow
                                          ? 'font-medium'
                                          : isDarkMode
                                            ? 'font-normal text-slate-400'
                                            : 'font-normal text-slate-500',
                                    )}
                                  >
                                    {day.label}
                                  </span>
                                  <span
                                    className={cn(
                                      'text-[11px] font-sans tabular-nums shrink-0',
                                      isActive
                                        ? isDarkMode
                                          ? 'font-semibold text-amber-300'
                                          : 'font-semibold text-amber-900'
                                        : day.inWindow
                                          ? isDarkMode
                                            ? 'text-slate-300'
                                            : 'text-slate-700'
                                          : isDarkMode
                                            ? 'text-slate-500'
                                            : 'text-slate-400',
                                    )}
                                  >
                                    {day.dialogCount.toLocaleString()}
                                  </span>
                                </div>

                                {/* Proportional Dialog Count Bar */}
                                <div
                                  className={cn(
                                    'mt-1 h-1 w-full rounded-xs overflow-hidden',
                                    isDarkMode ? 'bg-[#1f232e]' : 'bg-slate-200/90',
                                  )}
                                >
                                  <div
                                    className={cn(
                                      'h-full rounded-xs transition-opacity duration-150',
                                      isActive
                                        ? 'bg-amber-500'
                                        : day.inWindow
                                          ? isDarkMode
                                            ? 'bg-amber-400/65 group-hover:bg-amber-400/85'
                                            : 'bg-amber-600/70 group-hover:bg-amber-600/90'
                                          : isDarkMode
                                            ? 'bg-slate-600/70 group-hover:bg-slate-500'
                                            : 'bg-slate-400/70 group-hover:bg-slate-500',
                                    )}
                                    style={{ width: `${widthPct}%` }}
                                  />
                                </div>
                              </button>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </aside>
              )}

              {/* Parallel Scrollable Table of Passages */}
              <div
                ref={feedScrollRef}
                onScroll={syncTimelineWithFeedScroll}
                className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y"
              >
              {isViewingOtherUser && isLoadingOtherUser ? (
                <div className="py-16 text-center max-w-md mx-auto">
                  <Loader2
                    className={cn(
                      'w-7 h-7 mx-auto mb-3 animate-spin',
                      isDarkMode ? 'text-amber-400' : 'text-amber-700',
                    )}
                  />
                  <p
                    className={cn(
                      'text-sm font-sans',
                      isDarkMode ? 'text-slate-300' : 'text-slate-700',
                    )}
                  >
                    Loading reading history
                    {selectedUserProfile
                      ? ` for ${formatUserLabel(selectedUserProfile)}`
                      : ''}
                    ...
                  </p>
                </div>
              ) : isViewingOtherUser && otherUserError ? (
                <div className="py-16 text-center max-w-md mx-auto">
                  <BookOpen
                    className={cn(
                      'w-9 h-9 mx-auto mb-3',
                      isDarkMode ? 'text-slate-600' : 'text-slate-300',
                    )}
                  />
                  <h3 className="text-base font-serif font-semibold">
                    Could not load reader history
                  </h3>
                  <p
                    className={cn(
                      'mt-1.5 text-xs sm:text-sm font-sans leading-relaxed',
                      isDarkMode ? 'text-slate-400' : 'text-slate-600',
                    )}
                  >
                    {otherUserError}
                  </p>
                  <div className="mt-4 flex items-center justify-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setOtherUserRefreshToken((n) => n + 1)}
                      className={cn(
                        'text-xs cursor-pointer',
                        isDarkMode
                          ? 'border-[#333846] text-slate-200 hover:bg-white/10'
                          : 'border-[#96784e] text-slate-800 hover:bg-[#bca076]',
                      )}
                    >
                      Try again
                    </Button>
                  </div>
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="py-16 text-center max-w-md mx-auto">
                  <BookOpen
                    className={cn(
                      'w-9 h-9 mx-auto mb-3',
                      isDarkMode ? 'text-slate-600' : 'text-slate-300',
                    )}
                  />
                  <h3 className="text-base font-serif font-semibold">
                    {entries.length === 0
                      ? isViewingOtherUser
                        ? 'No reading history synced for this reader yet'
                        : 'No dialogs recorded yet'
                      : windowFilter === 'today' && !isSearching
                        ? 'No dialogs recorded today yet'
                        : 'No dialogs match your current filters'}
                  </h3>
                  <p
                    className={cn(
                      'mt-1.5 text-xs sm:text-sm font-sans leading-relaxed',
                      isDarkMode ? 'text-slate-400' : 'text-slate-600',
                    )}
                  >
                    {entries.length === 0
                      ? isViewingOtherUser
                        ? 'Once this reader reads passages while signed in, their synced reading history will appear here.'
                        : 'Every dialog you read in Stage View or Book View is saved here automatically so you can revisit passages anytime.'
                      : windowFilter === 'today' && !isSearching
                        ? 'Earlier reading history is available in the 7-day, 30-day, and All Time views.'
                        : 'Try switching the date window, book filter, or clearing your search query.'}
                  </p>
                  {entries.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                      {windowFilter === 'today' && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setWindowFilter('7d')}
                            className={cn(
                              'text-xs cursor-pointer',
                              isDarkMode
                                ? 'border-[#333846] text-slate-200 hover:bg-white/10'
                                : 'border-[#96784e] text-slate-800 hover:bg-[#bca076]',
                            )}
                          >
                            Show last 7 days
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setWindowFilter('all')}
                            className={cn(
                              'text-xs cursor-pointer',
                              isDarkMode
                                ? 'border-[#333846] text-slate-200 hover:bg-white/10'
                                : 'border-[#96784e] text-slate-800 hover:bg-[#bca076]',
                            )}
                          >
                            Show all time
                          </Button>
                        </>
                      )}
                      {(windowFilter !== 'today' ||
                        scope === 'current' ||
                        selectedBookId !== 'all' ||
                        isSearching) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setScope('all');
                            setWindowFilter('all');
                            setPendingScrollDateKey(null);
                            setSelectedBookId('all');
                            setSearchQuery('');
                          }}
                          className={cn(
                            'text-xs cursor-pointer',
                            isDarkMode
                              ? 'border-[#333846] text-slate-200 hover:bg-white/10'
                              : 'border-[#96784e] text-slate-800 hover:bg-[#bca076]',
                          )}
                        >
                          Reset filters
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="min-w-0">
                  <table className="w-full table-fixed border-collapse text-left font-sans">
                    <thead
                      className={cn(
                        'sticky top-0 z-10 border-b text-[11px] font-semibold uppercase tracking-wider backdrop-blur-md',
                        isDarkMode
                          ? 'bg-[#15171c]/95 border-[#262a34] text-slate-400'
                          : 'bg-[#f8f7f4]/95 border-[#a4875e] text-slate-500',
                      )}
                    >
                      <tr>
                        <th
                          scope="col"
                          className="w-[92px] sm:w-[144px] lg:w-[152px] py-2.5 pl-3 sm:pl-5 pr-2 font-semibold whitespace-nowrap"
                        >
                          Time
                        </th>
                        <th
                          scope="col"
                          className="w-[30%] sm:w-[25%] lg:w-[23%] py-2.5 px-2 font-semibold whitespace-nowrap"
                        >
                          Book &amp; Location
                        </th>
                        <th
                          scope="col"
                          className="py-2.5 px-2 font-semibold whitespace-nowrap"
                        >
                          Passage
                        </th>
                        <th
                          scope="col"
                          className="hidden lg:table-cell w-[152px] py-2.5 px-2 text-right font-semibold whitespace-nowrap"
                        >
                          Dialogs
                        </th>
                        <th
                          scope="col"
                          className="w-[84px] sm:w-[130px] py-2.5 pl-2 pr-3 sm:pr-5 text-right font-semibold whitespace-nowrap"
                        >
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>

                    {groupedByDay.map((dayGroup) => {
                      const isConfirmingDay = confirmClearDay === dayGroup.dateKey;
                      const dayWordCount = dayGroup.groups.reduce(
                        (sum, g) =>
                          sum + g.items.reduce((acc, item) => acc + item.wordCount, 0),
                        0,
                      );

                      return (
                        <tbody
                          key={dayGroup.dateKey}
                          data-day-key={dayGroup.dateKey}
                          className={cn(
                            'divide-y',
                            isDarkMode ? 'divide-[#232732]' : 'divide-slate-200/80',
                          )}
                        >
                          {/* Day Group Header Row */}
                          <tr
                            className={cn(
                              'border-b',
                              isDarkMode
                                ? 'bg-[#121419] border-[#262a34]'
                                : 'bg-[#f4f2ec]/90 border-[#a4875e]',
                            )}
                          >
                            <td colSpan={5} className="py-2 px-3 sm:px-5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <h3 className="text-[11px] font-sans font-bold uppercase tracking-[0.14em] shrink-0">
                                    {dayGroup.heading}
                                  </h3>
                                  <span
                                    className={cn(
                                      'text-[11px] font-sans tabular-nums truncate',
                                      isDarkMode ? 'text-slate-400' : 'text-slate-500',
                                    )}
                                  >
                                    · {dayGroup.dialogCount.toLocaleString()}{' '}
                                    {dayGroup.dialogCount === 1 ? 'dialog' : 'dialogs'}
                                    {dayWordCount > 0 && (
                                      <span
                                        className="hidden sm:inline"
                                        title="Estimated at 250 words per page"
                                      >
                                        {' '}
                                        · {dayWordCount.toLocaleString()} words ·{' '}
                                        {formatPageCountLabel(dayWordCount)}
                                      </span>
                                    )}
                                  </span>
                                </div>

                                {!isViewingOtherUser &&
                                  (isConfirmingDay ? (
                                    <div className="flex items-center gap-2.5 text-[11px] font-sans shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void clearReadingHistoryDay(dayGroup.dateKey, uid);
                                          setConfirmClearDay(null);
                                        }}
                                        className="text-red-500 hover:text-red-400 font-semibold cursor-pointer whitespace-nowrap"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmClearDay(null)}
                                        className={cn(
                                          'cursor-pointer whitespace-nowrap',
                                          isDarkMode
                                            ? 'text-slate-400 hover:text-white'
                                            : 'text-slate-500 hover:text-slate-900',
                                        )}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmClearDay(dayGroup.dateKey)}
                                      className={cn(
                                        'text-[11px] font-sans transition-colors cursor-pointer shrink-0 whitespace-nowrap',
                                        isDarkMode
                                          ? 'text-slate-500 hover:text-slate-300'
                                          : 'text-slate-400 hover:text-slate-700',
                                      )}
                                    >
                                      Clear day
                                    </button>
                                  ))}
                              </div>
                            </td>
                          </tr>

                          {/* Table Rows for Each Passage Group */}
                          {dayGroup.groups.map((group) => {
                            const isMulti = group.items.length > 1;
                            const firstItem = group.items[0];
                            const hasLongSingleText = !isMulti && firstItem.text.length > 130;
                            const canExpand = isMulti || hasLongSingleText;
                            const isRowExpanded =
                              Boolean(expandedGroupIds[group.id]) ||
                              (isSearching && isMulti);

                            const bookAccent = novelAccentMap.get(group.novelId);
                            const locationLine = group.locationLine;
                            const versionLabel = group.hasMultipleVersions
                              ? group.versions.join(' / ')
                              : group.version;
                            const groupWordCount = group.items.reduce(
                              (acc, item) => acc + item.wordCount,
                              0,
                            );
                            const previewEntry = firstItem;
                            const previewSpeaker = !isNarratorSpeaker(
                              previewEntry.speakerName,
                              previewEntry.characterId,
                            )
                              ? previewEntry.speakerName
                              : null;

                            const toggleRowExpand = () => {
                              if (!canExpand) return;
                              setExpandedGroupIds((prev) => ({
                                ...prev,
                                [group.id]: !prev[group.id],
                              }));
                            };

                            return (
                              <React.Fragment key={group.id}>
                                <tr
                                  onClick={canExpand ? toggleRowExpand : undefined}
                                  className={cn(
                                    'group/row align-top transition-colors',
                                    canExpand && 'cursor-pointer',
                                    isRowExpanded
                                      ? isDarkMode
                                        ? 'bg-[#1c202a]/90'
                                        : 'bg-[#d5bb90]/45'
                                      : isDarkMode
                                        ? 'hover:bg-white/[0.03]'
                                        : 'hover:bg-[#c8af89]/90',
                                  )}
                                >
                                  {/* Time Column */}
                                  <td className="py-2.5 pl-3 sm:pl-5 pr-2 align-top">
                                    <div className="flex items-start gap-1">
                                      {canExpand ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleRowExpand();
                                          }}
                                          aria-expanded={isRowExpanded}
                                          aria-label={
                                            isRowExpanded
                                              ? 'Collapse passage details'
                                              : 'Expand passage details'
                                          }
                                          className={cn(
                                            'mt-0.5 p-0.5 -ml-1 rounded transition-colors cursor-pointer shrink-0',
                                            isDarkMode
                                              ? 'text-slate-400 hover:text-white'
                                              : 'text-slate-400 hover:text-slate-900',
                                          )}
                                        >
                                          {isRowExpanded ? (
                                            <ChevronDown className="w-3.5 h-3.5" />
                                          ) : (
                                            <ChevronRight className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      ) : (
                                        <span className="w-3.5 shrink-0" aria-hidden="true" />
                                      )}
                                      <div className="min-w-0">
                                        <time
                                          dateTime={new Date(
                                            group.latestReadAt,
                                          ).toISOString()}
                                          title={formatTimeRange(
                                            group.earliestReadAt,
                                            group.latestReadAt,
                                          )}
                                          className={cn(
                                            'block text-xs tabular-nums leading-snug sm:whitespace-nowrap',
                                            isDarkMode ? 'text-slate-300' : 'text-slate-700',
                                          )}
                                        >
                                          {formatCompactTime(
                                            group.earliestReadAt,
                                            group.latestReadAt,
                                          )}
                                        </time>
                                        <span
                                          className={cn(
                                            'lg:hidden block mt-0.5 text-[11px] tabular-nums',
                                            isMulti
                                              ? isDarkMode
                                                ? 'text-amber-300/90 font-medium'
                                                : 'text-amber-800 font-medium'
                                              : isDarkMode
                                                ? 'text-slate-500'
                                                : 'text-slate-400',
                                          )}
                                        >
                                          {group.items.length}{' '}
                                          {group.items.length === 1 ? 'dlg' : 'dlgs'}
                                        </span>
                                        {groupWordCount > 0 && (
                                          <span
                                            className={cn(
                                              'lg:hidden block text-[10px] tabular-nums leading-tight',
                                              isDarkMode ? 'text-slate-500' : 'text-slate-400',
                                            )}
                                            title={`${groupWordCount.toLocaleString()} words · ${formatPageCountLabel(groupWordCount)} (250 words/page)`}
                                          >
                                            {groupWordCount.toLocaleString()}w ·{' '}
                                            {formatCompactPageCount(groupWordCount)}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </td>

                                  {/* Book & Location Column */}
                                  <td className="py-2.5 px-2 align-top min-w-0">
                                    <div
                                      className={cn(
                                        'text-xs sm:text-[13px] font-semibold leading-snug truncate',
                                        isDarkMode ? 'text-slate-100' : 'text-slate-900',
                                      )}
                                      style={
                                        bookAccent && !isDarkMode
                                          ? { color: bookAccent }
                                          : undefined
                                      }
                                      title={group.novelTitle}
                                    >
                                      {group.novelTitle}
                                    </div>
                                    <div
                                      className={cn(
                                        'mt-0.5 text-[11px] leading-snug truncate',
                                        isDarkMode ? 'text-slate-400' : 'text-slate-500',
                                      )}
                                      title={group.locationTooltip}
                                    >
                                      {locationLine ? (
                                        <>
                                          <span>{locationLine}</span>
                                          <span className="hidden lg:inline opacity-60">
                                            {' '}
                                            · <span className="capitalize">{versionLabel}</span>
                                          </span>
                                        </>
                                      ) : (
                                        <span className="capitalize">{versionLabel}</span>
                                      )}
                                    </div>
                                  </td>

                                  {/* Passage Preview Column */}
                                  <td className="py-2.5 px-2 align-top min-w-0">
                                    <p
                                      className={cn(
                                        'font-serif text-[13px] sm:text-sm leading-snug line-clamp-2 break-words',
                                        isDarkMode ? 'text-slate-200' : 'text-slate-800',
                                      )}
                                    >
                                      {previewSpeaker && (
                                        <span
                                          className={cn(
                                            'font-sans text-[11px] font-semibold mr-1.5',
                                            isDarkMode
                                              ? 'text-amber-300/95'
                                              : 'text-amber-800',
                                          )}
                                        >
                                          {previewSpeaker}:
                                        </span>
                                      )}
                                      {previewEntry.text}
                                    </p>
                                    {isMulti && !isRowExpanded && (
                                      <span
                                        className={cn(
                                          'inline-block mt-1 text-[11px] font-sans font-medium',
                                          isDarkMode
                                            ? 'text-amber-300/85'
                                            : 'text-amber-800/90',
                                        )}
                                      >
                                        +{group.items.length - 1} more{' '}
                                        {group.items.length - 1 === 1
                                          ? 'dialog'
                                          : 'dialogs'}
                                        {!group.hasMultipleLocations ? ' in passage' : ''}
                                      </span>
                                    )}
                                  </td>

                                  {/* Count Column (lg+) */}
                                  <td className="hidden lg:table-cell py-2.5 px-2 align-top text-right whitespace-nowrap">
                                    <div
                                      className={cn(
                                        'text-xs font-semibold tabular-nums leading-snug',
                                        isMulti
                                          ? isDarkMode
                                            ? 'text-amber-300'
                                            : 'text-amber-800'
                                          : isDarkMode
                                            ? 'text-slate-300'
                                            : 'text-slate-700',
                                      )}
                                    >
                                      {group.items.length}
                                    </div>
                                    {groupWordCount > 0 && (
                                      <div
                                        className={cn(
                                          'mt-0.5 text-[11px] tabular-nums leading-snug',
                                          isDarkMode ? 'text-slate-500' : 'text-slate-400',
                                        )}
                                        title={`${groupWordCount.toLocaleString()} words · ${formatPageCountLabel(groupWordCount)} (250 words/page)`}
                                      >
                                        {groupWordCount.toLocaleString()}w ·{' '}
                                        {formatCompactPageCount(groupWordCount)}
                                      </div>
                                    )}
                                  </td>

                                  {/* Actions Column */}
                                  <td
                                    className="py-2 pl-2 pr-3 sm:pr-5 align-top text-right whitespace-nowrap"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="inline-flex items-center justify-end gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleJump(group.latestEntry)}
                                        className={cn(
                                          'inline-flex items-center justify-center gap-0.5 h-7 px-2 rounded-md border text-[11px] font-sans font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                                          isDarkMode
                                            ? 'border-[#323746] text-slate-200 hover:bg-white/10 hover:text-white'
                                            : 'border-[#a4875e] text-slate-700 hover:bg-[#bca076] hover:text-slate-950',
                                        )}
                                        title={
                                          isMulti
                                            ? 'Jump to latest dialog in this passage'
                                            : 'Jump to this dialog in the book'
                                        }
                                      >
                                        <span className="hidden sm:inline">Open</span>
                                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                      </button>
                                      {!isViewingOtherUser && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (isMulti) {
                                              void deleteReadingHistoryEntries(
                                                group.items.map((item) => item.id),
                                                uid,
                                              );
                                            } else {
                                              void deleteReadingHistoryEntry(
                                                group.items[0].id,
                                                uid,
                                              );
                                            }
                                          }}
                                          aria-label={
                                            isMulti
                                              ? `Remove ${group.items.length} grouped dialogs from reading history`
                                              : 'Remove dialog from reading history'
                                          }
                                          title={
                                            isMulti
                                              ? `Remove all ${group.items.length} dialogs in passage`
                                              : 'Remove entry'
                                          }
                                          className={cn(
                                            'h-7 w-7 inline-flex items-center justify-center rounded-md transition-colors cursor-pointer sm:opacity-45 sm:group-hover/row:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500',
                                            isDarkMode
                                              ? 'text-slate-400 hover:text-red-400 hover:bg-white/5'
                                              : 'text-slate-400 hover:text-red-600 hover:bg-red-50',
                                          )}
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>

                                {/* Expanded Detail Row showing all dialogs in this passage */}
                                {isRowExpanded && (
                                  <tr
                                    className={cn(
                                      isDarkMode
                                        ? 'bg-[#111318]/90'
                                        : 'bg-[#dcc7a5]/90',
                                    )}
                                  >
                                    <td
                                      colSpan={5}
                                      className="p-0"
                                    >
                                      <div
                                        className={cn(
                                          'pl-7 sm:pl-11 pr-3 sm:pr-5 py-2.5 border-t',
                                          isDarkMode
                                            ? 'border-[#232732]'
                                            : 'border-[#a4875e]/80',
                                        )}
                                      >
                                        <div
                                          className={cn(
                                            'divide-y rounded-md border overflow-hidden',
                                            isDarkMode
                                              ? 'divide-[#232732] border-[#262a34] bg-[#161920]'
                                              : 'divide-slate-200/70 border-[#a4875e] bg-[#decaa9]',
                                          )}
                                        >
                                          {group.items.map((entry, idx) => {
                                            const prevEntry =
                                              idx > 0 ? group.items[idx - 1] : null;
                                            const showLocationDivider =
                                              (group.hasMultipleLocations ||
                                                group.hasMultipleVersions) &&
                                              (!prevEntry ||
                                                prevEntry.chapterIndex !==
                                                  entry.chapterIndex ||
                                                prevEntry.sceneIndex !==
                                                  entry.sceneIndex ||
                                                prevEntry.version !== entry.version);
                                            const entryLocationLabel =
                                              formatEntryLocation(entry) ||
                                              `Chapter ${entry.chapterIndex + 1}`;
                                            const showSpeaker = !isNarratorSpeaker(
                                              entry.speakerName,
                                              entry.characterId,
                                            );
                                            const isLongExpanded =
                                              entry.text.length > 360 &&
                                              !expandedEntryIds[entry.id];

                                            return (
                                              <React.Fragment key={entry.id}>
                                                {showLocationDivider && (
                                                  <div
                                                    className={cn(
                                                      'px-3 py-1.5 text-[11px] font-sans font-medium flex items-center justify-between gap-2',
                                                      isDarkMode
                                                        ? 'bg-[#12151c] text-slate-400'
                                                        : 'bg-slate-50/90 text-slate-500',
                                                    )}
                                                  >
                                                    <span className="truncate">
                                                      {entryLocationLabel}
                                                    </span>
                                                    {group.hasMultipleVersions && (
                                                      <span className="capitalize shrink-0 opacity-75">
                                                        {entry.version}
                                                      </span>
                                                    )}
                                                  </div>
                                                )}
                                                <div
                                                  className={cn(
                                                    'group/sub px-3 py-2 flex items-start gap-3 transition-colors',
                                                    isDarkMode
                                                      ? 'hover:bg-white/[0.025]'
                                                      : 'hover:bg-[#c8af89]/80',
                                                  )}
                                                >
                                                  <span
                                                    className={cn(
                                                      'w-6 shrink-0 text-[11px] font-sans tabular-nums pt-0.5 text-right',
                                                      isDarkMode
                                                        ? 'text-slate-500'
                                                        : 'text-slate-400',
                                                    )}
                                                  >
                                                    {idx + 1}.
                                                  </span>
                                                  <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mb-0.5">
                                                      {showSpeaker && (
                                                        <span
                                                          className={cn(
                                                            'text-[11px] font-sans font-semibold tracking-wide',
                                                            isDarkMode
                                                              ? 'text-amber-300/95'
                                                              : 'text-amber-800',
                                                          )}
                                                        >
                                                          {entry.speakerName}
                                                        </span>
                                                      )}
                                                      <span
                                                        className={cn(
                                                          'text-[11px] font-sans tabular-nums',
                                                          isDarkMode
                                                            ? 'text-slate-500'
                                                            : 'text-slate-400',
                                                        )}
                                                      >
                                                        {formatReadTime(entry.readAt)}
                                                        {entry.wordCount > 0
                                                          ? ` · ${entry.wordCount.toLocaleString()}w · ${formatCompactPageCount(entry.wordCount)}`
                                                          : ''}
                                                      </span>
                                                    </div>
                                                    <p
                                                      className={cn(
                                                        'font-serif text-[14px] leading-relaxed break-words',
                                                        isLongExpanded && 'line-clamp-4',
                                                        isDarkMode
                                                          ? 'text-slate-100'
                                                          : 'text-slate-800',
                                                      )}
                                                    >
                                                      {entry.text}
                                                    </p>
                                                    {entry.text.length > 360 && (
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          setExpandedEntryIds((prev) => ({
                                                            ...prev,
                                                            [entry.id]: !prev[entry.id],
                                                          }))
                                                        }
                                                        className={cn(
                                                          'mt-1 text-[11px] font-sans font-medium cursor-pointer',
                                                          isDarkMode
                                                            ? 'text-amber-300 hover:text-amber-200'
                                                            : 'text-amber-800 hover:text-amber-950',
                                                        )}
                                                      >
                                                        {expandedEntryIds[entry.id]
                                                          ? 'Show less'
                                                          : 'Read full dialog'}
                                                      </button>
                                                    )}
                                                  </div>
                                                  <div className="flex items-center gap-0.5 shrink-0 sm:opacity-50 sm:group-hover/sub:opacity-100 focus-within:opacity-100 transition-opacity">
                                                    <button
                                                      type="button"
                                                      onClick={() => handleJump(entry)}
                                                      title="Jump to this specific dialog"
                                                      aria-label="Jump to this specific dialog"
                                                      className={cn(
                                                        'h-6 w-6 inline-flex items-center justify-center rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
                                                        isDarkMode
                                                          ? 'text-slate-400 hover:text-white hover:bg-white/10'
                                                          : 'text-slate-500 hover:text-slate-900 hover:bg-[#bca076]',
                                                      )}
                                                    >
                                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                                    </button>
                                                    {!isViewingOtherUser && (
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          void deleteReadingHistoryEntry(
                                                            entry.id,
                                                            uid,
                                                          )
                                                        }
                                                        title="Remove this dialog"
                                                        aria-label="Remove this dialog from reading history"
                                                        className={cn(
                                                          'h-6 w-6 inline-flex items-center justify-center rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500',
                                                          isDarkMode
                                                            ? 'text-slate-500 hover:text-red-400 hover:bg-white/5'
                                                            : 'text-slate-400 hover:text-red-600 hover:bg-red-50',
                                                        )}
                                                      >
                                                        <Trash2 className="w-3 h-3" />
                                                      </button>
                                                    )}
                                                  </div>
                                                </div>
                                              </React.Fragment>
                                            );
                                          })}
                                        </div>

                                        {canExpand && (
                                          <button
                                            type="button"
                                            onClick={toggleRowExpand}
                                            className={cn(
                                              'mt-1.5 inline-flex items-center gap-1 text-[11px] font-sans font-medium cursor-pointer transition-colors',
                                              isDarkMode
                                                ? 'text-slate-400 hover:text-slate-200'
                                                : 'text-slate-500 hover:text-slate-800',
                                            )}
                                          >
                                            <ChevronUp className="w-3.5 h-3.5" />
                                            <span>Collapse passage</span>
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      );
                    })}
                  </table>

                  {hasMoreGroups && (
                    <div className="py-4 flex justify-center">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setVisibleGroupCount((prev) => prev + GROUPS_PAGE_SIZE)
                        }
                        className={cn(
                          'text-xs font-sans cursor-pointer',
                          isDarkMode
                            ? 'border-[#333846] text-slate-200 hover:bg-white/10'
                            : 'border-[#96784e] text-slate-800 hover:bg-[#bca076]',
                        )}
                      >
                        Show more (
                        {(allConsecutiveGroups.length - visibleGroupCount).toLocaleString()}{' '}
                        more{' '}
                        {allConsecutiveGroups.length - visibleGroupCount === 1
                          ? 'passage'
                          : 'passages'}
                        )
                      </Button>
                    </div>
                  )}
                </div>
              )}
              </div>
            </div>

            {/* Compact Footer */}
            <div
              className={cn(
                'px-3 sm:px-4 pt-1.5 sm:py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] border-t flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans shrink-0',
                isDarkMode
                  ? 'border-[#262a34] bg-[#121419] text-slate-400'
                  : 'border-[#a4875e] bg-slate-50 text-slate-600',
              )}
            >
              <span className="hidden sm:inline">
                {isViewingOtherUser
                  ? `Viewing ${selectedUserProfile ? formatUserLabel(selectedUserProfile) : "another reader"}'s synced reading history (read-only).`
                  : 'Reading history is saved locally and synced to your account when signed in.'}
              </span>
              <span className="sm:hidden truncate">
                {isViewingOtherUser
                  ? 'Read-only history'
                  : 'Saved & synced'}
              </span>

              {!isViewingOtherUser && entries.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {confirmClearAll ? (
                    <>
                      <span className="text-red-500 font-medium">
                        Clear {entries.length.toLocaleString()}?
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void clearAllReadingHistory(uid);
                          setConfirmClearAll(false);
                        }}
                        className="px-2.5 py-1 sm:py-0.5 rounded bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Yes, clear all
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(false)}
                        className={cn(
                          'px-2.5 py-1 sm:py-0.5 rounded cursor-pointer whitespace-nowrap',
                          isDarkMode
                            ? 'text-slate-300 hover:bg-white/10'
                            : 'text-slate-700 hover:bg-slate-200',
                        )}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(true)}
                      className={cn(
                        'py-0.5 sm:py-0 transition-colors cursor-pointer whitespace-nowrap',
                        isDarkMode
                          ? 'text-slate-400 hover:text-red-400'
                          : 'text-slate-500 hover:text-red-600',
                      )}
                    >
                      Clear all history
                    </button>
                  )}
                </div>
              )}
            </div>
    </div>
  );

  if (anchorEl) {
    return (
      <AnimatePresence>
        {isOpen && (
          <AnchoredDropdownPortal
            isOpen={isOpen}
            anchorEl={anchorEl}
            onClose={onClose}
            preferredWidth={960}
            align={anchorAlign}
            maxHeightPx={760}
            isMaximized={isMaximized}
            ariaLabelledBy="reading-history-title"
          >
            {panelBody}
          </AnchoredDropdownPortal>
        )}
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
          className={cn(
            'fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-3 lg:p-5 sm:pt-[max(1rem,calc(env(safe-area-inset-top)+0.75rem))] sm:pb-[max(1rem,calc(env(safe-area-inset-bottom)+0.75rem))] bg-black/65 backdrop-blur-sm',
            isMaximized && 'modal-maximized-backdrop',
          )}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="reading-history-title"
        >
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 12, scale: 0.985 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 8, scale: 0.985 }
            }
            transition={{
              duration: prefersReducedMotion ? 0 : 0.18,
              ease: [0.16, 1, 0.3, 1],
            }}
            className={cn(
              'w-full sm:max-w-[min(95vw,1380px)] h-[100dvh] sm:h-auto sm:max-h-[min(88vh,var(--modal-safe-max-h))] flex flex-col min-h-0',
              isMaximized && 'modal-maximized-panel',
            )}
          >
            {panelBody}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
