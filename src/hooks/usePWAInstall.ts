import { useEffect, useState } from 'react';
import { isNativeApp } from '../lib/platform';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallPlatformHint = 'chromium' | 'safari-mac' | 'ios' | 'other';

function detectPlatformHint(): InstallPlatformHint {
  if (typeof window === 'undefined') return 'other';
  const ua = window.navigator.userAgent;
  const uaLower = ua.toLowerCase();

  // iOS / iPadOS (including iPadOS 13+ reporting MacIntel with touch points)
  const isIOS =
    /iphone|ipad|ipod/.test(uaLower) ||
    (/macintosh/.test(uaLower) && window.navigator.maxTouchPoints > 1);
  if (isIOS) return 'ios';

  const isSafari =
    /safari/.test(uaLower) &&
    !/chrome|crios|crmo|edg|edgios|edga|opr|opera|firefox|fxios/.test(uaLower);
  if (isSafari && /macintosh/.test(uaLower)) {
    return 'safari-mac';
  }

  const isChromium =
    /chrome|crios|edg|opr|brave|vivaldi|arc/.test(uaLower) ||
    'BeforeInstallPromptEvent' in window;
  if (isChromium) return 'chromium';

  return 'other';
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => isNativeApp());
  const [isIOS, setIsIOS] = useState(false);
  const [platformHint, setPlatformHint] = useState<InstallPlatformHint>('other');
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    const checkStandalone = () =>
      isNativeApp() ||
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    setIsInstalled(checkStandalone());

    const hint = detectPlatformHint();
    setPlatformHint(hint);
    setIsIOS(hint === 'ios');

    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }

    const displayModeMedia = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    if (typeof displayModeMedia.addEventListener === 'function') {
      displayModeMedia.addEventListener('change', handleDisplayModeChange);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      if (typeof displayModeMedia.removeEventListener === 'function') {
        displayModeMedia.removeEventListener('change', handleDisplayModeChange);
      }
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    platformHint,
    isInIframe,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
