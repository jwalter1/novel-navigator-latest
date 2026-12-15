import React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

const TOOLTIP_MAX_WIDTH = 380;
const VIEWPORT_MARGIN = 12;

interface TooltipAnchor {
  left: number;
  top: number;
  maxWidth: number;
  placement: 'above' | 'below';
}

export interface TruncatedBlurbTooltipProps {
  /** Complete untruncated text displayed in the tooltip when clamped or ending in "...". */
  fullText: string;
  /** Optional secondary attribution or metadata line shown below fullText. */
  subText?: string;
  /** Render fullText in editorial italic serif (for quotes). */
  serifItalic?: boolean;
  /** Force tooltip eligibility even when CSS box does not overflow (e.g. pre-sliced lists or pre-truncated strings). */
  forceTruncated?: boolean;
  /** Suppress tooltip (e.g. while a flip card is facing front). */
  disabled?: boolean;
  isDarkMode: boolean;
  as?: 'p' | 'div' | 'span' | 'blockquote';
  className?: string;
  children: React.ReactNode;
}

export function textEndsWithEllipsis(raw: string): boolean {
  return /(?:\.{3}|…)\s*["”’')\]]*$/.test(raw.trim());
}

export function isElementVisuallyTruncated(el: HTMLElement): boolean {
  if (
    el.dataset.blurbTruncated === 'true' ||
    el.scrollHeight > el.clientHeight + 1 ||
    el.scrollWidth > el.clientWidth + 1
  ) {
    return true;
  }
  const clampedChild = el.querySelector<HTMLElement>('[data-blurb-clamp="true"]');
  if (
    clampedChild &&
    (clampedChild.dataset.blurbTruncated === 'true' ||
      clampedChild.scrollHeight > clampedChild.clientHeight + 1 ||
      clampedChild.scrollWidth > clampedChild.clientWidth + 1)
  ) {
    return true;
  }
  return false;
}

export const TruncatedBlurbTooltip: React.FC<TruncatedBlurbTooltipProps> = ({
  fullText,
  subText,
  serifItalic = false,
  forceTruncated = false,
  disabled = false,
  isDarkMode,
  as = 'p',
  className,
  children,
}) => {
  const [anchor, setAnchor] = React.useState<TooltipAnchor | null>(null);

  React.useEffect(() => {
    if (disabled) {
      setAnchor(null);
    }
  }, [disabled]);

  React.useEffect(() => {
    if (!anchor) return;
    const dismiss = () => setAnchor(null);
    window.addEventListener('scroll', dismiss, { passive: true, capture: true });
    window.addEventListener('resize', dismiss, { passive: true });
    return () => {
      window.removeEventListener('scroll', dismiss, { capture: true });
      window.removeEventListener('resize', dismiss);
    };
  }, [anchor]);

  const handleMouseEnter = React.useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (disabled || !fullText.trim()) return;
      const el = e.currentTarget;
      const truncated =
        forceTruncated ||
        isElementVisuallyTruncated(el) ||
        textEndsWithEllipsis(el.textContent || '');
      if (!truncated) return;

      const rect = el.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 6) return;

      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const popupWidth = Math.min(TOOLTIP_MAX_WIDTH, Math.max(220, viewportW - VIEWPORT_MARGIN * 2));
      const totalChars = fullText.length + (subText?.length || 0);
      const estimatedLines = Math.max(2, Math.ceil(totalChars / 52));
      const estimatedHeight = Math.min(viewportH * 0.65, 44 + estimatedLines * 18);

      const desiredLeft = rect.left + rect.width / 2 - popupWidth / 2;
      const clampedLeft = Math.max(
        VIEWPORT_MARGIN,
        Math.min(viewportW - popupWidth - VIEWPORT_MARGIN, desiredLeft),
      );

      const spaceAbove = rect.top - VIEWPORT_MARGIN;
      const spaceBelow = viewportH - rect.bottom - VIEWPORT_MARGIN;
      const showAbove = spaceAbove >= estimatedHeight || spaceAbove >= spaceBelow;

      setAnchor({
        left: clampedLeft,
        top: showAbove ? rect.top - 8 : rect.bottom + 8,
        maxWidth: popupWidth,
        placement: showAbove ? 'above' : 'below',
      });
    },
    [disabled, fullText, subText, forceTruncated],
  );

  const handleMouseLeave = React.useCallback(() => {
    setAnchor(null);
  }, []);

  const Tag = as;

  return (
    <>
      <Tag
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={className}
      >
        {children}
      </Tag>

      {anchor &&
        !disabled &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              left: anchor.left,
              top: anchor.top,
              width: anchor.maxWidth,
              transform:
                anchor.placement === 'above' ? 'translateY(-100%)' : 'translateY(0)',
            }}
            className={cn(
              'pointer-events-none fixed z-[110] rounded-lg border px-3.5 py-2.5 shadow-2xl animate-in fade-in-0 zoom-in-95 duration-150',
              isDarkMode
                ? 'bg-[#1b1714]/98 border-[#473c31] text-[#f3ebde]'
                : 'bg-[#faf4e8]/98 border-[#b59364]/85 text-[#1f140b]',
            )}
          >
            <p
              className={cn(
                serifItalic
                  ? 'font-serif italic text-[14.5px] leading-[1.38]'
                  : 'font-sans text-[12.5px] font-medium leading-[1.45]',
                isDarkMode ? 'text-[#f3ebde]' : 'text-[#1f140b]',
              )}
            >
              {fullText}
            </p>
            {subText && (
              <p
                className={cn(
                  'mt-1.5 text-[12px] font-sans leading-[1.48]',
                  isDarkMode ? 'text-amber-300/95' : 'text-[#7c4b14]',
                )}
              >
                {subText}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};
