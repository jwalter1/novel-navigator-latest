/**
 * Narration Audio Controls for Intro Video Player
 *
 * Manages Frank Johnson voice narration (ElevenLabs) synchronized with
 * the intro walkthrough videos across all 16 supported languages.
 *
 * Key guarantees:
 * 1. Eagerly preloads ALL segments of the active clip in parallel (zero inter-segment fetch lag).
 * 2. Proportionally scales segment cues when a video variant (e.g., dark theme) is shorter than the manifest.
 * 3. Dynamically adjusts audio playback speed (preservesPitch) and optional gentle video slowdown
 *    so narration always completes cleanly BEFORE the video ends in every language including English.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones } from 'lucide-react';
import { resolveDirectMediaUrl } from './platform';
import introNarrationManifest from '../../data/intro-narration-manifest.json';

export const NARRATION_FINISH_BUFFER_SEC = 0.55;
export const MAX_AUDIO_FIT_SPEEDUP = 1.45;
export const MIN_VIDEO_FIT_SLOWDOWN = 0.65;

export interface NarrationAudioProps {
  videoId: string;
  currentTime: number;
  isPlaying: boolean;
  onNarrationToggle?: (enabled: boolean) => void;
}

export interface NarrationSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  audioUrl: string;
  fallbackAudioUrl: string;
}

interface RawManifestSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

interface RawManifestVideo {
  title: string;
  videoSrc: string;
  audioVersion?: string;
  narrations: RawManifestSegment[];
}

function applyAudioPlaybackRate(audio: HTMLAudioElement, rate: number): void {
  const clamped = Number.isFinite(rate) ? Math.max(0.5, Math.min(2.5, rate)) : 1;
  audio.playbackRate = clamped;
  if ('preservesPitch' in audio) {
    audio.preservesPitch = true;
  } else if ('webkitPreservesPitch' in audio) {
    (audio as any).webkitPreservesPitch = true;
  } else if ('mozPreservesPitch' in audio) {
    (audio as any).mozPreservesPitch = true;
  }
}

/**
 * Proportionally scales segment start/end times when the loaded video file
 * (such as a shorter dark-theme recording) is shorter than the manifest timeline.
 */
export function scaleSegmentTimings(
  segments: NarrationSegment[],
  videoDurationSec: number,
  finishBufferSec: number = NARRATION_FINISH_BUFFER_SEC,
): NarrationSegment[] {
  if (
    segments.length === 0 ||
    !Number.isFinite(videoDurationSec) ||
    videoDurationSec <= 0
  ) {
    return segments;
  }
  const manifestEnd = segments[segments.length - 1].endSec;
  const safeEnd = Math.max(0.5, videoDurationSec - finishBufferSec);
  if (manifestEnd <= 0 || manifestEnd <= videoDurationSec - 0.1) {
    return segments;
  }
  const scale = safeEnd / manifestEnd;
  return segments.map((seg) => ({
    ...seg,
    startSec: seg.startSec * scale,
    endSec: seg.endSec * scale,
  }));
}

export interface PlaybackFitResult {
  audioPlaybackRate: number;
  videoRateMultiplier: number;
}

/**
 * Computes audio playback rate and optional gentle video slowdown multiplier
 * so the active narration segment AND all remaining unplayed segments finish
 * at least `finishBufferSec` before the video ends.
 */
