import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { isStandaloneUtilityPath } from '../src/lib/appRouter';
import { INTRODUCTION_PAGE_CONTENT } from '../src/data/introductionPageContent';
import {
  NARRATION_FINISH_BUFFER_SEC,
  MAX_AUDIO_FIT_SPEEDUP,
  computeSegmentPlaybackFit,
  findNarrationSegmentAtTime,
  getVideoNarrations,
  scaleSegmentTimings,
} from '../src/lib/narrationAudio';

describe('Introduction Page routing & content', () => {
  it('routes /intro, /introduction, and /welcome as standalone utility pages', () => {
    expect(isStandaloneUtilityPath('/intro')).toBe(true);
    expect(isStandaloneUtilityPath('/intro/')).toBe(true);
    expect(isStandaloneUtilityPath('/introduction')).toBe(true);
    expect(isStandaloneUtilityPath('/welcome')).toBe(true);
    expect(isStandaloneUtilityPath('/book/genesis')).toBe(false);
  });

  it('showcases Bible and classic literature examples while excluding admin features', () => {
    const serialized = JSON.stringify(INTRODUCTION_PAGE_CONTENT);
    const lower = serialized.toLowerCase();

    // Bible & Classic Literature examples present
    expect(lower).toContain('genesis');
    expect(lower).toContain('psalms');
    expect(lower).toContain('hamlet');
    expect(lower).toContain('pride and prejudice');

    // Strictly excludes admin-only features
    const forbiddenAdminTerms = [
      'adminpanel',
      'admin panel',
      'import queue',
      'api cost',
      'worker instance',
      'nanobanana',
      'batch import',
      'central error repository',
    ];
    for (const term of forbiddenAdminTerms) {
      expect(lower).not.toContain(term);
    }
  });

  it('ships valid Playwright-recorded MP4 walkthrough clips with synchronized explanation overlays', () => {
    expect(INTRODUCTION_PAGE_CONTENT.videoWalkthroughs.length).toBeGreaterThanOrEqual(4);

    for (const clip of INTRODUCTION_PAGE_CONTENT.videoWalkthroughs) {
      expect(clip.videoSrc.startsWith('/videos/intro/')).toBe(true);
      expect(clip.overlays.length).toBeGreaterThanOrEqual(3);

      // Verify recorded video file exists under static-media/videos/intro/
      const diskPath = path.join(
        process.cwd(),
        'static-media',
        clip.videoSrc.replace(/^\//, ''),
      );
      expect(fs.existsSync(diskPath)).toBe(true);
      expect(fs.statSync(diskPath).size).toBeGreaterThan(50_000);

      // Verify overlay timestamps are ordered and hotspots are within 0-100%
      for (let i = 0; i < clip.overlays.length; i++) {
        const step = clip.overlays[i];
        expect(step.endSec).toBeGreaterThan(step.startSec);
        expect(step.hotspot.x).toBeGreaterThanOrEqual(0);
        expect(step.hotspot.x).toBeLessThanOrEqual(100);
        expect(step.hotspot.y).toBeGreaterThanOrEqual(0);
        expect(step.hotspot.y).toBeLessThanOrEqual(100);
        if (i > 0) {
          expect(step.startSec).toBeGreaterThanOrEqual(clip.overlays[i - 1].startSec);
        }
      }
    }
  });

  it('resolves non-overlapping narration segments synchronously for every walkthrough clip', () => {
    for (const clip of INTRODUCTION_PAGE_CONTENT.videoWalkthroughs) {
      const segments = getVideoNarrations(clip.id);
      expect(segments.length).toBe(clip.overlays.length);

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const overlay = clip.overlays[i];
        expect(seg.id).toBe(overlay.id);
        expect(seg.startSec).toBe(overlay.startSec);
        expect(seg.endSec).toBeGreaterThan(seg.startSec);
        expect(seg.audioUrl).toContain(`backgrounds/intro-narration/${seg.id}.mp3`);
        expect(seg.fallbackAudioUrl).toContain(
          `/api/s3/get?key=${encodeURIComponent(`backgrounds/intro-narration/${seg.id}.mp3`)}`,
        );

        const audioPath = path.join(
          process.cwd(),
          'data',
          'intro-narration-audio-generated',
          `${seg.id}.mp3`,
        );
        expect(fs.existsSync(audioPath)).toBe(true);
        expect(fs.statSync(audioPath).size).toBeGreaterThan(10_000);

        if (i > 0) {
          expect(seg.startSec).toBeGreaterThanOrEqual(segments[i - 1].endSec);
        }
      }

      // t=0 must select Step 1 (never shadowed by an overlapping intro clip)
      expect(findNarrationSegmentAtTime(segments, 0)?.id).toBe(clip.overlays[0].id);
      // t past final endSec returns undefined
      expect(
        findNarrationSegmentAtTime(segments, segments[segments.length - 1].endSec + 1),
      ).toBeUndefined();
    }
  });

  it('routes non-English narration segments to the cached multilingual endpoint', () => {
    for (const lang of ['es', 'fr', 'ja', 'ar', 'he']) {
      const segments = getVideoNarrations('genesis-visual-stage', lang);
      expect(segments.length).toBeGreaterThanOrEqual(4);
      for (const seg of segments) {
        expect(seg.audioUrl).toContain('/api/intro-narration/audio?');
        expect(seg.audioUrl).toContain(`segmentId=${encodeURIComponent(seg.id)}`);
        expect(seg.audioUrl).toContain(`lang=${encodeURIComponent(lang)}`);
      }
    }
  });

  it('scales segment cues to fit shorter dark-theme videos before video end', () => {
    const darkDurations: Record<string, number> = {
      'stacked-continuous-reading': 40.17,
      'library-discovery': 18.44,
      'genesis-visual-stage': 17.16,
      'hamlet-modern-english': 9.72,
      'characters-dossier-and-map': 13.44,
      'study-and-offline': 13.88,
    };

    for (const [clipId, darkDur] of Object.entries(darkDurations)) {
      const raw = getVideoNarrations(clipId, 'en');
      const scaled = scaleSegmentTimings(raw, darkDur);
      expect(scaled.length).toBe(raw.length);
      expect(scaled[0].startSec).toBe(0);
      expect(scaled[scaled.length - 1].endSec).toBeLessThanOrEqual(
        darkDur - NARRATION_FINISH_BUFFER_SEC + 0.001,
      );
      for (let i = 1; i < scaled.length; i++) {
        expect(scaled[i].startSec).toBeGreaterThanOrEqual(scaled[i - 1].endSec - 0.001);
      }
    }
  });

  it('fits tight English and longer translated audio cleanly before the video ends', () => {
    // Fits comfortably -> normal speed
    const comfy = computeSegmentPlaybackFit({
      userRate: 1,
      videoDurationSec: 20,
      currentVideoTimeSec: 0,
      currentSegmentRemainingSec: 4,
      remainingQueueAudioSec: 12,
      slotEndSec: 6,
    });
    expect(comfy.audioPlaybackRate).toBe(1);
    expect(comfy.videoRateMultiplier).toBe(1);

    // Tight English final segment (like ham-3: 1.72s audio in 11.8s video starting at 9.8s)
    const tightEn = computeSegmentPlaybackFit({
      userRate: 1,
      videoDurationSec: 11.8,
      currentVideoTimeSec: 9.8,
      currentSegmentRemainingSec: 1.72,
      remainingQueueAudioSec: 1.72,
      slotEndSec: 11.8,
    });
    const finishesAt = 9.8 + 1.72 / tightEn.audioPlaybackRate;
    expect(finishesAt).toBeLessThanOrEqual(11.8 - NARRATION_FINISH_BUFFER_SEC + 0.02);
    expect(tightEn.videoRateMultiplier).toBe(1);

    // Very long translated narration on shorter dark clip -> maxes audio speedup AND slows video
    const longTranslated = computeSegmentPlaybackFit({
      userRate: 1,
      videoDurationSec: 17.16,
      currentVideoTimeSec: 0,
      currentSegmentRemainingSec: 5,
      remainingQueueAudioSec: 28.7,
      slotEndSec: 3.5,
    });
    expect(longTranslated.audioPlaybackRate).toBe(MAX_AUDIO_FIT_SPEEDUP);
    expect(longTranslated.videoRateMultiplier).toBeLessThan(1);
    const effectiveWallTime =
      (17.16 - NARRATION_FINISH_BUFFER_SEC) / longTranslated.videoRateMultiplier;
    const audioWallTime = 28.7 / longTranslated.audioPlaybackRate;
    expect(audioWallTime).toBeLessThanOrEqual(effectiveWallTime + 0.05);
  });
});
