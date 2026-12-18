import React from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  Grid3x3,
  Image as ImageIcon,
  LayoutGrid,
  List,
  LogIn,
  Search as SearchIcon,
  SlidersHorizontal,
  Sparkles,
  Target,
  Bookmark as BookmarkIcon,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export const GUEST_TOUR_STORAGE_KEY = 'novel_navigator_guest_tour_dismissed_v1';
export const GUEST_TOUR_STEP_STORAGE_KEY = 'novel_navigator_guest_tour_step_v1';
export const GUEST_TOUR_PAUSED_STORAGE_KEY = 'novel_navigator_guest_tour_paused_v1';

export type GuestTourStepId =
  | 'welcome'
  | 'search'
  | 'goals'
  | 'library-nav'
  | 'filters'
  | 'catalog-card'
  | 'sign-in';

export interface GuestTourStepDefinition {
  id: GuestTourStepId;
  badge: string;
  title: string;
  description: string;
  tip?: string;
  targetSelector?: string;
  fallbackSelector?: string;
  padding?: number;
  borderRadius?: number;
  preferredPlacement?: 'bottom' | 'top' | 'center';
}

export const GUEST_TOUR_STEPS: GuestTourStepDefinition[] = [
  {
    id: 'welcome',
    badge: 'Quick Tour',
    title: 'Welcome to Novel Navigator',
    description:
      'Experience classic literature as an interactive visual novel — exact unabridged text paired with character portraits, voice narration, deep search, and reading progress tracking.',
    preferredPlacement: 'center',
  },
  {
    id: 'search',
    badge: 'Unified Search',
    title: 'Search Across Every Book',
    description:
      'Find titles, authors, characters, chapters, or exact passages across the entire catalog — plus semantic search when you only remember a theme or moment.',
    tip: 'Tip: Press / anytime on the landing page to jump straight into search.',
    targetSelector: '[data-tour="unified-search"]',
    fallbackSelector: '[data-tour="catalog-search"]',
    padding: 8,
    borderRadius: 12,
    preferredPlacement: 'bottom',
  },
  {
    id: 'goals',
    badge: 'Reading Tracker',
    title: 'Daily Goals, Streaks & Timeline',
    description:
      'Track total pages read, reading time, and daily streaks at a glance. Click this bar anytime to set daily targets or inspect your reading calendar and timeline.',
    targetSelector: '[data-tour="reading-goals"]',
    padding: 8,
    borderRadius: 10,
    preferredPlacement: 'bottom',
  },
  {
    id: 'library-nav',
    badge: 'Your Library Tools',
    title: 'Highlights, History & Book Queue',
    description:
      'Revisit saved highlights and bookmarks, jump back into your recent reading history, or request new public-domain classics in the import queue.',
    targetSelector: '[data-tour="library-nav"]',
    padding: 8,
    borderRadius: 10,
    preferredPlacement: 'bottom',
  },
  {
    id: 'filters',
    badge: 'Frozen Filter Row',
    title: 'Filter, Group, Sort & Switch Views',
    description:
      'Narrow the library by status, genre, author, or collection, organize books into groups, and switch between Cards, List, and 3D Covers. This row stays pinned as you scroll.',
    tip: 'Try switching view modes live below to preview each layout.',
    targetSelector: '[data-tour="available-filters"]',
    padding: 6,
    borderRadius: 12,
    preferredPlacement: 'bottom',
  },
  {
    id: 'catalog-card',
    badge: 'Interactive Reader',
    title: 'Open Any Classic to Start Reading',
    description:
      'Click any book to launch the reader with character galleries, relationship maps, live AI voice narration, ambient soundscapes, and side-by-side modern English for Shakespeare.',
    tip: 'Right-click any book card for quick shortcuts like Pin or Want to Read.',
    targetSelector: '[data-tour="novel-catalog-grid"] > :first-child',
    padding: 8,
    borderRadius: 14,
    preferredPlacement: 'top',
  },
  {
    id: 'sign-in',
    badge: 'Free Cloud Sync',
    title: 'Sign In to Sync Everywhere',
    description:
      'You can browse and read right away as a guest. Sign in anytime to sync your reading progress, highlights, bookmarks, streaks, and saved filters across all your devices.',
    targetSelector: '[data-tour="sign-in-cta"]',
    padding: 8,
    borderRadius: 10,
    preferredPlacement: 'bottom',
  },
];

export interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
  borderRadius: number;
}

