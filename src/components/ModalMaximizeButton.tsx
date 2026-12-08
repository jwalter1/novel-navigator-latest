import React, { useCallback, useEffect, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

export function useModalMaximize(isOpen: boolean = true) {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setIsMaximized(false);
    }
  }, [isOpen]);

  const toggleMaximize = useCallback(() => {
    setIsMaximized((prev) => !prev);
  }, []);

  return {
    isMaximized,
    setIsMaximized,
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
