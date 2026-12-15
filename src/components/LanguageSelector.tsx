import React from 'react';
import { createPortal } from 'react-dom';
import { Check, Globe } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLanguage } from '../contexts/LanguageContext';
import type { SupportedLanguage } from '../i18n/translations';

export interface LanguageSelectorProps {
  isDarkMode: boolean;
  /** Visual variant: 'header' fits the landing top bar, 'toolbar' fits compact reader toolbars. */
  variant?: 'header' | 'toolbar';
  className?: string;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  isDarkMode,
  variant = 'header',
  className,
}) => {
  const {
    language,
    languageMeta,
    supportedLanguages,
    setLanguage,
    t,
  } = useLanguage();
  const [isOpen, setIsOpen] = React.useState(false);
  const [menuCoords, setMenuCoords] = React.useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  const updateMenuPosition = React.useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 224;
    const margin = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const estimatedHeight = Math.min(390, supportedLanguages.length * 36 + 44);
    const preferredLeft = rect.right - menuWidth;
    const left = Math.max(margin, Math.min(vw - menuWidth - margin, preferredLeft));
    const spaceBelow = vh - rect.bottom - margin;
    const top =
      spaceBelow >= estimatedHeight || spaceBelow >= rect.top - margin
        ? rect.bottom + 6
        : Math.max(margin, rect.top - estimatedHeight - 6);
    setMenuCoords({ top, left, width: menuWidth });
  }, [supportedLanguages.length]);

  React.useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        (triggerRef.current && target && triggerRef.current.contains(target)) ||
        (menuRef.current && target && menuRef.current.contains(target))
      ) {
        return;
      }
      setIsOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleReposition = () => updateMenuPosition();

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition, { passive: true });
    window.addEventListener('scroll', handleReposition, { passive: true, capture: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, { capture: true });
    };
  }, [isOpen, updateMenuPosition]);

  const handleSelect = (code: SupportedLanguage) => {
    setLanguage(code);
    setIsOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`${t('language')}: ${languageMeta.nativeName}`}
        title={`${t('chooseLanguage')} (${languageMeta.nativeName})`}
        className={cn(
          variant === 'toolbar'
            ? cn(
                'h-7 px-2 rounded-none border text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors inline-flex items-center gap-1',
                isOpen
                  ? isDarkMode
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                    : 'border-[#9c7840] bg-[#cfb282] text-[#5c3d14]'
                  : isDarkMode
                    ? 'border-[#332b23] bg-[#1b1714] text-[#b8afa2] hover:text-white hover:bg-[#28221c]'
                    : 'light-vellum-btn',
              )
            : cn(
                'h-8 sm:h-9 px-2 rounded-md inline-flex items-center justify-center gap-1 text-[11px] font-sans font-semibold transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600',
                isOpen
                  ? isDarkMode
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-[#d9c6a8] text-[#241910]'
                  : isDarkMode
                    ? 'text-slate-300 hover:text-slate-100 hover:bg-white/10'
                    : 'text-[#3d2817] hover:text-[#241910] hover:bg-[#d9c6a8]',
              ),
          className,
        )}
      >
        <Globe className={variant === 'toolbar' ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        <span className="tracking-wide">{languageMeta.shortLabel}</span>
      </button>

      {isOpen &&
        menuCoords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={t('chooseLanguage')}
            style={{
              top: menuCoords.top,
              left: menuCoords.left,
              width: menuCoords.width,
            }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'fixed z-[130] rounded-xl border shadow-2xl overflow-hidden font-sans animate-in fade-in-0 zoom-in-95 duration-120',
              isDarkMode
                ? 'bg-[#191613] border-[#3d342b] text-[#ece6dd]'
                : 'bg-[#f4e8d2] border-[#a5865d] text-[#21150c]',
            )}
          >
            <div
              className={cn(
                'px-3 py-2 border-b text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5',
                isDarkMode
                  ? 'bg-[#1f1a16] border-[#352c23] text-[#a89b8b]'
                  : 'bg-[#e6d5b8] border-[#c3a67c] text-[#5e4429]',
              )}
            >
              <Globe className="w-3.5 h-3.5 shrink-0 opacity-80" />
              <span>{t('language')}</span>
            </div>
            <div className="max-h-80 overflow-y-auto py-1">
              {supportedLanguages.map((item) => {
                const isSelected = item.code === language;
                return (
                  <button
                    key={item.code}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(item.code)}
                    className={cn(
                      'w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer',
                      isSelected
                        ? isDarkMode
                          ? 'bg-amber-500/20 text-amber-300 font-semibold'
                          : 'bg-[#d9c19a] text-[#3d230a] font-semibold'
                        : isDarkMode
                          ? 'hover:bg-white/10 text-[#e6dfd4]'
                          : 'hover:bg-[#e8d7ba] text-[#26180d]',
                    )}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={cn(
                          'inline-flex items-center justify-center min-w-[26px] px-1 py-0.5 rounded text-[10px] font-mono uppercase',
                          isSelected
                            ? isDarkMode
                              ? 'bg-amber-500/30 text-amber-200'
                              : 'bg-[#9c641d]/20 text-[#5c360b]'
                            : isDarkMode
                              ? 'bg-white/5 text-[#a89b8b]'
                              : 'bg-black/5 text-[#664b2e]',
                        )}
                      >
                        {item.code}
                      </span>
                      <span className="truncate">{item.nativeName}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {item.code !== 'en' && (
                        <span
                          className={cn(
                            'text-[10px]',
                            isDarkMode ? 'text-[#8e8273]' : 'text-[#735739]',
                          )}
                        >
                          {item.englishName}
                        </span>
                      )}
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
