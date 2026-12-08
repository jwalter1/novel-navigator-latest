import { useCallback, useSyncExternalStore } from "react";
import {
  getActiveImmersiveWordIndex,
  mapOriginalToModernProgress,
} from "./immersiveReading";

type ProgressListener = () => void;

class ProgressChannel {
  private value = 0;
  private listeners = new Set<ProgressListener>();

  getSnapshot = (): number => this.value;

  subscribe = (listener: ProgressListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(next: number): void {
    const clamped = Number.isFinite(next) ? Math.max(0, Math.min(1, next)) : 0;
    // Quantize to 0.002 (0.2%) so micro-jitter doesn't trigger redundant subscriber paints
    const quantized = Math.round(clamped * 500) / 500;
    if (quantized === this.value) return;
    this.value = quantized;
    this.listeners.forEach((listener) => listener());
  }

  reset(): void {
    if (this.value === 0) return;
    this.value = 0;
    this.listeners.forEach((listener) => listener());
  }
}

export const audioPlaybackProgressStore = new ProgressChannel();
export const silentPlaybackProgressStore = new ProgressChannel();

const noopSubscribe = () => () => {};
const zeroSnapshot = () => 0;
const inactiveWordSnapshot = () => -1;

/**
 * Subscribe to the active playback progress (0..1) without lifting high-frequency
 * state into parent components. When `enabled` is false, this hook does not subscribe
 * at all and triggers zero re-renders.
 */
export function useLiveReadProgress(
  enabled: boolean,
  source: "audio" | "silent",
): number {
  const channel =
    source === "audio"
      ? audioPlaybackProgressStore
      : silentPlaybackProgressStore;

  return useSyncExternalStore(
    enabled ? channel.subscribe : noopSubscribe,
    enabled ? channel.getSnapshot : zeroSnapshot,
    zeroSnapshot,
  );
}

/**
 * Subscribes ONLY to the integer index of the currently highlighted word in `text`.
 * Because `useSyncExternalStore` compares integer snapshots with `Object.is`,
 * immersive text components trigger ZERO re-renders between word transitions
 * (~4-5 Hz instead of 60 Hz), eliminating main-thread UI freezes & audio stutter.
 */
export function useActiveImmersiveWordIndex(
  enabled: boolean,
  source: "audio" | "silent",
  text: string,
  originalTextForModern?: string,
): number {
  const channel =
    source === "audio"
      ? audioPlaybackProgressStore
      : silentPlaybackProgressStore;

  const wordLeadOffset = source === "audio" ? 0.25 : 0;

  const getWordSnapshot = useCallback((): number => {
    if (!enabled || !text) return -1;
    const rawProgress = channel.getSnapshot();
    const effectiveProgress = originalTextForModern
      ? mapOriginalToModernProgress(originalTextForModern, text, rawProgress)
      : rawProgress;
    return getActiveImmersiveWordIndex(text, effectiveProgress, wordLeadOffset);
  }, [enabled, channel, text, originalTextForModern, wordLeadOffset]);

  return useSyncExternalStore(
    enabled && text ? channel.subscribe : noopSubscribe,
    enabled && text ? getWordSnapshot : inactiveWordSnapshot,
    inactiveWordSnapshot,
  );
}
