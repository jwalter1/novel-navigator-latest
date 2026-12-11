import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bookmark as BookmarkIcon,
  Highlighter,
  X,
  Tag,
  StickyNote,
  Plus,
  Check,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

interface AnnotationDialogProps {
  isOpen: boolean;
  mode: 'bookmark' | 'highlight';
  isExisting?: boolean;
  chapterTitle: string;
  sceneTitle: string;
  excerptText: string;
  initialNote?: string;
  initialTags?: string[];
  suggestedTags?: string[];
  isDarkMode?: boolean;
  onClose: () => void;
  onSave: (note?: string, tags?: string[]) => Promise<void>;
  onViewAll?: () => void;
}

const EMPTY_TAGS: string[] = [];

export function AnnotationDialog({
  isOpen,
  mode,
  isExisting = false,
  chapterTitle,
  sceneTitle,
  excerptText,
  initialNote = '',
  initialTags = EMPTY_TAGS,
  suggestedTags = EMPTY_TAGS,
  isDarkMode = true,
  onClose,
  onSave,
  onViewAll,
}: AnnotationDialogProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [note, setNote] = useState(initialNote);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [tagInput, setTagInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const initialTagsKey = initialTags.join('\u0000');

  useEffect(() => {
    if (isOpen) {
      setNote(initialNote || '');
      setTags(initialTagsKey ? initialTagsKey.split('\u0000') : []);
      setTagInput('');
      setIsSaving(false);
    }
  }, [isOpen, initialNote, initialTagsKey]);

  if (!isOpen) return null;

  const addTags = (raw: string) => {
    const parts = raw
      .split(',')
      .map((s) => s.trim().replace(/^#+/, '').trim().slice(0, 40))
      .filter(Boolean);
    if (parts.length === 0) return;

    setTags((prev) => {
      const next = [...prev];
      const existingLower = new Set(next.map((t) => t.toLowerCase()));
      for (const p of parts) {
        if (next.length >= 10) break;
        if (!existingLower.has(p.toLowerCase())) {
          existingLower.add(p.toLowerCase());
          next.push(p);
        }
      }
      return next;
    });
  };

  const removeTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      const pendingTag = tagInput.trim().replace(/^#+/, '').trim().slice(0, 40);
      const finalTags = [...tags];
      if (
        pendingTag &&
        finalTags.length < 10 &&
        !finalTags.some((t) => t.toLowerCase() === pendingTag.toLowerCase())
      ) {
        finalTags.push(pendingTag);
      }
      await onSave(note, finalTags);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const remainingSuggestions = suggestedTags
    .filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase()))
    .slice(0, 8);

  const titleText =
    mode === 'bookmark'
      ? isExisting
        ? 'Edit Bookmark Note & Tags'
        : 'Save Bookmark'
      : isExisting
        ? 'Edit Highlight Note & Tags'
        : 'Highlight with Note & Tags';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      data-anchored-dropdown-ignore="true"
      className={cn(
        'fixed inset-0 z-[150] flex items-center justify-center modal-safe-backdrop bg-black/55 backdrop-blur-sm',
        isMaximized && 'modal-maximized-backdrop',
      )}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={onClose}
    >
      <Card
        className={cn(
          'w-full max-w-lg max-h-[var(--modal-safe-max-h)] overflow-y-auto p-6 rounded-xl shadow-2xl border flex flex-col',
          isDarkMode
            ? 'bg-[#191613] border-[#3d342b] text-[#ece6dd]'
            : 'bg-[#decaa9] border-[#96784e] text-[#21150c]',
          isMaximized && 'modal-maximized-panel',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4 shrink-0">
          <div className="flex items-center gap-2.5">
            {mode === 'bookmark' ? (
              <BookmarkIcon className="w-5 h-5 text-amber-600 shrink-0" />
            ) : (
              <Highlighter className="w-5 h-5 text-amber-500 shrink-0" />
            )}
            <div>
              <h2 className="text-lg font-bold font-serif leading-tight">{titleText}</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                {chapterTitle} · {sceneTitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0 -mr-2 -mt-1">
            <ModalMaximizeButton
              isMaximized={isMaximized}
              onToggle={toggleMaximize}
              className="h-8 w-8 rounded-md text-gray-400 hover:text-[#241910] hover:bg-black/5 dark:hover:text-white dark:hover:bg-white/10"
              iconClassName="w-3.5 h-3.5"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="text-gray-400 hover:text-[#241910] dark:hover:text-white cursor-pointer"
              onClick={onClose}
              aria-label="Close dialog"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div
          className={cn(
            'mb-4 pl-3 border-l-2 border-amber-500/70 text-xs italic font-serif leading-relaxed shrink-0',
            !isMaximized && 'line-clamp-3',
            isDarkMode ? 'text-[#d8cfc2]' : 'text-gray-700',
          )}
        >
          "{excerptText}"
        </div>

        <form onSubmit={handleSubmit} className={cn('space-y-4', isMaximized && 'flex-1 flex flex-col min-h-0')}>
          <div className={cn(isMaximized && 'flex-1 flex flex-col min-h-0')}>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="annotation-note-input"
                className={cn(
                  'text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5',
                  isDarkMode ? 'text-[#cfc3b3]' : 'text-[#3d2817]',
                )}
              >
                <StickyNote className="w-3.5 h-3.5 text-amber-600" />
                Custom Note (optional)
              </label>
              <span className="text-[10px] text-gray-400 tabular-nums">{note.length}/2000</span>
            </div>
            <textarea
              id="annotation-note-input"
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 2000))}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              rows={isMaximized ? 10 : 3}
              placeholder="Add personal notes, character observations, or context..."
              className={cn(
                'w-full rounded-md border px-3 py-2 text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-amber-600 resize-y',
                isMaximized && 'flex-1 min-h-[200px]',
                isDarkMode
                  ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#786c5e]'
                  : 'bg-[#decaa9] border-[#96784e] text-[#21150c] placeholder:text-gray-400',
              )}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="annotation-tag-input"
                className={cn(
                  'text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5',
                  isDarkMode ? 'text-[#cfc3b3]' : 'text-[#3d2817]',
                )}
              >
                <Tag className="w-3.5 h-3.5 text-amber-600" />
                Tags (optional)
              </label>
              <span className="text-[10px] text-gray-400 tabular-nums">{tags.length}/10</span>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs border font-sans',
                      isDarkMode
                        ? 'bg-[#2a231c] border-[#4a3e34] text-[#e5dccf]'
                        : 'bg-[#decaa9] border-[#96784e] text-[#3d3225]',
                    )}
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      className="text-gray-400 hover:text-red-500 cursor-pointer ml-0.5"
                      aria-label={`Remove tag ${tag}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex gap-2">
              <Input
                id="annotation-tag-input"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    if (tagInput.trim()) {
                      addTags(tagInput);
                      setTagInput('');
                    }
                  }
                }}
                placeholder="e.g. motif, character, favorite quote..."
                disabled={tags.length >= 10}
                className={cn(
                  'h-8 text-xs',
                  isDarkMode
                    ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd]'
                    : 'bg-[#decaa9] border-[#96784e] text-[#21150c]',
                )}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!tagInput.trim() || tags.length >= 10}
                onClick={() => {
                  addTags(tagInput);
                  setTagInput('');
                }}
                className={cn(
                  'h-8 px-2.5 text-xs whitespace-nowrap shrink-0 cursor-pointer',
                  isDarkMode
                    ? 'border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f]'
                    : 'border-[#96784e] bg-[#decaa9] text-[#21150c] hover:bg-[#f1e9dd]',
                )}
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Add
              </Button>
            </div>

            {remainingSuggestions.length > 0 && tags.length < 10 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] text-gray-400 mr-0.5">Quick tags:</span>
                {remainingSuggestions.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => addTags(tag)}
                    className={cn(
                      'text-[11px] px-1.5 py-0.5 rounded border transition-colors cursor-pointer',
                      isDarkMode
                        ? 'border-[#3a3128] text-[#bfb3a2] hover:border-amber-500/60 hover:text-amber-300'
                        : 'border-[#ded2c2] text-[#6b5d4d] hover:border-amber-600 hover:text-amber-800',
                    )}
                  >
                    +{tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e8ded1] dark:border-[#2e2620]">
            <div>
              {onViewAll && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onViewAll();
                  }}
                  className="text-xs px-2 h-8 text-stone-600 dark:text-stone-400 hover:text-[#241910] dark:hover:text-white cursor-pointer whitespace-nowrap"
                >
                  View All Saved
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
                disabled={isSaving}
                className="h-8 px-3 text-xs whitespace-nowrap cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSaving}
                className="h-8 px-4 text-xs font-semibold bg-[#2c241a] dark:bg-amber-600 text-white hover:bg-[#4a3e34] dark:hover:bg-amber-700 whitespace-nowrap cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <Check className="w-3.5 h-3.5 mr-1.5" />
                )}
                {isExisting ? 'Update' : mode === 'bookmark' ? 'Save Bookmark' : 'Save Highlight'}
              </Button>
            </div>
          </div>
        </form>
      </Card>
    </motion.div>
  );
}