export interface TourCardPosition {
  top: number;
  left: number;
  width: number;
  placement: 'top' | 'bottom' | 'center';
}

export function hasGuestTourBeenDismissed(): boolean {
  try {
    return window.localStorage.getItem(GUEST_TOUR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markGuestTourDismissed(): void {
  try {
    window.localStorage.setItem(GUEST_TOUR_STORAGE_KEY, '1');
    window.localStorage.removeItem(GUEST_TOUR_PAUSED_STORAGE_KEY);
    window.localStorage.removeItem(GUEST_TOUR_STEP_STORAGE_KEY);
  } catch {
    // Ignore storage errors (private browsing / restricted storage)
  }
}

export function clearGuestTourDismissed(): void {
  try {
    window.localStorage.removeItem(GUEST_TOUR_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function clampGuestTourStep(stepIndex: number): number {
  if (!Number.isFinite(stepIndex)) return 0;
  return Math.max(0, Math.min(GUEST_TOUR_STEPS.length - 1, Math.floor(stepIndex)));
}

export function getSavedGuestTourStep(): number {
  try {
    const raw = window.localStorage.getItem(GUEST_TOUR_STEP_STORAGE_KEY);
    if (raw === null) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isNaN(parsed) ? 0 : clampGuestTourStep(parsed);
  } catch {
    return 0;
  }
}

export function saveGuestTourStep(stepIndex: number): void {
  try {
    window.localStorage.setItem(
      GUEST_TOUR_STEP_STORAGE_KEY,
      String(clampGuestTourStep(stepIndex)),
    );
  } catch {
    // Ignore storage errors
  }
}

export function hasGuestTourPaused(): boolean {
  try {
    return window.localStorage.getItem(GUEST_TOUR_PAUSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markGuestTourPaused(stepIndex: number): void {
  try {
    const clamped = clampGuestTourStep(stepIndex);
    window.localStorage.setItem(GUEST_TOUR_PAUSED_STORAGE_KEY, '1');
    window.localStorage.setItem(GUEST_TOUR_STEP_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage errors
  }
}

export function clearGuestTourPaused(): void {
  try {
    window.localStorage.removeItem(GUEST_TOUR_PAUSED_STORAGE_KEY);
    window.localStorage.removeItem(GUEST_TOUR_STEP_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function computeTourCardPosition(params: {
  spotlight: SpotlightRect | null;
  viewportWidth: number;
  viewportHeight: number;
  cardHeight: number;
  preferredPlacement?: 'top' | 'bottom' | 'center';
}): TourCardPosition {
  const {
    spotlight,
    viewportWidth,
    viewportHeight,
    cardHeight,
    preferredPlacement = 'bottom',
  } = params;

  const edgeMargin = 14;
  const gap = 14;
  const maxWidth = Math.min(410, Math.max(280, viewportWidth - edgeMargin * 2));
  const clampedCardHeight = Math.min(cardHeight, Math.max(180, viewportHeight - edgeMargin * 2));

  if (!spotlight || preferredPlacement === 'center') {
    return {
      top: Math.max(edgeMargin, Math.round((viewportHeight - clampedCardHeight) / 2)),
      left: Math.max(edgeMargin, Math.round((viewportWidth - maxWidth) / 2)),
      width: maxWidth,
      placement: 'center',
    };
  }

  const spotlightBottom = spotlight.top + spotlight.height;
  const spaceBelow = viewportHeight - spotlightBottom - edgeMargin;
  const spaceAbove = spotlight.top - edgeMargin;

  let placement: 'top' | 'bottom' =
    preferredPlacement === 'top' ? 'top' : 'bottom';

  if (placement === 'bottom' && spaceBelow < clampedCardHeight + gap && spaceAbove > spaceBelow) {
    placement = 'top';
  } else if (placement === 'top' && spaceAbove < clampedCardHeight + gap && spaceBelow > spaceAbove) {
    placement = 'bottom';
  }

  const rawTop =
    placement === 'bottom'
      ? spotlightBottom + gap
      : spotlight.top - clampedCardHeight - gap;

  const top = Math.max(
    edgeMargin,
    Math.min(Math.round(rawTop), viewportHeight - clampedCardHeight - edgeMargin),
  );

  const spotlightCenterX = spotlight.left + spotlight.width / 2;
  const rawLeft = spotlightCenterX - maxWidth / 2;
  const left = Math.max(
    edgeMargin,
    Math.min(Math.round(rawLeft), viewportWidth - maxWidth - edgeMargin),
  );

  return {
    top,
    left,
    width: maxWidth,
    placement,
  };
}

function findVisibleTargetElement(step: GuestTourStepDefinition): HTMLElement | null {
  const selectors = [step.targetSelector, step.fallbackSelector].filter(
    (s): s is string => Boolean(s),
  );
  for (const selector of selectors) {
    const candidates = document.querySelectorAll<HTMLElement>(selector);
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 4 && rect.height > 4) {
        return el;
      }
    }
  }
  return null;
}

function measureSpotlightRect(
  el: HTMLElement,
  padding: number,
  borderRadius: number,
  viewportWidth: number,
  viewportHeight: number,
): SpotlightRect {
  const raw = el.getBoundingClientRect();
  const left = Math.max(4, raw.left - padding);
  const top = Math.max(4, raw.top - padding);
  const right = Math.min(viewportWidth - 4, raw.right + padding);
  const bottom = Math.min(viewportHeight - 4, raw.bottom + padding);
  return {
    top,
    left,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    borderRadius,
  };
}

export interface GuestWalkthroughTourProps {
  isOpen: boolean;
  initialStepIndex?: number;
  isDarkMode: boolean;
  catalogViewMode: 'cards' | 'list' | 'covers' | 'small-covers';
  onChangeCatalogViewMode: (mode: 'cards' | 'list' | 'covers' | 'small-covers') => void;
  onFocusSearch?: () => void;
  onOpenGoals?: () => void;
  onOpenHighlights?: () => void;
  onFocusCatalogFilter?: () => void;
  onSignIn: () => void;
  onPause: (stepIndex: number) => void;
  onDismiss: () => void;
}

export const GuestWalkthroughTour: React.FC<GuestWalkthroughTourProps> = ({
  isOpen,
  initialStepIndex = 0,
  isDarkMode,
  catalogViewMode,
  onChangeCatalogViewMode,
  onFocusSearch,
  onOpenGoals,
  onOpenHighlights,
  onFocusCatalogFilter,
  onSignIn,
  onPause,
  onDismiss,
}) => {
  const [stepIndex, setStepIndex] = React.useState(() => clampGuestTourStep(initialStepIndex));
  const [spotlight, setSpotlight] = React.useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = React.useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const [measuredCardHeight, setMeasuredCardHeight] = React.useState(260);
  const maskId = React.useId();

  const currentStep = GUEST_TOUR_STEPS[stepIndex] ?? GUEST_TOUR_STEPS[0];
  const totalSteps = GUEST_TOUR_STEPS.length;
  const isFirstStep = stepIndex === 0;
  const isLastStep = stepIndex === totalSteps - 1;

  // Restore saved step whenever reopened
  React.useEffect(() => {
    if (isOpen) {
      setStepIndex(clampGuestTourStep(initialStepIndex));
    }
  }, [isOpen, initialStepIndex]);

  const dismissTour = React.useCallback(() => {
    markGuestTourDismissed();
    onDismiss();
  }, [onDismiss]);

  const pauseTour = React.useCallback(() => {
    markGuestTourPaused(stepIndex);
    onPause(stepIndex);
  }, [onPause, stepIndex]);

  const handleNext = React.useCallback(() => {
    if (isLastStep) {
      dismissTour();
    } else {
      setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1));
    }
  }, [dismissTour, isLastStep, totalSteps]);

  const handleBack = React.useCallback(() => {
    setStepIndex((prev) => Math.max(0, prev - 1));
  }, []);

  // Measure target element & keep spotlight synced during scroll/resize
  React.useEffect(() => {
    if (!isOpen) return;

    let rafId: number | null = null;
    let settleTimerId: ReturnType<typeof setTimeout> | null = null;

    const updateGeometry = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ width: vw, height: vh });

      if (!currentStep.targetSelector) {
        setSpotlight(null);
        return;
      }

      const targetEl = findVisibleTargetElement(currentStep);
      if (!targetEl) {
        setSpotlight(null);
        return;
      }

      setSpotlight(
        measureSpotlightRect(
          targetEl,
          currentStep.padding ?? 8,
          currentStep.borderRadius ?? 12,
          vw,
          vh,
        ),
      );
    };

    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        updateGeometry();
      });
    };

    // Scroll target into view if needed on step change
    if (currentStep.targetSelector) {
      const targetEl = findVisibleTargetElement(currentStep);
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        const outOfView =
          rect.top < 72 ||
          rect.bottom > window.innerHeight - 160 ||
          rect.left < 0 ||
          rect.right > window.innerWidth;
        if (outOfView) {
          targetEl.scrollIntoView({
            behavior: 'smooth',
            block: currentStep.id === 'catalog-card' ? 'center' : 'nearest',
            inline: 'nearest',
          });
        }
      }
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    updateGeometry();
    // Re-measure after smooth scroll settles
    settleTimerId = setTimeout(updateGeometry, 360);
    const lateSettleId = setTimeout(updateGeometry, 720);

    window.addEventListener('resize', scheduleUpdate, { passive: true });
    window.addEventListener('scroll', scheduleUpdate, { passive: true, capture: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (settleTimerId !== null) clearTimeout(settleTimerId);
      clearTimeout(lateSettleId);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, true);
    };
  }, [isOpen, currentStep, catalogViewMode]);

  // Measure rendered card height for accurate viewport clamping
  React.useLayoutEffect(() => {
    if (!isOpen || !cardRef.current) return;
    const nextHeight = cardRef.current.offsetHeight;
    if (nextHeight > 0 && Math.abs(nextHeight - measuredCardHeight) > 2) {
      setMeasuredCardHeight(nextHeight);
    }
  }, [isOpen, stepIndex, spotlight, catalogViewMode, measuredCardHeight]);

  // Keyboard navigation
  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismissTour();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, dismissTour, handleNext, handleBack]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const cardPosition = computeTourCardPosition({
    spotlight,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    cardHeight: measuredCardHeight,
    preferredPlacement: currentStep.preferredPlacement,
  });

  const renderStepIcon = (id: GuestTourStepId) => {
    switch (id) {
      case 'welcome':
        return <Compass className="w-4 h-4" />;
      case 'search':
        return <SearchIcon className="w-4 h-4" />;
      case 'goals':
        return <Target className="w-4 h-4" />;
      case 'library-nav':
        return <BookmarkIcon className="w-4 h-4" />;
      case 'filters':
        return <SlidersHorizontal className="w-4 h-4" />;
      case 'catalog-card':
        return <BookOpen className="w-4 h-4" />;
      case 'sign-in':
        return <LogIn className="w-4 h-4" />;
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[140]"
      role="dialog"
      aria-modal="true"
      aria-label={`Novel Navigator walkthrough tour — ${currentStep.title}`}
      data-testid="guest-walkthrough-tour"
    >
      {/* Dimmed backdrop with smooth SVG spotlight cutout — clicking outside pauses & saves progress */}
      <svg
        className="fixed inset-0 w-full h-full cursor-pointer"
        aria-hidden="true"
        onClick={pauseTour}
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {spotlight && (
              <rect
                x={spotlight.left}
                y={spotlight.top}
                width={spotlight.width}
                height={spotlight.height}
                rx={spotlight.borderRadius}
                ry={spotlight.borderRadius}
                fill="black"
                className="transition-all duration-300 ease-out"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill={isDarkMode ? 'rgba(6, 5, 4, 0.74)' : 'rgba(24, 15, 6, 0.56)'}
          mask={`url(#${maskId})`}
        />
      </svg>

      {/* Highlight ring around the spotlighted DOM target */}
      {spotlight && (
        <div
          aria-hidden="true"
          className="fixed pointer-events-none transition-all duration-300 ease-out"
          style={{
            top: spotlight.top,
            left: spotlight.left,
            width: spotlight.width,
            height: spotlight.height,
            borderRadius: spotlight.borderRadius,
            boxShadow: isDarkMode
              ? '0 0 0 2px rgba(245, 158, 11, 0.92), 0 0 0 6px rgba(245, 158, 11, 0.22), 0 12px 32px rgba(0, 0, 0, 0.55)'
              : '0 0 0 2px rgba(180, 96, 14, 0.95), 0 0 0 6px rgba(217, 138, 36, 0.28), 0 12px 28px rgba(42, 24, 8, 0.35)',
          }}
        />
      )}

      {/* Interactive Walkthrough Card */}
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          top: cardPosition.top,
          left: cardPosition.left,
          width: cardPosition.width,
        }}
        className={cn(
          'fixed z-[145] rounded-2xl border p-4 sm:p-5 font-sans shadow-2xl transition-all duration-300 ease-out',
          isDarkMode
            ? 'bg-[#1a1714]/98 border-[#3b3329] text-[#ece6dd] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.88)]'
            : 'bg-[#f8eedb]/98 border-[#9d7a4a]/65 text-[#1b1109] shadow-[0_24px_56px_-12px_rgba(42,24,8,0.45)]',
        )}
      >
        {/* Top Row: Badge + Step Counter + Close */}
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="inline-flex items-center gap-1.5">
            <span
              className={cn(
                'inline-flex items-center justify-center w-6 h-6 rounded-lg border',
                isDarkMode
                  ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                  : 'bg-amber-700/12 border-amber-800/25 text-[#8a4c0b]',
              )}
            >
              {renderStepIcon(currentStep.id)}
            </span>
            <span
              className={cn(
                'text-[11px] font-semibold uppercase tracking-wider',
                isDarkMode ? 'text-amber-300/90' : 'text-[#8a4c0b]',
              )}
            >
              {currentStep.badge}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                'text-[11px] font-medium tabular-nums',
                isDarkMode ? 'text-[#9c9284]' : 'text-[#5b3f23]',
              )}
            >
              {stepIndex + 1} / {totalSteps}
            </span>
            <button
              type="button"
              onClick={dismissTour}
              aria-label="Close walkthrough tour"
              title="Close tour (Esc)"
              className={cn(
                'p-1 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                isDarkMode
                  ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
                  : 'text-[#5b3f23] hover:text-[#1b1109] hover:bg-[#d8c19e]/70',
              )}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Title & Body */}
        <h3
          className={cn(
            'text-base sm:text-lg font-serif font-bold leading-snug mb-1.5',
            isDarkMode ? 'text-[#f4efe7]' : 'text-[#160d05]',
          )}
        >
          {currentStep.title}
        </h3>
        <p
          className={cn(
            'text-xs sm:text-[13px] leading-relaxed',
            isDarkMode ? 'text-[#c9bfb2]' : 'text-[#3a2614]',
          )}
        >
          {currentStep.description}
        </p>

        {/* Welcome Step Feature Highlights */}
        {currentStep.id === 'welcome' && (
          <div
            className={cn(
              'mt-3 grid grid-cols-1 gap-1.5 rounded-xl border p-2.5 text-xs',
              isDarkMode
                ? 'bg-[#12100d] border-[#2c2620] text-[#d6cdc0]'
                : 'bg-[#efe0c5]/80 border-[#b29161]/45 text-[#2d1c0e]',
            )}
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span>Full unabridged classics with live character scenes &amp; narration</span>
            </div>
            <div className="flex items-center gap-2">
              <SearchIcon className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span>Instant full-text &amp; semantic search across every book</span>
            </div>
            <div className="flex items-center gap-2">
              <Target className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span>Daily reading goals, streaks, highlights, and offline reading</span>
            </div>
          </div>
        )}

        {/* Interactive Step 1 Action: Focus Search */}
        {currentStep.id === 'search' && onFocusSearch && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => {
                pauseTour();
                onFocusSearch();
              }}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer',
                isDarkMode
                  ? 'bg-[#251f18] border-amber-500/40 text-amber-200 hover:bg-[#2f271e]'
                  : 'bg-[#ead6b2] border-[#9d7a4a]/60 text-[#5c360c] hover:bg-[#e1c79a]',
              )}
            >
              <SearchIcon className="w-3 h-3" />
              <span>Try searching now</span>
            </button>
          </div>
        )}

        {/* Interactive Step 2 Action: Open Reading Goals */}
        {currentStep.id === 'goals' && onOpenGoals && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => {
                pauseTour();
                onOpenGoals();
              }}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer',
                isDarkMode
                  ? 'bg-[#251f18] border-amber-500/40 text-amber-200 hover:bg-[#2f271e]'
                  : 'bg-[#ead6b2] border-[#9d7a4a]/60 text-[#5c360c] hover:bg-[#e1c79a]',
              )}
            >
              <Target className="w-3 h-3" />
              <span>Try opening reading goals</span>
            </button>
          </div>
        )}

        {/* Interactive Step 3 Action: Open Highlights */}
        {currentStep.id === 'library-nav' && onOpenHighlights && (
          <div className="mt-2.5">
            <button
              type="button"
              onClick={() => {
                pauseTour();
                onOpenHighlights();
              }}
              className={cn(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer',
                isDarkMode
                  ? 'bg-[#251f18] border-amber-500/40 text-amber-200 hover:bg-[#2f271e]'
                  : 'bg-[#ead6b2] border-[#9d7a4a]/60 text-[#5c360c] hover:bg-[#e1c79a]',
              )}
            >
              <BookmarkIcon className="w-3 h-3" />
              <span>Try opening highlights</span>
            </button>
          </div>
        )}

        {/* Interactive Step 4 Action: Live View Mode Switcher + Try Filters */}
        {currentStep.id === 'filters' && (
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <span
              className={cn(
                'text-[11px] font-medium',
                isDarkMode ? 'text-[#9c9284]' : 'text-[#5b3f23]',
              )}
            >
              Preview layout:
            </span>
            <div
              role="group"
              aria-label="Preview catalog view mode"
              className={cn(
                'inline-flex items-center p-0.5 rounded-lg border text-[11px]',
                isDarkMode
                  ? 'bg-[#12100d] border-[#2c2620]'
                  : 'bg-[#e8d5b3] border-[#a58354]/55',
              )}
            >
              {(
                [
                  { id: 'cards', label: 'Cards', icon: LayoutGrid },
                  { id: 'list', label: 'List', icon: List },
                  { id: 'covers', label: 'Covers', icon: ImageIcon },
                  { id: 'small-covers', label: 'Small', icon: Grid3x3 },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeCatalogViewMode(id)}
                  aria-pressed={catalogViewMode === id}
                  className={cn(
                    'inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
                    catalogViewMode === id
                      ? isDarkMode
                        ? 'bg-amber-600/25 text-amber-200'
                        : 'bg-[#f8eedb] text-[#1b1109] shadow-xs'
                      : isDarkMode
                        ? 'text-[#9c9284] hover:text-[#ece6dd]'
                        : 'text-[#4e341b] hover:text-[#1b1109]',
                  )}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            {onFocusCatalogFilter && (
              <button
                type="button"
                onClick={() => {
                  pauseTour();
                  onFocusCatalogFilter();
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer',
                  isDarkMode
                    ? 'bg-[#251f18] border-amber-500/40 text-amber-200 hover:bg-[#2f271e]'
                    : 'bg-[#ead6b2] border-[#9d7a4a]/60 text-[#5c360c] hover:bg-[#e1c79a]',
                )}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Try filters now</span>
              </button>
            )}
          </div>
        )}

        {/* Optional Tip */}
        {currentStep.tip && (
          <p
            className={cn(
              'mt-2.5 text-[11px] leading-snug rounded-lg px-2.5 py-1.5 border',
              isDarkMode
                ? 'bg-[#14110e] border-[#2b251e] text-[#b4a99b]'
                : 'bg-[#efe0c5]/70 border-[#b29161]/40 text-[#4a321a]',
            )}
          >
            {currentStep.tip}
          </p>
        )}

        {/* Progress Dots */}
        <div
          className="flex items-center justify-center gap-1.5 mt-4 mb-3"
          role="tablist"
          aria-label="Walkthrough steps"
        >
          {GUEST_TOUR_STEPS.map((step, idx) => {
            const isCurrent = idx === stepIndex;
            return (
              <button
                key={step.id}
                type="button"
                role="tab"
                aria-selected={isCurrent}
                aria-label={`Step ${idx + 1}: ${step.title}`}
                onClick={() => setStepIndex(idx)}
                className={cn(
                  'h-1.5 rounded-full transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                  isCurrent
                    ? isDarkMode
                      ? 'w-5 bg-amber-400'
                      : 'w-5 bg-[#8a4c0b]'
                    : isDarkMode
                      ? 'w-1.5 bg-[#3c342b] hover:bg-[#5c5145]'
                      : 'w-1.5 bg-[#c3a67c] hover:bg-[#9c7a49]',
                )}
              />
            );
          })}
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10">
          <button
            type="button"
            onClick={dismissTour}
            className={cn(
              'text-xs font-medium px-2 py-1.5 rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
              isDarkMode
                ? 'text-[#9c9284] hover:text-[#ece6dd]'
                : 'text-[#5b3f23] hover:text-[#1b1109]',
            )}
          >
            {isFirstStep ? 'Skip for now' : 'Skip tour'}
          </button>

          <div className="flex items-center gap-1.5">
            {!isFirstStep && (
              <button
                type="button"
                onClick={handleBack}
                className={cn(
                  'inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                  isDarkMode
                    ? 'bg-[#14110e] border-[#332c24] text-[#d6cdc0] hover:bg-[#231e18]'
                    : 'bg-[#efe0c5] border-[#a58354]/60 text-[#2b1a0c] hover:bg-[#e5cfa8]',
                )}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}

            {isLastStep ? (
              <>
                <button
                  type="button"
                  onClick={dismissTour}
                  className={cn(
                    'inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                    isDarkMode
                      ? 'bg-[#14110e] border-[#332c24] text-[#d6cdc0] hover:bg-[#231e18]'
                      : 'bg-[#efe0c5] border-[#a58354]/60 text-[#2b1a0c] hover:bg-[#e5cfa8]',
                  )}
                >
                  <span>Explore</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dismissTour();
                    onSignIn();
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                    isDarkMode
                      ? 'bg-amber-500 text-[#140e07] hover:bg-amber-400'
                      : 'bg-[#7a4107] text-[#fdf6ea] hover:bg-[#613305]',
                  )}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign In</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleNext}
                className={cn(
                  'inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                  isDarkMode
                    ? 'bg-amber-500 text-[#140e07] hover:bg-amber-400'
                    : 'bg-[#7a4107] text-[#fdf6ea] hover:bg-[#613305]',
                )}
              >
                <span>{isFirstStep ? 'Start Tour' : 'Next'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export interface GuestTourFloatingResumePillProps {
  isVisible: boolean;
  stepIndex: number;
  isDarkMode: boolean;
  onResume: () => void;
  onDismiss: () => void;
}

export const GuestTourFloatingResumePill: React.FC<GuestTourFloatingResumePillProps> = ({
  isVisible,
  stepIndex,
  isDarkMode,
  onResume,
  onDismiss,
}) => {
  if (!isVisible || typeof document === 'undefined') {
    return null;
  }

  const clampedStep = clampGuestTourStep(stepIndex);
  const currentStep = GUEST_TOUR_STEPS[clampedStep] ?? GUEST_TOUR_STEPS[0];

  return createPortal(
    <div
      role="region"
      aria-label="Paused walkthrough tour"
      data-testid="guest-tour-floating-pill"
      className={cn(
        'fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[125] inline-flex items-center rounded-full border shadow-xl backdrop-blur-md font-sans transition-all duration-200',
        isDarkMode
          ? 'bg-[#1a1714]/95 border-amber-500/45 text-[#f4efe7] shadow-[0_14px_34px_-8px_rgba(0,0,0,0.8)]'
          : 'bg-[#f8eedb]/96 border-[#8e6d42]/70 text-[#1b1109] shadow-[0_14px_32px_-10px_rgba(42,24,8,0.38)]',
      )}
    >
      <button
        type="button"
        onClick={onResume}
        title={`Resume tour at "${currentStep.title}" (Step ${clampedStep + 1} of ${GUEST_TOUR_STEPS.length})`}
        className={cn(
          'inline-flex items-center gap-2 pl-3.5 pr-3 py-2 text-xs font-semibold rounded-l-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
          isDarkMode
            ? 'hover:bg-amber-500/15 text-amber-200'
            : 'hover:bg-[#ebd7b3]/80 text-[#6d3808]',
        )}
      >
        <Compass className="w-3.5 h-3.5 shrink-0" />
        <span>Resume Tour</span>
        <span
          className={cn(
            'text-[10px] font-medium tabular-nums px-1.5 py-0.5 rounded-full',
            isDarkMode
              ? 'bg-amber-500/20 text-amber-300'
              : 'bg-[#8a4c0b]/12 text-[#7a4107]',
          )}
        >
          {clampedStep + 1}/{GUEST_TOUR_STEPS.length}
        </span>
      </button>

      <div
        aria-hidden="true"
        className={cn(
          'w-px h-5',
          isDarkMode ? 'bg-[#3b3329]' : 'bg-[#b29161]/55',
        )}
      />

      <button
        type="button"
        onClick={() => {
          markGuestTourDismissed();
          onDismiss();
        }}
        aria-label="Dismiss walkthrough tour"
        title="Dismiss tour"
        className={cn(
          'inline-flex items-center justify-center px-2.5 py-2 rounded-r-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
          isDarkMode
            ? 'text-[#9c9284] hover:text-[#ece6dd] hover:bg-white/10'
            : 'text-[#5b3f23] hover:text-[#1b1109] hover:bg-[#e5cfa8]/75',
        )}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>,
    document.body,
  );
};
