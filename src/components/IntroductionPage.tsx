import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Globe,
  Headphones,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  INTRODUCTION_PAGE_CONTENT,
  type InteractiveSamplePassage,
  type VideoWalkthroughChapter,
  type WalkthroughOverlayStep,
} from '../data/introductionPageContent';
import {
  useNarrationAudio,
  NarrationToggleButton,
  getVideoNarrations,
  scaleSegmentTimings,
} from '../lib/narrationAudio';
import { LanguageSelector } from './LanguageSelector';
import { useTranslatedTexts } from '../hooks/useTranslatedTexts';
import { useLanguage } from '../contexts/LanguageContext';

type TranslateFn = (raw: string | null | undefined) => string;

function readInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem('themePreference');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage errors
  }
  return false;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const INTRO_MEDIA_VERSION = 'theme8-es1';

// Languages that have localized screenshot & walkthrough video captures under static-media/{images,videos}/intro/<lang>/
const LOCALIZED_INTRO_MEDIA_LANGS = new Set<string>(['es']);

function withIntroMediaVersion(src: string, isDarkMode = false, language = 'en'): string {
  if (!src) return src;
  let resolved = src;
  const lang = (language || 'en').trim().toLowerCase();
  const hasLocalized = lang !== 'en' && LOCALIZED_INTRO_MEDIA_LANGS.has(lang);

  const isLocalizableImage =
    resolved.startsWith('/images/intro/') &&
    !resolved.startsWith('/images/intro/backdrops/') &&
    !resolved.startsWith('/images/intro/dark/') &&
    !(hasLocalized && resolved.startsWith(`/images/intro/${lang}/`));
  const isLocalizableVideo =
    resolved.startsWith('/videos/intro/') &&
    !resolved.startsWith('/videos/intro/dark/') &&
    !(hasLocalized && resolved.startsWith(`/videos/intro/${lang}/`));

  const prefix = `${hasLocalized ? `${lang}/` : ''}${isDarkMode ? 'dark/' : ''}`;
  if (prefix) {
    if (isLocalizableImage) {
      resolved = resolved.replace('/images/intro/', `/images/intro/${prefix}`);
    } else if (isLocalizableVideo) {
      resolved = resolved.replace('/videos/intro/', `/videos/intro/${prefix}`);
    }
  }
  if (resolved.startsWith('/images/intro/') || resolved.startsWith('/videos/intro/')) {
    return resolved.includes('?') ? resolved : `${resolved}?v=${INTRO_MEDIA_VERSION}`;
  }
  return resolved;
}

function fallbackIntroImageToLight(
  e: React.SyntheticEvent<HTMLImageElement>,
  rawSrc: string,
  isDarkMode = false,
  language = 'en',
): void {
  const img = e.currentTarget;
  const step = Number(img.dataset.fallbackStep || '0');
  const candidates = [
    withIntroMediaVersion(rawSrc, false, language),
    withIntroMediaVersion(rawSrc, isDarkMode, 'en'),
    withIntroMediaVersion(rawSrc, false, 'en'),
  ];
  const current = img.getAttribute('src');
  for (let i = step; i < candidates.length; i++) {
    if (candidates[i] && candidates[i] !== current) {
      img.dataset.fallbackStep = String(i + 1);
      img.src = candidates[i];
      return;
    }
  }
}

interface WalkthroughPlayerProps {
  walkthroughs: VideoWalkthroughChapter[];
  isDarkMode: boolean;
  language: string;
  tr: TranslateFn;
}

