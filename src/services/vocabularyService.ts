import { apiFetch as fetch } from '../lib/apiAuthFetch';
import { auth } from '../firebase';
import { BookVersion, Novel } from '../types';
import type { SupportedLanguage } from '../i18n/translations';
import { getCachedPassageTranslation } from './translationService';
import {
  buildUnicodeWordRegex,
  extractBookVocabularyCandidates,
  extractSingleVocabWord,
  findWordContextsInNovel,
  sanitizeVocabWordId,
  VocabCandidate,
  VocabDifficulty,
  VocabEntry,
  VocabOccurrence,
  VocabStudyStatus,
} from '../lib/vocabularyExtractor';
import {
  ensureCommonWordsLoaded,
  isCommonEnglishWord,
} from '../lib/top10000CommonWords';

function makeLineResolver(
  language: SupportedLanguage,
): ((text: string) => string | null) | undefined {
  if (!language || language === 'en') return undefined;
  return (text: string) => getCachedPassageTranslation(language, text);
}

const CATALOG_FILTER_VERSION = 3;

export interface StoredVocabCatalog {
  novelId: string;
  version: BookVersion;
  language?: SupportedLanguage;
  filterVersion?: number;
  generatedAt: number;
  totalBookWords: number;
  candidatePoolCount: number;
  scannedCandidateIds?: string[];
  removedWordIds?: string[];
  entries: VocabEntry[];
}

export interface UserVocabProgressRecord {
  id: string;
  uid?: string;
  novelId: string;
  language?: SupportedLanguage;
  word: string;
  status: VocabStudyStatus;
  isSaved: boolean;
  isCustom?: boolean;
  partOfSpeech?: string;
  phonetic?: string;
  difficulty?: VocabDifficulty;
  definition?: string;
  contextualNuance?: string;
  etymology?: string;
  exampleSentence?: string;
  synonyms?: string[];
  note?: string;
  createdAt: number;
  updatedAt: number;
}

interface AiCuratedWordResponse {
  sourceWord: string;
  headword?: string;
  partOfSpeech?: string;
  phonetic?: string;
  difficulty?: string;
  definition?: string;
  contextualNuance?: string;
  etymology?: string;
  synonyms?: string[];
  exampleSentence?: string;
}

const VOCAB_DB_NAME = 'NovelNavigatorVocabularyDB';
const VOCAB_DB_VERSION = 1;
const STORE_CATALOGS = 'catalogs';
const STORE_USER_PROGRESS = 'userProgress';

function openVocabDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(VOCAB_DB_NAME, VOCAB_DB_VERSION);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(STORE_CATALOGS)) {
        idb.createObjectStore(STORE_CATALOGS);
      }
      if (!idb.objectStoreNames.contains(STORE_USER_PROGRESS)) {
        idb.createObjectStore(STORE_USER_PROGRESS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getCatalogKey(
  novelId: string,
  version: BookVersion,
  language: SupportedLanguage = 'en',
): string {
  return language === 'en'
    ? `${novelId}__${version}`
    : `${novelId}__${version}__${language}`;
}

function getUserProgressKey(
  novelId: string,
  uid?: string,
  language: SupportedLanguage = 'en',
): string {
  return language === 'en'
    ? `${uid || 'guest'}__${novelId}`
    : `${uid || 'guest'}__${novelId}__${language}`;
}

export async function getCachedVocabCatalog(
  novelId: string,
  version: BookVersion,
  language: SupportedLanguage = 'en',
): Promise<StoredVocabCatalog | null> {
  try {
    const idb = await openVocabDB();
    return await new Promise((resolve) => {
      const tx = idb.transaction(STORE_CATALOGS, 'readonly');
      const req = tx.objectStore(STORE_CATALOGS).get(getCatalogKey(novelId, version, language));
      req.onsuccess = () => resolve((req.result as StoredVocabCatalog) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveCachedVocabCatalog(catalog: StoredVocabCatalog): Promise<void> {
  try {
    const idb = await openVocabDB();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_CATALOGS, 'readwrite');
      tx.objectStore(STORE_CATALOGS).put(
        catalog,
        getCatalogKey(catalog.novelId, catalog.version, catalog.language || 'en'),
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB failure
  }
}

export async function getLocalVocabCountSummary(
  novelId: string,
  version: BookVersion,
  language: SupportedLanguage = 'en',
): Promise<{ total: number; mastered: number; saved: number } | null> {
  try {
    const catalog = await getCachedVocabCatalog(novelId, version, language);
    if (
      !catalog ||
      (catalog.filterVersion ?? 1) < CATALOG_FILTER_VERSION ||
      !Array.isArray(catalog.entries)
    ) {
      return null;
    }
    let mastered = 0;
    let saved = 0;
    for (const e of catalog.entries) {
      if (e.status === 'mastered') mastered += 1;
      if (e.isSaved) saved += 1;
    }
    return { total: catalog.entries.length, mastered, saved };
  } catch {
    return null;
  }
}

async function getLocalUserVocabMap(
  novelId: string,
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<Record<string, UserVocabProgressRecord>> {
  try {
    const idb = await openVocabDB();
    return await new Promise((resolve) => {
      const tx = idb.transaction(STORE_USER_PROGRESS, 'readonly');
      const req = tx
        .objectStore(STORE_USER_PROGRESS)
        .get(getUserProgressKey(novelId, uid, language));
      req.onsuccess = () =>
        resolve((req.result as Record<string, UserVocabProgressRecord>) || {});
      req.onerror = () => resolve({});
    });
  } catch {
    return {};
  }
}

async function saveLocalUserVocabMap(
  novelId: string,
  map: Record<string, UserVocabProgressRecord>,
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<void> {
  try {
    const idb = await openVocabDB();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(STORE_USER_PROGRESS, 'readwrite');
      tx.objectStore(STORE_USER_PROGRESS).put(
        map,
        getUserProgressKey(novelId, uid, language),
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB failure
  }
}

function normalizeDifficulty(raw?: string): VocabDifficulty {
  if (raw === 'Arcane') return 'Arcane';
  if (raw === 'Elevated') return 'Elevated';
  return 'Literary';
}

function sanitizeFirestoreVocabRecord(
  entry: VocabEntry,
  novelId: string,
  uid: string,
  language: SupportedLanguage = 'en',
): UserVocabProgressRecord {
  const safeId = sanitizeVocabWordId(entry.id || entry.word, language).slice(0, 100);
  const now = Date.now();
  const createdAt =
    typeof entry.createdAt === 'number' && entry.createdAt > 0 ? entry.createdAt : now;
  const updatedAt = Math.max(
    createdAt,
    typeof entry.updatedAt === 'number' && entry.updatedAt > 0 ? entry.updatedAt : now,
  );

  const record: UserVocabProgressRecord = {
    id: safeId,
    uid: uid.slice(0, 128),
    novelId: novelId.slice(0, 128),
    language: entry.language || language,
    word: (entry.word || safeId).trim().slice(0, 120),
    status:
      entry.status === 'learning' || entry.status === 'mastered'
        ? entry.status
        : 'unreviewed',
    isSaved: Boolean(entry.isSaved),
    createdAt,
    updatedAt,
  };

  if (entry.isCustom) record.isCustom = true;
  if (entry.partOfSpeech?.trim()) record.partOfSpeech = entry.partOfSpeech.trim().slice(0, 60);
  if (entry.phonetic?.trim()) record.phonetic = entry.phonetic.trim().slice(0, 80);
  if (entry.difficulty) record.difficulty = normalizeDifficulty(entry.difficulty);
  if (entry.definition?.trim()) record.definition = entry.definition.trim().slice(0, 1000);
  if (entry.contextualNuance?.trim()) {
    record.contextualNuance = entry.contextualNuance.trim().slice(0, 1500);
  }
  if (entry.etymology?.trim()) record.etymology = entry.etymology.trim().slice(0, 600);
  if (entry.exampleSentence?.trim()) {
    record.exampleSentence = entry.exampleSentence.trim().slice(0, 800);
  }
  if (Array.isArray(entry.synonyms) && entry.synonyms.length > 0) {
    record.synonyms = entry.synonyms
      .map((s) => String(s || '').trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8);
  }
  if (entry.note?.trim()) record.note = entry.note.trim().slice(0, 2000);

  return record;
}

export async function syncUserVocabProgressFromCloud(
  novelId: string,
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<Record<string, UserVocabProgressRecord>> {
  const localMap = await getLocalUserVocabMap(novelId, uid, language);
  if (!uid || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return localMap;
  }

  try {
    const res = await fetch(
      `/api/user/vocabulary/${encodeURIComponent(novelId)}?language=${encodeURIComponent(language)}`,
      { method: 'GET' },
    );
    if (!res.ok) {
      return localMap;
    }
    const payload = await res.json();
    const entries: UserVocabProgressRecord[] = Array.isArray(payload?.entries)
      ? payload.entries
      : [];
    const merged: Record<string, UserVocabProgressRecord> = { ...localMap };

    for (const data of entries) {
      if (!data?.id) continue;
      const existing = merged[data.id];
      if (!existing || (data.updatedAt || 0) > (existing.updatedAt || 0)) {
        merged[data.id] = { ...data, uid };
      }
    }

    await saveLocalUserVocabMap(novelId, merged, uid, language);
    return merged;
  } catch (error) {
    console.warn('Vocabulary cloud sync failed:', error);
    return localMap;
  }
}

export async function persistUserVocabEntry(
  novelId: string,
  entry: VocabEntry,
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<VocabEntry> {
  const now = Date.now();
  const effectiveLang = entry.language || language;
  const nextEntry: VocabEntry = {
    ...entry,
    language: effectiveLang,
    id: sanitizeVocabWordId(entry.id || entry.word, effectiveLang),
    createdAt: entry.createdAt > 0 ? entry.createdAt : now,
    updatedAt: Math.max(now, entry.createdAt || now),
  };

  const localMap = await getLocalUserVocabMap(novelId, uid, effectiveLang);
  const record: UserVocabProgressRecord = {
    id: nextEntry.id,
    ...(uid ? { uid } : {}),
    novelId,
    language: effectiveLang,
    word: nextEntry.word,
    status: nextEntry.status,
    isSaved: nextEntry.isSaved,
    ...(nextEntry.isCustom ? { isCustom: true } : {}),
    ...(nextEntry.partOfSpeech ? { partOfSpeech: nextEntry.partOfSpeech } : {}),
    ...(nextEntry.phonetic ? { phonetic: nextEntry.phonetic } : {}),
    ...(nextEntry.difficulty ? { difficulty: nextEntry.difficulty } : {}),
    ...(nextEntry.definition ? { definition: nextEntry.definition } : {}),
    ...(nextEntry.contextualNuance ? { contextualNuance: nextEntry.contextualNuance } : {}),
    ...(nextEntry.etymology ? { etymology: nextEntry.etymology } : {}),
    ...(nextEntry.exampleSentence ? { exampleSentence: nextEntry.exampleSentence } : {}),
    ...(nextEntry.synonyms ? { synonyms: nextEntry.synonyms } : {}),
    ...(nextEntry.note ? { note: nextEntry.note } : {}),
    createdAt: nextEntry.createdAt,
    updatedAt: nextEntry.updatedAt,
  };
  localMap[nextEntry.id] = record;
  await saveLocalUserVocabMap(novelId, localMap, uid, effectiveLang);

  if (uid && (typeof navigator === 'undefined' || navigator.onLine)) {
    const sanitized = sanitizeFirestoreVocabRecord(nextEntry, novelId, uid, effectiveLang);
    try {
      await fetch(
        `/api/user/vocabulary/${encodeURIComponent(novelId)}/${encodeURIComponent(sanitized.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(sanitized),
        },
      );
    } catch (error) {
      console.warn('Vocabulary cloud save failed:', error);
    }
  }

  return nextEntry;
}

export async function removeUserVocabEntry(
  novelId: string,
  wordId: string,
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<void> {
  const safeId = sanitizeVocabWordId(wordId, language);
  const localMap = await getLocalUserVocabMap(novelId, uid, language);
  delete localMap[safeId];
  await saveLocalUserVocabMap(novelId, localMap, uid, language);

  if (uid && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      await fetch(
        `/api/user/vocabulary/${encodeURIComponent(novelId)}/${encodeURIComponent(safeId)}`,
        { method: 'DELETE' },
      );
    } catch (error) {
      console.warn('Vocabulary cloud delete failed:', error);
    }
  }
}

function getS3VocabKey(
  novelId: string,
  version: BookVersion,
  language: SupportedLanguage = 'en',
): string {
  return language === 'en'
    ? `metadata/vocabulary/${novelId}_${version}_v${CATALOG_FILTER_VERSION}.json`
    : `metadata/vocabulary/${novelId}_${version}_${language}_v${CATALOG_FILTER_VERSION}.json`;
}

async function fetchS3VocabCatalog(
  novelId: string,
  version: BookVersion,
  language: SupportedLanguage = 'en',
): Promise<StoredVocabCatalog | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const res = await fetch(
      `/api/s3/get?key=${encodeURIComponent(getS3VocabKey(novelId, version, language))}`,
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data && Array.isArray(data.entries) && data.entries.length > 0) {
      return data as StoredVocabCatalog;
    }
    return null;
  } catch {
    return null;
  }
}

async function saveS3VocabCatalog(catalog: StoredVocabCatalog): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (auth.currentUser?.email?.toLowerCase() !== 'jwalter1@gmail.com') return;
  try {
    await fetch(
      `/api/s3/upload-json?key=${encodeURIComponent(getS3VocabKey(catalog.novelId, catalog.version, catalog.language || 'en'))}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(catalog),
      },
    );
  } catch {
    // Non-blocking best-effort S3 sync
  }
}

function buildSurroundingContextText(occ: VocabOccurrence): string {
  const parts: string[] = [];
  occ.prevLines.forEach((p) => parts.push(`${p.speakerName}: "${p.text}"`));
  parts.push(`>> ${occ.speakerName}: "${occ.lineText}"`);
  occ.nextLines.forEach((n) => parts.push(`${n.speakerName}: "${n.text}"`));
  return parts.join(' | ');
}

function getS3VocabAiCacheKey(
  novelId: string,
  version: BookVersion,
  language: SupportedLanguage = 'en',
): string {
  return language === 'en'
    ? `metadata/vocabulary/${novelId}_${version}_ai_cache_v3.json`
    : `metadata/vocabulary/${novelId}_${version}_${language}_ai_cache_v3.json`;
}

const SERVER_VOCAB_AI_CACHE = new Map<string, Record<string, AiCuratedWordResponse>>();
const IN_FLIGHT_SERVER_VOCAB_CACHE = new Map<
  string,
  Promise<Record<string, AiCuratedWordResponse>>
>();

async function fetchServerVocabAiCache(
  novelId: string,
  version: BookVersion,
  language: SupportedLanguage = 'en',
): Promise<Record<string, AiCuratedWordResponse>> {
  const key = `${novelId}__${version}__${language}`;
  const existing = SERVER_VOCAB_AI_CACHE.get(key);
  if (existing) return existing;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {};
  }

  const pending = IN_FLIGHT_SERVER_VOCAB_CACHE.get(key);
  if (pending) return pending;

  const promise = (async () => {
    try {
      const res = await fetch(
        `/api/s3/get?key=${encodeURIComponent(getS3VocabAiCacheKey(novelId, version, language))}`,
      );
      if (!res.ok) {
        const empty: Record<string, AiCuratedWordResponse> = {};
        SERVER_VOCAB_AI_CACHE.set(key, empty);
        return empty;
      }
      const data = await res.json();
      const map: Record<string, AiCuratedWordResponse> =
        data?.entries && typeof data.entries === 'object' ? data.entries : {};
      SERVER_VOCAB_AI_CACHE.set(key, map);
      return map;
    } catch {
      return {};
    } finally {
      IN_FLIGHT_SERVER_VOCAB_CACHE.delete(key);
    }
  })();

  IN_FLIGHT_SERVER_VOCAB_CACHE.set(key, promise);
  return promise;
}

function normalizeCacheWordKey(raw: string): string {
  return raw
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}'-]/gu, '')
    .slice(0, 80);
}

async function callCurateApi(
  novel: Novel,
  version: BookVersion,
  candidates: VocabCandidate[],
  mode: 'curate' | 'lookup' | 'details',
  targetCount: number,
  signal?: AbortSignal,
  language: SupportedLanguage = 'en',
  wordLanguage: SupportedLanguage = 'en',
): Promise<{ entries: AiCuratedWordResponse[]; error?: string; aborted?: boolean }> {
  if (signal?.aborted) {
    return { entries: [], aborted: true };
  }

  const novelId = novel.metadata.id;

  // Check server-managed shared S3 vocabulary AI cache before spending Gemini quota
  if ((mode === 'lookup' || mode === 'details') && candidates.length === 1) {
    const serverCache = await fetchServerVocabAiCache(novelId, version, language);
    const wordKey = normalizeCacheWordKey(candidates[0].word);
    const cached = serverCache[wordKey];
    if (cached) {
      const hasLookupData = Boolean(
        cached.definition?.trim() &&
          Array.isArray(cached.synonyms) &&
          cached.synonyms.length > 0,
      );
      const hasDetailsData = Boolean(
        cached.etymology?.trim() && cached.exampleSentence?.trim(),
      );
      if ((mode === 'lookup' && hasLookupData) || (mode === 'details' && hasDetailsData)) {
        return {
          entries: [{ ...cached, sourceWord: candidates[0].word }],
        };
      }
    }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { entries: [], error: 'Offline: connect to the internet to run AI analysis.' };
  }

  try {
    const payload = candidates.map((c) => {
      const primary = c.occurrences[0];
      return {
        word: c.word,
        passage: primary?.lineText || '',
        speaker: primary?.speakerName || 'Narrator',
        chapterTitle: primary?.chapterTitle || '',
        sceneTitle: primary?.sceneTitle || '',
        surroundingContext: primary ? buildSurroundingContextText(primary) : '',
      };
    });

    const response = await fetch('/api/vocabulary/curate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        novelId,
        version,
        novelTitle: novel.metadata.title,
        author: novel.metadata.author,
        year: novel.metadata.year,
        candidates: payload,
        mode,
        targetCount,
        language,
        wordLanguage,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      return {
        entries: [],
        error: data?.message || data?.error || 'Could not enrich definitions right now.',
      };
    }

    const returnedEntries: AiCuratedWordResponse[] = Array.isArray(data?.entries)
      ? data.entries
      : [];

    if (returnedEntries.length > 0) {
      const cacheMapKey = `${novelId}__${version}__${language}`;
      const existingMap = SERVER_VOCAB_AI_CACHE.get(cacheMapKey) || {};
      for (const item of returnedEntries) {
        const wKey = normalizeCacheWordKey(item.sourceWord || item.headword || '');
        if (!wKey) continue;
        existingMap[wKey] = {
          ...(existingMap[wKey] || {}),
          ...item,
          sourceWord: wKey,
        };
      }
      SERVER_VOCAB_AI_CACHE.set(cacheMapKey, existingMap);
    }

    return {
      entries: returnedEntries,
    };
  } catch (err: any) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      return { entries: [], aborted: true };
    }
    return {
      entries: [],
      error: err?.message || 'Network error while enriching vocabulary.',
    };
  }
}

function candidateToFallbackEntry(candidate: VocabCandidate): VocabEntry {
  const now = Date.now();
  return {
    id: candidate.id,
    word: candidate.word,
    status: 'unreviewed',
    isSaved: false,
    enrichedByAi: false,
    frequency: candidate.frequency,
    occurrences: candidate.occurrences,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeLookupKey(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'")
    .trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .toLowerCase();
}

function mergeAiCurationsWithCandidates(
  curated: AiCuratedWordResponse[],
  candidates: VocabCandidate[],
  excludeCommonWords = true,
  language: SupportedLanguage = 'en',
): VocabEntry[] {
  const byExact = new Map<string, VocabCandidate>();
  const byNormalized = new Map<string, VocabCandidate>();
  candidates.forEach((c) => {
    byExact.set(c.word.normalize('NFC').toLowerCase(), c);
    const norm = normalizeLookupKey(c.word);
    if (norm) byNormalized.set(norm, c);
  });

  const now = Date.now();
  const result: VocabEntry[] = [];
  const seenIds = new Set<string>();

  for (const item of curated) {
    const rawSrc = String(item.sourceWord || item.headword || '')
      .normalize('NFC')
      .trim()
      .toLowerCase();
    const normSrc = normalizeLookupKey(item.sourceWord || item.headword);
    const normHead = normalizeLookupKey(item.headword);
    const matched =
      byExact.get(rawSrc) ||
      byNormalized.get(normSrc) ||
      byNormalized.get(normHead) ||
      (candidates.length === 1 ? candidates[0] : undefined);
    if (!matched) continue;

    const displayWord =
      String(item.headword || matched.word).normalize('NFC').trim().toLowerCase() ||
      matched.word;
    if (
      language === 'en' &&
      excludeCommonWords &&
      (isCommonEnglishWord(displayWord) || isCommonEnglishWord(matched.word))
    ) {
      continue;
    }
    const id = sanitizeVocabWordId(matched.id || displayWord, language);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const cleanDef = item.definition?.trim() || undefined;
    const cleanSynonyms = Array.isArray(item.synonyms)
      ? item.synonyms.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
      : undefined;

    result.push({
      id,
      word: displayWord,
      language,
      partOfSpeech: item.partOfSpeech?.trim() || undefined,
      phonetic: item.phonetic?.trim() || undefined,
      difficulty: normalizeDifficulty(item.difficulty),
      definition: cleanDef,
      contextualNuance: item.contextualNuance?.trim() || undefined,
      etymology: item.etymology?.trim() || undefined,
      synonyms: cleanSynonyms && cleanSynonyms.length > 0 ? cleanSynonyms : undefined,
      exampleSentence: item.exampleSentence?.trim() || undefined,
      status: 'unreviewed',
      isSaved: false,
      enrichedByAi: Boolean(cleanDef),
      frequency: matched.frequency,
      occurrences: matched.occurrences,
      createdAt: now,
      updatedAt: now,
    });
  }

  return result;
}

function mergeWithUserProgress(
  novel: Novel,
  entries: VocabEntry[],
  userMap: Record<string, UserVocabProgressRecord>,
): VocabEntry[] {
  const byId = new Map<string, VocabEntry>();

  for (const entry of entries) {
    const userState = userMap[entry.id];
    byId.set(
      entry.id,
      userState
        ? {
            ...entry,
            status: userState.status || entry.status,
            isSaved: typeof userState.isSaved === 'boolean' ? userState.isSaved : entry.isSaved,
            note: userState.note ?? entry.note,
            createdAt: userState.createdAt || entry.createdAt,
            updatedAt: userState.updatedAt || entry.updatedAt,
          }
        : entry,
    );
  }

  // Rehydrate any custom words or saved records stored in user progress that aren't in catalog
  for (const record of Object.values(userMap)) {
    if (byId.has(record.id)) continue;
    const found = findWordContextsInNovel(novel, record.word);
    if (found.occurrences.length === 0 && !record.definition) continue;

    byId.set(record.id, {
      id: record.id,
      word: record.word,
      partOfSpeech: record.partOfSpeech,
      phonetic: record.phonetic,
      difficulty: record.difficulty,
      definition: record.definition,
      contextualNuance: record.contextualNuance,
      etymology: record.etymology,
      synonyms: record.synonyms,
      exampleSentence: record.exampleSentence,
      status: record.status || 'unreviewed',
      isSaved: Boolean(record.isSaved),
      isCustom: record.isCustom ?? true,
      enrichedByAi: Boolean(record.definition),
      note: record.note,
      frequency: found.frequency || found.occurrences.length,
      occurrences: found.occurrences,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  return Array.from(byId.values());
}

export async function persistVocabCatalogSnapshot(
  novelId: string,
  version: BookVersion,
  totalBookWords: number,
  candidatePoolCount: number,
  scannedCandidateIds: string[],
  entries: VocabEntry[],
  syncToCloud = true,
  removedWordIds?: string[],
  language: SupportedLanguage = 'en',
): Promise<void> {
  const existing = removedWordIds
    ? null
    : await getCachedVocabCatalog(novelId, version, language);
  const resolvedRemoved = removedWordIds ?? existing?.removedWordIds;
  const snapshot: StoredVocabCatalog = {
    novelId,
    version,
    language,
    filterVersion: CATALOG_FILTER_VERSION,
    generatedAt: Date.now(),
    totalBookWords,
    candidatePoolCount,
    scannedCandidateIds,
    ...(resolvedRemoved && resolvedRemoved.length > 0
      ? { removedWordIds: resolvedRemoved }
      : {}),
    entries,
  };
  await saveCachedVocabCatalog(snapshot);
  if (syncToCloud) {
    void saveS3VocabCatalog(snapshot);
  }
}

export async function loadBookVocabularyWorkspace(
  novel: Novel,
  version: BookVersion,
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<{
  entries: VocabEntry[];
  totalBookWords: number;
  candidates: VocabCandidate[];
  scannedCandidateIds: string[];
  userMap: Record<string, UserVocabProgressRecord>;
  extractedLanguage: SupportedLanguage;
}> {
  const novelId = novel.metadata.id;
  await ensureCommonWordsLoaded();
  const resolveLineText = makeLineResolver(language);
  const { totalBookWords, candidates, extractedLanguage } = extractBookVocabularyCandidates(
    novel,
    {
      maxCandidates: 240,
      maxOccurrencesPerWord: 20,
      language,
      resolveLineText,
    },
  );

  const userMap = await syncUserVocabProgressFromCloud(novelId, uid, language);
  const candidateIdSet = new Set(candidates.map((c) => c.id));
  const checkCommon = language === 'en';

  // 1. Check local IndexedDB catalog cache (must match current filterVersion)
  const localCatalog = await getCachedVocabCatalog(novelId, version, language);
  if (
    localCatalog &&
    (localCatalog.filterVersion ?? 1) >= CATALOG_FILTER_VERSION &&
    (localCatalog.entries.length > 0 ||
      (localCatalog.removedWordIds?.length ?? 0) > 0 ||
      (localCatalog.scannedCandidateIds?.length ?? 0) > 0)
  ) {
    const removedSet = new Set(localCatalog.removedWordIds || []);
    const filteredEntries = localCatalog.entries.filter(
      (e) =>
        !removedSet.has(e.id) &&
        (e.isCustom || !checkCommon || !isCommonEnglishWord(e.word)),
    );
    const merged = mergeWithUserProgress(novel, filteredEntries, userMap);
    const rawScanned =
      Array.isArray(localCatalog.scannedCandidateIds) &&
      localCatalog.scannedCandidateIds.length > 0
        ? localCatalog.scannedCandidateIds
        : filteredEntries.map((e) => e.id);
    const scannedCandidateIds = Array.from(
      new Set(rawScanned.filter((id) => candidateIdSet.has(id))),
    );
    return {
      entries: merged,
      totalBookWords: totalBookWords || localCatalog.totalBookWords,
      candidates,
      scannedCandidateIds,
      userMap,
      extractedLanguage,
    };
  }

  // 2. Check shared S3 catalog cache
  const s3Catalog = await fetchS3VocabCatalog(novelId, version, language);
  if (
    s3Catalog &&
    (s3Catalog.filterVersion ?? 1) >= CATALOG_FILTER_VERSION &&
    s3Catalog.entries.length > 0
  ) {
    const filteredEntries = s3Catalog.entries.filter(
      (e) => e.isCustom || !checkCommon || !isCommonEnglishWord(e.word),
    );
    const rawScanned =
      Array.isArray(s3Catalog.scannedCandidateIds) &&
      s3Catalog.scannedCandidateIds.length > 0
        ? s3Catalog.scannedCandidateIds
        : filteredEntries.map((e) => e.id);
    const scannedCandidateIds = Array.from(
      new Set(rawScanned.filter((id) => candidateIdSet.has(id))),
    );
    if (filteredEntries.length > 0) {
      const normalizedS3: StoredVocabCatalog = {
        ...s3Catalog,
        language,
        filterVersion: CATALOG_FILTER_VERSION,
        scannedCandidateIds,
        entries: filteredEntries,
      };
      await saveCachedVocabCatalog(normalizedS3);
      const merged = mergeWithUserProgress(novel, filteredEntries, userMap);
      return {
        entries: merged,
        totalBookWords: totalBookWords || normalizedS3.totalBookWords,
        candidates,
        scannedCandidateIds,
        userMap,
        extractedLanguage,
      };
    }
  }

  // 3. No prior catalog: return any rehydrated user-saved words + ready candidate pool
  const merged = mergeWithUserProgress(novel, [], userMap);
  return {
    entries: merged,
    totalBookWords,
    candidates,
    scannedCandidateIds: [],
    userMap,
    extractedLanguage,
  };
}

export async function loadReaderVocabEntries(
  novel: Novel,
  version: BookVersion,
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<VocabEntry[]> {
  const novelId = novel.metadata.id;
  await ensureCommonWordsLoaded();
  const userMap = await syncUserVocabProgressFromCloud(novelId, uid, language);
  const checkCommon = language === 'en';

  const localCatalog = await getCachedVocabCatalog(novelId, version, language);
  if (
    localCatalog &&
    (localCatalog.filterVersion ?? 1) >= CATALOG_FILTER_VERSION &&
    (localCatalog.entries.length > 0 ||
      (localCatalog.removedWordIds?.length ?? 0) > 0 ||
      (localCatalog.scannedCandidateIds?.length ?? 0) > 0)
  ) {
    const removedSet = new Set(localCatalog.removedWordIds || []);
    const filteredEntries = localCatalog.entries.filter(
      (e) =>
        !removedSet.has(e.id) &&
        (e.isCustom || !checkCommon || !isCommonEnglishWord(e.word)),
    );
    return mergeWithUserProgress(novel, filteredEntries, userMap);
  }

  const s3Catalog = await fetchS3VocabCatalog(novelId, version, language);
  if (
    s3Catalog &&
    (s3Catalog.filterVersion ?? 1) >= CATALOG_FILTER_VERSION &&
    s3Catalog.entries.length > 0
  ) {
    const filteredEntries = s3Catalog.entries.filter(
      (e) => e.isCustom || !checkCommon || !isCommonEnglishWord(e.word),
    );
    if (filteredEntries.length > 0) {
      const normalizedS3: StoredVocabCatalog = {
        ...s3Catalog,
        language,
        filterVersion: CATALOG_FILTER_VERSION,
        entries: filteredEntries,
      };
      await saveCachedVocabCatalog(normalizedS3);
      return mergeWithUserProgress(novel, filteredEntries, userMap);
    }
  }

  return mergeWithUserProgress(novel, [], userMap);
}

export async function scanNextVocabBatch(params: {
  novel: Novel;
  version: BookVersion;
  totalBookWords: number;
  candidates: VocabCandidate[];
  scannedCandidateIds: string[];
  existingEntries: VocabEntry[];
  userMap: Record<string, UserVocabProgressRecord>;
  batchSize?: number;
  signal?: AbortSignal;
  language?: SupportedLanguage;
  wordLanguage?: SupportedLanguage;
}): Promise<{
  entries: VocabEntry[];
  scannedCandidateIds: string[];
  addedCount: number;
  batchProcessedCount: number;
  done: boolean;
  aborted?: boolean;
  aiError?: string;
}> {
  const {
    novel,
    version,
    totalBookWords,
    candidates,
    scannedCandidateIds,
    existingEntries,
    userMap,
    batchSize = 20,
    signal,
    language = 'en',
    wordLanguage = 'en',
  } = params;
  const novelId = novel.metadata.id;
  await ensureCommonWordsLoaded();

  const cachedCatalog = await getCachedVocabCatalog(novelId, version, language);
  const removedSet = new Set(cachedCatalog?.removedWordIds || []);
  const scannedSet = new Set(scannedCandidateIds);
  const existingIds = new Set(existingEntries.map((e) => e.id));
  const remaining = candidates.filter(
    (c) =>
      !scannedSet.has(c.id) &&
      !existingIds.has(c.id) &&
      !removedSet.has(c.id),
  );

  if (remaining.length === 0) {
    const allScanned = Array.from(new Set(candidates.map((c) => c.id)));
    return {
      entries: existingEntries,
      scannedCandidateIds: allScanned,
      addedCount: 0,
      batchProcessedCount: 0,
      done: true,
    };
  }

  const batch = remaining.slice(0, batchSize);
  const {
    entries: curated,
    error: aiError,
    aborted,
  } = await callCurateApi(
    novel,
    version,
    batch,
    'curate',
    Math.min(18, batch.length),
    signal,
    language,
    wordLanguage,
  );

  if (aborted || signal?.aborted) {
    return {
      entries: existingEntries,
      scannedCandidateIds,
      addedCount: 0,
      batchProcessedCount: 0,
      done: false,
      aborted: true,
    };
  }

  if (aiError && curated.length === 0) {
    return {
      entries: existingEntries,
      scannedCandidateIds,
      addedCount: 0,
      batchProcessedCount: 0,
      done: false,
      aiError,
    };
  }

  const newlyEnriched = mergeAiCurationsWithCandidates(curated, batch, true, language);
  const combined = [...existingEntries];
  const seen = new Set(combined.map((e) => e.id));
  let addedCount = 0;

  for (const item of newlyEnriched) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      combined.push(item);
      addedCount += 1;
    }
  }

  const nextScannedSet = new Set(scannedCandidateIds);
  batch.forEach((c) => nextScannedSet.add(c.id));
  const nextScannedIds = Array.from(nextScannedSet);

  const merged = mergeWithUserProgress(novel, combined, userMap);
  const remainingAfter = candidates.filter(
    (c) => !nextScannedSet.has(c.id) && !seen.has(c.id),
  );
  const done = remainingAfter.length === 0;

  await persistVocabCatalogSnapshot(
    novelId,
    version,
    totalBookWords,
    candidates.length,
    nextScannedIds,
    merged,
    done,
    undefined,
    language,
  );

  return {
    entries: merged,
    scannedCandidateIds: nextScannedIds,
    addedCount,
    batchProcessedCount: batch.length,
    done,
    aiError,
  };
}

export async function enrichWordDetailsOnFirstView(
  novel: Novel,
  version: BookVersion,
  entry: VocabEntry,
  existingEntries: VocabEntry[],
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<{
  entry: VocabEntry;
  entries: VocabEntry[];
  error?: string;
}> {
  if (entry.etymology && entry.exampleSentence && entry.definition) {
    return { entry, entries: existingEntries };
  }

  const novelId = novel.metadata.id;
  const effectiveLang = entry.language || language;
  const resolveLineText = makeLineResolver(effectiveLang);
  const occurrences =
    entry.occurrences.length > 0
      ? entry.occurrences
      : findWordContextsInNovel(novel, entry.word, 20, resolveLineText).occurrences;

  const candidate: VocabCandidate = {
    id: entry.id,
    word: entry.word,
    score: 100,
    frequency: entry.frequency || occurrences.length || 1,
    occurrences,
  };

  const { entries: detailed, error: aiError } = await callCurateApi(
    novel,
    version,
    [candidate],
    'details',
    1,
    undefined,
    effectiveLang,
    entry.language && entry.language !== 'en' ? entry.language : 'en',
  );

  if (aiError && detailed.length === 0) {
    return { entry, entries: existingEntries, error: aiError };
  }

  const item =
    detailed.find(
      (d) =>
        String(d.sourceWord || d.headword || '').trim().toLowerCase() ===
        entry.word.toLowerCase(),
    ) || detailed[0];

  if (!item) {
    return {
      entry,
      entries: existingEntries,
      error: 'Could not generate origin and modern usage example for this word.',
    };
  }

  const now = Date.now();
  const updatedEntry: VocabEntry = {
    ...entry,
    partOfSpeech: entry.partOfSpeech || item.partOfSpeech?.trim() || undefined,
    phonetic: entry.phonetic || item.phonetic?.trim() || undefined,
    difficulty: entry.difficulty || normalizeDifficulty(item.difficulty),
    definition: entry.definition || item.definition?.trim() || undefined,
    etymology: item.etymology?.trim() || entry.etymology,
    exampleSentence: item.exampleSentence?.trim() || entry.exampleSentence,
    synonyms:
      entry.synonyms && entry.synonyms.length > 0
        ? entry.synonyms
        : Array.isArray(item.synonyms)
          ? item.synonyms.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
          : undefined,
    enrichedByAi: true,
    updatedAt: now,
  };

  const updatedEntries = existingEntries.map((e) =>
    e.id === entry.id ? updatedEntry : e,
  );

  const cached = await getCachedVocabCatalog(novelId, version, effectiveLang);
  const baseCatalogEntries =
    cached && cached.entries.length > 0
      ? cached.entries.some((e) => e.id === entry.id)
        ? cached.entries.map((e) => (e.id === entry.id ? updatedEntry : e))
        : [updatedEntry, ...cached.entries]
      : updatedEntries;

  const nextCatalog: StoredVocabCatalog = {
    novelId,
    version,
    language: effectiveLang,
    filterVersion: CATALOG_FILTER_VERSION,
    generatedAt: cached?.generatedAt || now,
    totalBookWords: cached?.totalBookWords || 0,
    candidatePoolCount: cached?.candidatePoolCount || baseCatalogEntries.length,
    scannedCandidateIds: cached?.scannedCandidateIds,
    entries: baseCatalogEntries,
  };
  await saveCachedVocabCatalog(nextCatalog);
  void saveS3VocabCatalog(nextCatalog);

  if (
    updatedEntry.isSaved ||
    updatedEntry.status !== 'unreviewed' ||
    updatedEntry.isCustom ||
    Boolean(updatedEntry.note)
  ) {
    await persistUserVocabEntry(novelId, updatedEntry, uid, effectiveLang);
  }

  return {
    entry: updatedEntry,
    entries: updatedEntries,
    error: aiError,
  };
}

export async function lookupAndAddBookWord(
  novel: Novel,
  version: BookVersion,
  rawQuery: string,
  existingEntries: VocabEntry[],
  uid?: string,
  language: SupportedLanguage = 'en',
): Promise<{
  entry?: VocabEntry;
  entries: VocabEntry[];
  alreadyExists?: boolean;
  error?: string;
}> {
  const cleanWord = rawQuery.trim().normalize('NFC').toLowerCase();
  if (!cleanWord) {
    return { entries: existingEntries, error: 'Enter a word to look up.' };
  }

  const resolveLineText = makeLineResolver(language);
  const found = findWordContextsInNovel(novel, cleanWord, 20, resolveLineText);
  if (found.occurrences.length === 0) {
    return {
      entries: existingEntries,
      error: `"${rawQuery.trim()}" does not appear in ${novel.metadata.title}.`,
    };
  }

  const headword = found.matchedHeadword || cleanWord;
  const wordId = sanitizeVocabWordId(headword, language);
  const wordLanguage: SupportedLanguage =
    language !== 'en' && found.matchedInResolvedText ? language : 'en';

  const existing = existingEntries.find(
    (e) => e.id === wordId || e.word.normalize('NFC').toLowerCase() === headword,
  );
  if (
    existing &&
    existing.enrichedByAi &&
    existing.definition?.trim() &&
    Array.isArray(existing.synonyms) &&
    existing.synonyms.length > 0
  ) {
    return { entry: existing, entries: existingEntries, alreadyExists: true };
  }

  const candidate: VocabCandidate = {
    id: wordId,
    word: headword,
    score: 100,
    frequency: found.frequency || found.occurrences.length,
    occurrences: found.occurrences,
  };

  const { entries: curated, error: aiError } = await callCurateApi(
    novel,
    version,
    [candidate],
    'lookup',
    1,
    undefined,
    language,
    wordLanguage,
  );

  const mergedAi = mergeAiCurationsWithCandidates(curated, [candidate], false, language);
  const newEntry: VocabEntry =
    mergedAi[0]
      ? { ...mergedAi[0], language, isCustom: true, isSaved: true }
      : { ...candidateToFallbackEntry(candidate), language, isCustom: true, isSaved: true };

  const persisted = await persistUserVocabEntry(novel.metadata.id, newEntry, uid, language);

  const updatedList = existing
    ? existingEntries.map((e) => (e.id === existing.id ? persisted : e))
    : [persisted, ...existingEntries];

  const cached = await getCachedVocabCatalog(novel.metadata.id, version, language);
  const removedWordIds = (cached?.removedWordIds || []).filter(
    (id) => id !== persisted.id && id !== wordId,
  );
  const nextCatalog: StoredVocabCatalog = {
    novelId: novel.metadata.id,
    version,
    language,
    filterVersion: CATALOG_FILTER_VERSION,
    generatedAt: Date.now(),
    totalBookWords: cached?.totalBookWords || 0,
    candidatePoolCount: cached?.candidatePoolCount || updatedList.length,
    scannedCandidateIds: cached?.scannedCandidateIds,
    ...(removedWordIds.length > 0 ? { removedWordIds } : {}),
    entries: updatedList,
  };
  await saveCachedVocabCatalog(nextCatalog);

  const resolvedError =
    aiError ||
    (!persisted.definition?.trim()
      ? 'Definition and synonyms could not be loaded. Please try again.'
      : undefined);

  return {
    entry: persisted,
    entries: updatedList,
    error: resolvedError,
  };
}

function summarizeEntries(entries: VocabEntry[]): {
  total: number;
  mastered: number;
  saved: number;
} {
  let mastered = 0;
  let saved = 0;
  for (const e of entries) {
    if (e.status === 'mastered') mastered += 1;
    if (e.isSaved) saved += 1;
  }
  return { total: entries.length, mastered, saved };
}

const previewDefinitionCache = new Map<string, VocabEntry>();

function buildPreferredLocationOccurrence(
  novel: Novel,
  cleanWord: string,
  preferredLocation?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    lineText?: string;
  },
  resolveLineText?: (text: string) => string | null,
): { occurrence?: VocabOccurrence; matchedExact: boolean; matchedInResolvedText?: boolean } {
  if (!preferredLocation) return { matchedExact: false };
  const ch = novel.chapters?.[preferredLocation.chapterIndex];
  const sc = ch?.scenes?.[preferredLocation.sceneIndex];
  const dlg = sc?.dialogue?.[preferredLocation.dialogueIndex];
  if (!ch || !sc || !dlg?.text) return { matchedExact: false };

  const speakerName = dlg.characterId
    ? novel.characters?.[dlg.characterId]?.name || dlg.characterId
    : 'Narrator';
  const translatedLine =
    preferredLocation.lineText?.trim() || resolveLineText?.(dlg.text)?.trim() || '';
  const candidateLine = translatedLine || dlg.text;
  const wordRegex = buildUnicodeWordRegex(cleanWord, 'iu');
  let targetLine = candidateLine;
  let m = wordRegex.exec(candidateLine);
  let matchedInResolved = Boolean(translatedLine && m);
  if (!m && translatedLine && candidateLine !== dlg.text) {
    m = wordRegex.exec(dlg.text);
    if (m) {
      targetLine = dlg.text;
      matchedInResolved = false;
    }
  }
  const escaped = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!m) {
    m = new RegExp(`(${escaped})`, 'iu').exec(targetLine);
  }
  const matchedExact = Boolean(
    m && m[1].normalize('NFC').toLowerCase() === cleanWord.normalize('NFC').toLowerCase(),
  );
  const matchStart = m ? m.index : 0;
  const matchedForm = m ? m[1] : cleanWord;
  const dialogueList = sc.dialogue || [];
  const dIdx = preferredLocation.dialogueIndex;

  const prevLines: VocabOccurrence['prevLines'] = [];
  for (let p = Math.max(0, dIdx - 1); p < dIdx; p++) {
    const prevDlg = dialogueList[p];
    if (prevDlg?.text) {
      prevLines.push({
        dialogueIndex: p,
        speakerName: prevDlg.characterId
          ? novel.characters?.[prevDlg.characterId]?.name || prevDlg.characterId
          : 'Narrator',
        text: (matchedInResolved && resolveLineText?.(prevDlg.text)) || prevDlg.text,
      });
    }
  }
  const nextLines: VocabOccurrence['nextLines'] = [];
  for (let n = dIdx + 1; n <= Math.min(dialogueList.length - 1, dIdx + 1); n++) {
    const nextDlg = dialogueList[n];
    if (nextDlg?.text) {
      nextLines.push({
        dialogueIndex: n,
        speakerName: nextDlg.characterId
          ? novel.characters?.[nextDlg.characterId]?.name || nextDlg.characterId
          : 'Narrator',
        text: (matchedInResolved && resolveLineText?.(nextDlg.text)) || nextDlg.text,
      });
    }
  }

  return {
    matchedExact,
    matchedInResolvedText: matchedInResolved,
    occurrence: {
      chapterIndex: preferredLocation.chapterIndex,
      chapterTitle: ch.title || `Chapter ${preferredLocation.chapterIndex + 1}`,
      sceneIndex: preferredLocation.sceneIndex,
      sceneTitle: sc.title || `Scene ${preferredLocation.sceneIndex + 1}`,
      dialogueIndex: preferredLocation.dialogueIndex,
      speakerId: dlg.characterId || 'narrator',
      speakerName,
      lineText: targetLine,
      matchedForm,
      matchStart,
      matchEnd: matchStart + matchedForm.length,
      prevLines,
      nextLines,
      background: sc.background,
    },
  };
}

export async function lookupWordDefinitionPreview(params: {
  novel: Novel;
  version: BookVersion;
  rawWord: string;
  existingEntries?: VocabEntry[];
  preferredLocation?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    lineText?: string;
  };
  signal?: AbortSignal;
  language?: SupportedLanguage;
}): Promise<{
  entry?: VocabEntry;
  alreadyInVocab?: boolean;
  isCatalogEntry?: boolean;
  error?: string;
  aborted?: boolean;
}> {
  const {
    novel,
    version,
    rawWord,
    existingEntries = [],
    preferredLocation,
    signal,
    language = 'en',
  } = params;
  const novelId = novel.metadata.id;
  const extracted = extractSingleVocabWord(rawWord);
  const cleanWord = extracted || rawWord.trim().normalize('NFC').toLowerCase();
  if (!cleanWord || /\s/.test(cleanWord)) {
    return { error: 'Select a single word to view its definition.' };
  }

  const wordId = sanitizeVocabWordId(cleanWord, language);
  const existing = existingEntries.find((e) => {
    if (e.id === wordId || e.word.normalize('NFC').toLowerCase() === cleanWord) return true;
    return e.occurrences?.some(
      (occ) => occ.matchedForm.normalize('NFC').toLowerCase() === cleanWord,
    );
  });

  if (
    existing &&
    existing.definition?.trim() &&
    ((Array.isArray(existing.synonyms) && existing.synonyms.length > 0) || existing.enrichedByAi)
  ) {
    return {
      entry: existing,
      alreadyInVocab: Boolean(existing.isSaved),
      isCatalogEntry: true,
    };
  }

  const cacheKey = `${novelId}:${version}:${language}:${cleanWord}`;
  const cachedPreview = previewDefinitionCache.get(cacheKey);
  if (
    cachedPreview &&
    cachedPreview.definition?.trim() &&
    Array.isArray(cachedPreview.synonyms) &&
    cachedPreview.synonyms.length > 0
  ) {
    return {
      entry: cachedPreview,
      alreadyInVocab: Boolean(existing?.isSaved),
      isCatalogEntry: Boolean(existing),
    };
  }

  const resolveLineText = makeLineResolver(language);
  const preferredCtx = buildPreferredLocationOccurrence(
    novel,
    cleanWord,
    preferredLocation,
    resolveLineText,
  );
  let occurrences: VocabOccurrence[] = preferredCtx.occurrence ? [preferredCtx.occurrence] : [];
  let frequency = occurrences.length;
  let matchedInResolved = Boolean(preferredCtx.matchedInResolvedText);

  if (occurrences.length === 0) {
    const found = findWordContextsInNovel(novel, cleanWord, 4, resolveLineText);
    occurrences = found.occurrences;
    frequency = found.frequency || occurrences.length;
    matchedInResolved = Boolean(found.matchedInResolvedText);
  }

  if (occurrences.length === 0) {
    return { error: `"${cleanWord}" could not be matched in ${novel.metadata.title}.` };
  }

  const wordLanguage: SupportedLanguage =
    language !== 'en' && matchedInResolved ? language : 'en';

  const candidate: VocabCandidate = {
    id: existing?.id || wordId,
    word: existing?.word || cleanWord,
    score: 100,
    frequency: Math.max(1, frequency),
    occurrences,
  };

  const { entries: curated, error: aiError, aborted } = await callCurateApi(
    novel,
    version,
    [candidate],
    'lookup',
    1,
    signal,
    language,
    wordLanguage,
  );
  if (aborted || signal?.aborted) {
    return { aborted: true };
  }

  const mergedAi = mergeAiCurationsWithCandidates(curated, [candidate], false, language);
  const aiEntry = mergedAi[0];
  if (!aiEntry) {
    return {
      entry: existing,
      alreadyInVocab: Boolean(existing?.isSaved),
      isCatalogEntry: Boolean(existing),
      error: aiError || 'Definition could not be loaded. Please try again.',
    };
  }

  const previewEntry: VocabEntry = {
    ...aiEntry,
    language,
    partOfSpeech: aiEntry.partOfSpeech || existing?.partOfSpeech,
    phonetic: aiEntry.phonetic || existing?.phonetic,
    definition: aiEntry.definition || existing?.definition,
    contextualNuance: aiEntry.contextualNuance || existing?.contextualNuance,
    etymology: aiEntry.etymology || existing?.etymology,
    exampleSentence: aiEntry.exampleSentence || existing?.exampleSentence,
    synonyms:
      aiEntry.synonyms && aiEntry.synonyms.length > 0
        ? aiEntry.synonyms
        : existing?.synonyms,
    status: existing?.status || 'unreviewed',
    note: existing?.note,
    isCustom: existing?.isCustom ?? true,
    isSaved: Boolean(existing?.isSaved),
  };

  if (previewEntry.definition?.trim()) {
    previewDefinitionCache.set(cacheKey, previewEntry);
    const headwordKey = `${novelId}:${version}:${language}:${previewEntry.word.normalize('NFC').toLowerCase()}`;
    previewDefinitionCache.set(headwordKey, previewEntry);
  }

  return {
    entry: previewEntry,
    alreadyInVocab: Boolean(existing?.isSaved),
    isCatalogEntry: Boolean(existing),
    error: !previewEntry.definition?.trim()
      ? aiError || 'Definition and synonyms could not be loaded. Please try again.'
      : undefined,
  };
}

export async function addHighlightedWordToVocabulary(params: {
  novel: Novel;
  version: BookVersion;
  rawWord: string;
  preferredLocation?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
    lineText?: string;
  };
  preloadedEntry?: VocabEntry;
  uid?: string;
  language?: SupportedLanguage;
}): Promise<{
  entry?: VocabEntry;
  alreadyExists?: boolean;
  summary?: { total: number; mastered: number; saved: number };
  error?: string;
}> {
  const {
    novel,
    version,
    rawWord,
    preferredLocation,
    preloadedEntry,
    uid,
    language = 'en',
  } = params;
  const novelId = novel.metadata.id;
  const extracted = extractSingleVocabWord(rawWord);
  const cleanWord = extracted || rawWord.trim().normalize('NFC').toLowerCase();
  if (!cleanWord || /\s/.test(cleanWord)) {
    return { error: 'Highlight a single word to add it to your vocabulary.' };
  }

  const resolveLineText = makeLineResolver(language);
  const found = findWordContextsInNovel(novel, cleanWord, 20, resolveLineText);
  let occurrences = [...found.occurrences];
  let preferredMatchedExact = false;
  let matchedInResolved = Boolean(found.matchedInResolvedText);

  if (preferredLocation) {
    const exactLocIdx = occurrences.findIndex(
      (occ) =>
        occ.chapterIndex === preferredLocation.chapterIndex &&
        occ.sceneIndex === preferredLocation.sceneIndex &&
        occ.dialogueIndex === preferredLocation.dialogueIndex,
    );
    if (exactLocIdx > 0) {
      const [preferred] = occurrences.splice(exactLocIdx, 1);
      occurrences.unshift(preferred);
      preferredMatchedExact =
        preferred.matchedForm.normalize('NFC').toLowerCase() === cleanWord;
    } else if (exactLocIdx === 0) {
      preferredMatchedExact =
        occurrences[0].matchedForm.normalize('NFC').toLowerCase() === cleanWord;
    } else if (exactLocIdx === -1) {
      const preferredCtx = buildPreferredLocationOccurrence(
        novel,
        cleanWord,
        preferredLocation,
        resolveLineText,
      );
      if (preferredCtx.occurrence) {
        preferredMatchedExact = preferredCtx.matchedExact;
        matchedInResolved = Boolean(preferredCtx.matchedInResolvedText);
        occurrences.unshift(preferredCtx.occurrence);
      }
    }
  }

  if (occurrences.length === 0) {
    return {
      error: `"${cleanWord}" could not be matched in ${novel.metadata.title}.`,
    };
  }

  const headword = preferredMatchedExact ? cleanWord : found.matchedHeadword || cleanWord;
  const wordId = sanitizeVocabWordId(headword, language);
  const altWordId = sanitizeVocabWordId(cleanWord, language);
  const wordLanguage: SupportedLanguage =
    language !== 'en' && matchedInResolved ? language : 'en';

  const cached = await getCachedVocabCatalog(novelId, version, language);
  const userMap = await getLocalUserVocabMap(novelId, uid, language);
  const baseEntries =
    cached && (cached.filterVersion ?? 1) >= CATALOG_FILTER_VERSION
      ? cached.entries
      : [];
  const currentEntries = mergeWithUserProgress(novel, baseEntries, userMap);

  const existing = currentEntries.find(
    (e) =>
      e.id === wordId ||
      e.id === altWordId ||
      e.word.normalize('NFC').toLowerCase() === headword ||
      e.word.normalize('NFC').toLowerCase() === cleanWord,
  );

  const hasCompleteLexicon = Boolean(
    existing &&
      existing.enrichedByAi &&
      existing.definition?.trim() &&
      Array.isArray(existing.synonyms) &&
      existing.synonyms.length > 0,
  );

  if (existing && hasCompleteLexicon) {
    if (!existing.isSaved) {
      const updated = await persistUserVocabEntry(
        novelId,
        { ...existing, language, isSaved: true, isCustom: existing.isCustom ?? true },
        uid,
        language,
      );
      const updatedList = currentEntries.map((e) => (e.id === existing.id ? updated : e));
      await saveCachedVocabCatalog({
        novelId,
        version,
        language,
        filterVersion: CATALOG_FILTER_VERSION,
        generatedAt: cached?.generatedAt || Date.now(),
        totalBookWords: cached?.totalBookWords || 0,
        candidatePoolCount: cached?.candidatePoolCount || updatedList.length,
        scannedCandidateIds: cached?.scannedCandidateIds,
        entries: updatedList,
      });
      return {
        entry: updated,
        alreadyExists: false,
        summary: summarizeEntries(updatedList),
      };
    }
    return {
      entry: existing,
      alreadyExists: true,
      summary: summarizeEntries(currentEntries),
    };
  }

  const preloadedHasCompleteLexicon = Boolean(
    preloadedEntry &&
      preloadedEntry.enrichedByAi &&
      preloadedEntry.definition?.trim() &&
      Array.isArray(preloadedEntry.synonyms) &&
      preloadedEntry.synonyms.length > 0,
  );

  let aiEntry: VocabEntry | undefined = preloadedHasCompleteLexicon ? preloadedEntry : undefined;
  let aiError: string | undefined;

  if (!aiEntry) {
    const candidate: VocabCandidate = {
      id: existing?.id || wordId,
      word: headword,
      score: 100,
      frequency: found.frequency || occurrences.length,
      occurrences,
    };

    const curatedRes = await callCurateApi(
      novel,
      version,
      [candidate],
      'lookup',
      1,
      undefined,
      language,
      wordLanguage,
    );
    aiError = curatedRes.error;
    const mergedAi = mergeAiCurationsWithCandidates(
      curatedRes.entries,
      [candidate],
      false,
      language,
    );
    aiEntry = mergedAi[0];
  }

  const wasAlreadySaved = Boolean(existing?.isSaved && existing?.enrichedByAi);

  const fallbackCandidate: VocabCandidate = {
    id: existing?.id || wordId,
    word: headword,
    score: 100,
    frequency: found.frequency || occurrences.length,
    occurrences,
  };

  const newEntry: VocabEntry = aiEntry
    ? {
        ...aiEntry,
        language,
        id: existing?.id || aiEntry.id || wordId,
        word: aiEntry.word || existing?.word || headword,
        frequency: Math.max(aiEntry.frequency || 0, found.frequency || occurrences.length),
        occurrences: occurrences.length > 0 ? occurrences : aiEntry.occurrences,
        partOfSpeech: aiEntry.partOfSpeech || existing?.partOfSpeech,
        phonetic: aiEntry.phonetic || existing?.phonetic,
        definition: aiEntry.definition || existing?.definition,
        contextualNuance: aiEntry.contextualNuance || existing?.contextualNuance,
        etymology: aiEntry.etymology || existing?.etymology,
        exampleSentence: aiEntry.exampleSentence || existing?.exampleSentence,
        synonyms:
          aiEntry.synonyms && aiEntry.synonyms.length > 0
            ? aiEntry.synonyms
            : existing?.synonyms,
        status: existing?.status || 'unreviewed',
        note: existing?.note,
        isCustom: true,
        isSaved: true,
      }
    : {
        ...(existing || candidateToFallbackEntry(fallbackCandidate)),
        language,
        occurrences: occurrences.length > 0 ? occurrences : existing?.occurrences || [],
        status: existing?.status || 'unreviewed',
        note: existing?.note,
        isCustom: true,
        isSaved: true,
      };

  const persisted = await persistUserVocabEntry(novelId, newEntry, uid, language);
  const updatedList = existing
    ? currentEntries.map((e) => (e.id === existing.id ? persisted : e))
    : [persisted, ...currentEntries];

  const removedWordIds = (cached?.removedWordIds || []).filter(
    (id) => id !== persisted.id && id !== wordId && id !== altWordId,
  );
  await saveCachedVocabCatalog({
    novelId,
    version,
    language,
    filterVersion: CATALOG_FILTER_VERSION,
    generatedAt: cached?.generatedAt || Date.now(),
    totalBookWords: cached?.totalBookWords || 0,
    candidatePoolCount: cached?.candidatePoolCount || updatedList.length,
    scannedCandidateIds: cached?.scannedCandidateIds,
    ...(removedWordIds.length > 0 ? { removedWordIds } : {}),
    entries: updatedList,
  });

  const resolvedError =
    aiError ||
    (!persisted.definition?.trim()
      ? 'Definition and synonyms could not be loaded. Please try again.'
      : undefined);

  return {
    entry: persisted,
    alreadyExists: wasAlreadySaved,
    summary: summarizeEntries(updatedList),
    error: resolvedError,
  };
}

export async function removeBookVocabWord(params: {
  novelId: string;
  version: BookVersion;
  entry: Pick<VocabEntry, 'id' | 'word'>;
  existingEntries?: VocabEntry[];
  uid?: string;
  totalBookWords?: number;
  candidatePoolCount?: number;
  scannedCandidateIds?: string[];
  language?: SupportedLanguage;
}): Promise<{
  entries: VocabEntry[];
  summary: { total: number; mastered: number; saved: number };
}> {
  const {
    novelId,
    version,
    entry,
    existingEntries,
    uid,
    totalBookWords,
    candidatePoolCount,
    scannedCandidateIds,
    language = 'en',
  } = params;

  const targetId = sanitizeVocabWordId(entry.id || entry.word, language);
  const altId = sanitizeVocabWordId(entry.word, language);
  const idsToRemove = new Set<string>([entry.id, targetId, altId]);

  await removeUserVocabEntry(novelId, targetId, uid, language);
  if (altId !== targetId) {
    await removeUserVocabEntry(novelId, altId, uid, language);
  }

  const cached = await getCachedVocabCatalog(novelId, version, language);
  const baseEntries = existingEntries ?? cached?.entries ?? [];
  const updatedEntries = baseEntries.filter(
    (item) =>
      !idsToRemove.has(item.id) &&
      item.word.normalize('NFC').toLowerCase() !== entry.word.normalize('NFC').toLowerCase(),
  );

  const nextRemovedIds = Array.from(
    new Set([...(cached?.removedWordIds || []), ...idsToRemove]),
  ).slice(-500);

  const nextCatalog: StoredVocabCatalog = {
    novelId,
    version,
    language,
    filterVersion: CATALOG_FILTER_VERSION,
    generatedAt: cached?.generatedAt || Date.now(),
    totalBookWords: totalBookWords ?? cached?.totalBookWords ?? 0,
    candidatePoolCount:
      candidatePoolCount ?? cached?.candidatePoolCount ?? updatedEntries.length,
    scannedCandidateIds: scannedCandidateIds ?? cached?.scannedCandidateIds,
    removedWordIds: nextRemovedIds,
    entries: updatedEntries,
  };

  await saveCachedVocabCatalog(nextCatalog);
  if ((nextCatalog.scannedCandidateIds?.length ?? 0) > 0) {
    void saveS3VocabCatalog(nextCatalog);
  }

  return {
    entries: updatedEntries,
    summary: summarizeEntries(updatedEntries),
  };
}
