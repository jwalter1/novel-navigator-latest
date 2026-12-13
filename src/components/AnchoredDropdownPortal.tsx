import React, { useLayoutEffect, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

export type AnchoredDropdownAlign = 'left' | 'center' | 'right';

export interface AnchoredDropdownPortalProps {
  isOpen: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
  /** Desired panel width in pixels; automatically clamped to fit the viewport. */
  preferredWidth?: number;
  /** Horizontal alignment relative to anchorEl before viewport clamping. */
  align?: AnchoredDropdownAlign;
  /** Maximum height cap in pixels (also constrained to 78vh). */
  maxHeightPx?: number;
  /** Vertical gap below the trigger button in pixels. */
  offsetY?: number;
  /** When true, promotes the panel into a full-viewport overlay until un-maximized. */
  isMaximized?: boolean;
  /** Prevent outside-click dismissal while a nested dialog or critical action is active. */
  disableOutsideClick?: boolean;
  /** Accessible attributes for the floating panel. */
  role?: 'dialog' | 'region';
  ariaLabel?: string;
  ariaLabelledBy?: string;
  zIndexClassName?: string;
  className?: string;
  children: React.ReactNode;
}

interface ComputedCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  transformOrigin: string;
}

const VIEWPORT_MARGIN = 12;

function computeAnchorCoords(
  anchorEl: HTMLElement,
  preferredWidth: number,
  align: AnchoredDropdownAlign,
  maxHeightPx: number,
  offsetY: number,
): ComputedCoords {
  const rect = anchorEl.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;

  const width = Math.max(
    280,
    Math.min(preferredWidth, viewportWidth - VIEWPORT_MARGIN * 2),
  );

  let rawLeft: number;
  if (align === 'left') {
    rawLeft = rect.left + scrollX;
  } else if (align === 'right') {
    rawLeft = rect.right + scrollX - width;
  } else {
    rawLeft = rect.left + scrollX + rect.width / 2 - width / 2;
  }

  const minLeft = scrollX + VIEWPORT_MARGIN;
  const maxLeft = Math.max(minLeft, scrollX + viewportWidth - width - VIEWPORT_MARGIN);
  const left = Math.round(Math.max(minLeft, Math.min(rawLeft, maxLeft)));
  const top = Math.round(rect.bottom + scrollY + offsetY);

  const availableBelow = Math.max(360, viewportHeight - rect.bottom - offsetY - 16);
  const maxHeight = Math.round(
    Math.min(maxHeightPx, Math.floor(viewportHeight * 0.8), Math.max(availableBelow, Math.floor(viewportHeight * 0.68))),
  );

  const anchorCenterInPanel = rect.left + scrollX + rect.width / 2 - left;
  const originX = Math.max(16, Math.min(width - 16, Math.round(anchorCenterInPanel)));

  return {
    top,
    left,
    width: Math.round(width),
    maxHeight,
    transformOrigin: `${originX}px top`,
  };
}

export const AnchoredDropdownPortal: React.FC<AnchoredDropdownPortalProps> = ({
  isOpen,
  anchorEl,
  onClose,
  preferredWidth = 760,
  align = 'center',
  maxHeightPx = 700,
  offsetY = 8,
  isMaximized = false,
  disableOutsideClick = false,
  role = 'dialog',
  ariaLabel,
  ariaLabelledBy,
  zIndexClassName = 'z-[115]',
  className,
  children,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropPointerDownRef = useRef(false);
  const [coords, setCoords] = useState<ComputedCoords | null>(() => {
    if (typeof window === 'undefined' || !isOpen || !anchorEl) return null;
    return computeAnchorCoords(anchorEl, preferredWidth, align, maxHeightPx, offsetY);
  });

  useLayoutEffect(() => {
    if (!isOpen || !anchorEl || isMaximized) return;

    const updateCoords = () => {
      if (!anchorEl.isConnected) return;
      const next = computeAnchorCoords(
        anchorEl,
        preferredWidth,
        align,
        maxHeightPx,
        offsetY,
      );
      setCoords((prev) => {
        if (
          prev &&
          Math.abs(prev.top - next.top) < 1 &&
          Math.abs(prev.left - next.left) < 1 &&
          Math.abs(prev.width - next.width) < 1 &&
          Math.abs(prev.maxHeight - next.maxHeight) < 1
        ) {
          return prev;
        }
        return next;
      });
    };

    updateCoords();

    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && panelRef.current?.contains(target)) return;
      updateCoords();
    };

    window.addEventListener('resize', updateCoords);
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', updateCoords);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [isOpen, anchorEl, preferredWidth, align, maxHeightPx, offsetY, isMaximized]);

  useEffect(() => {
    if (!isOpen || isMaximized) return;

    const handlePointerDownOutside = (e: PointerEvent) => {
      if (disableOutsideClick) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      if (
        target instanceof Element &&
        target.closest('[data-anchored-dropdown-ignore="true"]')
      ) {
        return;
      }
      onClose();
    };

    document.addEventListener('pointerdown', handlePointerDownOutside, { capture: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside, { capture: true });
    };
  }, [isOpen, isMaximized, disableOutsideClick, anchorEl, onClose]);

  if (!isOpen || !anchorEl || typeof document === 'undefined') {
    return null;
  }

  if (isMaximized) {
    return createPortal(
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.14 }}
        onPointerDown={(e) => {
          backdropPointerDownRef.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          const startedOnBackdrop = backdropPointerDownRef.current;
          backdropPointerDownRef.current = false;
          if (!disableOutsideClick && startedOnBackdrop && e.target === e.currentTarget) {
            onClose();
          }
        }}
        className="fixed inset-0 z-[150] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm modal-maximized-backdrop overscroll-contain"
      >
        <div
          ref={panelRef}
          role={role}
          aria-modal="true"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          onClick={(e) => e.stopPropagation()}
          className="w-full h-full flex flex-col min-h-0 overscroll-contain"
        >
          {children}
        </div>
      </motion.div>,
      document.body,
    );
  }

  const activeCoords =
    coords ??
    computeAnchorCoords(anchorEl, preferredWidth, align, maxHeightPx, offsetY);

  return createPortal(
    <motion.div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      initial={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: -6, scale: 0.99 }
      }
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={
        prefersReducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: -4, scale: 0.99 }
      }
      transition={{
        duration: prefersReducedMotion ? 0 : 0.14,
        ease: [0.16, 1, 0.3, 1],
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        top: activeCoords.top,
        left: activeCoords.left,
        width: activeCoords.width,
        maxHeight: activeCoords.maxHeight,
        transformOrigin: activeCoords.transformOrigin,
      }}
      className={cn(
        zIndexClassName,
        'flex flex-col min-h-0',
        className,
      )}
    >
      {children}
    </motion.div>,
    document.body,
  );
};
