export interface WorkAuthorityIds {
  wikidataId?: string;
  openLibraryWorkId?: string;
}

export const WIKIDATA_ID_RE = /^Q[1-9]\d{0,14}$/;
export const OPEN_LIBRARY_WORK_ID_RE = /^OL[1-9]\d{0,14}W$/;

export function normalizeWikidataId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let value = raw.trim();
  if (!value) return undefined;

  // Accept full Wikidata URLs or prefixed forms like "wikidata:Q165529"
  const urlMatch = value.match(/(?:wikidata\.org\/(?:wiki|entity)\/|wikidata:)(Q[1-9]\d{0,14})(?:[/?#].*)?$/i);
  if (urlMatch) {
    value = urlMatch[1];
  }

  const normalized = value.toUpperCase();
  return WIKIDATA_ID_RE.test(normalized) ? normalized : undefined;
}

export function normalizeOpenLibraryWorkId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let value = raw.trim();
  if (!value) return undefined;

  // Accept "/works/OL12345W", "https://openlibrary.org/works/OL12345W/...", or bare "OL12345W"
  const workMatch = value.match(/(?:openlibrary\.org\/works\/|\/?works\/|openlibrary:)(OL[1-9]\d{0,14}W)(?:[/?#].*)?$/i);
  if (workMatch) {
    value = workMatch[1];
  }

  const normalized = value.toUpperCase();
  return OPEN_LIBRARY_WORK_ID_RE.test(normalized) ? normalized : undefined;
}

export function extractWorkAuthorityIds(
  source?: { wikidataId?: unknown; openLibraryWorkId?: unknown } | null,
): WorkAuthorityIds {
  if (!source) return {};
  const wikidataId = normalizeWikidataId(source.wikidataId);
  const openLibraryWorkId = normalizeOpenLibraryWorkId(source.openLibraryWorkId);
  return {
    ...(wikidataId ? { wikidataId } : {}),
    ...(openLibraryWorkId ? { openLibraryWorkId } : {}),
  };
}

export function hasWorkAuthorityId(ids?: WorkAuthorityIds | null): boolean {
  if (!ids) return false;
  return Boolean(
    normalizeWikidataId(ids.wikidataId) || normalizeOpenLibraryWorkId(ids.openLibraryWorkId),
  );
}

/**
 * Returns true if two records share a canonical work-level authority ID.
 * When both records provide a Wikidata QID, QID equality is authoritative.
 */
export function workAuthorityIdsMatch(
  a?: WorkAuthorityIds | null,
  b?: WorkAuthorityIds | null,
): boolean {
  if (!a || !b) return false;
  const aWiki = normalizeWikidataId(a.wikidataId);
  const bWiki = normalizeWikidataId(b.wikidataId);
  if (aWiki && bWiki) {
    return aWiki === bWiki;
  }
  const aOl = normalizeOpenLibraryWorkId(a.openLibraryWorkId);
  const bOl = normalizeOpenLibraryWorkId(b.openLibraryWorkId);
  if (aOl && bOl) {
    return aOl === bOl;
  }
  return false;
}

/**
 * Returns true when both records specify the same authority scheme with different IDs,
 * indicating they represent distinct original works.
 */
export function workAuthorityIdsConflict(
  a?: WorkAuthorityIds | null,
  b?: WorkAuthorityIds | null,
): boolean {
  if (!a || !b) return false;
  const aWiki = normalizeWikidataId(a.wikidataId);
  const bWiki = normalizeWikidataId(b.wikidataId);
  if (aWiki && bWiki && aWiki !== bWiki) {
    return true;
  }
  const aOl = normalizeOpenLibraryWorkId(a.openLibraryWorkId);
  const bOl = normalizeOpenLibraryWorkId(b.openLibraryWorkId);
  if (aOl && bOl && aOl !== bOl) {
    return true;
  }
  return false;
}

export function getWikidataEntityUrl(wikidataId?: string): string | undefined {
  const normalized = normalizeWikidataId(wikidataId);
  return normalized ? `https://www.wikidata.org/wiki/${normalized}` : undefined;
}

export function getOpenLibraryWorkUrl(openLibraryWorkId?: string): string | undefined {
  const normalized = normalizeOpenLibraryWorkId(openLibraryWorkId);
  return normalized ? `https://openlibrary.org/works/${normalized}` : undefined;
}
