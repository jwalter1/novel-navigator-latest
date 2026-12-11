import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { History, UserPlus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RegisteredUserProfile } from '../services/adminUsersService';

export interface NewUserAlertBannerProps {
  newUsers: RegisteredUserProfile[];
  isDarkMode?: boolean;
  onViewHistory: (targetUid: string) => void;
  onDismiss: () => void;
}

function formatDetectedTime(iso?: string): string {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'just now';
  if (diffMs < 3_600_000) {
    const mins = Math.max(1, Math.floor(diffMs / 60_000));
    return `${mins}m ago`;
  }
  if (diffMs < 86_400_000) {
    const hrs = Math.max(1, Math.floor(diffMs / 3_600_000));
    return `${hrs}h ago`;
  }
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export const NewUserAlertBanner: React.FC<NewUserAlertBannerProps> = ({
  newUsers,
  isDarkMode = true,
  onViewHistory,
  onDismiss,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const shouldShow = newUsers.length > 0;
  const primaryUser = newUsers[0];
  const visibleUsers = newUsers.slice(0, 3);
  const overflowCount = Math.max(0, newUsers.length - visibleUsers.length);

  return (
    <AnimatePresence>
      {shouldShow && primaryUser && (
        <motion.div
          role="alert"
          aria-live="polite"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }}
          className={cn(
            'fixed top-[max(1rem,calc(env(safe-area-inset-top)+0.5rem))] left-1/2 -translate-x-1/2 z-[145] w-[calc(100vw-2rem)] max-w-md border shadow-2xl px-4 py-3.5 font-sans',
            isDarkMode
              ? 'bg-[#1a1612]/96 border-[#d4a052]/60 text-[#f5efe6] backdrop-blur-md'
              : 'bg-[#dcc7a5]/96 border-[#b88946] text-[#1b1109] backdrop-blur-md',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className={cn(
                  'mt-0.5 w-6 h-6 border flex items-center justify-center shrink-0',
                  isDarkMode
                    ? 'border-[#d4a052]/50 bg-[#d4a052]/15 text-[#e6ba73]'
                    : 'border-[#b88946]/50 bg-[#d2b688] text-[#7a5219]',
                )}
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-serif font-semibold tracking-tight">
                  {newUsers.length === 1
                    ? 'New User Detected'
                    : `${newUsers.length} New Users Detected`}
                </p>

                {newUsers.length === 1 ? (
                  <p
                    className={cn(
                      'text-xs mt-0.5 leading-snug break-words',
                      isDarkMode ? 'text-[#c9bfb1]' : 'text-[#524638]',
                    )}
                  >
                    {primaryUser.displayName ? (
                      <>
                        <span className="font-semibold">{primaryUser.displayName}</span>{' '}
                        <span className="opacity-80">({primaryUser.email})</span>
                      </>
                    ) : (
                      <span className="font-semibold">{primaryUser.email}</span>
                    )}
                    {formatDetectedTime(primaryUser.createdAt || primaryUser.updatedAt) && (
                      <span className="opacity-75">
                        {' '}
                        · {formatDetectedTime(primaryUser.createdAt || primaryUser.updatedAt)}
                      </span>
                    )}
                  </p>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {visibleUsers.map((u) => {
                      const timeLabel = formatDetectedTime(u.createdAt || u.updatedAt);
                      return (
                        <li
                          key={u.uid}
                          className={cn(
                            'flex items-center justify-between gap-2 text-xs',
                            isDarkMode ? 'text-[#c9bfb1]' : 'text-[#524638]',
                          )}
                        >
                          <span className="truncate">
                            <span className="font-semibold">
                              {u.displayName || u.email}
                            </span>
                            {u.displayName && (
                              <span className="opacity-75"> ({u.email})</span>
                            )}
                            {timeLabel && (
                              <span className="opacity-65"> · {timeLabel}</span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => onViewHistory(u.uid)}
                            className={cn(
                              'text-[11px] font-medium underline underline-offset-2 shrink-0 cursor-pointer',
                              isDarkMode
                                ? 'text-[#e6ba73] hover:text-white'
                                : 'text-[#7a5219] hover:text-black',
                            )}
                          >
                            History
                          </button>
                        </li>
                      );
                    })}
                    {overflowCount > 0 && (
                      <li
                        className={cn(
                          'text-[11px] opacity-75',
                          isDarkMode ? 'text-[#b8afa2]' : 'text-[#3d2817]',
                        )}
                      >
                        +{overflowCount} more new{' '}
                        {overflowCount === 1 ? 'user' : 'users'}
                      </li>
                    )}
                  </ul>
                )}

                <div className="flex items-center gap-2 mt-2.5">
                  <button
                    type="button"
                    onClick={() => onViewHistory(primaryUser.uid)}
                    className={cn(
                      'h-7 px-3 text-[11px] font-semibold uppercase tracking-[0.1em] inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                      isDarkMode
                        ? 'bg-[#d4a052] text-[#14110e] hover:bg-[#e3b567]'
                        : 'bg-[#1c1917] text-[#fbf9f5] hover:bg-[#332c25]',
                    )}
                  >
                    <History className="w-3 h-3" aria-hidden="true" />
                    <span>
                      {newUsers.length === 1 ? 'View History' : 'View Latest History'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onDismiss}
                    className={cn(
                      'h-7 px-2.5 border text-[11px] font-semibold cursor-pointer transition-colors',
                      isDarkMode
                        ? 'border-[#3a3128] bg-[#221d18] text-[#e0d7ca] hover:text-white'
                        : 'border-[#9b7d53] bg-[#decaa9] text-[#21150c] hover:bg-[#bca076]',
                    )}
                  >
                    {newUsers.length === 1 ? 'Dismiss' : 'Dismiss All'}
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              aria-label="Dismiss new user alert"
              onClick={onDismiss}
              className={cn(
                'p-1 shrink-0 cursor-pointer transition-colors',
                isDarkMode
                  ? 'text-[#9c9080] hover:text-white'
                  : 'text-[#786b5c] hover:text-black',
              )}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