const InteractiveVideoWalkthroughStudio: React.FC<WalkthroughPlayerProps> = ({
  walkthroughs,
  isDarkMode,
  language,
  tr,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [videoFitMultiplier, setVideoFitMultiplier] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [videoFailed, setVideoFailed] = useState<Record<string, boolean>>({});
  const [darkVideoFallbackToLight, setDarkVideoFallbackToLight] = useState<Record<string, boolean>>({});
  const [localizedVideoFallbackToEn, setLocalizedVideoFallbackToEn] = useState<Record<string, boolean>>({});
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoStageRef = useRef<HTMLDivElement | null>(null);
  const prevDarkModeRef = useRef<boolean>(isDarkMode);
  const prevLanguageRef = useRef<string>(language);
  const pendingThemeResumeRef = useRef<{ time: number; wasPlaying: boolean } | null>(null);

  const activeClip = walkthroughs[activeIndex] ?? walkthroughs[0];
  const hasLocalizedVideo =
    language !== 'en' &&
    LOCALIZED_INTRO_MEDIA_LANGS.has(language.trim().toLowerCase()) &&
    !localizedVideoFallbackToEn[`${activeClip.id}:${language}`];
  const videoLang = hasLocalizedVideo ? language : 'en';
  const useDarkVideo = isDarkMode && !darkVideoFallbackToLight[`${activeClip.id}:${videoLang}`];
  const mediaKey = `${activeClip.id}:${videoLang}:${useDarkVideo ? 'dark' : 'light'}`;
  const hasFailed = Boolean(videoFailed[mediaKey]);

  // Preserve playback position & playing state when toggling Light <-> Dark theme or language
  useEffect(() => {
    if (prevDarkModeRef.current === isDarkMode && prevLanguageRef.current === language) return;
    prevDarkModeRef.current = isDarkMode;
    prevLanguageRef.current = language;
    const video = videoRef.current;
    if (video) {
      pendingThemeResumeRef.current = {
        time: video.currentTime || currentTime,
        wasPlaying: !video.paused && !video.ended,
      };
    }
  }, [isDarkMode, language, currentTime]);

  const narrationSegments = useMemo(
    () => getVideoNarrations(activeClip.id, language),
    [activeClip.id, language],
  );

  // Initialize narration audio with dynamic timing fit so audio always completes before video ends
  const {
    narrationEnabled,
    isLoadingNarration,
    syncNarration,
    playAtTime: playNarrationAtTime,
    seekToTime: seekNarrationToTime,
    pauseNarration,
    onVideoEnded: onNarrationVideoEnded,
    resetNarration,
    toggleNarration,
    setNarrationMuted,
    setNarrationPlaybackRate,
  } = useNarrationAudio(activeClip.id, narrationSegments, {
    language,
    videoDuration: duration,
    onRecommendedVideoRate: setVideoFitMultiplier,
  });

  // Synchronize narration with video playback
  useEffect(() => {
    syncNarration(currentTime, isPlaying);
  }, [currentTime, isPlaying, narrationEnabled, syncNarration]);

  // Scale overlay step timestamps proportionally when a theme clip (e.g., dark) is shorter than the manifest
  const scaledOverlayTimings = useMemo(() => {
    const scaledSegs = scaleSegmentTimings(narrationSegments, duration);
    const byId = new Map(scaledSegs.map((s) => [s.id, s]));
    return activeClip.overlays.map((step) => {
      const match = byId.get(step.id);
      return match
        ? { ...step, startSec: match.startSec, endSec: match.endSec }
        : step;
    });
  }, [activeClip.overlays, narrationSegments, duration]);

  // Determine the active synchronized overlay step from current video time
  const activeOverlay: WalkthroughOverlayStep = useMemo(() => {
    const found = scaledOverlayTimings.find(
      (step) => currentTime >= step.startSec && currentTime < step.endSec,
    );
    return found ?? scaledOverlayTimings[0];
  }, [scaledOverlayTimings, currentTime]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.playbackRate = Math.max(0.5, Math.min(2.5, playbackRate * videoFitMultiplier));
    }
  }, [playbackRate, videoFitMultiplier, mediaKey]);

  useEffect(() => {
    setNarrationPlaybackRate(playbackRate);
  }, [playbackRate, activeClip.id, language, setNarrationPlaybackRate]);

  // Sync fullscreen state across standard, WebKit, and iOS <video> fullscreen APIs
  useEffect(() => {
    const handleFsChange = () => {
      const doc = document as any;
      const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement || null;
      setIsFullscreen(Boolean(fsEl && (fsEl === videoStageRef.current || fsEl === videoRef.current)));
    };
    const handleWebkitEnd = () => setIsFullscreen(false);
    const videoEl = videoRef.current;

    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    videoEl?.addEventListener('webkitendfullscreen', handleWebkitEnd);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      videoEl?.removeEventListener('webkitendfullscreen', handleWebkitEnd);
    };
  }, [mediaKey]);

  const toggleFullscreen = async () => {
    const doc = document as any;
    const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement || null;
    if (fsEl) {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch {
        // Ignore fullscreen exit errors
      }
      return;
    }

    const stage = videoStageRef.current as any;
    const video = videoRef.current as any;
    try {
      if (stage?.requestFullscreen) {
        await stage.requestFullscreen();
        return;
      }
      if (stage?.webkitRequestFullscreen) {
        await stage.webkitRequestFullscreen();
        return;
      }
    } catch {
      // Fall through to native <video> fullscreen (e.g., iOS Safari)
    }
    try {
      if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      } else if (video?.requestFullscreen) {
        await video.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen request errors
    }
  };

  const handleSelectWalkthrough = (idx: number) => {
    resetNarration();
    setVideoFitMultiplier(1);
    setActiveIndex(idx);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video || hasFailed) return;
    if (video.paused) {
      const wasEnded = video.ended;
      const startTime = wasEnded ? 0 : video.currentTime;
      if (wasEnded) {
        video.currentTime = 0;
        setCurrentTime(0);
      }
      // Call synchronously inside user click gesture so Safari/iOS/mobile allow audio playback
      playNarrationAtTime(startTime, {
        forceRestart: wasEnded || startTime <= 0.05,
      });
      setIsPlaying(true);
      void video.play().catch(() => {
        setIsPlaying(false);
        pauseNarration();
      });
    } else {
      video.pause();
      setIsPlaying(false);
      pauseNarration();
    }
  };

  const restartClip = () => {
    const video = videoRef.current;
    if (!video || hasFailed) return;
    video.currentTime = 0;
    setCurrentTime(0);
    playNarrationAtTime(0, { forceRestart: true });
    setIsPlaying(true);
    void video.play().catch(() => {
      setIsPlaying(false);
      pauseNarration();
    });
  };

  const jumpToStep = (step: WalkthroughOverlayStep) => {
    const nextTime = step.startSec + 0.05;
    setCurrentTime(nextTime);
    const video = videoRef.current;
    if (!video || hasFailed) return;
    const target =
      duration > 0
        ? Math.min(nextTime, Math.max(0, duration - 0.3))
        : nextTime;
    video.currentTime = target;
    playNarrationAtTime(nextTime, { forceRestart: true });
    setIsPlaying(true);
    void video.play().catch(() => {
      setIsPlaying(false);
      pauseNarration();
    });
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextTime = Number(e.target.value);
    setCurrentTime(nextTime);
    if (videoRef.current && !hasFailed) {
      videoRef.current.currentTime = nextTime;
    }
    seekNarrationToTime(nextTime, isPlaying);
  };

  const cycleSpeed = () => {
    setPlaybackRate((prev) => (prev === 1 ? 1.25 : prev === 1.25 ? 0.75 : 1));
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="rounded-2xl border border-[#b99968]/80 dark:border-[#322922] bg-[#fcf8f0]/95 dark:bg-[#181411]/95 backdrop-blur-sm overflow-hidden shadow-[0_24px_60px_-22px_rgba(48,28,10,0.34),inset_0_1px_0_rgba(255,253,248,0.9)] dark:shadow-2xl">
      {/* Walkthrough Chapter Tabs */}
      <div
        role="tablist"
        aria-label={tr('App video walkthrough chapters')}
        className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border-b border-[#d5c1a0] dark:border-[#2b241e] bg-[#f1e6d2]/90 dark:bg-[#14110e]"
      >
        {walkthroughs.map((clip, idx) => {
          const selected = idx === activeIndex;
          return (
            <button
              key={clip.id}
              role="tab"
              aria-selected={selected}
              type="button"
              onClick={() => handleSelectWalkthrough(idx)}
              className={`text-start px-4 py-3.5 transition-colors border-b-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978] ${
                selected
                  ? 'border-[#7a4b2a] dark:border-[#d8a978] bg-[#f2ece2] dark:bg-[#1c1713] text-[#1c1714] dark:text-[#f4eee4]'
                  : 'border-transparent text-[#5e5245] dark:text-[#a89c8c] hover:text-[#1c1714] dark:hover:text-[#efe9e0] hover:bg-[#efe6d8] dark:hover:bg-[#1a1512]'
              }`}
            >
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#7a4b2a] dark:text-[#d8a978]">
                <span>{clip.number}</span>
                <span className="truncate opacity-80">{tr(clip.exampleWork)}</span>
              </div>
              <div className="mt-1 font-serif text-sm sm:text-[15px] font-semibold leading-snug">
                {tr(clip.shortTitle)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Studio Grid: Video Stage + Synchronized Explanation Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.65fr_1fr]">
        {/* Left: Live Recorded App Video + Transport + Synchronized Step Card + Highlights */}
        <div className="flex flex-col bg-[#faf6ee] dark:bg-[#1a1512]">
          {/* Fullscreen-capable video stage wrapping both video & transport bar */}
          <div
            ref={videoStageRef}
            className={
              isFullscreen
                ? 'flex flex-col w-screen h-screen bg-[#0c0a08]'
                : 'flex flex-col'
            }
          >
            <div
              className={`relative w-full overflow-hidden group ${
                isFullscreen
                  ? 'flex-1 min-h-0 bg-[#0c0a08]'
                  : 'aspect-video bg-[#eadfce] dark:bg-[#0e0c0a]'
              }`}
            >
              {!hasFailed ? (
                <video
                  key={mediaKey}
                  ref={videoRef}
                  src={withIntroMediaVersion(activeClip.videoSrc, useDarkVideo, videoLang)}
                  poster={withIntroMediaVersion(activeClip.posterSrc, useDarkVideo, videoLang)}
                  playsInline
                  muted={isMuted}
                  preload="metadata"
                  onClick={togglePlay}
                  onPlay={() => setIsPlaying(true)}
                  onPause={(e) => {
                    setIsPlaying(false);
                    if (!e.currentTarget.ended) {
                      pauseNarration();
                    }
                  }}
                  onEnded={() => {
                    setIsPlaying(false);
                    onNarrationVideoEnded();
                  }}
                  onLoadedMetadata={(e) => {
                    const vid = e.currentTarget;
                    if (Number.isFinite(vid.duration)) {
                      setDuration(vid.duration);
                    }
                    const resume = pendingThemeResumeRef.current;
                    if (resume) {
                      pendingThemeResumeRef.current = null;
                      const clamped =
                        Number.isFinite(vid.duration) && vid.duration > 0
                          ? Math.min(resume.time, Math.max(0, vid.duration - 0.1))
                          : resume.time;
                      if (clamped > 0) {
                        vid.currentTime = clamped;
                        setCurrentTime(clamped);
                      }
                      vid.playbackRate = Math.max(0.5, Math.min(2.5, playbackRate * videoFitMultiplier));
                      if (resume.wasPlaying) {
                        void vid.play().catch(() => {
                          setIsPlaying(false);
                          pauseNarration();
                        });
                      }
                    }
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onError={() => {
                    if (useDarkVideo) {
                      setDarkVideoFallbackToLight((prev) => ({
                        ...prev,
                        [`${activeClip.id}:${videoLang}`]: true,
                      }));
                    } else if (hasLocalizedVideo) {
                      setLocalizedVideoFallbackToEn((prev) => ({
                        ...prev,
                        [`${activeClip.id}:${language}`]: true,
                      }));
                    } else {
                      setVideoFailed((prev) => ({ ...prev, [mediaKey]: true }));
                    }
                  }}
                  className="w-full h-full object-contain cursor-pointer"
                />
              ) : (
                <img
                  src={withIntroMediaVersion(activeClip.fallbackImageSrc, isDarkMode, language)}
                  onError={(e) =>
                    fallbackIntroImageToLight(e, activeClip.fallbackImageSrc, isDarkMode, language)
                  }
                  alt={tr(activeClip.title)}
                  className="w-full h-full object-cover"
                />
              )}

              {/* Center Play Prompt when paused */}
              {!isPlaying && !hasFailed && (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={`${tr('Play')} ${tr(activeClip.shortTitle)}`}
                  className="absolute inset-0 m-auto h-16 w-16 rounded-full bg-[#120f0d]/85 hover:bg-[#7a4b2a] border-2 border-[#d8a978] text-[#faf6ee] flex items-center justify-center shadow-2xl transition-transform hover:scale-105 cursor-pointer z-20"
                >
                  <Play className="w-7 h-7 fill-current ml-0.5" />
                </button>
              )}

              {/* Floating Maximize / Minimize Button on video corner */}
              {!hasFailed && (
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={tr(isFullscreen ? 'Exit Full Screen' : 'Full Screen')}
                  title={tr(isFullscreen ? 'Exit Full Screen' : 'Full Screen')}
                  className="absolute top-3 end-3 z-20 h-9 w-9 rounded-md bg-[#120f0d]/70 hover:bg-[#120f0d]/90 border border-white/20 text-[#faf6ee] flex items-center justify-center opacity-85 hover:opacity-100 transition-opacity cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            {/* Video Transport & Timeline Bar */}
            <div
              className={`px-4 py-3 border-t flex flex-col gap-2.5 ${
                isFullscreen
                  ? 'bg-[#15110e]/95 border-[#2b241e] text-[#efe9e0]'
                  : 'bg-[#eadfce] dark:bg-[#15110e] border-[#d9c8ad] dark:border-[#2b241e]'
              }`}
            >
              <div className="relative flex items-center gap-3" dir="ltr">
                <span className="text-[11px] font-mono text-[#564c42] dark:text-[#bfb2a0] w-9 text-right shrink-0">
                  {formatTime(currentTime)}
                </span>
                <div className="relative flex-1 flex items-center">
                  <input
                    type="range"
                    min={0}
                    max={duration || 16}
                    step={0.1}
                    value={currentTime}
                    onChange={handleScrub}
                    aria-label={tr('Seek walkthrough video')}
                    className="w-full accent-[#7a4b2a] dark:accent-[#d8a978] cursor-pointer h-1.5 bg-[#d5c3a5] dark:bg-[#2e2721] rounded-lg"
                  />
                  {/* Step marker ticks (aligned to scaled timings for dark/light durations) */}
                  {duration > 0 &&
                    scaledOverlayTimings.map((step) => {
                      const left = Math.min(98, (step.startSec / duration) * 100);
                      return (
                        <span
                          key={step.id}
                          style={{ left: `${left}%` }}
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-1 h-2.5 rounded-full bg-[#7a4b2a]/70 dark:bg-[#d8a978]/70"
                        />
                      );
                    })}
                </div>
                <span className="text-[11px] font-mono text-[#6e6255] dark:text-[#8e8170] w-9 shrink-0">
                  {formatTime(duration || 16)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1c1714] hover:bg-[#352d26] text-[#faf7f2] dark:bg-[#d8a978] dark:hover:bg-[#e4ba8d] dark:text-[#14100d] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5 fill-current" />
                        <span>{tr('Pause')}</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>{tr('Play Walkthrough')}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={restartClip}
                    className="inline-flex items-center gap-1 rounded-md border border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] hover:bg-[#efe6d6] dark:bg-transparent dark:hover:bg-[#241e19] text-[#2c2219] dark:text-[#dcd1c1] px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                    title={tr('Restart clip')}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{tr('Restart')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={cycleSpeed}
                    className="rounded-md border border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] hover:bg-[#efe6d6] dark:bg-transparent dark:hover:bg-[#241e19] text-[#2c2219] dark:text-[#dcd1c1] px-2.5 py-1.5 text-xs font-mono font-medium transition-colors cursor-pointer"
                    title={tr('Playback speed')}
                  >
                    {playbackRate}x
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextMuted = !isMuted;
                      setIsMuted(nextMuted);
                      if (videoRef.current) videoRef.current.muted = nextMuted;
                      setNarrationMuted(nextMuted, {
                        currentTime: videoRef.current?.currentTime ?? currentTime,
                        isPlaying,
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] hover:bg-[#efe6d6] dark:bg-transparent dark:hover:bg-[#241e19] text-[#2c2219] dark:text-[#dcd1c1] px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                    title={tr(isMuted ? 'Unmute walkthrough audio' : 'Mute walkthrough audio')}
                  >
                    {isMuted ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5" />
                        <span>{tr('Muted')}</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[#7a4b2a] dark:text-[#d8a978]" />
                        <span>{tr('Sound On')}</span>
                      </>
                    )}
                  </button>
                  {narrationSegments.length > 0 && (
                    <NarrationToggleButton
                      enabled={narrationEnabled && !isMuted}
                      loading={isLoadingNarration}
                      tr={tr}
                      onToggle={(nextEnabled) => {
                        if (nextEnabled && isMuted) {
                          setIsMuted(false);
                          if (videoRef.current) videoRef.current.muted = false;
                          setNarrationMuted(false);
                        }
                        toggleNarration(nextEnabled, {
                          currentTime: videoRef.current?.currentTime ?? currentTime,
                          isPlaying,
                        });
                      }}
                    />
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs text-[#564c42] dark:text-[#a89c8c]">
                  <span>{Math.round(progressPct)}%</span>
                  {!hasFailed && (
                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      className="inline-flex items-center gap-1 rounded-md border border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] hover:border-[#7a4b2a] dark:bg-transparent dark:hover:border-[#d8a978]/60 text-[#2c2219] dark:text-[#dcd1c1] dark:hover:text-[#f4eee4] px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                      aria-label={tr(isFullscreen ? 'Exit Full Screen' : 'Full Screen')}
                      title={tr(isFullscreen ? 'Exit Full Screen' : 'Full Screen')}
                    >
                      {isFullscreen ? (
                        <>
                          <Minimize2 className="w-3.5 h-3.5" />
                          <span>{tr('Exit Full Screen')}</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="w-3.5 h-3.5" />
                          <span>{tr('Full Screen')}</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleSelectWalkthrough((activeIndex + 1) % walkthroughs.length)
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] hover:border-[#7a4b2a] dark:bg-transparent dark:hover:border-[#d8a978]/60 text-[#2c2219] dark:text-[#dcd1c1] dark:hover:text-[#f4eee4] px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <span>{tr('Next Clip')}</span>
                    <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Active Step Explanation Card (sits snugly below the transport bar — no stretched empty space) */}
          {activeOverlay && (
            <div className="px-5 py-4 bg-[#faf6ee] dark:bg-[#1a1512] border-t border-[#d9c8ad] dark:border-[#2b241e]">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#7a4b2a] dark:text-[#d8a978]">
                  <Sparkles className="w-3.5 h-3.5" />
                  {tr(activeOverlay.label)}
                </span>
                <span className="rounded-full bg-[#eadfce] dark:bg-[#d8a978]/15 border border-[#bfa57d] dark:border-[#d8a978]/30 px-2.5 py-0.5 text-[11px] font-medium text-[#564c42] dark:text-[#f2d6b0]">
                  {tr(activeOverlay.exampleTag)}
                </span>
              </div>
              <h4 className="font-serif text-base sm:text-lg font-semibold text-[#1c1714] dark:text-[#f4eee4] leading-snug">
                {tr(activeOverlay.title)}
              </h4>
              <p className="mt-1 text-sm leading-relaxed text-[#4f4438] dark:text-[#d7ccbc]">
                {tr(activeOverlay.explanation)}
              </p>
            </div>
          )}

          {/* Walkthrough Highlights (balances left column height cleanly beneath the active explanation) */}
          {activeClip.highlights.length > 0 && (
            <div className="px-5 py-4 border-t border-[#d9c8ad]/70 dark:border-[#2b241e]/80 bg-[#f4ece0]/65 dark:bg-[#16120f]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#786c5f] dark:text-[#968979] mb-2.5">
                {tr('What this walkthrough covers')}
              </p>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2">
                {activeClip.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2 text-xs leading-relaxed text-[#4f453b] dark:text-[#c2b6a6]"
                  >
                    <Check className="w-3.5 h-3.5 text-[#7a4b2a] dark:text-[#d8a978] shrink-0 mt-0.5" />
                    <span>{tr(item)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Right: Synchronized Interactive Step Guide */}
        <div className="p-5 sm:p-6 flex flex-col gap-4 border-t xl:border-t-0 xl:border-s border-[#d9c8ad] dark:border-[#2b241e]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#7a4b2a] dark:text-[#d8a978]">
              {tr('Walkthrough')} {activeClip.number} · {tr(activeClip.exampleWork)}
            </p>
            <h3 className="mt-1.5 font-serif text-xl sm:text-2xl font-semibold leading-snug text-[#1c1714] dark:text-[#f4eee4]">
              {tr(activeClip.title)}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#564c42] dark:text-[#beb2a2]">
              {tr(activeClip.subtitle)}
            </p>

            {/* Clickable Timestamped Explanation Steps */}
            <div className="mt-5 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#786c5f] dark:text-[#968979]">
                {tr('Click any moment to jump & inspect')}
              </p>
              {scaledOverlayTimings.map((step) => {
                const isActive = activeOverlay?.id === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    onClick={() => jumpToStep(step)}
                    className={`w-full text-start rounded-xl p-3 border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#e7dac5] dark:bg-[#231d17] border-[#7a4b2a] dark:border-[#d8a978] shadow-sm'
                        : 'bg-transparent border-[#d9c8ad] dark:border-[#2b241e] hover:bg-[#ebe1d0] dark:hover:bg-[#1e1915]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wider ${
                          isActive
                            ? 'text-[#7a4b2a] dark:text-[#d8a978]'
                            : 'text-[#786c5f] dark:text-[#968979]'
                        }`}
                      >
                        {tr(step.label)}
                      </span>
                      <span className="text-[11px] font-mono text-[#786c5f] dark:text-[#968979]" dir="ltr">
                        {formatTime(step.startSec)}
                      </span>
                    </div>
                    <div className="mt-0.5 font-semibold text-[13.5px] text-[#1c1714] dark:text-[#f4eee4]">
                      {tr(step.title)}
                    </div>
                    {isActive && (
                      <p className="mt-1 text-xs leading-relaxed text-[#4f453b] dark:text-[#c7bbb0]">
                        {tr(step.explanation)}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface InteractiveSandboxProps {
  samples: InteractiveSamplePassage[];
  tr: TranslateFn;
}

const InteractiveReaderSandbox: React.FC<InteractiveSandboxProps> = ({
  samples,
  tr,
}) => {
  const [selectedId, setSelectedId] = useState(samples[0]?.id ?? 'sample-genesis');
  const [viewMode, setViewMode] = useState<'visual' | 'book'>('visual');
  const [showParallel, setShowParallel] = useState(true);
  const [immersiveRunning, setImmersiveRunning] = useState(false);
  const [activeWordIndex, setActiveWordIndex] = useState<number>(-1);
  const [selectedWord, setSelectedWord] = useState<
    InteractiveSamplePassage['glossary'][number] | null
  >(null);

  const sample = useMemo(
    () => samples.find((s) => s.id === selectedId) ?? samples[0],
    [samples, selectedId],
  );

  const words = useMemo(() => sample.originalText.split(/\s+/), [sample.originalText]);

  useEffect(() => {
    setActiveWordIndex(-1);
    setImmersiveRunning(false);
    setSelectedWord(sample.glossary[0] ?? null);
  }, [sample.id, sample.glossary]);

  useEffect(() => {
    if (!immersiveRunning) return;
    const timer = window.setInterval(() => {
      setActiveWordIndex((prev) => {
        if (prev + 1 >= words.length) {
          return 0;
        }
        return prev + 1;
      });
    }, 340);
    return () => window.clearInterval(timer);
  }, [immersiveRunning, words.length]);

  const glossaryMap = useMemo(() => {
    const map = new Map<string, InteractiveSamplePassage['glossary'][number]>();
    for (const item of sample.glossary) {
      map.set(item.word.toLowerCase(), item);
    }
    return map;
  }, [sample.glossary]);

  return (
    <div className="rounded-2xl border border-[#bfa57d] dark:border-[#2e2721] bg-[#f2ece2] dark:bg-[#181411] overflow-hidden shadow-lg">
      {/* Sandbox Top Controls */}
      <div className="px-5 py-4 border-b border-[#d9c8ad] dark:border-[#2b241e] bg-[#eadfce] dark:bg-[#14110e] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {samples.map((item) => {
            const active = item.id === sample.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1c1714] text-[#faf7f2] dark:bg-[#d8a978] dark:text-[#14100d]'
                    : 'bg-[#f7f2e8] dark:bg-[#221c17] text-[#4e4338] dark:text-[#c7bbb0] hover:bg-[#e1d3bd] dark:hover:bg-[#2c241d]'
                }`}
              >
                {tr(item.workTitle)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'visual' ? 'book' : 'visual'))}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] dark:bg-[#1e1915] px-3 py-1.5 text-xs font-semibold text-[#1c1714] dark:text-[#f1ebe2] hover:border-[#7a4b2a] dark:hover:border-[#d8a978] cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5 text-[#7a4b2a] dark:text-[#d8a978]" />
            <span>{tr(viewMode === 'visual' ? 'Visual Stage' : 'Book View')}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowParallel((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              showParallel
                ? 'border-[#7a4b2a] dark:border-[#d8a978] bg-[#7a4b2a]/10 dark:bg-[#d8a978]/15 text-[#7a4b2a] dark:text-[#f2d6b0]'
                : 'border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] dark:bg-[#1e1915] text-[#564c42] dark:text-[#b6a897]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{tr('Parallel Text')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setImmersiveRunning((r) => {
                if (!r && activeWordIndex < 0) setActiveWordIndex(0);
                return !r;
              });
            }}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              immersiveRunning
                ? 'border-[#7a4b2a] dark:border-[#d8a978] bg-[#7a4b2a] dark:bg-[#d8a978] text-white dark:text-[#14100d]'
                : 'border-[#bfa57d] dark:border-[#3a3027] bg-[#f7f2e8] dark:bg-[#1e1915] text-[#1c1714] dark:text-[#f1ebe2]'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{tr(immersiveRunning ? 'Stop Read-Along' : 'Try Immersive Highlight')}</span>
          </button>
        </div>
      </div>

      {/* Interactive Stage Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_0.95fr]">
        <div
          className={`relative min-h-[340px] flex flex-col justify-between p-6 sm:p-8 overflow-hidden ${
            viewMode === 'visual'
              ? 'bg-[#e6d5b8] dark:bg-[#120f0d] text-[#1c1714] dark:text-[#f5efe6]'
              : 'bg-[#f8f3ea] dark:bg-[#171411] text-[#1c1714] dark:text-[#f1ebe2]'
          }`}
        >
          {viewMode === 'visual' && (
            <>
              <img
                src={withIntroMediaVersion(sample.backdropSrc)}
                alt={`${tr(sample.workTitle)} — ${tr('illustrated stage')}`}
                className="absolute inset-0 w-full h-full object-cover opacity-95 dark:opacity-65"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#f2ece2]/80 via-[#f2ece2]/15 to-[#f2ece2]/40 dark:from-[#100d0b] dark:via-[#100d0b]/55 dark:to-[#100d0b]/45" />
            </>
          )}

          {/* Scene Header Bar */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-[#f5eee2]/92 dark:bg-[#d8a978]/20 border border-[#bfa57d] dark:border-[#d8a978]/40 px-2.5 py-0.5 font-semibold text-[#7a4b2a] dark:text-[#f2d6b0]">
                {tr(sample.category)}
              </span>
              <span
                className={
                  viewMode === 'visual'
                    ? 'rounded-full bg-[#f5eee2]/88 dark:bg-[#120f0d]/70 px-2.5 py-0.5 text-[#2c2219] dark:text-[#dfd5c6] font-medium'
                    : 'text-[#564c42] dark:text-[#bfb2a0] font-medium'
                }
              >
                {tr(sample.chapterLabel)} · {tr(sample.sceneLabel)}
              </span>
            </div>
            <a
              href={sample.openHref}
              className={`inline-flex items-center gap-1 font-semibold underline underline-offset-4 ${
                viewMode === 'visual'
                  ? 'rounded-full bg-[#f5eee2]/88 dark:bg-[#120f0d]/70 px-2.5 py-0.5 text-[#7a4b2a] dark:text-[#f2d6b0] hover:opacity-80'
                  : 'text-[#7a4b2a] dark:text-[#d8a978]'
              }`}
            >
              <span>{tr('Open Full Book')}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </a>
          </div>

          {/* Passage Card */}
          <div
            className={`relative z-10 mt-8 rounded-xl p-5 sm:p-6 border shadow-lg ${
              viewMode === 'visual'
                ? 'bg-[#f5eee2]/92 dark:bg-[#120f0d]/85 backdrop-blur-md border-[#bfa57d] dark:border-white/15'
                : 'bg-white/75 dark:bg-[#1f1a16] border-[#d9c8ad] dark:border-[#302821]'
            }`}
          >
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7a4b2a] dark:text-[#d8a978] mb-2">
              {tr(sample.speaker)}
            </div>
            <p className="font-serif text-lg sm:text-[1.35rem] leading-[1.65]" dir="ltr">
              {words.map((token, idx) => {
                const clean = token.replace(/[^a-zA-Z]/g, '').toLowerCase();
                const gloss = glossaryMap.get(clean);
                const isLit = immersiveRunning && idx === activeWordIndex;
                return (
                  <React.Fragment key={`${sample.id}-${idx}`}>
                    {gloss ? (
                      <button
                        type="button"
                        onClick={() => setSelectedWord(gloss)}
                        className={`inline rounded px-1 -mx-0.5 transition-colors underline decoration-dotted underline-offset-4 cursor-pointer ${
                          isLit
                            ? 'bg-[#d8a978] text-[#14100d] font-semibold'
                            : 'decoration-[#d8a978] hover:bg-[#d8a978]/25'
                        }`}
                        title={`${tr('Tap to define')} "${gloss.word}"`}
                      >
                        {token}
                      </button>
                    ) : (
                      <span
                        className={`rounded px-0.5 transition-colors ${
                          isLit ? 'bg-[#d8a978] text-[#14100d] font-semibold' : ''
                        }`}
                      >
                        {token}
                      </span>
                    )}{' '}
                  </React.Fragment>
                );
              })}
            </p>

            {showParallel && (
              <div
                className={`mt-4 pt-3.5 border-t ${
                  viewMode === 'visual'
                    ? 'border-white/15'
                    : 'border-[#d9c8ad] dark:border-[#302821]'
                }`}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#d8a978] mb-1">
                  {tr(sample.parallelLabel)}
                </div>
                <p
                  dir={sample.parallelDir ?? 'ltr'}
                  className={`text-sm sm:text-[15px] leading-relaxed ${
                    viewMode === 'visual'
                      ? 'text-[#dfd5c6]'
                      : 'text-[#4e443a] dark:text-[#cfc4b4]'
                  }`}
                >
                  {sample.parallelText}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right: Tap-to-Define Vocabulary & Cast Note */}
        <div className="p-6 flex flex-col justify-between gap-5 border-t lg:border-t-0 lg:border-s border-[#d9c8ad] dark:border-[#2b241e] bg-[#f2ece2] dark:bg-[#181411]">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#7a4b2a] dark:text-[#d8a978]">
                {tr('Tap-to-Define Vocabulary')}
              </span>
              <span className="text-[11px] text-[#786c5f] dark:text-[#968979]">
                {tr('Click dotted words')}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {sample.glossary.map((entry) => {
                const active = selectedWord?.word === entry.word;
                return (
                  <button
                    key={entry.word}
                    type="button"
                    onClick={() => setSelectedWord(entry)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#7a4b2a] dark:bg-[#d8a978] text-white dark:text-[#14100d] border-transparent'
                        : 'border-[#bfa57d] dark:border-[#3a3027] text-[#3d332a] dark:text-[#d7ccbc] hover:border-[#7a4b2a]'
                    }`}
                  >
                    {entry.word}
                  </button>
                );
              })}
            </div>

            {selectedWord && (
              <div className="mt-4 rounded-xl border border-[#d9c8ad] dark:border-[#2e2721] bg-[#faf6ee] dark:bg-[#1f1a16] p-4">
                <div className="flex items-baseline gap-2">
                  <span className="font-serif text-lg font-semibold text-[#1c1714] dark:text-[#f4eee4]" dir="ltr">
                    {selectedWord.word}
                  </span>
                  <span className="text-xs italic text-[#7a4b2a] dark:text-[#d8a978]">
                    {tr(selectedWord.partOfSpeech)}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-[#4f453b] dark:text-[#c7bbb0]">
                  {tr(selectedWord.definition)}
                </p>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#d9c8ad] dark:border-[#2e2721] bg-[#eadfce]/70 dark:bg-[#14110e] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1c1714] dark:text-[#f1ebe2]">
              <Headphones className="w-4 h-4 text-[#7a4b2a] dark:text-[#d8a978]" />
              <span>{tr('Voice & Cast Context')}</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#564c42] dark:text-[#b8ab9b]">
              {tr(sample.castNote)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export const IntroductionPage: React.FC = () => {
  const doc = INTRODUCTION_PAGE_CONTENT;
  const { language } = useLanguage();
  const [isDarkMode, setIsDarkMode] = useState<boolean>(readInitialDarkMode);
  const [editionFilter, setEditionFilter] = useState<'All' | 'The Bible' | 'Classic Literature'>('All');
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt: string } | null>(null);

  const translatableStrings = useMemo(
    () => [
      // Page title & header navigation
      'Introduction',
      'Introduction sections',
      'Video Walkthroughs',
      'Try It Live',
      'Key Features',
      'Bible & Classics',
      'Reader Guide',
      'Switch to light parchment theme',
      'Switch to dark walnut theme',
      doc.primaryCtaLabel,
      doc.secondaryCtaLabel,
      // Hero
      doc.eyebrow,
      doc.headline,
      doc.subheadline,
      'Watch Video Walkthroughs',
      'Genesis Chapter 1 Scene 4 — The Garden Eastward in Eden in Novel Navigator',
      'Live Visual Stage · Genesis 2:14',
      '“And the fourth river is Euphrates.”',
      'Stacked View',
      'Hamlet Stage',
      'Pride & Prejudice',
      'Character Map',
      // Metrics
      ...doc.metrics.flatMap((m) => [m.value, m.label]),
      // Walkthrough studio headers & controls
      'Recorded Directly From The App',
      'Interactive Video Walkthroughs with Live Explanations',
      'Watch real recordings of Novel Navigator in action—guided by synchronized callout overlays. Click any step in the timeline to jump straight to that moment, or toggle Clean View to watch unobstructed.',
      'App video walkthrough chapters',
      'Play',
      'Seek walkthrough video',
      'Pause',
      'Play Walkthrough',
      'Restart clip',
      'Restart',
      'Playback speed',
      'Unmute walkthrough audio',
      'Mute walkthrough audio',
      'Muted',
      'Sound On',
      'Disable narration',
      'Enable narration',
      'Voice narration on (Frank Johnson)',
      'Voice narration off (click to enable Frank Johnson)',
      'Voice On',
      'Voice Off',
      'Full Screen',
      'Exit Full Screen',
      'Next Clip',
      'Walkthrough',
      'What this walkthrough covers',
      'Click any moment to jump & inspect',
      // Walkthrough clip content
      ...doc.videoWalkthroughs.flatMap((clip) => [
        clip.exampleWork,
        clip.shortTitle,
        clip.title,
        clip.subtitle,
        ...clip.highlights,
        ...clip.overlays.flatMap((step) => [
          step.label,
          step.exampleTag,
          step.title,
          step.explanation,
        ]),
      ]),
      // Interactive sandbox headers & UI chrome
      'Hands-On Feature Preview',
      'Try the Reader Right Here',
      'Switch between Genesis, Hamlet, and Pride and Prejudice below. Toggle Visual Stage vs. Book View, compare original Hebrew, Modern English, or Greek side by side, run Immersive word highlighting, and tap dotted words for instant definitions.',
      'Visual Stage',
      'Book View',
      'Parallel Text',
      'Stop Read-Along',
      'Try Immersive Highlight',
      'illustrated stage',
      'Open Full Book',
      'Tap to define',
      'Tap-to-Define Vocabulary',
      'Click dotted words',
      'Voice & Cast Context',
      // Interactive sample metadata & definitions (preserve originalText, parallelText, glossary word)
      ...doc.interactiveSamples.flatMap((sample) => [
        sample.workTitle,
        sample.category,
        sample.chapterLabel,
        sample.sceneLabel,
        sample.speaker,
        sample.parallelLabel,
        sample.castNote,
        ...sample.glossary.flatMap((entry) => [entry.partOfSpeech, entry.definition]),
      ]),
      // Feature pillars
      'Designed Purely For Readers',
      'Every Passage Intact. Every Tool Within Reach.',
      ...doc.featurePillars.flatMap((pillar) => [
        pillar.tagline,
        pillar.title,
        pillar.description,
        pillar.exampleQuote,
        pillar.exampleSource,
        ...pillar.bullets,
        pillar.screenshotAlt,
        pillar.secondaryScreenshotAlt,
      ]),
      // Editions archive
      'Featured Works In The Archive',
      'From Sacred Scripture to Timeless Epics',
      'All',
      'The Bible',
      'Classic Literature',
      'Open Edition',
      'cover',
      ...doc.featuredEditions.flatMap((book) => [
        book.category,
        book.title,
        book.author,
        book.era,
        book.premise,
      ]),
      // Closing CTA, footer & lightbox
      'Begin Reading Today',
      'Open Genesis, Hamlet, or any of 340+ classics—free of distractions.',
      'No ads, no tracking, and no account required to start reading. Sign in optionally anytime to sync your bookmarks, highlights, and reading streaks across devices.',
      'Open Novel Navigator',
      'Read Full Feature Manual',
      'Library',
      'Support',
      'Privacy',
      'Close image preview',
    ],
    [doc],
  );
  const tr = useTranslatedTexts(translatableStrings);

  useEffect(() => {
    document.title = `${tr('Introduction')} — ${doc.appName}`;
  }, [tr, doc.appName]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('themePreference', isDarkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDarkMode]);

  const filteredEditions = useMemo(() => {
    if (editionFilter === 'All') return doc.featuredEditions;
    return doc.featuredEditions.filter((item) => item.category === editionFilter);
  }, [doc.featuredEditions, editionFilter]);

  return (
    <div className="relative min-h-screen bg-[#dfd0b6] text-[#1c1714] dark:bg-[#120f0d] dark:text-[#f1ebe2] font-sans antialiased selection:bg-[#8c5220]/20 dark:selection:bg-[#d8a978]/25 overflow-x-clip">
      {/* Layered Paper Texture & Warm Atmospheric Glow */}
      {!isDarkMode ? (
        <>
          <div
            aria-hidden="true"
            className="fixed inset-0 pointer-events-none select-none z-0 light-paper-bg"
          />
          <div
            aria-hidden="true"
            className="fixed inset-0 pointer-events-none select-none z-0"
            style={{
              backgroundImage:
                'radial-gradient(ellipse 85% 55% at 50% -5%, rgba(255, 250, 236, 0.72) 0%, rgba(255, 246, 224, 0.22) 48%, transparent 78%), radial-gradient(ellipse 100% 70% at 50% 105%, rgba(120, 76, 30, 0.14) 0%, transparent 65%)',
            }}
          />
        </>
      ) : (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none select-none z-0"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 78% 50% at 50% -5%, rgba(216, 169, 120, 0.13) 0%, transparent 70%), radial-gradient(ellipse 90% 60% at 50% 105%, rgba(122, 75, 42, 0.10) 0%, transparent 65%)',
          }}
        />
      )}

      {/* Top Navigation */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${
          isDarkMode
            ? 'border-[#2b241e] bg-[#120f0d]/90'
            : 'light-vellum-header'
        }`}
      >
        <div className="mx-auto max-w-[1200px] px-6 md:px-10 py-4 flex items-center justify-between gap-6">
          <a
            href="/"
            className="flex items-center gap-2.5 font-serif text-[1.35rem] font-semibold tracking-tight text-[#1c1714] dark:text-[#f1ebe2] whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-5 h-5 text-[#8a4f1f] dark:text-[#d8a978]" />
            <span>{doc.appName}</span>
          </a>

          <nav
            aria-label={tr('Introduction sections')}
            className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#4a3e33] dark:text-[#c2b6a6]"
          >
            <a href="#video-tour" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] transition-colors">
              {tr('Video Walkthroughs')}
            </a>
            <a href="#try-it-live" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] transition-colors">
              {tr('Try It Live')}
            </a>
            <a href="#features" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] transition-colors">
              {tr('Key Features')}
            </a>
            <a href="#editions" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] transition-colors">
              {tr('Bible & Classics')}
            </a>
            <a href="/features" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] transition-colors">
              {tr('Reader Guide')}
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageSelector isDarkMode={isDarkMode} variant="toolbar" />
            <button
              type="button"
              onClick={() => setIsDarkMode((d) => !d)}
              aria-label={tr(isDarkMode ? 'Switch to light parchment theme' : 'Switch to dark walnut theme')}
              className="h-9 w-9 rounded-md border border-[#b49669] dark:border-[#2e2721] bg-[#fcf8f0]/80 dark:bg-[#1b1612] inline-flex items-center justify-center text-[#5c3a1a] dark:text-[#d8a978] hover:bg-[#f4e8d2] dark:hover:bg-[#241e19] shadow-xs transition-colors cursor-pointer"
            >
              {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <a
              href={doc.primaryCtaHref}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-md bg-gradient-to-b from-[#2b2017] to-[#17110c] text-[#fcf7ee] dark:from-[#e2b685] dark:to-[#cf9b63] dark:text-[#14100d] text-xs sm:text-sm font-semibold shadow-[0_6px_16px_-6px_rgba(42,24,8,0.5)] hover:brightness-110 whitespace-nowrap shrink-0 transition-all"
            >
              <span>{tr(doc.primaryCtaLabel)}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </a>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1200px] px-6 md:px-10">
        {/* Hero Section */}
        <section className="pt-12 pb-12 lg:pt-16 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-10 lg:gap-12 items-center">
            <div className={!isDarkMode ? 'light-on-paper' : ''}>
              <p className="inline-flex items-center gap-2 rounded-full border border-[#b59262] dark:border-[#342b23] bg-[#fcf8f0]/90 dark:bg-[#1a1613] px-4 py-1.5 text-xs font-semibold text-[#854c1e] dark:text-[#d8a978] shadow-xs mb-5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tr(doc.eyebrow)}</span>
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.65rem] font-semibold leading-[1.05] tracking-[-0.025em] text-[#1a130d] dark:text-[#f6f0e6] [text-wrap:balance]">
                {tr(doc.headline)}
              </h1>
              <p className="mt-5 text-base sm:text-[1.06rem] leading-[1.72] text-[#3f342a] dark:text-[#c5b9a8] max-w-[58ch]">
                {tr(doc.subheadline)}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <a
                  href={doc.primaryCtaHref}
                  className="inline-flex items-center gap-2 min-h-[48px] px-6 py-2.5 rounded-lg bg-gradient-to-b from-[#2c2016] to-[#16100b] text-[#fcf7ee] dark:from-[#e3b786] dark:to-[#cd985f] dark:text-[#14100d] text-sm font-semibold shadow-[0_12px_28px_-10px_rgba(42,24,8,0.58)] ring-1 ring-[#7a4b2a]/35 hover:-translate-y-0.5 hover:brightness-110 transition-all"
                >
                  <span>{tr(doc.primaryCtaLabel)}</span>
                  <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                </a>
                <a
                  href="#video-tour"
                  className="inline-flex items-center gap-2 min-h-[48px] px-5 py-2.5 rounded-lg border border-[#b08e5d] dark:border-[#3a3027] bg-[#fcf8f0]/92 dark:bg-[#1a1613] text-sm font-semibold text-[#1c1714] dark:text-[#f1ebe2] shadow-[0_8px_20px_-12px_rgba(42,24,8,0.3)] hover:border-[#854c1e] dark:hover:border-[#d8a978] hover:-translate-y-0.5 transition-all"
                >
                  <Play className="w-4 h-4 text-[#854c1e] dark:text-[#d8a978] fill-current" />
                  <span>{tr('Watch Video Walkthroughs')}</span>
                </a>
                <a
                  href={doc.secondaryCtaHref}
                  className="text-sm font-semibold text-[#854c1e] dark:text-[#d8a978] underline decoration-[#854c1e]/50 underline-offset-4 hover:decoration-[#854c1e]"
                >
                  {tr(doc.secondaryCtaLabel)}
                </a>
              </div>
            </div>

            {/* Hero Visual Showcase Card */}
            <div className="rounded-2xl border border-[#b99968]/85 dark:border-[#2e2721] bg-[#fcf8f0]/95 dark:bg-[#1a1613]/95 backdrop-blur-sm p-4 shadow-[0_28px_64px_-24px_rgba(46,26,8,0.38),inset_0_1px_0_rgba(255,254,250,0.92)] dark:shadow-2xl">
              <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-[#eadfce] dark:bg-[#120f0d] ring-1 ring-[#8a5a2b]/25">
                <img
                  src={withIntroMediaVersion('/images/intro/backdrops/genesis-eden.jpg')}
                  alt={tr('Genesis Chapter 1 Scene 4 — The Garden Eastward in Eden in Novel Navigator')}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-3 bottom-3 rounded-lg bg-[#fcf8f0]/92 dark:bg-[#120f0d]/85 backdrop-blur-md border border-[#bfa275]/80 dark:border-white/15 px-4 py-3 shadow-md">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#854c1e] dark:text-[#e2b685]">
                    {tr('Live Visual Stage · Genesis 2:14')}
                  </div>
                  <p className="font-serif italic text-sm sm:text-base text-[#1c1714] dark:text-[#f5efe6] mt-0.5">
                    {tr('“And the fourth river is Euphrates.”')}
                  </p>
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  {
                    rawSrc: '/images/intro/stacked-reading-view.jpg',
                    label: 'Stacked View',
                  },
                  {
                    rawSrc: '/images/intro/hamlet-stage.jpg',
                    label: 'Hamlet Stage',
                  },
                  {
                    rawSrc: '/images/intro/pride-prejudice-stage.jpg',
                    label: 'Pride & Prejudice',
                  },
                  {
                    rawSrc: '/images/intro/relationship-map.jpg',
                    label: 'Character Map',
                  },
                ].map((thumb) => (
                  <button
                    key={thumb.label}
                    type="button"
                    onClick={() => setLightboxImage({ src: thumb.rawSrc, alt: tr(thumb.label) })}
                    className="group text-start rounded-lg overflow-hidden border border-[#ccb48d] dark:border-[#2d2620] bg-white dark:bg-[#120f0d] shadow-xs hover:border-[#854c1e] dark:hover:border-[#d8a978] transition-all cursor-pointer"
                  >
                    <div className="aspect-[16/10] overflow-hidden">
                      <img
                        key={`${thumb.rawSrc}:${language}:${isDarkMode ? 'dark' : 'light'}`}
                        src={withIntroMediaVersion(thumb.rawSrc, isDarkMode, language)}
                        onError={(e) =>
                          fallbackIntroImageToLight(e, thumb.rawSrc, isDarkMode, language)
                        }
                        alt={tr(thumb.label)}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="px-2 py-1.5 text-[11px] font-semibold text-[#2d241c] dark:text-[#e8dfd2] truncate">
                      {tr(thumb.label)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Metrics Strip */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-4">
            {doc.metrics.map((metric) => (
              <div
                key={metric.label}
                className="rounded-xl border border-[#c4a87c] border-t-2 border-t-[#965924] dark:border-[#2b241e] dark:border-t-[#d8a978]/70 bg-[#fcf8f0]/92 dark:bg-[#171310]/95 backdrop-blur-sm px-5 py-4 shadow-[0_12px_28px_-18px_rgba(48,28,10,0.34),inset_0_1px_0_rgba(255,253,248,0.85)]"
              >
                <div className="font-serif text-2xl sm:text-3xl font-semibold text-[#854c1e] dark:text-[#e2b685]">
                  {tr(metric.value)}
                </div>
                <div className="mt-1 text-xs sm:text-sm font-medium text-[#4a3e33] dark:text-[#bdb09f]">
                  {tr(metric.label)}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Ornamental Divider */}
        <div aria-hidden="true" className="flex items-center gap-4 my-2">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
          <span className="text-[10px] text-[#8a5a2b] dark:text-[#d8a978]/70 select-none">◆</span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
        </div>

        {/* Section 1: Interactive Playwright Video Walkthrough Studio */}
        <section id="video-tour" className="py-12 lg:py-16 scroll-mt-20">
          <div className={`max-w-[70ch] mb-8 ${!isDarkMode ? 'light-on-paper' : ''}`}>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#854c1e] dark:text-[#d8a978]">
              {tr('Recorded Directly From The App')}
            </p>
            <h2 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1a130d] dark:text-[#f6f0e6]">
              {tr('Interactive Video Walkthroughs with Live Explanations')}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[#43372c] dark:text-[#c2b6a6]">
              {tr('Watch real recordings of Novel Navigator in action—guided by synchronized callout overlays. Click any step in the timeline to jump straight to that moment, or toggle Clean View to watch unobstructed.')}
            </p>
          </div>

          <InteractiveVideoWalkthroughStudio
            walkthroughs={doc.videoWalkthroughs}
            isDarkMode={isDarkMode}
            language={language}
            tr={tr}
          />
        </section>

        {/* Ornamental Divider */}
        <div aria-hidden="true" className="flex items-center gap-4 my-2">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
          <span className="text-[10px] text-[#8a5a2b] dark:text-[#d8a978]/70 select-none">◆</span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
        </div>

        {/* Section 2: Hands-On Interactive Reader Sandbox */}
        <section id="try-it-live" className="py-12 lg:py-16 scroll-mt-20">
          <div className={`max-w-[70ch] mb-8 ${!isDarkMode ? 'light-on-paper' : ''}`}>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#854c1e] dark:text-[#d8a978]">
              {tr('Hands-On Feature Preview')}
            </p>
            <h2 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1a130d] dark:text-[#f6f0e6]">
              {tr('Try the Reader Right Here')}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[#43372c] dark:text-[#c2b6a6]">
              {tr('Switch between Genesis, Hamlet, and Pride and Prejudice below. Toggle Visual Stage vs. Book View, compare original Hebrew, Modern English, or Greek side by side, run Immersive word highlighting, and tap dotted words for instant definitions.')}
            </p>
          </div>

          <InteractiveReaderSandbox samples={doc.interactiveSamples} tr={tr} />
        </section>

        {/* Ornamental Divider */}
        <div aria-hidden="true" className="flex items-center gap-4 my-2">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
          <span className="text-[10px] text-[#8a5a2b] dark:text-[#d8a978]/70 select-none">◆</span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
        </div>

        {/* Section 3: Reader Feature Pillars (Zero Admin Features) */}
        <section id="features" className="py-12 lg:py-16 scroll-mt-20">
          <div className={`max-w-[70ch] mb-10 ${!isDarkMode ? 'light-on-paper' : ''}`}>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#854c1e] dark:text-[#d8a978]">
              {tr('Designed Purely For Readers')}
            </p>
            <h2 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1a130d] dark:text-[#f6f0e6]">
              {tr('Every Passage Intact. Every Tool Within Reach.')}
            </h2>
          </div>

          <div className="space-y-10">
            {doc.featurePillars.map((pillar, idx) => {
              const reversed = idx % 2 === 1;
              return (
                <article
                  key={pillar.id}
                  className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 items-center rounded-2xl border border-[#bfa275]/85 dark:border-[#2b241e] bg-[#fcf8f0]/93 dark:bg-[#171310]/95 backdrop-blur-sm p-6 sm:p-8 shadow-[0_20px_50px_-24px_rgba(48,28,10,0.32),inset_0_1px_0_rgba(255,253,248,0.9)]"
                >
                  <div className={reversed ? 'lg:order-2' : ''}>
                    <div className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wider text-[#854c1e] dark:text-[#d8a978]">
                      <span>{pillar.number}</span>
                      <span>·</span>
                      <span>{tr(pillar.tagline)}</span>
                    </div>
                    <h3 className="mt-2 font-serif text-2xl sm:text-3xl font-semibold leading-snug text-[#1a130d] dark:text-[#f6f0e6]">
                      {tr(pillar.title)}
                    </h3>
                    <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#4b4036] dark:text-[#c2b6a6]">
                      {tr(pillar.description)}
                    </p>

                    <blockquote className="mt-5 ps-4 py-1 border-s-2 border-[#965924] dark:border-[#d8a978] bg-[#f4ead8]/55 dark:bg-transparent rounded-e-md">
                      <p className="font-serif italic text-sm sm:text-[15px] text-[#2a221b] dark:text-[#ebe2d5]">
                        {tr(pillar.exampleQuote)}
                      </p>
                      <footer className="mt-1 text-xs font-medium text-[#736454] dark:text-[#9c8e7d]">
                        {tr(pillar.exampleSource)}
                      </footer>
                    </blockquote>

                    <ul className="mt-5 space-y-2">
                      {pillar.bullets.map((bullet) => (
                        <li
                          key={bullet}
                          className="flex items-start gap-2.5 text-sm text-[#3d332a] dark:text-[#cfc4b4]"
                        >
                          <Check className="w-4 h-4 text-[#854c1e] dark:text-[#d8a978] shrink-0 mt-0.5" />
                          <span>{tr(bullet)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className={`${reversed ? 'lg:order-1' : ''} space-y-3.5`}>
                    <button
                      type="button"
                      onClick={() =>
                        setLightboxImage({
                          src: pillar.screenshotSrc,
                          alt: tr(pillar.screenshotAlt),
                        })
                      }
                      className="group block w-full rounded-xl overflow-hidden border border-[#bfa275] dark:border-[#342b23] bg-[#faf6ee] dark:bg-[#120f0d] shadow-[0_14px_30px_-14px_rgba(42,24,8,0.38)] cursor-zoom-in"
                    >
                      <img
                        key={`${pillar.screenshotSrc}:${language}:${isDarkMode ? 'dark' : 'light'}`}
                        src={withIntroMediaVersion(pillar.screenshotSrc, isDarkMode, language)}
                        onError={(e) =>
                          fallbackIntroImageToLight(e, pillar.screenshotSrc, isDarkMode, language)
                        }
                        alt={tr(pillar.screenshotAlt)}
                        loading="lazy"
                        className="w-full h-auto object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                    </button>

                    {pillar.secondaryScreenshotSrc && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            src: pillar.secondaryScreenshotSrc!,
                            alt: tr(pillar.secondaryScreenshotAlt ?? pillar.title),
                          })
                        }
                        className="group block w-full rounded-xl overflow-hidden border border-[#bfa275] dark:border-[#342b23] bg-[#faf6ee] dark:bg-[#120f0d] shadow-[0_14px_30px_-14px_rgba(42,24,8,0.38)] cursor-zoom-in"
                      >
                        <img
                          key={`${pillar.secondaryScreenshotSrc}:${language}:${isDarkMode ? 'dark' : 'light'}`}
                          src={withIntroMediaVersion(pillar.secondaryScreenshotSrc, isDarkMode, language)}
                          onError={(e) =>
                            fallbackIntroImageToLight(
                              e,
                              pillar.secondaryScreenshotSrc!,
                              isDarkMode,
                              language,
                            )
                          }
                          alt={tr(pillar.secondaryScreenshotAlt ?? pillar.title)}
                          loading="lazy"
                          className="w-full h-auto object-cover group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Ornamental Divider */}
        <div aria-hidden="true" className="flex items-center gap-4 my-2">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
          <span className="text-[10px] text-[#8a5a2b] dark:text-[#d8a978]/70 select-none">◆</span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#9b7242]/45 to-[#9b7242]/45 dark:via-[#d8a978]/25" />
        </div>

        {/* Section 4: Scripture & Classic Literature Editions */}
        <section id="editions" className="py-12 lg:py-16 scroll-mt-20">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
            <div className={`max-w-[62ch] ${!isDarkMode ? 'light-on-paper' : ''}`}>
              <p className="text-xs font-semibold uppercase tracking-widest text-[#854c1e] dark:text-[#d8a978]">
                {tr('Featured Works In The Archive')}
              </p>
              <h2 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#1a130d] dark:text-[#f6f0e6]">
                {tr('From Sacred Scripture to Timeless Epics')}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {(['All', 'The Bible', 'Classic Literature'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setEditionFilter(tab)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    editionFilter === tab
                      ? 'bg-[#1c1714] text-[#faf7f2] dark:bg-[#d8a978] dark:text-[#14100d] shadow-sm'
                      : 'bg-[#fcf8f0]/90 dark:bg-[#1a1613] text-[#4a3e33] dark:text-[#c2b6a6] border border-[#bfa275] dark:border-[#2e2721] hover:border-[#854c1e]'
                  }`}
                >
                  {tr(tab)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {filteredEditions.map((book) => (
              <a
                key={book.id}
                href={book.href}
                className="group rounded-xl border border-[#bfa275]/85 dark:border-[#2b241e] bg-[#fcf8f0]/95 dark:bg-[#171310]/95 backdrop-blur-sm overflow-hidden flex flex-col hover:border-[#854c1e] dark:hover:border-[#d8a978] transition-all hover:-translate-y-1 shadow-[0_14px_30px_-18px_rgba(48,28,10,0.34)] hover:shadow-[0_22px_40px_-18px_rgba(48,28,10,0.44)]"
              >
                <div className="aspect-[3/4] w-full overflow-hidden bg-[#eadfce] dark:bg-[#1e1915] relative">
                  <img
                    src={withIntroMediaVersion(book.coverSrc)}
                    alt={`${tr(book.title)} ${tr('cover')}`}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <span className="absolute top-2.5 start-2.5 rounded-full bg-[#120f0d]/85 backdrop-blur-sm border border-white/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#f2d6b0]">
                    {tr(book.category)}
                  </span>
                </div>
                <div className="p-4 flex flex-col flex-1 justify-between">
                  <div>
                    <h3 className="font-serif text-lg font-semibold leading-snug text-[#1c1714] dark:text-[#f4eee4]">
                      {tr(book.title)}
                    </h3>
                    <p className="text-xs font-medium text-[#7a4b2a] dark:text-[#d8a978] mt-0.5">
                      {tr(book.author)} · {tr(book.era)}
                    </p>
                    <p className="mt-2.5 text-xs leading-relaxed text-[#564c42] dark:text-[#b8ab9b]">
                      {tr(book.premise)}
                    </p>
                  </div>
                  <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#1c1714] dark:text-[#f1ebe2] group-hover:text-[#7a4b2a] dark:group-hover:text-[#d8a978]">
                    <span>{tr('Open Edition')}</span>
                    <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </div>
                </div>
              </a>
            ))}
          </div>
        </section>

        {/* Closing Call to Action */}
        <section className="py-12 lg:py-16">
          <div className="relative overflow-hidden rounded-2xl border border-[#b99968]/70 dark:border-[#3c3024] bg-gradient-to-br from-[#241911] via-[#17110c] to-[#261a11] text-[#f4eee4] px-6 sm:px-12 py-12 text-center shadow-[0_28px_64px_-24px_rgba(36,20,6,0.65)] ring-1 ring-[#d8a978]/30">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  'radial-gradient(ellipse 70% 60% at 50% 0%, rgba(226, 182, 133, 0.18) 0%, transparent 70%)',
              }}
            />
            <div className="relative z-10">
              <p className="text-xs font-semibold uppercase tracking-widest text-[#e2b685]">
                {tr('Begin Reading Today')}
              </p>
              <h2 className="mt-2 font-serif text-3xl sm:text-4xl font-semibold max-w-[22ch] mx-auto [text-wrap:balance]">
                {tr('Open Genesis, Hamlet, or any of 340+ classics—free of distractions.')}
              </h2>
              <p className="mt-3 text-sm sm:text-base text-[#cfc3b4] max-w-[54ch] mx-auto leading-relaxed">
                {tr('No ads, no tracking, and no account required to start reading. Sign in optionally anytime to sync your bookmarks, highlights, and reading streaks across devices.')}
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
                <a
                  href="/"
                  className="inline-flex items-center gap-2 min-h-[46px] px-6 py-2.5 rounded-lg bg-gradient-to-b from-[#e5bc90] to-[#cf9b63] hover:brightness-105 text-[#14100d] text-sm font-semibold shadow-[0_10px_24px_-8px_rgba(216,169,120,0.45)] transition-all"
                >
                  <span>{tr('Open Novel Navigator')}</span>
                  <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                </a>
                <a
                  href="/features"
                  className="inline-flex items-center gap-2 min-h-[46px] px-5 py-2.5 rounded-lg border border-white/25 hover:border-[#e2b685] text-sm font-semibold text-[#f4eee4] transition-colors"
                >
                  <span>{tr('Read Full Feature Manual')}</span>
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-[#bfa275]/75 dark:border-[#2b241e] bg-[#efe3cd]/75 dark:bg-[#120f0d]/85 backdrop-blur-sm py-8 mt-6">
        <div className="mx-auto max-w-[1200px] px-6 md:px-10 flex flex-wrap items-center justify-between gap-4 text-xs text-[#4a3e33] dark:text-[#9c8e7d]">
          <span className="font-serif text-sm font-semibold text-[#1c1714] dark:text-[#f1ebe2]">
            {doc.appName}
          </span>
          <div className="flex flex-wrap items-center gap-6">
            <a href="/" className="hover:underline underline-offset-4">
              {tr('Library')}
            </a>
            <a href="/features" className="hover:underline underline-offset-4">
              {tr('Reader Guide')}
            </a>
            <a href="/support" className="hover:underline underline-offset-4">
              {tr('Support')}
            </a>
            <a href="/privacy" className="hover:underline underline-offset-4">
              {tr('Privacy')}
            </a>
          </div>
        </div>
      </footer>

      {/* Full-Screen Screenshot Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.alt}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-5xl w-full rounded-xl overflow-hidden border border-white/15 bg-[#120f0d] shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label={tr('Close image preview')}
              className="absolute top-3 end-3 h-9 w-9 rounded-full bg-black/75 text-white hover:bg-black flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              key={`${lightboxImage.src}:${language}:${isDarkMode ? 'dark' : 'light'}`}
              src={withIntroMediaVersion(lightboxImage.src, isDarkMode, language)}
              onError={(e) =>
                fallbackIntroImageToLight(e, lightboxImage.src, isDarkMode, language)
              }
              alt={lightboxImage.alt}
              className="w-full h-auto max-h-[82vh] object-contain"
            />
            <div className="px-4 py-3 text-xs text-[#d7ccbc] border-t border-white/10">
              {lightboxImage.alt}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
