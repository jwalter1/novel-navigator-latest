export const DND_BOOK_MIME = 'application/x-novel-navigator-book-id';
export const DND_SOURCE_SHELF_MIME = 'application/x-novel-navigator-source-shelf';
export const DND_SHELF_TAB_MIME = 'application/x-novel-navigator-shelf-tab';

export interface ActiveBookDragPayload {
  novelId: string;
  sourceShelfId: string | null;
}

let activeBookDrag: ActiveBookDragPayload | null = null;
const dragListeners = new Set<() => void>();

function notifyDragListeners(): void {
  dragListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function getActiveBookDrag(): ActiveBookDragPayload | null {
  return activeBookDrag;
}

export function subscribeToActiveBookDrag(listener: () => void): () => void {
  dragListeners.add(listener);
  return () => {
    dragListeners.delete(listener);
  };
}

export function startBookHtmlDrag(
  e: React.DragEvent,
  novelId: string,
  sourceShelfId: string | null = null,
): void {
  e.dataTransfer.effectAllowed = sourceShelfId ? 'copyMove' : 'copy';
  e.dataTransfer.setData(DND_BOOK_MIME, novelId);
  if (sourceShelfId) {
    e.dataTransfer.setData(DND_SOURCE_SHELF_MIME, sourceShelfId);
  }
  e.dataTransfer.setData('text/plain', novelId);
  activeBookDrag = { novelId, sourceShelfId };
  notifyDragListeners();
}

export function endBookHtmlDrag(): void {
  if (activeBookDrag !== null) {
    activeBookDrag = null;
    notifyDragListeners();
  }
}

export function isBookDragEvent(e: React.DragEvent): boolean {
  if (activeBookDrag !== null) return true;
  return Array.from(e.dataTransfer.types).includes(DND_BOOK_MIME);
}

export function readBookDragPayload(e: React.DragEvent): ActiveBookDragPayload | null {
  const novelId =
    e.dataTransfer.getData(DND_BOOK_MIME) || activeBookDrag?.novelId || '';
  if (!novelId) return null;
  const sourceShelfId =
    e.dataTransfer.getData(DND_SOURCE_SHELF_MIME) ||
    activeBookDrag?.sourceShelfId ||
    null;
  return { novelId, sourceShelfId };
}