export function computeSegmentPlaybackFit(params: {
  userRate: number;
  videoDurationSec: number;
  currentVideoTimeSec: number;
  currentSegmentRemainingSec: number;
  remainingQueueAudioSec: number;
  slotEndSec: number;
  finishBufferSec?: number;
  maxAudioSpeedup?: number;
  minVideoSlowdown?: number;
}): PlaybackFitResult {
  const userRate =
    Number.isFinite(params.userRate) && params.userRate > 0 ? params.userRate : 1;
  const finishBuffer = params.finishBufferSec ?? NARRATION_FINISH_BUFFER_SEC;
  const maxSpeedup = params.maxAudioSpeedup ?? MAX_AUDIO_FIT_SPEEDUP;
  const minVideoSlowdown = params.minVideoSlowdown ?? MIN_VIDEO_FIT_SLOWDOWN;

  const hasVideoDuration =
    Number.isFinite(params.videoDurationSec) && params.videoDurationSec > 0;
  if (!hasVideoDuration) {
    return { audioPlaybackRate: userRate, videoRateMultiplier: 1 };
  }

  const safeEnd = Math.max(0.4, params.videoDurationSec - finishBuffer);
  const remainingVideoSec = Math.max(0.25, safeEnd - Math.max(0, params.currentVideoTimeSec));
  const globalWallBudgetSec = remainingVideoSec / userRate;

  // Local slot budget keeps the sentence aligned with its visual moment
  const slotRemainingVideoSec = Math.max(
    0.25,
    Math.min(safeEnd, params.slotEndSec) - Math.max(0, params.currentVideoTimeSec),
  );
  const slotWallBudgetSec = slotRemainingVideoSec / userRate;

  const curRem = Math.max(0, params.currentSegmentRemainingSec);
  const queueRem = Math.max(curRem, params.remainingQueueAudioSec);

  const globalRequiredSpeedup =
    queueRem > 0 ? (queueRem / userRate) / globalWallBudgetSec : 1;
  const slotRequiredSpeedup =
    curRem > 0 ? (curRem / userRate) / slotWallBudgetSec : 1;

  // Use the tighter constraint so neither the current slot nor the end of video overruns
  const desiredSpeedup = Math.max(1, globalRequiredSpeedup, slotRequiredSpeedup);
  const clampedAudioSpeedup = Math.min(maxSpeedup, desiredSpeedup);
  const audioPlaybackRate = Math.round(userRate * clampedAudioSpeedup * 1000) / 1000;

  // If even at maxAudioSpeedup the total remaining spoken audio exceeds remaining video time,
  // smoothly slow the video slightly so audio finishes BEFORE the video ends.
  let videoRateMultiplier = 1;
  if (globalRequiredSpeedup > maxSpeedup) {
    const rawSlowdown = maxSpeedup / globalRequiredSpeedup;
    videoRateMultiplier = Math.round(Math.max(minVideoSlowdown, Math.min(1, rawSlowdown)) * 1000) / 1000;
  }

  return { audioPlaybackRate, videoRateMultiplier };
}

export function findNarrationSegmentAtTime(
  segments: NarrationSegment[],
  timeSec: number,
): NarrationSegment | undefined {
  if (segments.length === 0) return undefined;
  const safeTime = Number.isFinite(timeSec) && timeSec >= 0 ? timeSec : 0;
  return segments.find(
    (seg) => safeTime >= seg.startSec && safeTime < seg.endSec,
  );
}

/**
 * Synchronously resolves narration segments for a video from the bundled manifest
 * (avoids runtime 404s when /data is not served as static public assets).
 * Non-English languages route through the allowlisted, permanently S3-cached endpoint.
 */
export function getVideoNarrations(
  videoId: string,
  language: string = 'en',
): NarrationSegment[] {
  const manifest = introNarrationManifest as Record<string, RawManifestVideo>;
  const videoData = manifest[videoId];
  if (!videoData || !Array.isArray(videoData.narrations)) return [];

  const version = videoData.audioVersion || 'v4timed1';
  const normalizedLang = (language || 'en').trim().toLowerCase();

  return videoData.narrations.map((seg) => {
    if (normalizedLang !== 'en') {
      const url = `/api/intro-narration/audio?segmentId=${encodeURIComponent(seg.id)}&lang=${encodeURIComponent(normalizedLang)}&v=${encodeURIComponent(version)}`;
      return {
        id: seg.id,
        startSec: seg.startSec,
        endSec: seg.endSec,
        text: seg.text,
        audioUrl: url,
        fallbackAudioUrl: url,
      };
    }

    const s3Key = `backgrounds/intro-narration/${seg.id}.mp3`;
    const fallbackAudioUrl = `/api/s3/get?key=${encodeURIComponent(s3Key)}&v=${encodeURIComponent(version)}`;
    return {
      id: seg.id,
      startSec: seg.startSec,
      endSec: seg.endSec,
      text: seg.text,
      audioUrl: resolveDirectMediaUrl(fallbackAudioUrl),
      fallbackAudioUrl,
    };
  });
}

function probeAudioDuration(url: string): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined') {
      resolve(null);
      return;
    }
    const probe = new Audio();
    probe.preload = 'metadata';
    const done = (val: number | null) => {
      probe.removeEventListener('loadedmetadata', onLoaded);
      probe.removeEventListener('error', onErr);
      probe.removeAttribute('src');
      resolve(val);
    };
    const onLoaded = () => {
      done(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : null);
    };
    const onErr = () => done(null);
    probe.addEventListener('loadedmetadata', onLoaded);
    probe.addEventListener('error', onErr);
    probe.src = url;
  });
}

