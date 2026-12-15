import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  getOfflineModeSnapshot,
  setManualOfflineMode,
  subscribeOfflineMode,
  toggleManualOfflineMode,
  type OfflineModeSnapshot,
} from '../services/offlineModeService';
import {
  getOfflineBooksSnapshot,
  subscribeOfflineBooks,
  type OfflineBookRecord,
} from '../services/offlineBooksService';
import {
  getPendingOutboxCount,
  subscribeOutboxChanges,
} from '../services/syncOutboxService';

export function useOfflineMode(): OfflineModeSnapshot & {
  setManualOffline: (enabled: boolean) => void;
  toggleManualOffline: () => boolean;
} {
  const snapshot = useSyncExternalStore(
    subscribeOfflineMode,
    getOfflineModeSnapshot,
    getOfflineModeSnapshot,
  );

  const setManualOffline = useCallback((enabled: boolean) => {
    setManualOfflineMode(enabled);
  }, []);

  const toggleManualOffline = useCallback(() => {
    return toggleManualOfflineMode();
  }, []);

  return {
    ...snapshot,
    setManualOffline,
    toggleManualOffline,
  };
}

export function useOfflineBooks(): OfflineBookRecord[] {
  return useSyncExternalStore(
    subscribeOfflineBooks,
    getOfflineBooksSnapshot,
    getOfflineBooksSnapshot,
  );
}

export function usePendingSyncCount(uid?: string | null): number {
  const [count, setCount] = useState<number>(() => getPendingOutboxCount(uid));

  useEffect(() => {
    setCount(getPendingOutboxCount(uid));
    return subscribeOutboxChanges(() => {
      setCount(getPendingOutboxCount(uid));
    });
  }, [uid]);

  return count;
}
