import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { shouldAutoFocusDropdownInput } from "../../lib/platform";

export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  group?: string;
  searchText?: string;
}

export interface AdminSearchableSelectProps {
  id?: string;
  value: string;
  options: SearchableSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  emptyText?: string;
  className?: string;
  triggerClassName?: string;
  menuMinWidth?: number;
  align?: "left" | "right";
}

export function AdminSearchableSelect({
  id,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  ariaLabel,
  emptyText = "No matching options.",
  className,
  triggerClassName,
  menuMinWidth = 240,
  align = "left",
}: AdminSearchableSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return options;
    const tokens = trimmed.split(/\s+/).filter(Boolean);
    return options.filter((opt) => {
      const haystack = [
        opt.label,
        opt.sublabel || "",
        opt.group || "",
        opt.searchText || "",
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [options, query]);

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = Math.min(
      Math.max(rect.width, menuMinWidth),
      viewportW - 16,
    );

    let left = align === "right" ? rect.right - width : rect.left;
    if (left + width > viewportW - 8) {
      left = Math.max(8, viewportW - width - 8);
    }
    if (left < 8) {
      left = 8;
    }

    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;

    if (openUpward) {
      setMenuStyle({
        position: "fixed",
        left,
        bottom: viewportH - rect.top + 4,
        width,
        maxHeight: Math.min(320, Math.max(160, spaceAbove)),
      });
    } else {
      setMenuStyle({
        position: "fixed",
        left,
        top: rect.bottom + 4,
        width,
        maxHeight: Math.min(320, Math.max(160, spaceBelow)),
      });
    }
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
  }, [isOpen, filteredOptions.length]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    const currentIdx = options.findIndex((o) => o.value === value);
    setHighlightIndex(currentIdx >= 0 ? currentIdx : 0);

    if (shouldAutoFocusDropdownInput()) {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 10);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent | PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    const handleReposition = () => updateMenuPosition();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, align, menuMinWidth]);

  useEffect(() => {
    if (disabled && isOpen) {
      setIsOpen(false);
    }
  }, [disabled, isOpen]);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightIndex((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightIndex((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filteredOptions[highlightIndex] || filteredOptions[0];
      if (target) {
        handleSelect(target.value);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div className={cn("relative min-w-0", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          "w-full flex items-center justify-between gap-2 text-left text-xs font-semibold text-[#1a1109] dark:text-[#faf4ec] outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors",
          triggerClassName,
        )}
      >
        <span className="truncate">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            "w-3.5 h-3.5 text-[#5c4327] dark:text-[#e6cfb0] shrink-0 transition-transform duration-150",
            isOpen && "rotate-180",
          )}
        />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="z-[350] flex flex-col bg-[#f6efe2] dark:bg-[#1b1714] border border-[#8b7355] dark:border-[#524536] rounded shadow-2xl overflow-hidden"
          >
            <div className="p-2 border-b border-[#d4c0a0] dark:border-[#352c23] bg-[#efe3cd] dark:bg-[#241e19] shrink-0">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[#5c4327] dark:text-[#e6cfb0] absolute left-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightIndex(0);
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                  className="w-full h-8 pl-8 pr-7 text-xs bg-white/90 dark:bg-[#141210] text-[#1a1109] dark:text-[#faf4ec] placeholder:text-[#7a6855] dark:placeholder:text-[#8c7f70] border border-[#96784e]/70 dark:border-[#463b2f] rounded outline-none focus:border-[#6f583c] focus:ring-1 focus:ring-[#8b7355]"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setHighlightIndex(0);
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="absolute right-2 text-[#5c4327] dark:text-[#cfc3b3] hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div
              role="listbox"
              aria-label={ariaLabel || placeholder}
              className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-[#e6d6bc]/70 dark:divide-[#2a231d]"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-5 text-center space-y-1.5">
                  <p className="text-xs text-[#4a3928] dark:text-[#cfc3b3]">
                    {emptyText}
                  </p>
                  {query && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setHighlightIndex(0);
                        searchInputRef.current?.focus();
                      }}
                      className="text-xs font-semibold text-[#5c4327] dark:text-[#f0dfc6] underline cursor-pointer"
                    >
                      Clear search
                    </button>
                  )}
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightIndex;
                  const prevGroup = idx > 0 ? filteredOptions[idx - 1]?.group : undefined;
                  const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);

                  return (
                    <React.Fragment key={`${opt.group || ""}-${opt.value}-${idx}`}>
                      {showGroupHeader && (
                        <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider bg-[#e8dac1] dark:bg-[#141210] text-[#4a341c] dark:text-[#e6cfb0] sticky top-0 z-10 border-b border-[#d4c0a0] dark:border-[#2e261f]">
                          {opt.group}
                        </div>
                      )}
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setHighlightIndex(idx)}
                        onClick={() => handleSelect(opt.value)}
                        className={cn(
                          "w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer",
                          isSelected
                            ? "bg-[#e3d1b2] dark:bg-[#312820] text-[#1a1109] dark:text-[#faf4ec] font-bold"
                            : isHighlighted
                              ? "bg-[#efe3cd] dark:bg-[#26201a] text-[#1a1109] dark:text-[#faf4ec]"
                              : "bg-[#f6efe2] dark:bg-[#1b1714] text-[#1a1109] dark:text-[#faf4ec] hover:bg-[#efe3cd] dark:hover:bg-[#26201a]",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs truncate">{opt.label}</div>
                          {opt.sublabel && (
                            <div className="text-[10px] text-[#5c4a38] dark:text-[#b5a795] truncate">
                              {opt.sublabel}
                            </div>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[#5c4327] dark:text-[#f0dfc6] shrink-0" />
                        )}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
