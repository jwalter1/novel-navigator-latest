import React, { useState } from 'react';
import { MonitorDown, X, Check, Copy, Laptop, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { cn } from '@/lib/utils';
import { ModalMaximizeButton, useModalMaximize } from './ModalMaximizeButton';

interface PWAInstallButtonProps {
  variant?: 'hero' | 'compact' | 'settings';
  isDarkMode?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'hero',
  isDarkMode = false,
  className,
}) => {
  const { isInstallable, isInstalled, isIOS, platformHint, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const { isMaximized, toggleMaximize } = useModalMaximize(showGuide);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Suppress entirely once running in standalone installed app mode
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored if clipboard permissions are blocked
    }
  };

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={handleClick}
          aria-label="Install App"
          className={cn(
            'h-8 w-8 rounded-md inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500',
            isDarkMode
              ? 'text-slate-400 hover:text-slate-100 hover:bg-white/10'
              : 'text-slate-600 hover:text-slate-900 hover:bg-[#bca076]',
            className
          )}
          title={
            isInstallable
              ? 'Install as desktop or home-screen app'
              : 'Install app instructions'
          }
        >
          <MonitorDown className="w-4 h-4" />
        </button>
      ) : variant === 'hero' ? (
        <button
          type="button"
          onClick={handleClick}
          className={cn(
            'bg-white/10 text-white border border-white/20 backdrop-blur-md hover:bg-white/20 hover:text-white rounded-full px-3 md:px-3.5 h-7.5 md:h-9 flex items-center gap-1.5 transition-all hover:scale-105 shrink-0 font-sans text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap cursor-pointer',
            className
          )}
          title={
            isInstallable
              ? 'Install Novel Navigator as a desktop or home-screen app'
              : 'View instructions to install Novel Navigator as an app'
          }
        >
          <MonitorDown className="w-3 h-3 md:w-3.5 md:h-3.5 text-amber-300" />
          <span>{isIOS ? 'Install App' : 'Install App'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className={cn(
            'w-full rounded-lg border flex items-center justify-center gap-2 h-10 px-4 text-xs font-semibold cursor-pointer transition-colors',
            isDarkMode
              ? 'border-[#3d342b] bg-[#211c18] text-[#ece6dd] hover:bg-[#2c251f] hover:text-white'
              : 'border-[#dcd0bf] bg-[#decaa9] text-[#21150c] hover:bg-[#c1a67d]',
            className
          )}
        >
          <MonitorDown className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            {isInstallable
              ? 'Install Desktop / Standalone App'
              : 'Install as Desktop or Mobile App'}
          </span>
        </button>
      )}

      {showGuide && (
        <div
          className={cn(
            'fixed inset-0 z-[140] flex items-center justify-center bg-black/65 backdrop-blur-sm modal-safe-backdrop',
            isMaximized && 'modal-maximized-backdrop',
          )}
          onClick={() => setShowGuide(false)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-install-guide-title"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'w-full max-w-md max-h-[var(--modal-safe-max-h)] overflow-y-auto rounded-xl border shadow-2xl font-sans',
              isDarkMode
                ? 'bg-[#191613] text-[#ece6dd] border-[#3d342b]'
                : 'bg-[#decaa9] text-[#21150c] border-[#96784e]',
              isMaximized && 'modal-maximized-panel',
            )}
          >
            <div
              className={cn(
                'px-5 py-4 border-b flex items-center justify-between gap-3',
                isDarkMode
                  ? 'bg-[#1f1a16] border-[#352c23]'
                  : 'bg-[#d4bc97] border-[#a78a61]'
              )}
            >
              <div className="flex items-center gap-2.5">
                <MonitorDown className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                <h3
                  id="pwa-install-guide-title"
                  className="text-lg font-bold font-serif tracking-tight"
                >
                  Install Novel Navigator
                </h3>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <ModalMaximizeButton
                  isMaximized={isMaximized}
                  onToggle={toggleMaximize}
                  className={cn(
                    'h-8 w-8 rounded-lg',
                    isDarkMode
                      ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                      : 'text-[#3d2817] hover:text-[#241910] hover:bg-black/5',
                  )}
                />
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close install instructions"
                  className={cn(
                    'h-8 w-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors',
                    isDarkMode
                      ? 'text-[#bfb3a2] hover:text-white hover:bg-white/10'
                      : 'text-[#3d2817] hover:text-[#241910] hover:bg-black/5'
                  )}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="px-5 py-4 space-y-4 text-xs sm:text-sm leading-relaxed">
              {isInIframe && (
                <div
                  className={cn(
                    'rounded-lg border p-3 text-xs space-y-2',
                    isDarkMode
                      ? 'bg-amber-950/35 border-amber-500/30 text-amber-100'
                      : 'bg-[#d5bb90] border-amber-200 text-amber-950'
                  )}
                >
                  <p className="font-semibold">
                    Open in its own browser tab to install
                  </p>
                  <p className="opacity-85">
                    Browsers only allow desktop app installation when the site is opened directly in a top-level tab (not inside an embedded preview frame).
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium text-xs cursor-pointer transition-colors',
                      isDarkMode
                        ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200'
                        : 'bg-amber-200/70 hover:bg-amber-200 text-amber-950'
                    )}
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>App URL Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy App URL</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {isIOS ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <Smartphone className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>Install on iPhone / iPad (Safari)</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 opacity-90">
                    <li>
                      Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                    </li>
                    <li>
                      Scroll down and select <strong>Add to Home Screen</strong>.
                    </li>
                    <li>
                      Tap <strong>Add</strong> to launch Novel Navigator as a standalone app.
                    </li>
                  </ol>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 font-semibold">
                      <Laptop className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>Desktop: Chrome / Edge / Brave</span>
                    </div>
                    <ol className="list-decimal list-inside space-y-1 opacity-90 text-xs">
                      <li>
                        Open the app URL directly in a browser tab.
                      </li>
                      <li>
                        Click the <strong>Install</strong> icon on the right side of the address bar (or open browser menu <strong>⋮ → Cast, save, and share → Install page as app…</strong>).
                      </li>
                      <li>
                        Confirm <strong>Install</strong> to add Novel Navigator to your Desktop, Dock, or Start Menu.
                      </li>
                    </ol>
                  </div>

                  <div
                    className={cn(
                      'pt-3 border-t space-y-1.5',
                      isDarkMode ? 'border-[#2e261f]' : 'border-[#e6dac8]'
                    )}
                  >
                    <div className="font-semibold">
                      {platformHint === 'safari-mac'
                        ? 'macOS Safari (Active Browser)'
                        : 'Desktop: macOS Safari'}
                    </div>
                    <ol className="list-decimal list-inside space-y-1 opacity-90 text-xs">
                      <li>
                        In Safari&apos;s top menu bar, choose <strong>File → Add to Dock…</strong> (or click the <strong>Share</strong> icon → <strong>Add to Dock</strong>).
                      </li>
                      <li>
                        Click <strong>Add</strong> to launch Novel Navigator from your macOS Dock in its own window.
                      </li>
                    </ol>
                  </div>
                </div>
              )}
            </div>

            <div
              className={cn(
                'px-5 py-3 border-t flex justify-end',
                isDarkMode
                  ? 'bg-[#1f1a16] border-[#352c23]'
                  : 'bg-[#d4bc97] border-[#a78a61]'
              )}
            >
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className={cn(
                  'h-9 px-5 rounded-lg text-xs font-semibold cursor-pointer transition-colors',
                  isDarkMode
                    ? 'bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]'
                    : 'bg-[#2c241a] text-white hover:bg-[#3f3426]'
                )}
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
