import React from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, BookOpen, BookmarkCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CatalogNovelCardProps } from './CatalogNovelCards';
import { CatalogCardOptionsMenu, LandingCoverImage } from './CatalogNovelCards';
import { buildLocalInsideFlapData } from '../data/bookInsideFlapCurated';
import {
  fetchBookInsideFlap,
  getCachedBookInsideFlap,
  type BookInsideFlapResponse,
} from '../services/bookInsideFlapService';
import { recordBookInterest } from '../services/bookInterestService';
import { endBookHtmlDrag, startBookHtmlDrag } from '../lib/shelfDragDrop';
import { TruncatedBlurbTooltip } from './TruncatedBlurbTooltip';
import { useLanguage } from '../contexts/LanguageContext';
import { useCachedTranslation, useTranslatedTexts } from '../hooks/useTranslatedTexts';

const HOVER_INTENT_MS = 90;
const PORTRAIT_POPUP_WIDTH = 268;
const VIEWPORT_MARGIN = 12;

interface PortraitZoomAnchor {
  left: number;
  top: number;
  width: number;
  placement: 'above' | 'below';
}

function getElementLineHeight(el: HTMLElement): number {
  const cs = window.getComputedStyle(el);
  const parsed = parseFloat(cs.lineHeight);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  const fontSize = parseFloat(cs.fontSize) || 12;
  return fontSize * 1.22;
}

function measureUnclampedHeight(el: HTMLElement): number {
  const prevDisplay = el.style.display;
  const prevClamp = el.style.webkitLineClamp;
  const prevOverflow = el.style.overflow;
  el.style.display = 'block';
  el.style.webkitLineClamp = '';
  el.style.overflow = 'visible';
  const height = el.scrollHeight;
  el.style.display = prevDisplay;
  el.style.webkitLineClamp = prevClamp;
  el.style.overflow = prevOverflow;
  return height;
}

function applyDynamicLineClamp(el: HTMLElement, lines: number | null): void {
  if (lines === null) {
    el.style.display = '';
    el.style.removeProperty('-webkit-box-orient');
    el.style.webkitLineClamp = '';
    el.style.overflow = '';
    el.dataset.blurbTruncated = 'false';
  } else {
    el.style.display = '-webkit-box';
    el.style.setProperty('-webkit-box-orient', 'vertical');
    el.style.webkitLineClamp = String(lines);
    el.style.overflow = 'hidden';
    el.dataset.blurbTruncated = 'true';
  }
}

export interface CatalogNovelCoverFlipCardProps extends CatalogNovelCardProps {
  compact?: boolean;
}

