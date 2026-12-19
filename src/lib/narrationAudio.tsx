/**
 * Narration Audio Controls for Intro Video Player
 * 
 * This component adds optional voice narration from Frank Johnson
 * to the intro video walkthroughs
 */

import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';

export interface NarrationAudioProps {
  videoId: string;
  currentTime: number;
  isPlaying: boolean;
  onNarrationToggle?: (enabled: boolean) => void;
}

interface NarrationSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  audioUrl: string;
}

/**
 * Hook to manage narration audio playback synchronized with video
 */
export function useNarrationAudio(
  videoId: string,
  segments: NarrationSegment[],
) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [narrationEnabled, setNarrationEnabled] = useState(false);
  const [isLoadingNarration, setIsLoadingNarration] = useState(false);
  const currentSegmentRef = useRef<string | null>(null);

  // Initialize audio element
  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = 'auto';
    }
    return () => {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
  }, []);

  // Synchronize narration with video playback
  const syncNarration = async (currentTime: number, isPlaying: boolean) => {
    if (!narrationEnabled || !audioRef.current) return;

    // Find the segment that matches current video time
    const currentSegment = segments.find(
      (seg) => currentTime >= seg.startSec && currentTime < seg.endSec,
    );

    if (!currentSegment) {
      // Stop narration if no segment matches
      if (!audioRef.current.paused) {
        audioRef.current.pause();
      }
      return;
    }

    // If we're in a different segment, load and play new narration
    if (currentSegment.id !== currentSegmentRef.current) {
      try {
        setIsLoadingNarration(true);
        audioRef.current.src = currentSegment.audioUrl;
        
        if (isPlaying) {
          // Start from the beginning of the segment
          audioRef.current.currentTime = 0;
          await audioRef.current.play();
        }

        currentSegmentRef.current = currentSegment.id;
      } catch (error) {
        console.error('[NarrationAudio] Playback error:', error);
      } finally {
        setIsLoadingNarration(false);
      }
    } else if (isPlaying && audioRef.current.paused) {
      // Resume if video is playing but audio paused
      await audioRef.current.play().catch(() => {});
    } else if (!isPlaying && !audioRef.current.paused) {
      // Pause if video paused
      audioRef.current.pause();
    }
  };

  const toggleNarration = (enabled: boolean) => {
    setNarrationEnabled(enabled);
    if (!enabled && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      currentSegmentRef.current = null;
    }
  };

  return {
    audioRef,
    narrationEnabled,
    isLoadingNarration,
    syncNarration,
    toggleNarration,
  };
}

/**
 * Narration Control Button Component
 */
export const NarrationToggleButton: React.FC<{
  enabled: boolean;
  loading: boolean;
  onToggle: (enabled: boolean) => void;
}> = ({ enabled, loading, onToggle }) => {
  return (
    <button
      type="button"
      onClick={() => onToggle(!enabled)}
      disabled={loading}
      aria-label={enabled ? 'Disable narration' : 'Enable narration'}
      className={`flex items-center justify-center w-9 h-9 rounded-lg transition-colors ${
        enabled
          ? 'bg-[#7a4b2a] text-[#faf6ee] hover:bg-[#6a3f20] dark:bg-[#d8a978] dark:text-[#120f0d] dark:hover:bg-[#c89860]'
          : 'bg-[#e8dcc6] text-[#564c42] hover:bg-[#d9c8ad] dark:bg-[#2e2721] dark:text-[#9e8f7f] dark:hover:bg-[#3d342d]'
      } ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
      title={enabled ? 'Narration on (Frank Johnson)' : 'Narration off'}
    >
      {enabled ? (
        <Volume2 className="w-4 h-4" />
      ) : (
        <VolumeX className="w-4 h-4" />
      )}
    </button>
  );
};

/**
 * Fetches narration segments from the manifest for a specific video
 */
export async function fetchVideoNarrations(
  videoId: string,
): Promise<NarrationSegment[]> {
  try {
    const response = await fetch('/data/intro-narration-manifest.json');
    if (!response.ok) return [];

    const manifest = await response.json();
    const videoData = manifest[videoId];

    if (!videoData || !videoData.narrations) return [];

    // Map segment IDs to S3 audio URLs
    return videoData.narrations.map((seg: any) => ({
      id: seg.id,
      startSec: seg.startSec,
      endSec: seg.endSec,
      text: seg.text,
      audioUrl: `/api/s3/get?key=backgrounds/intro-narration/${seg.id}.mp3`,
    }));
  } catch (error) {
    console.error('[NarrationAudio] Failed to fetch narrations:', error);
    return [];
  }
}

/**
 * Checks if narration audio is available for a video
 */
export async function checkNarrationAvailability(videoId: string): Promise<boolean> {
  try {
    const segments = await fetchVideoNarrations(videoId);
    if (segments.length === 0) return false;

    // Test first segment's audio availability
    const testUrl = segments[0].audioUrl;
    const response = await fetch(testUrl, { method: 'HEAD' });
    return response.ok;
  } catch (error) {
    return false;
  }
}