export interface UseNarrationAudioOptions {
  language?: string;
  videoDuration?: number;
  onRecommendedVideoRate?: (multiplier: number) => void;
}

/**
 * Hook to manage narration audio playback synchronized with video
 */
export function useNarrationAudio(
  videoId: string,
  segments: NarrationSegment[],
  options?: UseNarrationAudioOptions,
) {
  const language = options?.language ?? 'en';
  const videoDuration = options?.videoDuration ?? 0;
  const onRecommendedVideoRate = options?.onRecommendedVideoRate;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const [isLoadingNarration, setIsLoadingNarration] = useState(false);

  const narrationEnabledRef = useRef(true);
  const mutedRef = useRef(false);
  const playbackRateRef = useRef(1);
  const videoDurationRef = useRef(videoDuration);
  const onRecommendedVideoRateRef = useRef(onRecommendedVideoRate);
  onRecommendedVideoRateRef.current = onRecommendedVideoRate;

  const scaledSegmentsRef = useRef<NarrationSegment[]>(
    scaleSegmentTimings(segments, videoDuration),
  );
  const currentSegmentIdRef = useRef<string | null>(null);
  const currentLoadedIdRef = useRef<string | null>(null);
  const usedFallbackRef = useRef(false);
  const completedSegmentIdsRef = useRef<Set<string>>(new Set());
  const isPlayingRef = useRef(false);
  const videoTimeRef = useRef(0);
  const allowFinishAfterVideoEndRef = useRef(false);
  const lastVideoMultiplierRef = useRef(1);

  // Per-(videoId, language) preloaded blob URLs + decoded durations
  const preloadedUrlsRef = useRef<Map<string, string>>(new Map());
  const segmentDurationsRef = useRef<Map<string, number>>(new Map());

  videoDurationRef.current = videoDuration;
  scaledSegmentsRef.current = scaleSegmentTimings(segments, videoDuration);

  const reportVideoMultiplier = useCallback((mult: number) => {
    const safeMult = Number.isFinite(mult) ? mult : 1;
    if (Math.abs(safeMult - lastVideoMultiplierRef.current) >= 0.015) {
      lastVideoMultiplierRef.current = safeMult;
      onRecommendedVideoRateRef.current?.(safeMult);
    }
  }, []);

  const getOrCreateAudio = useCallback((): HTMLAudioElement | null => {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!audioRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const getEstimatedDuration = useCallback((seg: NarrationSegment): number => {
    const known = segmentDurationsRef.current.get(seg.id);
    if (typeof known === 'number' && Number.isFinite(known) && known > 0) {
      return known;
    }
    const audio = audioRef.current;
    if (
      audio &&
      currentLoadedIdRef.current === seg.id &&
      Number.isFinite(audio.duration) &&
      audio.duration > 0
    ) {
      segmentDurationsRef.current.set(seg.id, audio.duration);
      return audio.duration;
    }
    // Conservative fallback before metadata loads (slot duration minus small pause)
    return Math.max(0.8, seg.endSec - seg.startSec - 0.15);
  }, []);

  const applyDynamicFit = useCallback(
    (activeSeg: NarrationSegment) => {
      const audio = audioRef.current;
      if (!audio) return;

      const segs = scaledSegmentsRef.current;
      const idx = segs.findIndex((s) => s.id === activeSeg.id);
      const totalDur = getEstimatedDuration(activeSeg);
      const playedSec =
        currentLoadedIdRef.current === activeSeg.id && Number.isFinite(audio.currentTime)
          ? Math.max(0, audio.currentTime)
          : 0;
      const curRemaining = Math.max(0, totalDur - playedSec);

      let remainingQueue = curRemaining;
      if (idx >= 0) {
        for (let i = idx + 1; i < segs.length; i++) {
          if (!completedSegmentIdsRef.current.has(segs[i].id)) {
            remainingQueue += getEstimatedDuration(segs[i]);
          }
        }
      }

      const fit = computeSegmentPlaybackFit({
        userRate: playbackRateRef.current,
        videoDurationSec: videoDurationRef.current,
        currentVideoTimeSec: videoTimeRef.current,
        currentSegmentRemainingSec: curRemaining,
        remainingQueueAudioSec: remainingQueue,
        slotEndSec: activeSeg.endSec,
      });

      applyAudioPlaybackRate(audio, fit.audioPlaybackRate);
      reportVideoMultiplier(fit.videoRateMultiplier);
    },
    [getEstimatedDuration, reportVideoMultiplier],
  );

  const resolvePlayableUrl = useCallback((seg: NarrationSegment): string => {
    return preloadedUrlsRef.current.get(seg.id) ?? seg.audioUrl;
  }, []);

  const startSegment = useCallback(
    (segment: NarrationSegment, opts?: { restart?: boolean }) => {
      const audio = getOrCreateAudio();
      if (!audio) return;

      currentSegmentIdRef.current = segment.id;
      audio.muted = mutedRef.current;

      const isAlreadyLoaded =
        currentLoadedIdRef.current === segment.id && !audio.error;

      if (isAlreadyLoaded) {
        if (opts?.restart || audio.ended) {
          try {
            audio.currentTime = 0;
          } catch {
            // Ignore seek errors before metadata is ready
          }
        }
      } else {
        currentLoadedIdRef.current = segment.id;
        usedFallbackRef.current = false;
        const playableUrl = resolvePlayableUrl(segment);
        if (!preloadedUrlsRef.current.has(segment.id)) {
          setIsLoadingNarration(true);
        }
        audio.src = playableUrl;
      }

      applyDynamicFit(segment);

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((error: any) => {
          if (error?.name === 'AbortError') return;
          console.error('[NarrationAudio] Playback error:', error);
          setIsLoadingNarration(false);
        });
      }
    },
    [applyDynamicFit, getOrCreateAudio, resolvePlayableUrl],
  );

  // Attach persistent Audio element lifecycle listeners (StrictMode-safe)
  useEffect(() => {
    const audio = getOrCreateAudio();
    if (!audio) return;

    const handleLoadedMetadata = () => {
      const activeId = currentLoadedIdRef.current;
      if (activeId && Number.isFinite(audio.duration) && audio.duration > 0) {
        segmentDurationsRef.current.set(activeId, audio.duration);
        const seg = scaledSegmentsRef.current.find((s) => s.id === activeId);
        if (seg) {
          applyDynamicFit(seg);
        }
      }
    };
    const handleCanPlay = () => setIsLoadingNarration(false);
    const handlePlaying = () => {
      setIsLoadingNarration(false);
      const activeId = currentSegmentIdRef.current;
      if (activeId) {
        const seg = scaledSegmentsRef.current.find((s) => s.id === activeId);
        if (seg) applyDynamicFit(seg);
      }
    };
    const handleError = () => {
      const activeId = currentLoadedIdRef.current;
      const seg = activeId
        ? scaledSegmentsRef.current.find((s) => s.id === activeId)
        : undefined;
      if (
        seg &&
        !usedFallbackRef.current &&
        seg.fallbackAudioUrl &&
        audio.src !== seg.fallbackAudioUrl
      ) {
        usedFallbackRef.current = true;
        audio.src = seg.fallbackAudioUrl;
        if (isPlayingRef.current && narrationEnabledRef.current && !mutedRef.current) {
          void audio.play().catch(() => setIsLoadingNarration(false));
        }
        return;
      }
      setIsLoadingNarration(false);
    };
    const handleEnded = () => {
      const finishedId = currentSegmentIdRef.current;
      if (finishedId) {
        completedSegmentIdsRef.current.add(finishedId);
      }
      setIsLoadingNarration(false);

      if (allowFinishAfterVideoEndRef.current) {
        allowFinishAfterVideoEndRef.current = false;
        reportVideoMultiplier(1);
        return;
      }

      if (isPlayingRef.current && narrationEnabledRef.current && !mutedRef.current) {
        const segs = scaledSegmentsRef.current;
        const finishedIdx = segs.findIndex((s) => s.id === finishedId);
        const matchedAtTime = findNarrationSegmentAtTime(segs, videoTimeRef.current);

        // Advance immediately to either the segment matching currentTime OR the very next segment
        // if its scaled start is already close or we're running tight on remaining video time.
        let nextSeg: NarrationSegment | undefined;
        if (
          matchedAtTime &&
          matchedAtTime.id !== finishedId &&
          !completedSegmentIdsRef.current.has(matchedAtTime.id)
        ) {
          nextSeg = matchedAtTime;
        } else if (finishedIdx >= 0 && finishedIdx + 1 < segs.length) {
          const candidate = segs[finishedIdx + 1];
          const timeUntilCandidate = candidate.startSec - videoTimeRef.current;
          if (
            !completedSegmentIdsRef.current.has(candidate.id) &&
            timeUntilCandidate <= 0.15
          ) {
            nextSeg = candidate;
          }
        }

        if (nextSeg) {
          startSegment(nextSeg, { restart: true });
          return;
        }
      }

      // Restore video speed once no more audio is actively speaking
      reportVideoMultiplier(1);
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('error', handleError);
    audio.addEventListener('ended', handleEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('ended', handleEnded);
    };
  }, [applyDynamicFit, getOrCreateAudio, reportVideoMultiplier, startSegment]);

  // Reset and eagerly preload ALL segments whenever active video OR language changes
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const createdBlobUrls: string[] = [];

    const audio = getOrCreateAudio();
    const wasPlaying = isPlayingRef.current;
    const savedTime = videoTimeRef.current;

    currentSegmentIdRef.current = null;
    currentLoadedIdRef.current = null;
    usedFallbackRef.current = false;
    completedSegmentIdsRef.current.clear();
    allowFinishAfterVideoEndRef.current = false;
    preloadedUrlsRef.current.clear();
    segmentDurationsRef.current.clear();
    reportVideoMultiplier(1);
    setIsLoadingNarration(false);

    if (audio && !audio.paused) {
      audio.pause();
    }
    if (audio && segments.length > 0) {
      const initialSeg =
        (wasPlaying && findNarrationSegmentAtTime(scaledSegmentsRef.current, savedTime)) ||
        segments[0];
      currentLoadedIdRef.current = initialSeg.id;
      audio.src = initialSeg.audioUrl;
      if (wasPlaying && narrationEnabledRef.current && !mutedRef.current) {
        startSegment(initialSeg, { restart: true });
      }
    } else if (audio) {
      audio.removeAttribute('src');
    }

    // Eagerly preload all segments in parallel so transitions have zero fetch lag
    // and we know exact decoded audio durations for every segment.
    const preloadAll = async () => {
      await Promise.all(
        segments.map(async (seg) => {
          const urlsToTry =
            seg.fallbackAudioUrl && seg.fallbackAudioUrl !== seg.audioUrl
              ? [seg.audioUrl, seg.fallbackAudioUrl]
              : [seg.audioUrl];

          for (const url of urlsToTry) {
            if (cancelled) return;
            try {
              const res = await fetch(url, { signal: controller.signal });
              if (!res.ok) continue;
              const blob = await res.blob();
              if (cancelled || blob.size < 256) return;
              const blobUrl = URL.createObjectURL(blob);
              createdBlobUrls.push(blobUrl);
              preloadedUrlsRef.current.set(seg.id, blobUrl);

              const dur = await probeAudioDuration(blobUrl);
              if (cancelled) return;
              if (dur !== null) {
                segmentDurationsRef.current.set(seg.id, dur);
              }

              // If this segment is currently active, re-apply dynamic timing fit immediately
              if (currentSegmentIdRef.current === seg.id) {
                const scaled = scaledSegmentsRef.current.find((s) => s.id === seg.id);
                if (scaled) applyDynamicFit(scaled);
              }
              return;
            } catch {
              // Fall through to next URL / native streaming fallback
            }
          }
        }),
      );
    };

    if (segments.length > 0 && typeof fetch === 'function') {
      void preloadAll();
    }

    return () => {
      cancelled = true;
      controller.abort();
      for (const blobUrl of createdBlobUrls) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [videoId, language, segments, applyDynamicFit, getOrCreateAudio, reportVideoMultiplier, startSegment]);

  // Re-evaluate timing fit whenever video metadata provides the real video duration
  useEffect(() => {
    if (videoDuration <= 0) return;
    const activeId = currentSegmentIdRef.current;
    if (!activeId) return;
    const seg = scaledSegmentsRef.current.find((s) => s.id === activeId);
    if (seg) {
      applyDynamicFit(seg);
    }
  }, [videoDuration, applyDynamicFit]);

  const playAtTime = useCallback(
    (timeSec: number, opts?: { forceRestart?: boolean }) => {
      videoTimeRef.current = timeSec;
      isPlayingRef.current = true;
      allowFinishAfterVideoEndRef.current = false;

      if (!narrationEnabledRef.current || mutedRef.current) {
        reportVideoMultiplier(1);
        return;
      }

      const segs = scaledSegmentsRef.current;
      const target =
        findNarrationSegmentAtTime(segs, timeSec) ??
        (timeSec <= 0.25 ? segs[0] : undefined);
      if (!target) {
        reportVideoMultiplier(1);
        return;
      }

      if (opts?.forceRestart) {
        for (const s of segs) {
          if (s.startSec >= target.startSec || s.id === target.id) {
            completedSegmentIdsRef.current.delete(s.id);
          }
        }
        startSegment(target, { restart: true });
        return;
      }

      if (
        currentSegmentIdRef.current === target.id &&
        !completedSegmentIdsRef.current.has(target.id)
      ) {
        startSegment(target, { restart: false });
      } else if (!completedSegmentIdsRef.current.has(target.id)) {
        startSegment(target, { restart: true });
      }
    },
    [reportVideoMultiplier, startSegment],
  );

  const syncNarration = useCallback(
    (currentTime: number, isPlaying: boolean) => {
      videoTimeRef.current = currentTime;
      isPlayingRef.current = isPlaying;

      const audio = audioRef.current;
      if (!narrationEnabledRef.current || mutedRef.current) {
        if (audio && !audio.paused) {
          audio.pause();
        }
        reportVideoMultiplier(1);
        return;
      }

      if (!isPlaying) {
        if (!allowFinishAfterVideoEndRef.current && audio && !audio.paused) {
          audio.pause();
        }
        reportVideoMultiplier(1);
        return;
      }

      allowFinishAfterVideoEndRef.current = false;
      const segs = scaledSegmentsRef.current;
      const matched = findNarrationSegmentAtTime(segs, currentTime);

      // Keep audio/video fit calibrated as playback progresses (handles late starts or buffering)
      if (audio && !audio.paused && !audio.ended && currentSegmentIdRef.current) {
        const activeSeg = segs.find((s) => s.id === currentSegmentIdRef.current);
        if (activeSeg) {
          applyDynamicFit(activeSeg);
        }
        return;
      }

      if (!matched) {
        reportVideoMultiplier(1);
        return;
      }

      if (currentSegmentIdRef.current === matched.id) {
        if (
          audio &&
          audio.paused &&
          !audio.ended &&
          !completedSegmentIdsRef.current.has(matched.id)
        ) {
          startSegment(matched, { restart: false });
        }
        return;
      }

      if (!completedSegmentIdsRef.current.has(matched.id)) {
        startSegment(matched, { restart: true });
      }
    },
    [applyDynamicFit, reportVideoMultiplier, startSegment],
  );

  const seekToTime = useCallback(
    (timeSec: number, isPlayingNow: boolean) => {
      videoTimeRef.current = timeSec;
      isPlayingRef.current = isPlayingNow;
      allowFinishAfterVideoEndRef.current = false;

      const segs = scaledSegmentsRef.current;
      for (const s of segs) {
        if (s.endSec > timeSec) {
          completedSegmentIdsRef.current.delete(s.id);
        }
      }

      const target = findNarrationSegmentAtTime(segs, timeSec);
      const audio = getOrCreateAudio();
      if (!target) {
        if (audio && !audio.paused) audio.pause();
        currentSegmentIdRef.current = null;
        reportVideoMultiplier(1);
        return;
      }

      if (target.id !== currentSegmentIdRef.current) {
        if (isPlayingNow && narrationEnabledRef.current && !mutedRef.current) {
          startSegment(target, { restart: true });
        } else if (audio) {
          if (!audio.paused) audio.pause();
          currentSegmentIdRef.current = target.id;
          currentLoadedIdRef.current = target.id;
          usedFallbackRef.current = false;
          audio.src = resolvePlayableUrl(target);
          reportVideoMultiplier(1);
        }
      }
    },
    [getOrCreateAudio, reportVideoMultiplier, resolvePlayableUrl, startSegment],
  );

  const pauseNarration = useCallback(() => {
    isPlayingRef.current = false;
    allowFinishAfterVideoEndRef.current = false;
    reportVideoMultiplier(1);
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, [reportVideoMultiplier]);

  const onVideoEnded = useCallback(() => {
    isPlayingRef.current = false;
    reportVideoMultiplier(1);
    if (audioRef.current && !audioRef.current.paused && !audioRef.current.ended) {
      allowFinishAfterVideoEndRef.current = true;
    }
  }, [reportVideoMultiplier]);

  const resetNarration = useCallback(() => {
    isPlayingRef.current = false;
    allowFinishAfterVideoEndRef.current = false;
    currentSegmentIdRef.current = null;
    completedSegmentIdsRef.current.clear();
    reportVideoMultiplier(1);
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, [reportVideoMultiplier]);

  const toggleNarration = useCallback(
    (enabled: boolean, context?: { currentTime: number; isPlaying: boolean }) => {
      narrationEnabledRef.current = enabled;
      setNarrationEnabled(enabled);
      if (!enabled) {
        allowFinishAfterVideoEndRef.current = false;
        reportVideoMultiplier(1);
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
        return;
      }
      if (context?.isPlaying) {
        playAtTime(context.currentTime, { forceRestart: false });
      }
    },
    [playAtTime, reportVideoMultiplier],
  );

  const setNarrationMuted = useCallback(
    (muted: boolean, context?: { currentTime: number; isPlaying: boolean }) => {
      mutedRef.current = muted;
      if (audioRef.current) {
        audioRef.current.muted = muted;
      }
      if (!muted && narrationEnabledRef.current && context?.isPlaying) {
        playAtTime(context.currentTime, { forceRestart: false });
      } else if (muted) {
        reportVideoMultiplier(1);
      }
    },
    [playAtTime, reportVideoMultiplier],
  );

  const setNarrationPlaybackRate = useCallback(
    (rate: number) => {
      playbackRateRef.current = rate;
      const activeId = currentSegmentIdRef.current;
      if (activeId) {
        const seg = scaledSegmentsRef.current.find((s) => s.id === activeId);
        if (seg) {
          applyDynamicFit(seg);
          return;
        }
      }
      if (audioRef.current) {
        applyAudioPlaybackRate(audioRef.current, rate);
      }
    },
    [applyDynamicFit],
  );

  return {
    audioRef,
    narrationEnabled,
    isLoadingNarration,
    syncNarration,
    playAtTime,
    seekToTime,
    pauseNarration,
    onVideoEnded,
    resetNarration,
    toggleNarration,
    setNarrationMuted,
    setNarrationPlaybackRate,
  };
}

/**
 * Narration Control Button Component
 */
export const NarrationToggleButton: React.FC<{
  enabled: boolean;
  loading: boolean;
  onToggle: (enabled: boolean) => void;
  tr?: (raw: string | null | undefined) => string;
}> = ({ enabled, loading, onToggle, tr = (s) => s ?? '' }) => {
  return (
    <button
      type="button"
      onClick={() => onToggle(!enabled)}
      aria-label={tr(enabled ? 'Disable narration' : 'Enable narration')}
      aria-pressed={enabled}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
        enabled
          ? 'border-[#7a4b2a] bg-[#7a4b2a] text-[#faf6ee] hover:bg-[#6a3f20] dark:border-[#d8a978] dark:bg-[#d8a978] dark:text-[#120f0d] dark:hover:bg-[#e4ba8d]'
          : 'border-[#bfa57d] bg-[#f7f2e8] text-[#564c42] hover:bg-[#efe6d6] dark:border-[#3a3027] dark:bg-transparent dark:text-[#a89c8c] dark:hover:bg-[#241e19]'
      } ${loading ? 'opacity-80' : ''}`}
      title={tr(
        enabled
          ? 'Voice narration on (Frank Johnson)'
          : 'Voice narration off (click to enable Frank Johnson)',
      )}
    >
      <Headphones className="w-3.5 h-3.5" />
      <span>{tr(enabled ? 'Voice On' : 'Voice Off')}</span>
    </button>
  );
};

/**
 * Fetches narration segments from the manifest for a specific video
 */
export async function fetchVideoNarrations(
  videoId: string,
  language: string = 'en',
): Promise<NarrationSegment[]> {
  return getVideoNarrations(videoId, language);
}

/**
 * Checks if narration audio is available for a video
 */
export async function checkNarrationAvailability(
  videoId: string,
  language: string = 'en',
): Promise<boolean> {
  try {
    const segments = getVideoNarrations(videoId, language);
    if (segments.length === 0) return false;

    const testUrl = segments[0].audioUrl;
    const response = await fetch(testUrl, { method: 'HEAD' });
    return response.ok;
  } catch {
    return false;
  }
}
