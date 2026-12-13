import {
  useCallback,
  useEffect,
  useRef,
  type MutableRefObject,
} from "react";
import type { User } from "../firebase";
import { updateProgress } from "../services/progressService";
import {
  countWords,
  recordDialogueRead,
  recordReadingSeconds,
} from "../services/readingStatsService";
import {
  MIN_SAVED_SESSION_SECONDS,
  recordReadingSession,
} from "../services/readingSessionsService";
import { recordReadingHistoryDialogue } from "../services/readingHistoryService";
import { flushSyncOutboxKeepalive } from "../services/syncOutboxService";
import {
  pauseSessionGoalForReadingPause,
  resumeSessionGoalFromReadingPause,
} from "../services/sessionGoalTimerService";
import { useReaderStore } from "../stores/useReaderStore";
import { useUIStore } from "../stores/useUIStore";
import type { BookVersion } from "../types";

export interface ActiveReadingSession {
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: BookVersion;
  startedAtMs: number;
  accumulatedActiveMs: number;
  lastActiveTickMs: number | null;
  lastLocationKey: string;
  visitedKeys: Set<string>;
  wordsRead: number;
  passagesRead: number;
  chapterTitle?: string;
  sceneTitle?: string;
}

export interface UseReadingSessionTrackerParams {
  user: User | null;
  currentDialogueTextRef: MutableRefObject<string>;
}

