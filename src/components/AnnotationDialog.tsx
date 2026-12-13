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
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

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
          'w-full max-w-lg max-h-[var(--modal-safe-max-h)] overflow-y-auto p-5 sm:p-6 rounded-xl shadow-2xl border flex flex-col',
          isDarkMode
            ? 'bg-[#191613] border-[#3d342b] text-[#ece6dd]'
            : 'bg-[#faf6ee] border-[#ddd0bc] text-[#2a1f14]',
          isMaximized && 'modal-maximized-panel',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4 shrink-0">
          <div className="flex items-center gap-2.5">
            {mode === 'bookmark' ? (
              <BookmarkIcon className={cn('w-5 h-5 shrink-0', isDarkMode ? 'text-amber-500' : 'text-[#9a631f]')} />
            ) : (
              <Highlighter className={cn('w-5 h-5 shrink-0', isDarkMode ? 'text-amber-400' : 'text-[#9a631f]')} />
            )}
            <div>
              <h2 className="text-lg font-bold font-serif leading-tight">{titleText}</h2>
              <p className={cn('text-xs mt-0.5', isDarkMode ? 'text-[#a89b8b]' : 'text-[#6d5943]')}>
                {chapterTitle} · {sceneTitle}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0 -mr-1 -mt-1">
            <ModalMaximizeButton
              isMaximized={isMaximized}
              onToggle={toggleMaximize}
              className={cn(
                'h-8 w-8 rounded-md',
                isDarkMode
                  ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                  : 'text-[#6b5640] hover:text-[#2a1f14] hover:bg-[#ebe0ce]',
              )}
              iconClassName="w-3.5 h-3.5"
            />
            <ModalCloseButton
              onClick={onClose}
              isDarkMode={isDarkMode}
              ariaLabel="Close dialog"
            />
          </div>
        </div>

        <div
          className={cn(
            'mb-4 pl-3 py-1.5 pr-2.5 rounded-r-md border-l-2 text-xs italic font-serif leading-relaxed shrink-0',
            !isMaximized && 'line-clamp-3',
            isDarkMode
              ? 'border-amber-500/70 bg-[#211c17]/60 text-[#d8cfc2]'
              : 'border-[#b87d32] bg-[#f3ece0] text-[#3d2e1e]',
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
                  isDarkMode ? 'text-[#cfc3b3]' : 'text-[#4a3723]',
                )}
              >
                <StickyNote className={cn('w-3.5 h-3.5', isDarkMode ? 'text-amber-500' : 'text-[#9a631f]')} />
                Custom Note (optional)
              </label>
              <span className={cn('text-[10px] tabular-nums', isDarkMode ? 'text-[#9c8e7e]' : 'text-[#7d6852]')}>
                {note.length}/2000
              </span>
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
                'w-full rounded-lg border px-3 py-2 text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-amber-600 resize-y',
                isMaximized && 'flex-1 min-h-[200px]',
                isDarkMode
                  ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#786c5e]'
                  : 'bg-[#fcfaf5] border-[#d8cab4] text-[#2a1f14] placeholder:text-[#8d765c]',
              )}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="annotation-tag-input"
                className={cn(
                  'text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5',
                  isDarkMode ? 'text-[#cfc3b3]' : 'text-[#4a3723]',
                )}
              >
                <Tag className={cn('w-3.5 h-3.5', isDarkMode ? 'text-amber-500' : 'text-[#9a631f]')} />
                Tags (optional)
              </label>
              <span className={cn('text-[10px] tabular-nums', isDarkMode ? 'text-[#9c8e7e]' : 'text-[#7d6852]')}>
                {tags.length}/10
              </span>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs border font-sans',
                      isDarkMode
                        ? 'bg-[#2a231c] border-[#4a3e34] text-[#e5dccf]'
                        : 'bg-[#f2e9da] border-[#d6c6ad] text-[#3d2e1e]',
                    )}
                  >
                    <span>#{tag}</span>
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      className={cn(
                        'cursor-pointer ml-0.5 transition-colors',
                        isDarkMode ? 'text-[#9c8e7e] hover:text-red-400' : 'text-[#7d6852] hover:text-[#9b352c]',
                      )}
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
                  'h-8.5 text-xs rounded-lg',
                  isDarkMode
                    ? 'bg-[#211c18] border-[#3d342b] text-[#ece6dd] placeholder:text-[#786c5e]'
                    : 'bg-[#fcfaf5] border-[#d8cab4] text-[#2a1f14] placeholder:text-[#8d765c]',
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
                  'h-8.5 px-2.5 text-xs whitespace-nowrap shrink-0 cursor-pointer rounded-lg',
                  isDarkMode
                    ? 'border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f]'
                    : 'border-[#d6c6ad] bg-[#f3ece0] text-[#2a1f14] hover:bg-[#e8dcc8]',
                )}
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Add
              </Button>
            </div>

            {remainingSuggestions.length > 0 && tags.length < 10 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className={cn('text-[10px] mr-0.5', isDarkMode ? 'text-[#9c8e7e]' : 'text-[#7d6852]')}>
                  Quick tags:
                </span>
                {remainingSuggestions.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => addTags(tag)}
                    className={cn(
                      'text-[11px] px-1.5 py-0.5 rounded border transition-colors cursor-pointer',
                      isDarkMode
                        ? 'border-[#3a3128] text-[#bfb3a2] hover:border-amber-500/60 hover:text-amber-300'
                        : 'border-[#d8cab4] bg-[#f5efe4] text-[#5c4936] hover:border-[#b87d32] hover:text-[#8a5214]',
                    )}
                  >
                    +{tag}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div
            className={cn(
              'flex items-center justify-between gap-2 pt-3 border-t',
              isDarkMode ? 'border-[#2e2620]' : 'border-[#dfd2be]',
            )}
          >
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
                  className={cn(
                    'text-xs px-2 h-8 cursor-pointer whitespace-nowrap',
                    isDarkMode
                      ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                      : 'text-[#6d5943] hover:text-[#2a1f14] hover:bg-[#efe6d6]',
                  )}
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
                className={cn(
                  'h-8 px-3 text-xs whitespace-nowrap cursor-pointer',
                  isDarkMode
                    ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                    : 'text-[#5c4936] hover:text-[#2a1f14] hover:bg-[#efe6d6]',
                )}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSaving}
                className={cn(
                  'h-8 px-4 text-xs font-semibold whitespace-nowrap cursor-pointer',
                  isDarkMode
                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                    : 'bg-[#3b2817] text-[#faf6ee] hover:bg-[#523820]',
                )}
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
