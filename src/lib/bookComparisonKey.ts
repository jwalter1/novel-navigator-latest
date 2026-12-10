const BOOK_KEY_CACHE_LIMIT = 8000;
const normalizedBookKeyCache = new Map<string, string>();

/**
 * Pure, server-safe book title/author normalization helper shared across
 * catalog data modules, import queue matching, and server-side harnesses.
 */
export function normalizeBookComparisonKey(value: string): string {
  const cached = normalizedBookKeyCache.get(value);
  if (cached !== undefined) return cached;
  const result = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/^(the|a|an)\s+/i, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (normalizedBookKeyCache.size >= BOOK_KEY_CACHE_LIMIT) {
    normalizedBookKeyCache.clear();
  }
  normalizedBookKeyCache.set(value, result);
  return result;
}
