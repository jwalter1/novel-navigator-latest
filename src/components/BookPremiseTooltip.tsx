import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import type { NovelMetadata } from '../types';
import {
  cleanImportQueueNote,
  getQuickBookOverview,
  isMeaningfulImportQueueNote,
} from '../data/novelShortOverviews';
import { lookupGreatestBooksListPremise } from '../data/greatestBooksListPremises';

export interface ResolveBookPremiseInput {
  title: string;
  author?: string | null;
  notes?: string | null;
  matchedNovel?: NovelMetadata | null;
  fallbackDescription?: string | null;
  listNote?: string | null;
}

/**
 * Resolves the clearest available premise/synopsis for a book in the Import Queue
 * from queue notes, curated library overviews, Greatest Books premises, or descriptions.
 */
export function resolveBookPremise({
  title,
  author,
  notes,
  matchedNovel,
  fallbackDescription,
  listNote,
}: ResolveBookPremiseInput): string | null {
  const cleanedNote = cleanImportQueueNote(notes);
  if (cleanedNote && isMeaningfulImportQueueNote(cleanedNote)) {
    return cleanedNote;
  }

  if (matchedNovel) {
    const quick = getQuickBookOverview(
      matchedNovel.id,
      matchedNovel.description,
      notes,
    )?.trim();
    if (quick) return quick;
  }

  const listPremise = lookupGreatestBooksListPremise(title, author || '')?.trim();
  if (listPremise) {
    return listPremise;
  }

  const cleanedFallback = cleanImportQueueNote(fallbackDescription);
  if (cleanedFallback) {
    return cleanedFallback;
  }

  const trimmedDesc = matchedNovel?.description?.trim();
  if (trimmedDesc) {
    return trimmedDesc;
  }

  const cleanedListNote = cleanImportQueueNote(listNote);
  if (cleanedListNote) {
    return cleanedListNote;
  }

  if (cleanedNote) {
    return cleanedNote;
  }

  return null;
}

interface AnchorRect {
  left: number;
  top: number;
  bottom: number;
  width: number;
}

export interface BookPremiseTooltipProps {
  premise?: string | null;
  isDarkMode: boolean;
  className?: string;
  children: React.ReactNode;
}

export const BookPremiseTooltip: React.FC<BookPremiseTooltipProps> = ({
  premise,
  isDarkMode,
  className,
  children,
}) => {
  const trimmedPremise = premise?.trim() || '';
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const showTimerRef = useRef<number | null>(null);

  const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    ready: boolean;
  }>({ left: 0, top: 0, ready: false });

  const clearTimer = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  const handleOpen = useCallback(() => {
    if (!trimmedPremise || typeof window === 'undefined') return;
    clearTimer();
    showTimerRef.current = window.setTimeout(() => {
      showTimerRef.current = null;
      const el = triggerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      setCoords({ left: rect.left, top: rect.bottom + 8, ready: false });
      setAnchorRect({
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
      });
    }, 140);
  }, [trimmedPremise, clearTimer]);

  const handleClose = useCallback(() => {
    clearTimer();
    setAnchorRect(null);
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      clearTimer();
    };
  }, [clearTimer]);

  useEffect(() => {
    if (!anchorRect || typeof window === 'undefined') return;
    const dismiss = () => {
      setAnchorRect(null);
    };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [anchorRect]);

  useLayoutEffect(() => {
    if (!anchorRect || !tooltipRef.current || typeof window === 'undefined') return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const edgePad = 12;
    const gap = 8;
    const rect = tooltipRef.current.getBoundingClientRect();

    const preferredLeft = anchorRect.left;
    const left = Math.max(
      edgePad,
      Math.min(vw - rect.width - edgePad, preferredLeft),
    );

    const spaceAbove = anchorRect.top - edgePad;
    const spaceBelow = vh - anchorRect.bottom - edgePad;
    const canPlaceAbove = spaceAbove >= rect.height + gap;
    const canPlaceBelow = spaceBelow >= rect.height + gap;
    const placeAbove =
      canPlaceAbove || (!canPlaceBelow && spaceAbove >= spaceBelow);

    const top = placeAbove
      ? Math.max(edgePad, anchorRect.top - rect.height - gap)
      : Math.min(vh - rect.height - edgePad, anchorRect.bottom + gap);

    setCoords((prev) =>
      prev.left === left && prev.top === top && prev.ready
        ? prev
        : { left, top, ready: true },
    );
  }, [anchorRect, trimmedPremise]);

  if (!trimmedPremise) {
    return <>{children}</>;
  }

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={handleOpen}
        onMouseLeave={handleClose}
        onFocus={handleOpen}
        onBlur={handleClose}
        className={cn(
          'inline-flex max-w-full min-w-0 decoration-dotted underline-offset-4 hover:underline',
          className,
        )}
      >
        {children}
      </span>
      {anchorRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            style={{
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              opacity: coords.ready ? 1 : 0,
            }}
            className={cn(
              'fixed z-[260] pointer-events-none max-w-[340px] min-w-[200px] rounded-lg border px-3 py-2.5 shadow-[0_14px_34px_rgba(0,0,0,0.28)] backdrop-blur-md transition-opacity duration-150',
              isDarkMode
                ? 'bg-[#1a1714]/96 border-[#3d342b] text-[#ece6dd]'
                : 'bg-[#f7efe0]/98 border-[#bda684] text-[#21150c]',
            )}
          >
            <div
              className={cn(
                'text-[10px] font-semibold uppercase tracking-wider mb-1',
                isDarkMode ? 'text-amber-300/85' : 'text-amber-900/80',
              )}
            >
              Premise
            </div>
            <p
              className={cn(
                'text-xs leading-relaxed font-sans',
                isDarkMode ? 'text-[#ddd4c7]' : 'text-[#31261b]',
              )}
            >
              {trimmedPremise}
            </p>
          </div>,
          document.body,
        )}
    </>
  );
};
