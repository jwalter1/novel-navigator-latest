import React from 'react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[130] flex items-center gap-2 rounded-lg bg-amber-600/95 backdrop-blur-md px-3 py-1.5 text-xs font-sans font-medium text-white shadow-lg border border-amber-400/40"
    >
      <span className="h-2 w-2 rounded-full bg-[#decaa9] animate-pulse" />
      <span>Offline Mode — Cached reader assets active</span>
    </div>
  );
};
