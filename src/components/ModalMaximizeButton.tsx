import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

export const MOBILE_MODAL_MEDIA_QUERY = '(max-width: 767px)';

export function isMobileModalViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_MODAL_MEDIA_QUERY).matches;
}

function subscribeToMobileModalViewport(
  onChange: (isMobile: boolean) => void,
): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(MOBILE_MODAL_MEDIA_QUERY);
  const handleChange = (event: MediaQueryListEvent) => {
    onChange(event.matches);
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }
  // Legacy Safari fallback
  mql.addListener(handleChange);
  return () => mql.removeListener(handleChange);
}

export function useModalMaximize(isOpen: boolean = true) {
  const [isMaximized, setIsMaximizedState] = useState<boolean>(() =>
    isOpen ? isMobileModalViewport() : false,
  );
  const userToggledRef = useRef(false);

  useEffect(() => {
    userToggledRef.current = false;
    setIsMaximizedState(isOpen ? isMobileModalViewport() : false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    return subscribeToMobileModalViewport((isMobile) => {
      if (!userToggledRef.current) {
        setIsMaximizedState(isMobile);
      }
    });
  }, [isOpen]);

  const setIsMaximized = useCallback((value: React.SetStateAction<boolean>) => {
    userToggledRef.current = true;
    setIsMaximizedState(value);
  }, []);

  const toggleMaximize = useCallback(() => {
    userToggledRef.current = true;
    setIsMaximizedState((prev) => !prev);
  }, []);

  return {
    isMaximized,
    setIsMaximized,
    toggleMaximize,
  };
}

export function useModalMaximizeMap<K extends string>(keys: readonly K[]) {
  const keysRef = useRef(keys);
  keysRef.current = keys;

  const [maximizedMap, setMaximizedMap] = useState<Record<K, boolean>>(() => {
    const defaultMaximized = isMobileModalViewport();
    const initial = {} as Record<K, boolean>;
    for (const key of keys) {
      initial[key] = defaultMaximized;
    }
    return initial;
  });
  const toggledKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return subscribeToMobileModalViewport((isMobile) => {
      setMaximizedMap((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const key of keysRef.current) {
          if (!toggledKeysRef.current.has(key) && next[key] !== isMobile) {
            next[key] = isMobile;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });
  }, []);

  const toggleMaximize = useCallback((modalKey: string) => {
    toggledKeysRef.current.add(modalKey);
    setMaximizedMap((prev) => {
      const current =
        modalKey in prev
          ? prev[modalKey as K]
          : isMobileModalViewport();
      return {
        ...prev,
        [modalKey]: !current,
      };
    });
  }, []);

  return {
    maximizedMap,
    toggleMaximize,
  };
}

interface ModalMaximizeButtonProps {
  isMaximized: boolean;
  onToggle: () => void;
  className?: string;
  iconClassName?: string;
  title?: string;
}

export const ModalMaximizeButton: React.FC<ModalMaximizeButtonProps> = ({
  isMaximized,
  onToggle,
  className,
  iconClassName,
  title,
}) => {
  const label = title ?? (isMaximized ? 'Restore window size' : 'Maximize window');
  const buttonClasses = [
    'inline-flex items-center justify-center transition-colors cursor-pointer shrink-0',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  const iconClasses = ['w-4 h-4', iconClassName].filter(Boolean).join(' ');

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={buttonClasses}
      aria-label={label}
      aria-pressed={isMaximized}
      title={label}
    >
      {isMaximized ? (
        <Minimize2 className={iconClasses} />
      ) : (
        <Maximize2 className={iconClasses} />
      )}
    </button>
  );
};
