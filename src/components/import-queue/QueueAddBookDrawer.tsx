import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Check,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { NovelMetadata } from '../../types';
import {
  findDuplicateQueueItem,
  findMatchingLibraryNovel,
  type ImportQueueItem,
} from '../../services/importQueueService';
import { BookPremiseTooltip, resolveBookPremise } from '../BookPremiseTooltip';
import type { BookPickerCandidate } from './importQueueTypes';

export interface QueueAddBookDrawerProps {
  isOpen: boolean;
  prefersReducedMotion: boolean | null;
  isDarkMode: boolean;
  subtleBg: string;
  mutedText: string;
  inputClass: string;
  addSearchInputRef: React.RefObject<HTMLInputElement | null>;
  addSearchQuery: string;
  setAddSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  isSearchingRemoteBooks: boolean;
  addPickerCandidates: BookPickerCandidate[];
  catalogNovels: NovelMetadata[];
  items: ImportQueueItem[];
  addingCandidateKey: string | null;
  handlePickBookToQueue: (candidate: BookPickerCandidate) => Promise<void>;
  onClose: () => void;
  onSelectNovel: (novelId: string) => void;
}

export const QueueAddBookDrawer: React.FC<QueueAddBookDrawerProps> = ({
  isOpen,
  prefersReducedMotion,
  isDarkMode,
  subtleBg,
  mutedText,
  inputClass,
  addSearchInputRef,
  addSearchQuery,
  setAddSearchQuery,
  isSearchingRemoteBooks,
  addPickerCandidates,
  catalogNovels,
  items,
  addingCandidateKey,
  handlePickBookToQueue,
  onClose,
  onSelectNovel,
}) => {
  return (
    <AnimatePresence initial={false}>
      {isOpen && (
        <motion.div
          initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="overflow-hidden shrink-0"
        >
          <div
            className={cn(
              'px-5 py-3.5 border-b space-y-2.5',
              subtleBg,
            )}
          >
            <div className="relative flex items-center">
              <Search
                className={cn(
                  'w-3.5 h-3.5 absolute left-3 pointer-events-none',
                  mutedText,
                )}
              />
              <Input
                ref={addSearchInputRef}
                type="text"
                value={addSearchQuery}
                onChange={(e) => setAddSearchQuery(e.target.value)}
                placeholder="Search any book title or author, or pick a suggestion below…"
                maxLength={140}
                className={cn(inputClass, 'pl-8.5 pr-9 h-9 text-xs')}
              />
              {isSearchingRemoteBooks ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-500 absolute right-3" />
              ) : (
                addSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setAddSearchQuery('')}
                    aria-label="Clear book search"
                    className={cn(
                      'absolute right-2.5 p-0.5 rounded transition-colors cursor-pointer',
                      mutedText,
                      isDarkMode ? 'hover:text-white' : 'hover:text-black',
                    )}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )
              )}
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className={cn('font-medium', mutedText)}>
                {addSearchQuery.trim()
                  ? isSearchingRemoteBooks
                    ? 'Searching curated catalog & Open Library…'
                    : `${addPickerCandidates.length} ${addPickerCandidates.length === 1 ? 'title' : 'titles'} found — click to add`
                  : 'Top recommended titles — pick one directly or type to search any book'}
              </span>
            </div>

            <div
              className={cn(
                'max-h-56 overflow-y-auto rounded-lg border divide-y custom-scrollbar',
                isDarkMode
                  ? 'bg-[#12100d] border-[#2e2822] divide-[#231e19]'
                  : 'bg-[#decaa9] border-[#dfd7ca] divide-[#efeae0]',
              )}
            >
              {addPickerCandidates.length === 0 ? (
                <div className={cn('px-3.5 py-6 text-center text-xs', mutedText)}>
                  {isSearchingRemoteBooks
                    ? 'Looking up titles…'
                    : addSearchQuery.trim().length === 1
                      ? 'Type one more character to search Open Library…'
                      : 'No matching titles found. Try a different book title or author.'}
                </div>
              ) : (
                addPickerCandidates.map((candidate) => {
                  const matchedInLibrary = findMatchingLibraryNovel(
                    candidate.title,
                    candidate.author,
                    catalogNovels,
                  );
                  const alreadyQueued = findDuplicateQueueItem(
                    candidate.title,
                    candidate.author,
                    items,
                  );
                  const isAddingThis = addingCandidateKey === candidate.key;

                  return (
                    <div
                      key={candidate.key}
                      className={cn(
                        'px-3 py-2 flex items-center justify-between gap-3 transition-colors',
                        isDarkMode
                          ? 'hover:bg-[#1c1814]'
                          : 'hover:bg-[#efe2cc]',
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <BookPremiseTooltip
                            premise={resolveBookPremise({
                              title: candidate.title,
                              author: candidate.author,
                              notes: candidate.notes,
                              matchedNovel: matchedInLibrary,
                            })}
                            isDarkMode={isDarkMode}
                          >
                            <span className="font-serif font-bold text-[13px] leading-snug truncate">
                              {candidate.title}
                            </span>
                          </BookPremiseTooltip>
                          {candidate.year && (
                            <span className={cn('text-[11px] tabular-nums shrink-0', mutedText)}>
                              {candidate.year}
                            </span>
                          )}
                        </div>
                        <div className={cn('text-[11px] truncate', mutedText)}>
                          <span className={isDarkMode ? 'text-[#cfc6ba]' : 'text-[#3c362e]'}>
                            {candidate.author}
                          </span>
                          {candidate.greatestBooksScore !== null && (
                            <>
                              {' · '}
                              <span
                                className={cn(
                                  'font-semibold',
                                  isDarkMode ? 'text-amber-300' : 'text-amber-800',
                                )}
                              >
                                Greatest Books {candidate.greatestBooksScore}
                              </span>
                            </>
                          )}
                          {candidate.genre && (
                            <>
                              {' · '}
                              <span>{candidate.genre}</span>
                            </>
                          )}
                          {candidate.sourceUrl && (
                            <>
                              {' · '}
                              <span>Public Domain</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0">
                        {matchedInLibrary ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              onClose();
                              onSelectNovel(matchedInLibrary.id);
                            }}
                            className={cn(
                              'h-7 px-2.5 text-[11px] font-semibold rounded-md gap-1 cursor-pointer',
                              isDarkMode
                                ? 'bg-emerald-950/35 border-emerald-700/50 text-emerald-300 hover:bg-emerald-950/60'
                                : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100',
                            )}
                          >
                            <span>In Library</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </Button>
                        ) : alreadyQueued ? (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 px-2.5 h-7 rounded-md text-[11px] font-medium',
                              isDarkMode
                                ? 'text-emerald-300 bg-emerald-950/30'
                                : 'text-emerald-800 bg-emerald-50',
                            )}
                          >
                            <Check className="w-3 h-3" />
                            <span>Queued</span>
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            disabled={isAddingThis}
                            onClick={() => void handlePickBookToQueue(candidate)}
                            className="h-7 px-2.5 text-[11px] font-semibold rounded-md bg-amber-600 hover:bg-amber-700 text-white gap-1 cursor-pointer"
                          >
                            {isAddingThis ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Plus className="w-3 h-3" />
                            )}
                            <span>Add</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
