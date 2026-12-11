import React, { useEffect, useState } from 'react';
import { X, LogOut, Trash2, AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import type { User } from '../firebase';
import {
  signInWithAppleAccount,
  signInWithGoogleAccount,
  signInWithYahooAccount,
  signOutAccount,
  deleteCurrentUserAccount,
} from '../lib/nativeAuth';
import { isNativeAndroid } from '../lib/platform';
import { cn } from '@/lib/utils';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';
import { CloudSyncStatusDashboard } from './CloudSyncStatusDashboard';
import { clearCloudSyncStatus } from '../services/cloudSyncStatusService';
import { AnchoredDropdownPortal, type AnchoredDropdownAlign } from './AnchoredDropdownPortal';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  isDarkMode?: boolean;
  initialView?: 'signin' | 'account' | 'delete';
  bookmarksCount?: number;
  highlightsCount?: number;
  onSyncNow?: () => Promise<void> | void;
  anchorEl?: HTMLElement | null;
  anchorAlign?: AnchoredDropdownAlign;
}

const AppleLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M16.365 12.64c-.026-2.548 2.08-3.776 2.174-3.835-1.186-1.734-3.03-1.964-3.686-1.99-1.568-.159-3.063.924-3.86.924-.798 0-2.027-.901-3.332-.877-1.714.026-3.296.998-4.178 2.534-1.784 3.095-.456 7.678 1.281 10.188.85 1.228 1.862 2.607 3.192 2.558 1.281-.052 1.766-.828 3.314-.828 1.547 0 1.983.828 3.335.802 1.378-.026 2.25-1.252 3.093-2.482.976-1.425 1.378-2.805 1.402-2.877-.031-.013-2.69-1.033-2.735-4.117zm-2.54-7.508c.707-.856 1.183-2.047 1.053-3.232-1.018.041-2.25.678-2.98 1.533-.654.756-1.227 1.968-1.073 3.13 1.136.088 2.294-.576 3-1.431z" />
  </svg>
);

const GoogleLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.3a7.21 7.21 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
    />
  </svg>
);

const YahooLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <rect width="24" height="24" rx="5" fill="#6001D2" />
    <path
      fill="#FFFFFF"
      d="M5.4 6.5h2.9l2.4 5.2 2.4-5.2h2.8l-4.1 8.1v3.9H9.3v-3.9L5.4 6.5zm11.6 6.2h2.3l-.5 3.3h-1.3l-.5-3.3zm1.15 4.2a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5z"
    />
  </svg>
);

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  user,
  isDarkMode = true,
  initialView,
  bookmarksCount = 0,
  highlightsCount = 0,
  onSyncNow,
  anchorEl = null,
  anchorAlign = 'right',
}) => {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const [busyAction, setBusyAction] = useState<'apple' | 'google' | 'yahoo' | 'signout' | 'delete' | null>(null);

  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setBusyAction(null);
      setDeleteConfirmText('');
      setConfirmDeleteStep(initialView === 'delete' && Boolean(user));
    }
  }, [isOpen, initialView, user]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, busyAction, onClose]);

  if (!isOpen) return null;

  const handleAppleSignIn = async () => {
    setErrorMsg(null);
    setBusyAction('apple');
    try {
      const signedInUser = await signInWithAppleAccount();
      if (signedInUser) {
        onClose();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sign in with Apple failed.';
      setErrorMsg(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setBusyAction('google');
    try {
      const signedInUser = await signInWithGoogleAccount();
      if (signedInUser) {
        onClose();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Google Sign-In failed.';
      setErrorMsg(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleYahooSignIn = async () => {
    setErrorMsg(null);
    setBusyAction('yahoo');
    try {
      const signedInUser = await signInWithYahooAccount();
      if (signedInUser) {
        onClose();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Yahoo Sign-In failed.';
      setErrorMsg(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSignOut = async () => {
    setErrorMsg(null);
    setBusyAction('signout');
    try {
      await signOutAccount();
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sign out failed.';
      setErrorMsg(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAccount = async () => {
    setErrorMsg(null);
    setBusyAction('delete');
    const deletedUid = user?.uid;
    try {
      await deleteCurrentUserAccount();
      clearCloudSyncStatus(deletedUid);
      onClose();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Could not delete your account. Please sign out, sign back in, and try again.';
      setErrorMsg(message);
    } finally {
      setBusyAction(null);
    }
  };

  const providerLabel = user?.providerData
    ?.map((p) =>
      p.providerId === 'apple.com'
        ? 'Apple'
        : p.providerId === 'google.com'
          ? 'Google'
          : p.providerId === 'yahoo.com'
            ? 'Yahoo'
            : p.providerId,
    )
    .join(', ');

  const dialogContent = (
    <div
      role={anchorEl ? undefined : 'dialog'}
      aria-modal={anchorEl ? undefined : 'true'}
      aria-labelledby="auth-modal-title"
      onClick={(e) => e.stopPropagation()}
      className={cn(
        anchorEl
          ? 'w-full max-h-full flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans min-h-0'
          : 'w-full max-w-md max-h-[var(--modal-safe-max-h)] flex flex-col rounded-xl border shadow-2xl overflow-hidden font-sans',
        isDarkMode
          ? 'bg-[#181512] text-[#ece6dd] border-[#383027]'
          : 'bg-[#decaa9] text-[#21150c] border-[#d8cbb8]',
        isMaximized && 'modal-maximized-panel',
      )}
    >
        {/* Header */}
        <div
          className={cn(
            'px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0',
            isDarkMode
              ? 'bg-[#1f1a16] border-[#322a22]'
              : 'bg-[#f6f1e8] border-[#a78a61]',
          )}
        >
          <div className="min-w-0">
            <h2
              id="auth-modal-title"
              className="text-lg font-serif font-bold tracking-tight"
            >
              {user ? (confirmDeleteStep ? 'Delete Account' : 'Your Account') : 'Sign in to Novel Navigator'}
            </h2>
            {!user && (
              <p className="text-xs opacity-70 mt-0.5">
                Sync reading progress, highlights, bookmarks, and vocabulary across devices.
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <ModalMaximizeButton
              isMaximized={isMaximized}
              onToggle={toggleMaximize}
              className={cn(
                'h-8 w-8 rounded-lg',
                isDarkMode
                  ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                  : 'text-[#3d2817] hover:text-black hover:bg-black/5',
              )}
            />
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={onClose}
              aria-label="Close"
              className={cn(
                'h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40',
                isDarkMode
                  ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                  : 'text-[#3d2817] hover:text-black hover:bg-black/5',
              )}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {errorMsg && (
            <div
              role="alert"
              className={cn(
                'rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2.5',
                isDarkMode
                  ? 'bg-red-950/40 border-red-500/35 text-red-200'
                  : 'bg-red-50 border-red-200 text-red-800',
              )}
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!user ? (
            <div className="space-y-3">
              {(() => {
                const appleButton = (
                  <button
                    key="apple"
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleAppleSignIn}
                    className={cn(
                      'w-full h-11 rounded-lg px-4 flex items-center justify-center gap-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60',
                      isDarkMode
                        ? 'bg-white text-black hover:bg-neutral-100'
                        : 'bg-black text-white hover:bg-neutral-900',
                    )}
                  >
                    {busyAction === 'apple' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <AppleLogo className="w-4 h-4 shrink-0" />
                    )}
                    <span>Continue with Apple</span>
                  </button>
                );

                const googleButton = (
                  <button
                    key="google"
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleGoogleSignIn}
                    className={cn(
                      'w-full h-11 rounded-lg border px-4 flex items-center justify-center gap-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60',
                      isDarkMode
                        ? 'bg-[#221d19] border-[#3d342b] text-[#f2ece4] hover:bg-[#2b241f]'
                        : 'bg-[#decaa9] border-[#d6c9b8] text-[#1f1a15] hover:bg-[#f6f1e8]',
                    )}
                  >
                    {busyAction === 'google' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <GoogleLogo className="w-4 h-4 shrink-0" />
                    )}
                    <span>Continue with Google</span>
                  </button>
                );

                const yahooButton = (
                  <button
                    key="yahoo"
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleYahooSignIn}
                    className={cn(
                      'w-full h-11 rounded-lg border px-4 flex items-center justify-center gap-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60',
                      isDarkMode
                        ? 'bg-[#221d19] border-[#3d342b] text-[#f2ece4] hover:bg-[#2b241f]'
                        : 'bg-[#decaa9] border-[#d6c9b8] text-[#1f1a15] hover:bg-[#f6f1e8]',
                    )}
                  >
                    {busyAction === 'yahoo' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <YahooLogo className="w-4 h-4 shrink-0" />
                    )}
                    <span>Continue with Yahoo</span>
                  </button>
                );

                return isNativeAndroid()
                  ? [googleButton, appleButton, yahooButton]
                  : [appleButton, googleButton, yahooButton];
              })()}

              <div className="pt-2 text-center">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={onClose}
                  className={cn(
                    'text-xs font-medium underline underline-offset-4 transition-colors cursor-pointer',
                    isDarkMode
                      ? 'text-[#a89c8c] hover:text-white'
                      : 'text-[#6c5e4d] hover:text-black',
                  )}
                >
                  Continue reading without an account
                </button>
              </div>
            </div>
          ) : !confirmDeleteStep ? (
            <div className="space-y-4">
              {/* Account Summary Card */}
              <div
                className={cn(
                  'rounded-lg border p-3.5 flex items-center gap-3',
                  isDarkMode
                    ? 'bg-[#201b17] border-[#332b23]'
                    : 'bg-[#d7c09c] border-[#a78a61]',
                )}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Account'}
                    className="w-11 h-11 rounded-full object-cover shrink-0 border border-white/15"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div
                    className={cn(
                      'w-11 h-11 rounded-full flex items-center justify-center font-semibold text-base shrink-0',
                      isDarkMode
                        ? 'bg-[#312922] text-[#ece6dd]'
                        : 'bg-[#e6dccd] text-[#21150c]',
                    )}
                  >
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">
                    {user.displayName || 'Novel Navigator Reader'}
                  </p>
                  {user.email && (
                    <p className="text-xs opacity-75 truncate">{user.email}</p>
                  )}
                  {providerLabel && (
                    <p className="text-[11px] opacity-60 mt-0.5 flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      <span>Signed in with {providerLabel}</span>
                    </p>
                  )}
                </div>
              </div>

              {/* Cloud Sync Status */}
              <CloudSyncStatusDashboard
                user={user}
                isDarkMode={isDarkMode}
                variant="compact"
                bookmarksCount={bookmarksCount}
                highlightsCount={highlightsCount}
                onSyncNow={onSyncNow}
              />

              {/* Actions */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={handleSignOut}
                  className={cn(
                    'w-full h-10 rounded-lg border px-4 flex items-center justify-center gap-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60',
                    isDarkMode
                      ? 'bg-[#221d19] border-[#3d342b] text-[#f2ece4] hover:bg-[#2c251f]'
                      : 'bg-[#decaa9] border-[#d6c9b8] text-[#21150c] hover:bg-[#c1a67d]',
                  )}
                >
                  {busyAction === 'signout' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogOut className="w-4 h-4 shrink-0" />
                  )}
                  <span>Sign Out</span>
                </button>

                <div
                  className={cn(
                    'pt-3 mt-3 border-t',
                    isDarkMode ? 'border-[#2e261f]' : 'border-[#e6dac8]',
                  )}
                >
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => {
                      setErrorMsg(null);
                      setConfirmDeleteStep(true);
                    }}
                    className={cn(
                      'w-full h-10 rounded-lg border px-4 flex items-center justify-center gap-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60',
                      isDarkMode
                        ? 'border-red-500/35 bg-red-950/25 text-red-300 hover:bg-red-950/45'
                        : 'border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100',
                    )}
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span>Delete Account & Data…</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                className={cn(
                  'rounded-lg border p-3.5 text-xs space-y-2 leading-relaxed',
                  isDarkMode
                    ? 'bg-red-950/30 border-red-500/35 text-red-100'
                    : 'bg-red-50 border-red-200 text-red-900',
                )}
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-500" />
                  <span>This action cannot be undone</span>
                </div>
                <p className="opacity-90">
                  Deleting your account permanently removes your profile, synced reading progress,
                  reading history, bookmarks, highlights, vocabulary list, and book chat history.
                </p>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="delete-account-confirm-input"
                  className="block text-xs font-medium opacity-85"
                >
                  Type <strong>DELETE</strong> to confirm permanent account deletion:
                </label>
                <input
                  id="delete-account-confirm-input"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className={cn(
                    'w-full h-10 rounded-lg border px-3 text-sm focus:outline-none focus:ring-2 focus:ring-red-500',
                    isDarkMode
                      ? 'bg-[#120f0d] border-[#3d342b] text-white placeholder:text-white/30'
                      : 'bg-[#decaa9] border-[#d6c9b8] text-black placeholder:text-black/30',
                  )}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    setConfirmDeleteStep(false);
                    setDeleteConfirmText('');
                    setErrorMsg(null);
                  }}
                  className={cn(
                    'h-9 px-4 rounded-lg border text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50',
                    isDarkMode
                      ? 'border-[#3d342b] bg-[#221d19] text-[#ece6dd] hover:bg-[#2c251f]'
                      : 'border-[#d6c9b8] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]',
                  )}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    Boolean(busyAction) ||
                    deleteConfirmText.trim().toUpperCase() !== 'DELETE'
                  }
                  onClick={handleDeleteAccount}
                  className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {busyAction === 'delete' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>Permanently Delete Account</span>
                </button>
              </div>
            </div>
          )}
        </div>
    </div>
  );

  if (anchorEl) {
    return (
      <AnchoredDropdownPortal
        isOpen={isOpen}
        anchorEl={anchorEl}
        onClose={() => {
          if (!busyAction) onClose();
        }}
        preferredWidth={448}
        align={anchorAlign}
        maxHeightPx={680}
        isMaximized={isMaximized}
        disableOutsideClick={Boolean(busyAction)}
        ariaLabelledBy="auth-modal-title"
      >
        {dialogContent}
      </AnchoredDropdownPortal>
    );
  }

  return (
    <div
      className={cn(
        'fixed inset-0 z-[150] flex items-center justify-center bg-black/70 backdrop-blur-sm modal-safe-backdrop',
        isMaximized && 'modal-maximized-backdrop',
      )}
      onClick={() => {
        if (!busyAction) onClose();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {dialogContent}
    </div>
  );
};
