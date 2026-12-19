/**
 * Narration Audio Controls for Intro Video Player
 *
 * Manages optional Frank Johnson voice narration (ElevenLabs) synchronized with
 * the intro walkthrough videos, resolving directly to S3/CloudFront media URLs.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones } from 'lucide-react';
import { resolveDirectMediaUrl } from './platform';
import introNarrationManifest from '../../data/intro-narration-manifest.json';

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
 */
export function getVideoNarrations(videoId: string): NarrationSegment[] {
  const manifest = introNarrationManifest as Record<string, RawManifestVideo>;
  const videoData = manifest[videoId];
  if (!videoData || !Array.isArray(videoData.narrations)) return [];

  const version = videoData.audioVersion || 'v4timed1';
  return videoData.narrations.map((seg) => {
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

/**
 * Hook to manage narration audio playback synchronized with video
 */
export function useNarrationAudio(
  videoId: string,
  segments: NarrationSegment[],
) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [narrationEnabled, setNarrationEnabled] = useState(true);
  const [isLoadingNarration, setIsLoadingNarration] = useState(false);

  const narrationEnabledRef = useRef(true);
  const mutedRef = useRef(false);
  const playbackRateRef = useRef(1);
  const segmentsRef = useRef<NarrationSegment[]>(segments);
  const currentSegmentIdRef = useRef<string | null>(null);
  const currentLoadedIdRef = useRef<string | null>(null);
  const usedFallbackRef = useRef(false);
  const completedSegmentIdsRef = useRef<Set<string>>(new Set());
  const isPlayingRef = useRef(false);
  const videoTimeRef = useRef(0);
  const allowFinishAfterVideoEndRef = useRef(false);

  segmentsRef.current = segments;

  const getOrCreateAudio = useCallback((): HTMLAudioElement | null => {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!audioRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const startSegment = useCallback(
    (segment: NarrationSegment, opts?: { restart?: boolean }) => {
      const audio = getOrCreateAudio();
      if (!audio) return;

      // Update currentSegmentIdRef synchronously BEFORE setting src/calling play()
      // so rapid video timeupdate ticks never interrupt an in-flight load.
      currentSegmentIdRef.current = segment.id;
      audio.muted = mutedRef.current;
      applyAudioPlaybackRate(audio, playbackRateRef.current);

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
        setIsLoadingNarration(true);
        audio.src = segment.audioUrl;
      }

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((error: any) => {
          if (error?.name === 'AbortError') return;
          console.error('[NarrationAudio] Playback error:', error);
          setIsLoadingNarration(false);
        });
      }
    },
    [getOrCreateAudio],
  );

  // Attach persistent Audio element lifecycle listeners (StrictMode-safe)
  useEffect(() => {
    const audio = getOrCreateAudio();
    if (!audio) return;

    const handleCanPlay = () => setIsLoadingNarration(false);
    const handlePlaying = () => setIsLoadingNarration(false);
    const handleError = () => {
      const activeId = currentLoadedIdRef.current;
      const seg = activeId
        ? segmentsRef.current.find((s) => s.id === activeId)
        : undefined;
      if (
        seg &&
        !usedFallbackRef.current &&
        seg.fallbackAudioUrl &&
        seg.fallbackAudioUrl !== seg.audioUrl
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
        return;
      }

      if (isPlayingRef.current && narrationEnabledRef.current && !mutedRef.current) {
        const nextSeg = findNarrationSegmentAtTime(
          segmentsRef.current,
          videoTimeRef.current,
        );
        if (
          nextSeg &&
          nextSeg.id !== finishedId &&
          !completedSegmentIdsRef.current.has(nextSeg.id)
        ) {
          startSegment(nextSeg, { restart: true });
        }
      }
    };

    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('error', handleError);
    audio.addEventListener('ended', handleEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('ended', handleEnded);
    };
  }, [getOrCreateAudio, startSegment]);

  // Reset and pre-buffer first segment whenever active video changes
  useEffect(() => {
    const audio = getOrCreateAudio();
    currentSegmentIdRef.current = null;
    currentLoadedIdRef.current = null;
    usedFallbackRef.current = false;
    completedSegmentIdsRef.current.clear();
    allowFinishAfterVideoEndRef.current = false;
    isPlayingRef.current = false;
    videoTimeRef.current = 0;
    setIsLoadingNarration(false);

    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
    }
    if (segments.length > 0) {
      currentLoadedIdRef.current = segments[0].id;
      audio.src = segments[0].audioUrl;
    } else {
      audio.removeAttribute('src');
    }
  }, [videoId, segments, getOrCreateAudio]);

  const playAtTime = useCallback(
    (timeSec: number, opts?: { forceRestart?: boolean }) => {
      videoTimeRef.current = timeSec;
      isPlayingRef.current = true;
      allowFinishAfterVideoEndRef.current = false;

      if (!narrationEnabledRef.current || mutedRef.current) return;

      const segs = segmentsRef.current;
      const target =
        findNarrationSegmentAtTime(segs, timeSec) ??
        (timeSec <= 0.2 ? segs[0] : undefined);
      if (!target) return;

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
    [startSegment],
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
        return;
      }

      if (!isPlaying) {
        if (!allowFinishAfterVideoEndRef.current && audio && !audio.paused) {
          audio.pause();
        }
        return;
      }

      allowFinishAfterVideoEndRef.current = false;
      const matched = findNarrationSegmentAtTime(segmentsRef.current, currentTime);
      if (!matched) return;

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

      // Let an actively speaking earlier sentence finish cleanly instead of chopping mid-word;
      // the 'ended' listener advances to the segment matching currentTime right away.
      if (audio && !audio.paused && !audio.ended && currentSegmentIdRef.current) {
        return;
      }

      if (!completedSegmentIdsRef.current.has(matched.id)) {
        startSegment(matched, { restart: true });
      }
    },
    [startSegment],
  );

  const seekToTime = useCallback(
    (timeSec: number, isPlayingNow: boolean) => {
      videoTimeRef.current = timeSec;
      isPlayingRef.current = isPlayingNow;
      allowFinishAfterVideoEndRef.current = false;

      for (const s of segmentsRef.current) {
        if (s.endSec > timeSec) {
          completedSegmentIdsRef.current.delete(s.id);
        }
      }

      const target = findNarrationSegmentAtTime(segmentsRef.current, timeSec);
      const audio = getOrCreateAudio();
      if (!target) {
        if (audio && !audio.paused) audio.pause();
        currentSegmentIdRef.current = null;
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
          audio.src = target.audioUrl;
        }
      }
    },
    [getOrCreateAudio, startSegment],
  );

  const pauseNarration = useCallback(() => {
    isPlayingRef.current = false;
    allowFinishAfterVideoEndRef.current = false;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, []);

  const onVideoEnded = useCallback(() => {
    isPlayingRef.current = false;
    if (audioRef.current && !audioRef.current.paused && !audioRef.current.ended) {
      allowFinishAfterVideoEndRef.current = true;
    }
  }, []);

  const resetNarration = useCallback(() => {
    isPlayingRef.current = false;
    allowFinishAfterVideoEndRef.current = false;
    currentSegmentIdRef.current = null;
    completedSegmentIdsRef.current.clear();
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, []);

  const toggleNarration = useCallback(
    (enabled: boolean, context?: { currentTime: number; isPlaying: boolean }) => {
      narrationEnabledRef.current = enabled;
      setNarrationEnabled(enabled);
      if (!enabled) {
        allowFinishAfterVideoEndRef.current = false;
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
        return;
      }
      if (context?.isPlaying) {
        playAtTime(context.currentTime, { forceRestart: false });
      }
    },
    [playAtTime],
  );

  const setNarrationMuted = useCallback(
    (muted: boolean, context?: { currentTime: number; isPlaying: boolean }) => {
      mutedRef.current = muted;
      if (audioRef.current) {
        audioRef.current.muted = muted;
      }
      if (!muted && narrationEnabledRef.current && context?.isPlaying) {
        playAtTime(context.currentTime, { forceRestart: false });
      }
    },
    [playAtTime],
  );

  const setNarrationPlaybackRate = useCallback((rate: number) => {
    playbackRateRef.current = rate;
    if (audioRef.current) {
      applyAudioPlaybackRate(audioRef.current, rate);
    }
  }, []);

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
): Promise<NarrationSegment[]> {
  return getVideoNarrations(videoId);
}

/**
 * Checks if narration audio is available for a video
 */
export async function checkNarrationAvailability(videoId: string): Promise<boolean> {
  try {
    const segments = getVideoNarrations(videoId);
    if (segments.length === 0) return false;

    const testUrl = segments[0].audioUrl;
    const response = await fetch(testUrl, { method: 'HEAD' });
    return response.ok;
  } catch {
    return false;
  }
}
