import { describe, it, expect, beforeEach } from 'vitest';
import {
  GUEST_TOUR_STEPS,
  GUEST_TOUR_STORAGE_KEY,
  GUEST_TOUR_STEP_STORAGE_KEY,
  GUEST_TOUR_PAUSED_STORAGE_KEY,
  clampGuestTourStep,
  computeTourCardPosition,
  getSavedGuestTourStep,
  hasGuestTourBeenDismissed,
  hasGuestTourPaused,
  markGuestTourDismissed,
  markGuestTourPaused,
  clearGuestTourDismissed,
  clearGuestTourPaused,
} from '../src/components/landing/GuestWalkthroughTour';

describe('GuestWalkthroughTour helpers', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
        },
      },
      configurable: true,
    });
  });

  it('defines a complete welcome-to-sign-in step sequence', () => {
    expect(GUEST_TOUR_STEPS.length).toBeGreaterThanOrEqual(6);
    expect(GUEST_TOUR_STEPS[0].id).toBe('welcome');
    expect(GUEST_TOUR_STEPS[GUEST_TOUR_STEPS.length - 1].id).toBe('sign-in');
    for (const step of GUEST_TOUR_STEPS) {
      expect(step.title.trim().length).toBeGreaterThan(0);
      expect(step.description.trim().length).toBeGreaterThan(0);
    }
  });

  it('persists and clears guest tour dismissal in localStorage', () => {
    expect(hasGuestTourBeenDismissed()).toBe(false);
    markGuestTourPaused(3);
    expect(hasGuestTourPaused()).toBe(true);
    expect(getSavedGuestTourStep()).toBe(3);

    markGuestTourDismissed();
    expect(window.localStorage.getItem(GUEST_TOUR_STORAGE_KEY)).toBe('1');
    expect(hasGuestTourBeenDismissed()).toBe(true);
    expect(hasGuestTourPaused()).toBe(false);
    expect(window.localStorage.getItem(GUEST_TOUR_PAUSED_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(GUEST_TOUR_STEP_STORAGE_KEY)).toBeNull();

    clearGuestTourDismissed();
    expect(hasGuestTourBeenDismissed()).toBe(false);
  });

  it('saves, clamps, and clears paused step progress cleanly', () => {
    expect(hasGuestTourPaused()).toBe(false);
    expect(getSavedGuestTourStep()).toBe(0);

    markGuestTourPaused(4);
    expect(hasGuestTourPaused()).toBe(true);
    expect(getSavedGuestTourStep()).toBe(4);

    // Out-of-bounds values clamp safely within valid step range
    expect(clampGuestTourStep(-5)).toBe(0);
    expect(clampGuestTourStep(999)).toBe(GUEST_TOUR_STEPS.length - 1);
    markGuestTourPaused(999);
    expect(getSavedGuestTourStep()).toBe(GUEST_TOUR_STEPS.length - 1);

    clearGuestTourPaused();
    expect(hasGuestTourPaused()).toBe(false);
    expect(getSavedGuestTourStep()).toBe(0);
  });

  it('centers the card when no spotlight rect is active', () => {
    const pos = computeTourCardPosition({
      spotlight: null,
      viewportWidth: 1280,
      viewportHeight: 800,
      cardHeight: 300,
      preferredPlacement: 'center',
    });
    expect(pos.placement).toBe('center');
    expect(pos.width).toBe(410);
    expect(pos.left).toBe(Math.round((1280 - 410) / 2));
    expect(pos.top).toBe(Math.round((800 - 300) / 2));
  });

  it('places card below a top-header spotlight and clamps horizontally within viewport', () => {
    const pos = computeTourCardPosition({
      spotlight: { top: 16, left: 1120, width: 140, height: 40, borderRadius: 10 },
      viewportWidth: 1280,
      viewportHeight: 800,
      cardHeight: 240,
      preferredPlacement: 'bottom',
    });
    expect(pos.placement).toBe('bottom');
    expect(pos.top).toBeGreaterThanOrEqual(56);
    expect(pos.left + pos.width).toBeLessThanOrEqual(1280 - 14);
  });

  it('flips card above the spotlight when near the bottom of the viewport', () => {
    const pos = computeTourCardPosition({
      spotlight: { top: 650, left: 200, width: 320, height: 110, borderRadius: 12 },
      viewportWidth: 1280,
      viewportHeight: 800,
      cardHeight: 240,
      preferredPlacement: 'bottom',
    });
    expect(pos.placement).toBe('top');
    expect(pos.top + 240).toBeLessThanOrEqual(650);
  });

  it('clamps card width and coordinates cleanly on narrow mobile viewports', () => {
    const pos = computeTourCardPosition({
      spotlight: { top: 80, left: 10, width: 340, height: 48, borderRadius: 10 },
      viewportWidth: 375,
      viewportHeight: 667,
      cardHeight: 260,
      preferredPlacement: 'bottom',
    });
    expect(pos.width).toBeLessThanOrEqual(375 - 28);
    expect(pos.left).toBeGreaterThanOrEqual(14);
    expect(pos.top + 260).toBeLessThanOrEqual(667 - 14);
  });
});