export function useReadingSessionTracker({
  user,
  currentDialogueTextRef,
}: UseReadingSessionTrackerParams) {
  const selectedNovelId = useReaderStore((s) => s.selectedNovelId);
  const novel = useReaderStore((s) => s.novel);
  const bookVersions = useReaderStore((s) => s.bookVersions);
  const currentChapterIndex = useReaderStore((s) => s.currentChapterIndex);
  const currentSceneIndex = useReaderStore((s) => s.currentSceneIndex);
  const currentDialogueIndex = useReaderStore((s) => s.currentDialogueIndex);
  const isAudioPlaying = useReaderStore((s) => s.isAudioPlaying);
  const isAutoAdvancePending = useReaderStore((s) => s.isAutoAdvancePending);
  const isAudioPaused = useReaderStore((s) => s.isAudioPaused);
  const isManualPaused = useReaderStore((s) => s.isManualPaused);
  const isScenePaused = useReaderStore((s) => s.isScenePaused);
  const isVisualSilentPlaying = useReaderStore((s) => s.isVisualSilentPlaying);

  const isMenuOpen = useUIStore((s) => s.isMenuOpen);

  const isReadingPaused = Boolean(
    isAudioPaused || isManualPaused || isScenePaused,
  );
  const isAudioNarrating =
    !isMenuOpen &&
    Boolean(selectedNovelId) &&
    Boolean(novel) &&
    (isAudioPlaying || isAutoAdvancePending) &&
    !isAudioPaused &&
    !isReadingPaused;

  const activeSessionRef = useRef<ActiveReadingSession | null>(null);
  const isAudioNarratingRef = useRef(false);
  const isReadingPausedRef = useRef(false);
  isReadingPausedRef.current = isReadingPaused;
  const lastStatsTickMsRef = useRef<number | null>(null);
  const statsRemainderMsRef = useRef(0);
  const pageAdvanceDeadlineMsRef = useRef<number | null>(null);
  const sessionTimedOutRef = useRef(false);
  const sessionTimeoutIdRef = useRef<number | null>(null);
  const prevIsAudioNarratingRef = useRef(false);
  const currentLocationMetaRef = useRef<{
    locationKey: string;
    text?: string;
    chapterTitle?: string;
    sceneTitle?: string;
  } | null>(null);

  // Sync progress coordinates when actively reading
  useEffect(() => {
    if (
      !isMenuOpen &&
      selectedNovelId &&
      novel &&
      novel.metadata.id === selectedNovelId
    ) {
      const currentVersion =
        novel.version || bookVersions[selectedNovelId] || "unabridged";
      const chapter = novel.chapters[currentChapterIndex];
      if (chapter) {
        const scene = chapter.scenes[currentSceneIndex];
        if (scene) {
          updateProgress(
            selectedNovelId,
            currentChapterIndex,
            currentSceneIndex,
            currentDialogueIndex,
            user?.uid || undefined,
            currentVersion,
            novel.chapters,
          );
        }
      }
    }
  }, [
    isMenuOpen,
    selectedNovelId,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    user,
    novel,
    bookVersions,
  ]);

  const notifyReadingSessionLifecycle = useCallback(() => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("reading-session-lifecycle"));
    }
  }, []);

  const clearSessionTimeout = useCallback(() => {
    if (sessionTimeoutIdRef.current !== null) {
      window.clearTimeout(sessionTimeoutIdRef.current);
      sessionTimeoutIdRef.current = null;
    }
  }, []);

  const commitActiveReadingTime = useCallback(
    (allowAudioBackgroundCap?: boolean) => {
      const now = Date.now();
      const isVisible =
        typeof document === "undefined" ||
        document.visibilityState === "visible";
      const isNarrating = isAudioNarratingRef.current;
      const isPaused = isReadingPausedRef.current;
      const deadline = pageAdvanceDeadlineMsRef.current;
      const hasAdvancingWindow =
        deadline !== null && (now <= deadline || isNarrating);
      const shouldBeTicking =
        Boolean(selectedNovelId) &&
        Boolean(novel) &&
        !isMenuOpen &&
        !isPaused &&
        (isVisible || isNarrating) &&
        hasAdvancingWindow;
      const maxDeltaMs =
        (allowAudioBackgroundCap ?? isNarrating) ? 3_600_000 : 120_000;

      const session = activeSessionRef.current;
      if (session) {
        if (session.lastActiveTickMs !== null && deadline !== null) {
          const cappedNow = isNarrating ? now : Math.min(now, deadline);
          const deltaMs = Math.min(
            maxDeltaMs,
            Math.max(0, cappedNow - session.lastActiveTickMs),
          );
          session.accumulatedActiveMs += deltaMs;
        }
        session.lastActiveTickMs = shouldBeTicking ? now : null;
      }

      if (lastStatsTickMsRef.current !== null && deadline !== null) {
        const cappedNow = isNarrating ? now : Math.min(now, deadline);
        const statsDeltaMs = Math.min(
          maxDeltaMs,
          Math.max(0, cappedNow - lastStatsTickMsRef.current),
        );
        statsRemainderMsRef.current += statsDeltaMs;
        const wholeSec = Math.floor(statsRemainderMsRef.current / 1000);
        if (wholeSec > 0) {
          statsRemainderMsRef.current -= wholeSec * 1000;
          recordReadingSeconds(wholeSec, user?.uid);
        }
      }
      lastStatsTickMsRef.current = shouldBeTicking ? now : null;
    },
    [selectedNovelId, novel, isMenuOpen, user?.uid],
  );

  const getCurrentNovelSessionSeconds = useCallback(() => {
    const session = activeSessionRef.current;
    if (!session || !selectedNovelId || session.novelId !== selectedNovelId) {
      return 0;
    }
    const now = Date.now();
    const isVisible =
      typeof document === "undefined" || document.visibilityState === "visible";
    const isNarrating = isAudioNarratingRef.current;
    const isPaused = isReadingPausedRef.current;
    const deadline = pageAdvanceDeadlineMsRef.current;
    let activeDeltaMs = 0;
    if (
      !isPaused &&
      session.lastActiveTickMs !== null &&
      (isVisible || isNarrating) &&
      deadline !== null
    ) {
      const cappedNow = isNarrating ? now : Math.min(now, deadline);
      if (cappedNow > session.lastActiveTickMs) {
        activeDeltaMs = Math.min(
          isNarrating ? 3_600_000 : 120_000,
          cappedNow - session.lastActiveTickMs,
        );
      }
    }
    return Math.max(
      0,
      Math.floor((session.accumulatedActiveMs + activeDeltaMs) / 1000),
    );
  }, [selectedNovelId]);

  const finalizeActiveReadingSession = useCallback(
    (
      showPopup: boolean = true,
      options?: { endedAtOverride?: number; timedOut?: boolean },
    ) => {
      const session = activeSessionRef.current;
      if (!session) return;
      commitActiveReadingTime();
      clearSessionTimeout();
      activeSessionRef.current = null;
      lastStatsTickMsRef.current = null;
      statsRemainderMsRef.current = 0;
      pageAdvanceDeadlineMsRef.current = null;
      sessionTimedOutRef.current = Boolean(options?.timedOut);

      const durationSeconds = Math.max(
        0,
        Math.floor(session.accumulatedActiveMs / 1000),
      );

      if (durationSeconds > MIN_SAVED_SESSION_SECONDS) {
        const now = Date.now();
        const endedAt = Math.max(
          session.startedAtMs,
          options?.endedAtOverride !== undefined
            ? Math.min(now, options.endedAtOverride)
            : now,
        );
        let endChapterIndex: number | undefined;
        let endSceneIndex: number | undefined;
        let endDialogueIndex: number | undefined;
        if (session.lastLocationKey) {
          const parts = session.lastLocationKey.split(":");
          if (parts.length >= 3) {
            const c = Number(parts[parts.length - 3]);
            const s = Number(parts[parts.length - 2]);
            const d = Number(parts[parts.length - 1]);
            if (Number.isFinite(c) && c >= 0) endChapterIndex = Math.floor(c);
            if (Number.isFinite(s) && s >= 0) endSceneIndex = Math.floor(s);
            if (Number.isFinite(d) && d >= 0) endDialogueIndex = Math.floor(d);
          }
        }
        const recorded = recordReadingSession(
          {
            novelId: session.novelId,
            novelTitle: session.novelTitle,
            novelAuthor: session.novelAuthor,
            version: session.version,
            wordsRead: session.wordsRead,
            passagesRead: session.passagesRead,
            durationSeconds,
            startedAt: session.startedAtMs,
            endedAt,
            chapterTitle: session.chapterTitle,
            sceneTitle: session.sceneTitle,
            ...(endChapterIndex !== undefined
              ? { chapterIndex: endChapterIndex }
              : {}),
            ...(endSceneIndex !== undefined
              ? { sceneIndex: endSceneIndex }
              : {}),
            ...(endDialogueIndex !== undefined
              ? { dialogueIndex: endDialogueIndex }
              : {}),
          },
          user?.uid,
        );

        if (recorded && showPopup) {
          useUIStore.getState().setCompletedSessionSummary({
            id: recorded.id,
            novelId: session.novelId,
            novelTitle: session.novelTitle,
            novelAuthor: session.novelAuthor,
            version: session.version,
            wordsRead: session.wordsRead,
            passagesRead: session.passagesRead,
            durationSeconds,
            endedAt,
          });
        }
      }

      notifyReadingSessionLifecycle();
    },
    [
      clearSessionTimeout,
      commitActiveReadingTime,
      notifyReadingSessionLifecycle,
      user?.uid,
    ],
  );

  const scheduleSessionTimeout = useCallback(() => {
    clearSessionTimeout();
    const deadline = pageAdvanceDeadlineMsRef.current;
    if (
      !activeSessionRef.current ||
      deadline === null ||
      isMenuOpen ||
      !selectedNovelId ||
      !novel ||
      isAudioNarratingRef.current
    ) {
      return;
    }
    const delayMs = Math.max(50, deadline - Date.now() + 50);
    sessionTimeoutIdRef.current = window.setTimeout(() => {
      sessionTimeoutIdRef.current = null;
      const activeDeadline = pageAdvanceDeadlineMsRef.current;
      if (
        activeSessionRef.current &&
        activeDeadline !== null &&
        Date.now() >= activeDeadline &&
        !isAudioNarratingRef.current
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: activeDeadline,
          timedOut: true,
        });
      }
    }, delayMs);
  }, [
    clearSessionTimeout,
    finalizeActiveReadingSession,
    isMenuOpen,
    novel,
    selectedNovelId,
  ]);

  const flushActiveReadingTime = useCallback(
    (allowAudioBackgroundCap?: boolean) => {
      const deadline = pageAdvanceDeadlineMsRef.current;
      const effectiveNarrating =
        allowAudioBackgroundCap ?? isAudioNarratingRef.current;
      if (
        activeSessionRef.current &&
        deadline !== null &&
        Date.now() > deadline &&
        !effectiveNarrating
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: deadline,
          timedOut: true,
        });
        return;
      }
      commitActiveReadingTime(allowAudioBackgroundCap);
    },
    [commitActiveReadingTime, finalizeActiveReadingSession],
  );

  useEffect(() => {
    const handlePageHide = () => {
      if (activeSessionRef.current) {
        finalizeActiveReadingSession(false);
      }
      flushSyncOutboxKeepalive();
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [finalizeActiveReadingSession]);

  useEffect(() => {
    if (isMenuOpen || !selectedNovelId) {
      sessionTimedOutRef.current = false;
    }
    const session = activeSessionRef.current;
    if (!session) return;
    if (
      isMenuOpen ||
      !selectedNovelId ||
      session.novelId !== selectedNovelId
    ) {
      finalizeActiveReadingSession(false);
    }
  }, [isMenuOpen, selectedNovelId, finalizeActiveReadingSession]);

  const computePageAdvanceGraceMs = useCallback((text?: string) => {
    const words = text ? countWords(text) : 0;
    return Math.min(120_000, Math.max(45_000, words * 500));
  }, []);

  const markReadingPageAdvanced = useCallback(
    (
      locationKey: string,
      text?: string,
      locationMeta?: {
        chapterTitle?: string;
        sceneTitle?: string;
        forceStart?: boolean;
      },
    ) => {
      if (
        isMenuOpen ||
        !selectedNovelId ||
        !novel ||
        novel.metadata.id !== selectedNovelId
      ) {
        return;
      }

      const now = Date.now();
      const expiredDeadline = pageAdvanceDeadlineMsRef.current;
      if (
        activeSessionRef.current &&
        expiredDeadline !== null &&
        now > expiredDeadline &&
        !isAudioNarratingRef.current
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: expiredDeadline,
          timedOut: true,
        });
      }

      let session = activeSessionRef.current;
      if (!session) {
        const currentVersion =
          novel.version || bookVersions[selectedNovelId] || "unabridged";
        useUIStore.getState().setCompletedSessionSummary(null);
        sessionTimedOutRef.current = false;
        session = {
          novelId: selectedNovelId,
          novelTitle: novel.metadata.title,
          novelAuthor: novel.metadata.author,
          version: currentVersion,
          startedAtMs: now,
          accumulatedActiveMs: 0,
          lastActiveTickMs: null,
          lastLocationKey: locationKey,
          visitedKeys: new Set<string>(),
          wordsRead: 0,
          passagesRead: 0,
          chapterTitle: locationMeta?.chapterTitle,
          sceneTitle: locationMeta?.sceneTitle,
        };
        activeSessionRef.current = session;
      } else {
        if (
          !locationMeta?.forceStart &&
          session.lastLocationKey === locationKey &&
          pageAdvanceDeadlineMsRef.current !== null
        ) {
          return;
        }
        commitActiveReadingTime();
        session.lastLocationKey = locationKey;
        if (locationMeta?.chapterTitle) {
          session.chapterTitle = locationMeta.chapterTitle;
        }
        if (locationMeta?.sceneTitle) {
          session.sceneTitle = locationMeta.sceneTitle;
        }
      }

      if (text && !session.visitedKeys.has(locationKey)) {
        session.visitedKeys.add(locationKey);
        const passageWords = countWords(text);
        session.wordsRead += passageWords;
        if (passageWords > 0) {
          session.passagesRead += 1;
        }
      }

      pageAdvanceDeadlineMsRef.current = now + computePageAdvanceGraceMs(text);

      const isVisible =
        typeof document === "undefined" || document.visibilityState === "visible";
      if (!isReadingPausedRef.current && (isVisible || isAudioNarratingRef.current)) {
        session.lastActiveTickMs = now;
        lastStatsTickMsRef.current = now;
      }
      if (!isReadingPausedRef.current) {
        scheduleSessionTimeout();
      }
      notifyReadingSessionLifecycle();
    },
    [
      bookVersions,
      commitActiveReadingTime,
      computePageAdvanceGraceMs,
      finalizeActiveReadingSession,
      isMenuOpen,
      notifyReadingSessionLifecycle,
      novel,
      scheduleSessionTimeout,
      selectedNovelId,
    ],
  );

  // Keep current location meta synced for background narration resumption
  useEffect(() => {
    if (!isMenuOpen && selectedNovelId && novel) {
      const currentVersion =
        novel.version || bookVersions[selectedNovelId] || "unabridged";
      const ch = novel.chapters?.[currentChapterIndex];
      const sc = ch?.scenes?.[currentSceneIndex];
      const dl = sc?.dialogue?.[currentDialogueIndex];
      currentLocationMetaRef.current = {
        locationKey: `${selectedNovelId}:${currentVersion}:${currentChapterIndex}:${currentSceneIndex}:${currentDialogueIndex}`,
        text: dl?.text,
        chapterTitle: ch?.title,
        sceneTitle: sc?.title,
      };
    } else {
      currentLocationMetaRef.current = null;
    }
  }, [
    isMenuOpen,
    selectedNovelId,
    novel,
    bookVersions,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
  ]);

  // Record daily dialogues and words read (plus per-session metrics)
  useEffect(() => {
    if (
      !isMenuOpen &&
      selectedNovelId &&
      novel &&
      novel.metadata.id === selectedNovelId
    ) {
      const currentVersion =
        novel.version || bookVersions[selectedNovelId] || "unabridged";
      const chapter = novel.chapters[currentChapterIndex];
      const scene = chapter?.scenes[currentSceneIndex];
      const dialogue = scene?.dialogue?.[currentDialogueIndex];
      const sessionVisitKey = `${selectedNovelId}:${currentVersion}:${currentChapterIndex}:${currentSceneIndex}:${currentDialogueIndex}`;

      if (
        activeSessionRef.current &&
        activeSessionRef.current.novelId !== selectedNovelId
      ) {
        finalizeActiveReadingSession(false);
        sessionTimedOutRef.current = false;
      } else if (
        activeSessionRef.current &&
        pageAdvanceDeadlineMsRef.current !== null &&
        Date.now() > pageAdvanceDeadlineMsRef.current &&
        !isAudioNarratingRef.current
      ) {
        finalizeActiveReadingSession(false, {
          endedAtOverride: pageAdvanceDeadlineMsRef.current,
          timedOut: true,
        });
      }

      if (!activeSessionRef.current) {
        if (sessionTimedOutRef.current) {
          markReadingPageAdvanced(sessionVisitKey, dialogue?.text, {
            chapterTitle: chapter?.title,
            sceneTitle: scene?.title,
            forceStart: true,
          });
        } else {
          useUIStore.getState().setCompletedSessionSummary(null);
          const now = Date.now();
          clearSessionTimeout();
          pageAdvanceDeadlineMsRef.current = null;
          lastStatsTickMsRef.current = null;
          activeSessionRef.current = {
            novelId: selectedNovelId,
            novelTitle: novel.metadata.title,
            novelAuthor: novel.metadata.author,
            version: currentVersion,
            startedAtMs: now,
            accumulatedActiveMs: 0,
            lastActiveTickMs: null,
            lastLocationKey: sessionVisitKey,
            visitedKeys: new Set<string>(),
            wordsRead: 0,
            passagesRead: 0,
            chapterTitle: chapter?.title,
            sceneTitle: scene?.title,
          };
        }
      } else if (activeSessionRef.current.lastLocationKey !== sessionVisitKey) {
        markReadingPageAdvanced(sessionVisitKey, dialogue?.text, {
          chapterTitle: chapter?.title,
          sceneTitle: scene?.title,
        });
      } else {
        activeSessionRef.current.novelTitle = novel.metadata.title;
        activeSessionRef.current.novelAuthor = novel.metadata.author;
        activeSessionRef.current.version = currentVersion;
        if (chapter?.title) {
          activeSessionRef.current.chapterTitle = chapter.title;
        }
        if (scene?.title) {
          activeSessionRef.current.sceneTitle = scene.title;
        }
      }

      if (dialogue?.text) {
        recordDialogueRead({
          novelId: selectedNovelId,
          version: currentVersion,
          chapterIndex: currentChapterIndex,
          sceneIndex: currentSceneIndex,
          dialogueIndex: currentDialogueIndex,
          text: dialogue.text,
          uid: user?.uid || undefined,
        });
        const speakerName = dialogue.characterId
          ? novel.characters?.[dialogue.characterId]?.name
          : undefined;
        recordReadingHistoryDialogue({
          novelId: selectedNovelId,
          novelTitle: novel.metadata.title,
          novelAuthor: novel.metadata.author,
          version: currentVersion,
          chapterIndex: currentChapterIndex,
          sceneIndex: currentSceneIndex,
          dialogueIndex: currentDialogueIndex,
          chapterTitle: chapter?.title,
          sceneTitle: scene?.title,
          characterId: dialogue.characterId,
          speakerName,
          text: dialogue.text,
          uid: user?.uid || undefined,
        });

        if (
          activeSessionRef.current &&
          !activeSessionRef.current.visitedKeys.has(sessionVisitKey)
        ) {
          activeSessionRef.current.visitedKeys.add(sessionVisitKey);
          const passageWords = countWords(dialogue.text);
          activeSessionRef.current.wordsRead += passageWords;
          if (passageWords > 0) {
            activeSessionRef.current.passagesRead += 1;
          }
        }
      }
    }
  }, [
    isMenuOpen,
    selectedNovelId,
    novel,
    bookVersions,
    currentChapterIndex,
    currentSceneIndex,
    currentDialogueIndex,
    user?.uid,
    clearSessionTimeout,
    finalizeActiveReadingSession,
    markReadingPageAdvanced,
  ]);

  useEffect(() => {
    if (isReadingPaused) {
      pauseSessionGoalForReadingPause();
    } else {
      resumeSessionGoalFromReadingPause();
    }
  }, [isReadingPaused]);

  useEffect(() => {
    const wasNarrating = prevIsAudioNarratingRef.current;
    prevIsAudioNarratingRef.current = isAudioNarrating;
    isAudioNarratingRef.current = isAudioNarrating;
    isReadingPausedRef.current = isReadingPaused;

    if (!selectedNovelId || !novel || isMenuOpen) {
      lastStatsTickMsRef.current = null;
      clearSessionTimeout();
      return;
    }

    if (isReadingPaused) {
      flushActiveReadingTime();
      clearSessionTimeout();
      notifyReadingSessionLifecycle();
      return;
    }

    const isReaderActive = () =>
      document.visibilityState === "visible" || isAudioNarratingRef.current;

    const now = Date.now();
    const meta = currentLocationMetaRef.current;

    if (isAudioNarrating || isVisualSilentPlaying) {
      if (
        !activeSessionRef.current ||
        pageAdvanceDeadlineMsRef.current === null ||
        (now > pageAdvanceDeadlineMsRef.current && !wasNarrating)
      ) {
        if (meta) {
          markReadingPageAdvanced(meta.locationKey, meta.text, {
            chapterTitle: meta.chapterTitle,
            sceneTitle: meta.sceneTitle,
            forceStart: true,
          });
        }
      }
      if (isAudioNarrating) {
        clearSessionTimeout();
      }
    } else if (wasNarrating && activeSessionRef.current) {
      pageAdvanceDeadlineMsRef.current =
        now + computePageAdvanceGraceMs(currentDialogueTextRef.current);
      scheduleSessionTimeout();
    } else if (
      activeSessionRef.current &&
      pageAdvanceDeadlineMsRef.current !== null &&
      now > pageAdvanceDeadlineMsRef.current
    ) {
      pageAdvanceDeadlineMsRef.current =
        now + computePageAdvanceGraceMs(currentDialogueTextRef.current);
    }

    const deadline = pageAdvanceDeadlineMsRef.current;
    const hasAdvancingWindow =
      deadline !== null && (now <= deadline || isAudioNarratingRef.current);

    if (isReaderActive() && hasAdvancingWindow) {
      if (
        activeSessionRef.current &&
        activeSessionRef.current.lastActiveTickMs === null
      ) {
        activeSessionRef.current.lastActiveTickMs = now;
      }
      if (lastStatsTickMsRef.current === null) {
        lastStatsTickMsRef.current = now;
      }
      notifyReadingSessionLifecycle();
    } else {
      flushActiveReadingTime();
    }

    if (!isAudioNarrating) {
      scheduleSessionTimeout();
    }

    const handleVisibilityOrFocus = () => {
      flushActiveReadingTime();
      if (!isAudioNarratingRef.current && !isReadingPausedRef.current) {
        scheduleSessionTimeout();
      }
    };

    const intervalId = setInterval(() => {
      if (
        pageAdvanceDeadlineMsRef.current !== null &&
        !isReadingPausedRef.current
      ) {
        flushActiveReadingTime();
      }
    }, 5000);

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);
    return () => {
      flushActiveReadingTime(isAudioNarrating);
      clearSessionTimeout();
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
    };
  }, [
    selectedNovelId,
    novel,
    isMenuOpen,
    isReadingPaused,
    isAudioNarrating,
    isVisualSilentPlaying,
    user?.uid,
    clearSessionTimeout,
    computePageAdvanceGraceMs,
    finalizeActiveReadingSession,
    flushActiveReadingTime,
    markReadingPageAdvanced,
    notifyReadingSessionLifecycle,
    scheduleSessionTimeout,
    currentDialogueTextRef,
  ]);

  const ensureActiveReadingSession = useCallback(
    (
      fallbackLocationKey?: string,
      fallbackText?: string,
      fallbackChapterTitle?: string,
      fallbackSceneTitle?: string,
    ) => {
      if (
        !activeSessionRef.current ||
        pageAdvanceDeadlineMsRef.current === null ||
        Date.now() > pageAdvanceDeadlineMsRef.current
      ) {
        const meta = currentLocationMetaRef.current;
        if (meta) {
          markReadingPageAdvanced(meta.locationKey, meta.text, {
            chapterTitle: meta.chapterTitle,
            sceneTitle: meta.sceneTitle,
            forceStart: true,
          });
        } else if (fallbackLocationKey) {
          markReadingPageAdvanced(fallbackLocationKey, fallbackText, {
            chapterTitle: fallbackChapterTitle,
            sceneTitle: fallbackSceneTitle,
            forceStart: true,
          });
        }
      }
    },
    [markReadingPageAdvanced],
  );

  return {
    isReadingPaused,
    isAudioNarrating,
    isAudioNarratingRef,
    isReadingPausedRef,
    getCurrentNovelSessionSeconds,
    finalizeActiveReadingSession,
    markReadingPageAdvanced,
    ensureActiveReadingSession,
    notifyReadingSessionLifecycle,
  };
}