export const CatalogNovelCoverFlipCard: React.FC<CatalogNovelCoverFlipCardProps> = React.memo(
  ({
    novel,
    cardIndex,
    isDarkMode,
    isAvailable,
    isPinned,
    isCurrentlyReading,
    isWantToRead,
    isContextMenuOpen,
    editionVersion,
    percent,
    showCoverImage,
    coverRefreshVersion,
    primaryGenre,
    greatestBooksScore,
    canTogglePin,
    canToggleCurrentlyReading,
    canToggleWantToRead,
    importQueueNote,
    handlersRef,
    compact = false,
  }) => {
    const { t } = useLanguage();
    const trCached = useCachedTranslation();
    const [isHovered, setIsHovered] = React.useState(false);
    const [isFocusWithin, setIsFocusWithin] = React.useState(false);
    const [isOptionsMenuOpen, setIsOptionsMenuOpen] = React.useState(false);
    const prevContextMenuOpenRef = React.useRef(isContextMenuOpen);

    const releaseFlipIfPointerOutside = React.useCallback(() => {
      const el = cardRef.current;
      const stillHovered = Boolean(el && typeof el.matches === 'function' && el.matches(':hover'));
      if (!stillHovered) {
        setIsHovered(false);
        setIsFocusWithin(false);
        if (
          el &&
          typeof document !== 'undefined' &&
          document.activeElement instanceof HTMLElement &&
          el.contains(document.activeElement)
        ) {
          document.activeElement.blur();
        }
      }
    }, []);

    const handleOptionsMenuOpenChange = React.useCallback(
      (open: boolean) => {
        setIsOptionsMenuOpen(open);
        if (!open) {
          window.requestAnimationFrame(() => {
            releaseFlipIfPointerOutside();
          });
        }
      },
      [releaseFlipIfPointerOutside],
    );

    React.useEffect(() => {
      if (prevContextMenuOpenRef.current && !isContextMenuOpen) {
        releaseFlipIfPointerOutside();
      }
      prevContextMenuOpenRef.current = isContextMenuOpen;
    }, [isContextMenuOpen, releaseFlipIfPointerOutside]);
    const [hasActivatedFlip, setHasActivatedFlip] = React.useState(false);
    const [isFlip3dActive, setIsFlip3dActive] = React.useState(false);
    const [remoteData, setRemoteData] = React.useState<BookInsideFlapResponse | null>(() =>
      getCachedBookInsideFlap(novel.id),
    );
    const [portraitFailed, setPortraitFailed] = React.useState(false);
    const [portraitZoomAnchor, setPortraitZoomAnchor] =
      React.useState<PortraitZoomAnchor | null>(null);

    const hoverTimerRef = React.useRef<number | null>(null);
    const flip3dCooldownRef = React.useRef<number | null>(null);
    const hasRequestedRemoteRef = React.useRef<boolean>(Boolean(remoteData));
    const cardRef = React.useRef<HTMLDivElement | null>(null);
    const middleContainerRef = React.useRef<HTMLDivElement | null>(null);
    const primaryBlurbRef = React.useRef<HTMLParagraphElement | null>(null);
    const attributionFooterRef = React.useRef<HTMLElement | null>(null);
    const factBlurbRef = React.useRef<HTMLParagraphElement | null>(null);

    const isFlipped = isAvailable && (isHovered || isFocusWithin || isOptionsMenuOpen);

    // Keep 3D compositing active during hover/focus/flip and for 600ms while flipping back,
    // then demote back to a flat 2D layer so hundreds of covers don't evict GPU tiles on scroll.
    React.useEffect(() => {
      if (flip3dCooldownRef.current !== null) {
        window.clearTimeout(flip3dCooldownRef.current);
        flip3dCooldownRef.current = null;
      }
      if (isFlipped) {
        setIsFlip3dActive(true);
        return;
      }
      if (isFlip3dActive) {
        flip3dCooldownRef.current = window.setTimeout(() => {
          flip3dCooldownRef.current = null;
          setIsFlip3dActive(false);
        }, 600);
      }
      return () => {
        if (flip3dCooldownRef.current !== null) {
          window.clearTimeout(flip3dCooldownRef.current);
          flip3dCooldownRef.current = null;
        }
      };
    }, [isFlipped, isFlip3dActive]);

    // Reset remote state if the card instance is recycled for a different novel
    React.useEffect(() => {
      const cached = getCachedBookInsideFlap(novel.id);
      setRemoteData(cached);
      hasRequestedRemoteRef.current = Boolean(cached);
      setHasActivatedFlip(false);
      setIsFlip3dActive(false);
      setPortraitFailed(false);
      setPortraitZoomAnchor(null);
    }, [novel.id]);

    // Dismiss zoomed portrait pop-up whenever card un-flips or portrait fails
    React.useEffect(() => {
      if (!isFlipped || portraitFailed) {
        setPortraitZoomAnchor(null);
      }
    }, [isFlipped, portraitFailed]);

    // Dismiss zoomed portrait pop-up immediately if the user scrolls
    React.useEffect(() => {
      if (!portraitZoomAnchor) return;
      const dismiss = () => setPortraitZoomAnchor(null);
      window.addEventListener('scroll', dismiss, { passive: true, capture: true });
      window.addEventListener('resize', dismiss, { passive: true });
      return () => {
        window.removeEventListener('scroll', dismiss, { capture: true });
        window.removeEventListener('resize', dismiss);
      };
    }, [portraitZoomAnchor]);

    // Clean up hover-intent timer on unmount
    React.useEffect(() => {
      return () => {
        if (hoverTimerRef.current !== null) {
          window.clearTimeout(hoverTimerRef.current);
          hoverTimerRef.current = null;
        }
      };
    }, []);

    // Record intentional 3D cover flips (>= 450ms dwell) as a Want-to-Read recommendation signal
    React.useEffect(() => {
      if (!isFlipped) return;
      const timerId = window.setTimeout(() => {
        recordBookInterest(novel.id, 'card-flip');
      }, 450);
      return () => window.clearTimeout(timerId);
    }, [isFlipped, novel.id]);

    // Lazily enrich with public-domain Wikipedia author photo, bio link, & reception quotes on first flip
    React.useEffect(() => {
      if (!isFlipped || compact || hasRequestedRemoteRef.current) return;
      hasRequestedRemoteRef.current = true;
      let cancelled = false;

      void fetchBookInsideFlap(novel).then((data) => {
        if (!cancelled && data) {
          setRemoteData(data);
        }
      });

      return () => {
        cancelled = true;
      };
    }, [isFlipped, novel]);

    const shouldRenderBackFace = (hasActivatedFlip || isFlipped) && isFlip3dActive;

    const localData = React.useMemo(
      () =>
        shouldRenderBackFace
          ? buildLocalInsideFlapData({
              novel,
              greatestBooksScore,
              primaryGenre,
              importQueueNote,
            })
          : null,
      [shouldRenderBackFace, novel, greatestBooksScore, primaryGenre, importQueueNote],
    );

    const handleCoverError = React.useCallback(() => {
      handlersRef.current.onCoverError(novel.id);
    }, [handlersRef, novel.id]);

    const handleMouseEnter = React.useCallback(() => {
      if (!isAvailable) return;
      setHasActivatedFlip(true);
      setIsFlip3dActive(true);
      handlersRef.current.schedulePrefetch(novel.id, editionVersion);
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        setIsHovered(true);
      }, HOVER_INTENT_MS);
    }, [isAvailable, handlersRef, novel.id, editionVersion]);

    const handleMouseLeave = React.useCallback(() => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      setIsHovered(false);
      setPortraitZoomAnchor(null);
      handlersRef.current.cancelScheduledPrefetch();
    }, [handlersRef]);

    const handlePortraitMouseEnter = React.useCallback(
      (e: React.MouseEvent<HTMLElement>) => {
        if (!isFlipped) return;
        const thumbRect = e.currentTarget.getBoundingClientRect();
        // If hovered mid-3D-flip while thumbnail is edge-on, anchor to the card's top-left
        const anchorRect =
          thumbRect.width >= 16 ? thumbRect : cardRef.current?.getBoundingClientRect() || thumbRect;
        const viewportW = window.innerWidth;
        const viewportH = window.innerHeight;
        const popupWidth = Math.min(PORTRAIT_POPUP_WIDTH, Math.max(200, viewportW - VIEWPORT_MARGIN * 2));
        const bioChars = remoteData?.author?.bioSnippet?.length || 0;
        const estimatedHeight = Math.min(viewportH * 0.72, 225 + Math.ceil(bioChars / 38) * 16);
        const desiredLeft = anchorRect.left + anchorRect.width / 2 - popupWidth / 2;
        const clampedLeft = Math.max(
          VIEWPORT_MARGIN,
          Math.min(viewportW - popupWidth - VIEWPORT_MARGIN, desiredLeft),
        );
        const spaceAbove = anchorRect.top - VIEWPORT_MARGIN;
        const spaceBelow = viewportH - anchorRect.bottom - VIEWPORT_MARGIN;
        const showAbove = spaceAbove >= estimatedHeight || spaceAbove >= spaceBelow;
        setPortraitZoomAnchor({
          left: clampedLeft,
          top: showAbove ? anchorRect.top - 10 : anchorRect.bottom + 10,
          width: popupWidth,
          placement: showAbove ? 'above' : 'below',
        });
      },
      [isFlipped, remoteData?.author?.bioSnippet],
    );

    const handlePortraitMouseLeave = React.useCallback(() => {
      setPortraitZoomAnchor(null);
    }, []);

    const handleFocus = React.useCallback(() => {
      if (!isAvailable) return;
      setHasActivatedFlip(true);
      setIsFocusWithin(true);
    }, [isAvailable]);

    const handleBlur = React.useCallback((e: React.FocusEvent<HTMLDivElement>) => {
      const next = e.relatedTarget as Node | null;
      if (next && cardRef.current?.contains(next)) return;
      setIsFocusWithin(false);
    }, []);

    // Merge local curated/catalog data with live public-domain Wikipedia enrichment
    const authorName = remoteData?.author?.name || localData?.primaryAuthor || novel.author;
    const authorBioUrl = remoteData?.author?.bioUrl || localData?.fallbackAuthorBioUrl;
    const authorDescriptor =
      remoteData?.author?.descriptor ||
      (localData?.authorCanonScore
        ? `${t('canonAuthor')} · ${localData.authorCanonScore}/100`
        : undefined);
    const authorPortraitUrl =
      !portraitFailed && remoteData?.author?.hasPortrait && remoteData.author.portraitUrl
        ? remoteData.author.portraitUrl
        : undefined;

    const reviewQuote = localData?.reviewQuote || remoteData?.book?.reviewQuote;
    const interestingFact =
      localData?.interestingFact || remoteData?.book?.interestingFact || undefined;

    const mergedAccolades = React.useMemo(() => {
      if (!localData) return [];
      const result: string[] = [];
      const seen = new Set<string>();
      const pushUnique = (item: string) => {
        const clean = item.trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        if (seen.has(key) || result.length >= 3) return;
        seen.add(key);
        result.push(clean);
      };
      for (const acc of localData.accolades) pushUnique(acc);
      if (remoteData?.book?.accolades) {
        for (const acc of remoteData.book.accolades) pushUnique(acc);
      }
      return result;
    }, [localData, remoteData?.book?.accolades]);

    const premiseText = localData ? localData.fullPremise || localData.premise : '';
    const editionFacts = localData?.editionFacts || [];

    const flipTexts = React.useMemo(
      () =>
        isFlipped
          ? [
              novel.title,
              reviewQuote?.text,
              premiseText,
              interestingFact,
              remoteData?.author?.descriptor,
              remoteData?.author?.bioSnippet,
              ...mergedAccolades,
              ...editionFacts,
            ]
          : [],
      [
        isFlipped,
        novel.title,
        reviewQuote?.text,
        premiseText,
        interestingFact,
        remoteData?.author?.descriptor,
        remoteData?.author?.bioSnippet,
        mergedAccolades,
        editionFacts,
      ],
    );
    const trFlip = useTranslatedTexts(flipTexts, {
      novelTitle: novel.title,
      enabled: isFlipped,
    });
    const displayTitle = isFlipped ? trFlip(novel.title) : trCached(novel.title);
    const displayAuthorDescriptor = remoteData?.author?.descriptor
      ? trFlip(remoteData.author.descriptor)
      : authorDescriptor;
    const displayBioSnippet = remoteData?.author?.bioSnippet
      ? trFlip(remoteData.author.bioSnippet)
      : undefined;
    const displayReviewQuoteText = reviewQuote ? trFlip(reviewQuote.text) : '';
    const displayPremiseText = trFlip(premiseText);
    const displayInterestingFact = interestingFact ? trFlip(interestingFact) : undefined;
    const displayAccolades = React.useMemo(
      () => mergedAccolades.map((acc) => trFlip(acc)),
      [mergedAccolades, trFlip],
    );
    const displayEditionFacts = React.useMemo(
      () => editionFacts.map((fact) => trFlip(fact)),
      [editionFacts, trFlip],
    );
    const displayEditionSummary = displayEditionFacts.slice(0, 2).join(' · ');

    // Dynamically clamp middle blurbs so they fill all available height and only truncate when < 1 line remains
    React.useLayoutEffect(() => {
      if (!isFlipped) return;
      const middleEl = middleContainerRef.current;
      if (!middleEl) return;

      const recalc = () => {
        const primaryEl = primaryBlurbRef.current;
        const factEl = factBlurbRef.current;
        if (!primaryEl && !factEl) return;

        const middleStyle = window.getComputedStyle(middleEl);
        const padTop = parseFloat(middleStyle.paddingTop) || 0;
        const padBottom = parseFloat(middleStyle.paddingBottom) || 0;
        const gapPx = parseFloat(middleStyle.rowGap) || parseFloat(middleStyle.gap) || 4;
        const availH = middleEl.clientHeight - padTop - padBottom;
        if (availH <= 8) return;

        const footerEl = attributionFooterRef.current;
        const footerH = footerEl
          ? footerEl.offsetHeight + (parseFloat(window.getComputedStyle(footerEl).marginTop) || 0)
          : 0;

        if (primaryEl && !factEl) {
          const budgetH = Math.max(0, availH - footerH);
          const primaryLineH = getElementLineHeight(primaryEl);
          const primaryNaturalH = measureUnclampedHeight(primaryEl);
          if (primaryNaturalH <= budgetH + 0.5) {
            applyDynamicLineClamp(primaryEl, null);
          } else {
            const maxLines = Math.max(1, Math.floor((budgetH + 0.25) / primaryLineH));
            applyDynamicLineClamp(primaryEl, maxLines);
          }
          return;
        }

        if (!primaryEl && factEl) {
          const factLineH = getElementLineHeight(factEl);
          const factNaturalH = measureUnclampedHeight(factEl);
          if (factNaturalH <= availH + 0.5) {
            applyDynamicLineClamp(factEl, null);
          } else {
            const maxLines = Math.max(1, Math.floor((availH + 0.25) / factLineH));
            applyDynamicLineClamp(factEl, maxLines);
          }
          return;
        }

        if (primaryEl && factEl) {
          const budgetH = Math.max(0, availH - footerH - gapPx);
          const primaryLineH = getElementLineHeight(primaryEl);
          const factLineH = getElementLineHeight(factEl);
          const primaryNaturalH = measureUnclampedHeight(primaryEl);
          const factNaturalH = measureUnclampedHeight(factEl);
          const primaryNaturalLines = Math.max(1, Math.round(primaryNaturalH / primaryLineH));
          const factNaturalLines = Math.max(1, Math.round(factNaturalH / factLineH));

          if (primaryNaturalH + factNaturalH <= budgetH + 0.5) {
            applyDynamicLineClamp(primaryEl, null);
            applyDynamicLineClamp(factEl, null);
            return;
          }

          let pLines: number;
          let fLines: number;

          if (factNaturalLines <= 2) {
            fLines = factNaturalLines;
            pLines = Math.min(
              primaryNaturalLines,
              Math.max(1, Math.floor((budgetH - factNaturalH + 0.25) / primaryLineH)),
            );
          } else if (primaryNaturalH + factLineH * 2 <= budgetH + 0.25) {
            pLines = primaryNaturalLines;
            fLines = Math.min(
              factNaturalLines,
              Math.max(1, Math.floor((budgetH - primaryNaturalH + 0.25) / factLineH)),
            );
          } else {
            const minFactLines = budgetH >= primaryLineH * 2 + factLineH * 2 ? 2 : 1;
            const maxPrimaryBudget = Math.max(primaryLineH, budgetH - minFactLines * factLineH);
            const targetPrimaryBudget = Math.min(maxPrimaryBudget, budgetH * 0.62);
            pLines = Math.min(
              primaryNaturalLines,
              Math.max(1, Math.floor((targetPrimaryBudget + 0.25) / primaryLineH)),
            );
            fLines = Math.min(
              factNaturalLines,
              Math.max(1, Math.floor((budgetH - pLines * primaryLineH + 0.25) / factLineH)),
            );
          }

          while (
            pLines < primaryNaturalLines &&
            (pLines + 1) * primaryLineH + fLines * factLineH <= budgetH + 0.25
          ) {
            pLines += 1;
          }
          while (
            fLines < factNaturalLines &&
            pLines * primaryLineH + (fLines + 1) * factLineH <= budgetH + 0.25
          ) {
            fLines += 1;
          }

          applyDynamicLineClamp(primaryEl, pLines >= primaryNaturalLines ? null : pLines);
          let realFactBudget = Math.max(0, availH - footerH - gapPx - primaryEl.offsetHeight);

          if (realFactBudget < factLineH - 0.25 && pLines > 1) {
            pLines -= 1;
            applyDynamicLineClamp(primaryEl, pLines >= primaryNaturalLines ? null : pLines);
            realFactBudget = Math.max(0, availH - footerH - gapPx - primaryEl.offsetHeight);
          }

          if (factNaturalH <= realFactBudget + 0.5) {
            applyDynamicLineClamp(factEl, null);
            if (pLines < primaryNaturalLines) {
              const leftover = realFactBudget - factEl.offsetHeight;
              if (leftover >= primaryLineH - 0.25) {
                const extraPrimaryLines = Math.floor((leftover + 0.25) / primaryLineH);
                const nextPLines = Math.min(primaryNaturalLines, pLines + extraPrimaryLines);
                applyDynamicLineClamp(
                  primaryEl,
                  nextPLines >= primaryNaturalLines ? null : nextPLines,
                );
              }
            }
          } else {
            const exactFactLines = Math.max(1, Math.floor((realFactBudget + 0.25) / factLineH));
            applyDynamicLineClamp(factEl, exactFactLines >= factNaturalLines ? null : exactFactLines);
          }
        }
      };

      recalc();

      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => {
        recalc();
      });
      observer.observe(middleEl);
      return () => {
        observer.disconnect();
      };
    }, [
      isFlipped,
      displayReviewQuoteText,
      reviewQuote?.attribution,
      displayPremiseText,
      displayInterestingFact,
      displayAccolades,
      isDarkMode,
    ]);

    return (
      <div>
        <div
          ref={cardRef}
          role="button"
          tabIndex={isAvailable ? 0 : -1}
          aria-disabled={!isAvailable}
          aria-label={
            isAvailable
              ? `${displayTitle} by ${novel.author}`
              : `${displayTitle} by ${novel.author} (Coming Soon)`
          }
          onClick={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('a, button')) return;
            handlersRef.current.onCardClick(novel.id, isAvailable);
          }}
          onKeyDown={(e) => {
            if (!isAvailable || e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handlersRef.current.onCardClick(novel.id, isAvailable);
            }
          }}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onPointerDown={(e) => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('a, button')) return;
            if (isAvailable) {
              handlersRef.current.triggerImmediatePrefetch(novel.id, editionVersion);
            }
          }}
          onContextMenu={(e) => handlersRef.current.handleCardContextMenu(e, novel)}
          draggable={isAvailable}
          onDragStart={(e) => {
            if (!isAvailable) return;
            startBookHtmlDrag(e, novel.id, null);
          }}
          onDragEnd={endBookHtmlDrag}
          data-flip-3d={isFlip3dActive ? 'true' : 'false'}
          data-compact-cover={compact ? 'true' : undefined}
          className={cn(
            'book-cover-flip-scene group relative block w-full aspect-[2/3] text-left select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700/80 focus-visible:ring-offset-2',
            compact ? 'rounded-md' : 'rounded-lg',
            isDarkMode
              ? 'focus-visible:ring-offset-[#0f0d0b]'
              : 'focus-visible:ring-offset-[#d0ba97]',
            !isAvailable ? 'opacity-60 grayscale cursor-not-allowed' : 'cursor-pointer',
            isContextMenuOpen &&
              cn(
                'ring-2 ring-amber-700/80 ring-offset-2',
                isDarkMode ? 'ring-offset-[#0f0d0b]' : 'ring-offset-[#d0ba97]',
              ),
          )}
        >
          <div className="book-cover-flip-card" data-flipped={isFlipped ? 'true' : 'false'}>
            {/* FRONT FACE: Book Cover */}
            <div
              style={{ backgroundColor: novel.accentColor }}
              className={cn(
                'book-cover-flip-face book-cover-flip-front overflow-hidden shadow-sm transition-shadow duration-200',
                compact ? 'rounded-md' : 'rounded-lg',
                isDarkMode ? 'ring-1 ring-white/10' : 'ring-1 ring-black/15',
                isAvailable && 'group-hover:shadow-xl',
                isAvailable &&
                  isPinned &&
                  (isDarkMode
                    ? 'ring-2 ring-amber-500/70'
                    : 'ring-2 ring-[#9c641d]/85'),
              )}
            >
              <div
                className={cn(
                  'w-full h-full flex flex-col items-center justify-center text-center',
                  compact ? 'p-1.5' : 'p-2.5',
                )}
              >
                <span
                  className={cn(
                    'uppercase tracking-wider text-white/75 line-clamp-1 font-sans',
                    compact ? 'text-[6.5px]' : 'text-[8px]',
                  )}
                >
                  {novel.author}
                </span>
                <span
                  className={cn(
                    'mt-0.5 font-serif font-bold text-white leading-snug',
                    compact ? 'text-[9.5px] line-clamp-3' : 'mt-1 text-[11px] line-clamp-4',
                  )}
                >
                  {displayTitle}
                </span>
              </div>
              {showCoverImage && (
                <LandingCoverImage
                  src={novel.coverImage}
                  alt={displayTitle}
                  priority={cardIndex < (compact ? 48 : 32)}
                  coverRefreshVersion={coverRefreshVersion}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
                  onError={handleCoverError}
                />
              )}
              <div
                className={cn(
                  'absolute inset-y-0 left-0 bg-gradient-to-r from-black/45 via-white/15 to-transparent pointer-events-none',
                  compact ? 'w-1.5' : 'w-2',
                )}
              />
              {isWantToRead && (
                <span
                  title={t('shelfWantToRead')}
                  className={cn(
                    'absolute z-10 inline-flex items-center justify-center bg-emerald-700/90 text-white shadow-sm ring-1 ring-white/25 pointer-events-none',
                    compact ? 'top-1 right-1 rounded p-0.5' : 'top-1.5 right-1.5 rounded-md p-1',
                  )}
                >
                  <BookmarkCheck className={compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
                </span>
              )}
              {compact && percent > 0 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-1 bg-black/45 pointer-events-none"
                >
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${Math.min(100, Math.max(4, percent))}%` }}
                  />
                </div>
              )}
            </div>

            {/* BACK FACE: Hardcover Dust-Jacket Inside Fold (lazily mounted on first hover/focus) */}
            {shouldRenderBackFace && localData && compact ? (
            <div
              aria-hidden={!isFlipped}
              className={cn(
                'book-cover-flip-face book-cover-flip-back rounded-md overflow-hidden border flex flex-col justify-between gap-1 p-1.5 shadow-lg',
                isDarkMode
                  ? 'bg-gradient-to-b from-[#1e1a16] via-[#171310] to-[#120f0d] border-[#3d342b] text-[#f2eadc]'
                  : 'bg-gradient-to-b from-[#faf4e8] via-[#f3e9d6] to-[#eadbc1] border-[#b79668]/75 text-[#1f140b]',
                isPinned &&
                  (isDarkMode
                    ? 'ring-1 ring-amber-500/60'
                    : 'ring-1 ring-[#9c641d]/75'),
              )}
            >
              <div className="relative flex items-start justify-between gap-1 min-w-0">
                <div className="min-w-0 flex-1">
                  <p className="font-serif font-bold text-[10px] leading-tight line-clamp-2">
                    {displayTitle}
                  </p>
                  <p
                    className={cn(
                      'font-sans text-[8.5px] leading-tight truncate mt-0.5',
                      isDarkMode ? 'text-[#c4b8a6]' : 'text-[#5b3f23]',
                    )}
                  >
                    {authorName}
                    {novel.year ? ` · ${novel.year}` : ''}
                  </p>
                </div>
                {(canTogglePin || canToggleCurrentlyReading || canToggleWantToRead) && (
                  <div className="shrink-0 -mt-0.5 -mr-0.5">
                    <CatalogCardOptionsMenu
                      novel={novel}
                      isDarkMode={isDarkMode}
                      isPinned={isPinned}
                      isCurrentlyReading={isCurrentlyReading}
                      isWantToRead={isWantToRead}
                      canTogglePin={canTogglePin}
                      canToggleCurrentlyReading={canToggleCurrentlyReading}
                      canToggleWantToRead={canToggleWantToRead}
                      handlersRef={handlersRef}
                      size="xs"
                      onOpenChange={handleOptionsMenuOpenChange}
                    />
                  </div>
                )}
              </div>
              {displayPremiseText && (
                <p
                  className={cn(
                    'font-sans text-[8.5px] leading-snug line-clamp-4 flex-1 overflow-hidden',
                    isDarkMode ? 'text-[#d8cfc2]' : 'text-[#342111]',
                  )}
                >
                  {displayPremiseText}
                </p>
              )}
              <div className="flex items-center justify-between gap-1 pt-0.5 border-t border-current/10 font-sans text-[8px] leading-none">
                <span
                  className={cn(
                    'truncate',
                    isDarkMode ? 'text-amber-300/85' : 'text-[#7a4107] font-medium',
                  )}
                >
                  {primaryGenre || (greatestBooksScore ? `Score ${greatestBooksScore}` : '')}
                </span>
                {percent > 0 && (
                  <span className="shrink-0 tabular-nums opacity-85">{percent}%</span>
                )}
              </div>
            </div>
            ) : shouldRenderBackFace && localData && (
            <div
              aria-hidden={!isFlipped}
              className={cn(
                'book-cover-flip-face book-cover-flip-back rounded-lg overflow-hidden border flex flex-col gap-1 p-1.5 sm:p-2 shadow-lg',
                isDarkMode
                  ? 'bg-gradient-to-b from-[#1e1a16] via-[#171310] to-[#120f0d] border-[#3d342b] text-[#f2eadc]'
                  : 'bg-gradient-to-b from-[#faf4e8] via-[#f3e9d6] to-[#eadbc1] border-[#b79668]/75 text-[#1f140b]',
                isPinned &&
                  (isDarkMode
                    ? 'ring-1 ring-amber-500/60'
                    : 'ring-1 ring-[#9c641d]/75'),
              )}
            >
              {/* Subtle dust-jacket fold crease along the inner spine edge */}
              <div
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-y-0 right-0 w-2.5',
                  isDarkMode
                    ? 'bg-gradient-to-l from-black/40 to-transparent'
                    : 'bg-gradient-to-l from-[#6b471b]/14 to-transparent',
                )}
              />

              {/* Top-Right Shelf & Pin Options (...) on Flipped Back Face */}
              {(canTogglePin || canToggleCurrentlyReading || canToggleWantToRead) && (
                <div className="absolute top-1 right-1 z-20">
                  <CatalogCardOptionsMenu
                    novel={novel}
                    isDarkMode={isDarkMode}
                    isPinned={isPinned}
                    isCurrentlyReading={isCurrentlyReading}
                    isWantToRead={isWantToRead}
                    canTogglePin={canTogglePin}
                    canToggleCurrentlyReading={canToggleCurrentlyReading}
                    canToggleWantToRead={canToggleWantToRead}
                    handlersRef={handlersRef}
                    size="xs"
                    onOpenChange={handleOptionsMenuOpenChange}
                  />
                </div>
              )}

              {/* TOP: Author Portrait + Biography Link */}
              <div className="relative z-10 flex items-center gap-1.5 min-w-0 pr-5">
                {authorBioUrl ? (
                  <a
                    href={authorBioUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    tabIndex={isFlipped ? 0 : -1}
                    onClick={(e) => e.stopPropagation()}
                    onMouseEnter={authorPortraitUrl ? handlePortraitMouseEnter : undefined}
                    onMouseLeave={authorPortraitUrl ? handlePortraitMouseLeave : undefined}
                    title={t('readBiography', { author: authorName })}
                    aria-label={t('readBiography', { author: authorName })}
                    className={cn(
                      'shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-md overflow-hidden border flex items-center justify-center transition-[transform,border-color,opacity] duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                      isDarkMode
                        ? 'bg-[#2a241e] border-[#4a3f34] hover:border-amber-400/70 text-amber-200/90'
                        : 'bg-[#e6d5b8] border-[#b49263]/75 hover:border-[#8a5718] text-[#4a2e14]',
                    )}
                  >
                    {authorPortraitUrl ? (
                      <img
                        src={authorPortraitUrl}
                        alt={authorName}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() => setPortraitFailed(true)}
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <span className="font-serif text-xs font-semibold tracking-wider">
                        {localData.authorInitials}
                      </span>
                    )}
                  </a>
                ) : (
                  <div
                    className={cn(
                      'shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-md overflow-hidden border flex items-center justify-center',
                      isDarkMode
                        ? 'bg-[#2a241e] border-[#4a3f34] text-amber-200/90'
                        : 'bg-[#e6d5b8] border-[#b49263]/75 text-[#4a2e14]',
                    )}
                  >
                    <span className="font-serif text-xs font-semibold tracking-wider">
                      {localData.authorInitials}
                    </span>
                  </div>
                )}

                <div className="min-w-0 flex-1 leading-tight">
                  {authorBioUrl ? (
                    <a
                      href={authorBioUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      tabIndex={isFlipped ? 0 : -1}
                      onClick={(e) => e.stopPropagation()}
                      title={`Open ${authorName}'s biography on Wikipedia`}
                      className={cn(
                        'inline-flex items-center gap-1 max-w-full font-serif text-[14.5px] sm:text-[15.5px] font-bold leading-[1.15] underline decoration-1 underline-offset-2 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-600 rounded-xs',
                        isDarkMode
                          ? 'text-[#f8f1e4] decoration-amber-400/55 hover:text-amber-300 hover:decoration-amber-300'
                          : 'text-[#211308] decoration-[#8d5a20]/60 hover:text-[#7c4610] hover:decoration-[#7c4610]',
                      )}
                    >
                      <span className="truncate">{authorName}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
                    </a>
                  ) : (
                    <div className="font-serif text-[14.5px] sm:text-[15.5px] font-bold leading-[1.15] truncate">
                      {authorName}
                    </div>
                  )}

                  {displayAuthorDescriptor && (
                    <TruncatedBlurbTooltip
                      fullText={displayAuthorDescriptor}
                      subText={displayBioSnippet}
                      forceTruncated={Boolean(displayBioSnippet)}
                      disabled={!isFlipped}
                      isDarkMode={isDarkMode}
                      as="p"
                      className={cn(
                        'mt-0.5 text-[10px] sm:text-[10.5px] font-sans leading-tight line-clamp-1',
                        isDarkMode ? 'text-[#b9ad9c]' : 'text-[#5b4126]',
                      )}
                    >
                      {displayAuthorDescriptor}
                    </TruncatedBlurbTooltip>
                  )}
                </div>
              </div>

              {/* MIDDLE: Critical Review Quote or Editorial Premise */}
              <div
                ref={middleContainerRef}
                className={cn(
                  'relative z-10 py-1 border-y flex-1 flex flex-col justify-start gap-1 min-h-0 overflow-hidden',
                  isDarkMode ? 'border-[#332b23]' : 'border-[#b99a6d]/50',
                )}
              >
                {reviewQuote ? (
                  <TruncatedBlurbTooltip
                    fullText={`“${displayReviewQuoteText}”`}
                    subText={reviewQuote.attribution ? `— ${reviewQuote.attribution}` : undefined}
                    serifItalic
                    disabled={!isFlipped}
                    isDarkMode={isDarkMode}
                    as="blockquote"
                    className="min-w-0 shrink-0"
                  >
                    <p
                      ref={primaryBlurbRef}
                      data-blurb-clamp="true"
                      className={cn(
                        'font-serif italic text-[13px] sm:text-[13.5px] leading-[1.2]',
                        isDarkMode ? 'text-[#efe6d6]' : 'text-[#24160b]',
                      )}
                    >
                      “{displayReviewQuoteText}”
                    </p>
                    {reviewQuote.attribution && (
                      <footer
                        ref={attributionFooterRef}
                        className={cn(
                          'mt-0.5 text-[10px] sm:text-[10.5px] font-sans font-medium tracking-wide truncate',
                          isDarkMode ? 'text-amber-300/90' : 'text-[#7c4b14]',
                        )}
                      >
                        — {reviewQuote.attribution}
                      </footer>
                    )}
                  </TruncatedBlurbTooltip>
                ) : (
                  <TruncatedBlurbTooltip
                    fullText={displayPremiseText}
                    disabled={!isFlipped}
                    isDarkMode={isDarkMode}
                    as="div"
                    className="min-w-0 shrink-0"
                  >
                    <p
                      ref={primaryBlurbRef}
                      data-blurb-clamp="true"
                      className={cn(
                        'font-serif text-[12.5px] sm:text-[13px] leading-[1.22]',
                        isDarkMode ? 'text-[#e5dac9]' : 'text-[#2b1a0d]',
                      )}
                    >
                      {displayPremiseText}
                    </p>
                  </TruncatedBlurbTooltip>
                )}

                {displayInterestingFact && (
                  <TruncatedBlurbTooltip
                    fullText={displayInterestingFact}
                    disabled={!isFlipped}
                    isDarkMode={isDarkMode}
                    as="div"
                    className="min-w-0 shrink-0"
                  >
                    <p
                      ref={factBlurbRef}
                      data-blurb-clamp="true"
                      className={cn(
                        'text-[10px] sm:text-[10.5px] font-sans leading-[1.22]',
                        isDarkMode ? 'text-[#beb2a0]' : 'text-[#4e351c]',
                      )}
                    >
                      {displayInterestingFact}
                    </p>
                  </TruncatedBlurbTooltip>
                )}
              </div>

              {/* LOWER: Unboxed Accolades + Edition Metadata + Open Cue */}
              <div className="relative z-10 space-y-0.5">
                {displayAccolades.length > 0 && (
                  <TruncatedBlurbTooltip
                    fullText={displayAccolades.join(' · ')}
                    disabled={!isFlipped}
                    isDarkMode={isDarkMode}
                    as="p"
                    className={cn(
                      'text-[10px] sm:text-[10.5px] font-sans font-medium leading-[1.2] line-clamp-2 tabular-nums',
                      isDarkMode ? 'text-amber-300/95' : 'text-[#7b4913]',
                    )}
                  >
                    {displayAccolades.join(' · ')}
                  </TruncatedBlurbTooltip>
                )}

                <div
                  className={cn(
                    'flex items-center justify-between gap-1 text-[10px] font-sans tabular-nums',
                    isDarkMode ? 'text-[#a89c8c]' : 'text-[#553c23]',
                  )}
                >
                  <TruncatedBlurbTooltip
                    fullText={displayEditionFacts.join(' · ') || displayTitle}
                    disabled={!isFlipped}
                    isDarkMode={isDarkMode}
                    as="span"
                    className="truncate min-w-0"
                  >
                    {displayEditionSummary || displayTitle}
                  </TruncatedBlurbTooltip>
                  <span
                    className={cn(
                      'shrink-0 inline-flex items-center gap-0.5 font-medium',
                      isDarkMode ? 'text-[#eee4d4]' : 'text-[#2b190b]',
                    )}
                  >
                    <BookOpen className="w-2.5 h-2.5" />
                    <span>{t('open')}</span>
                  </span>
                </div>
              </div>
            </div>
            )}
          </div>
        </div>

        {portraitZoomAnchor &&
          authorPortraitUrl &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="tooltip"
              style={{
                left: portraitZoomAnchor.left,
                top: portraitZoomAnchor.top,
                width: portraitZoomAnchor.width,
                transform:
                  portraitZoomAnchor.placement === 'above'
                    ? 'translateY(-100%)'
                    : 'translateY(0)',
              }}
              className={cn(
                'pointer-events-none fixed z-[100] rounded-lg border p-2.5 shadow-2xl animate-in fade-in-0 zoom-in-95 duration-150',
                isDarkMode
                  ? 'bg-[#1b1714]/98 border-[#473c31] text-[#f3ebde]'
                  : 'bg-[#faf4e8]/98 border-[#b59364]/85 text-[#1f140b]',
              )}
            >
              <div
                className={cn(
                  'w-full h-44 rounded-md overflow-hidden border',
                  isDarkMode
                    ? 'bg-[#26201a] border-[#3d332a]'
                    : 'bg-[#e8d9be] border-[#c4a67c]/75',
                )}
              >
                <img
                  src={authorPortraitUrl}
                  alt={authorName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <div className="mt-2 px-0.5 leading-snug">
                <p className="font-serif text-[15px] font-semibold">{authorName}</p>
                {authorDescriptor && (
                  <p
                    className={cn(
                      'mt-0.5 text-[11px] font-sans leading-snug',
                      isDarkMode ? 'text-[#c5b9a8]' : 'text-[#5b4126]',
                    )}
                  >
                    {authorDescriptor}
                  </p>
                )}
                {remoteData?.author?.bioSnippet && (
                  <p
                    className={cn(
                      'mt-1.5 text-[11.5px] font-sans leading-[1.45]',
                      isDarkMode ? 'text-amber-300/95' : 'text-[#7c4b14]',
                    )}
                  >
                    {remoteData.author.bioSnippet}
                  </p>
                )}
              </div>
            </div>,
            document.body,
          )}
      </div>
    );
  },
);
CatalogNovelCoverFlipCard.displayName = 'CatalogNovelCoverFlipCard';
