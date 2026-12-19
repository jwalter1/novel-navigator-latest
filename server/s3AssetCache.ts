import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const SAFE_NOVEL_ID_RE = /^[a-z0-9-]{1,80}$/;
const SAFE_TOKEN_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_TTS_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB safety cap
const MAX_VOCAB_CACHE_ENTRIES = 2000;

export interface ServerVocabAiCacheEntry {
  sourceWord: string;
  headword?: string;
  partOfSpeech?: string;
  phonetic?: string;
  difficulty?: "Elevated" | "Literary" | "Arcane";
  definition?: string;
  etymology?: string;
  exampleSentence?: string;
  synonyms?: string[];
  updatedAt: number;
}

const SUPPORTED_VOCAB_LANGUAGES = new Set([
  "en", "es", "fr", "de", "it", "pt", "ru", "uk", "el", "ja", "zh", "ko", "ar", "he", "arc", "pi",
]);

export interface ServerVocabAiCacheFile {
  version: 3;
  novelId: string;
  bookVersion: "abridged" | "unabridged" | "full";
  language?: string;
  updatedAt: number;
  entries: Record<string, ServerVocabAiCacheEntry>;
  curatedWords?: string[];
}

/**
 * Deterministic 32-bit base36 text hash matching client ttsService.hashString().
 */
export function hashAudioText(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

/**
 * Strictly derives a validated shared TTS audio S3 key on the server.
 * Never accepts arbitrary paths or traversal segments from the browser.
 */
export function buildValidatedTtsS3Key(params: {
  novelId?: unknown;
  characterId?: unknown;
  voiceIdentifier?: unknown;
  text: string;
  languageCode?: unknown;
}): string | null {
  const { text } = params;
  if (typeof text !== "string" || !text.trim() || text.length > 5500) {
    return null;
  }

  let safeNovelId = "";
  if (params.novelId !== undefined && params.novelId !== null && params.novelId !== "") {
    if (typeof params.novelId !== "string") return null;
    const trimmed = params.novelId.trim().toLowerCase();
    if (!SAFE_NOVEL_ID_RE.test(trimmed)) return null;
    safeNovelId = trimmed;
  }

  const rawCharId =
    typeof params.characterId === "string" && params.characterId.trim()
      ? params.characterId.trim()
      : "narrator";
  if (!SAFE_TOKEN_ID_RE.test(rawCharId)) return null;

  if (typeof params.voiceIdentifier !== "string") return null;
  const safeVoiceId = params.voiceIdentifier.trim();
  if (!SAFE_TOKEN_ID_RE.test(safeVoiceId)) return null;

  let langSuffix = "";
  if (typeof params.languageCode === "string" && params.languageCode.trim()) {
    const normalizedLang = params.languageCode.trim().toLowerCase();
    if (/^[a-z]{2,3}$/.test(normalizedLang) && normalizedLang !== "en") {
      langSuffix = `_${normalizedLang}`;
    }
  }

  const prefix = safeNovelId ? `novels/${safeNovelId}/audio/` : "audio/";
  const docId = `${rawCharId}_${safeVoiceId}${langSuffix}_${hashAudioText(text)}`;
  return `${prefix}${docId}.pcm`;
}

function resolveConfinedLocalS3Path(key: string): string | null {
  const s3LocalDir = path.resolve(process.cwd(), "s3_local");
  const resolved = path.resolve(s3LocalDir, key);
  if (!resolved.startsWith(s3LocalDir + path.sep)) {
    return null;
  }
  return resolved;
}

/**
 * Persists server-generated TTS audio to S3 (or local s3_local fallback).
 * Enforces write-once semantics when allowOverwrite is false so non-admin users
 * can populate missing shared cache entries without overwriting existing assets.
 */
export async function writeTtsAudioToS3Cache(params: {
  s3Client: S3Client | null;
  bucket?: string;
  key: string;
  audioBuffer: Buffer;
  allowOverwrite: boolean;
}): Promise<"written" | "exists" | "skipped"> {
  const { s3Client, bucket, key, audioBuffer, allowOverwrite } = params;
  if (!audioBuffer || audioBuffer.length === 0 || audioBuffer.length > MAX_TTS_AUDIO_BYTES) {
    return "skipped";
  }

  if (s3Client && bucket) {
    try {
      if (!allowOverwrite) {
        try {
          await s3Client.send(
            new HeadObjectCommand({ Bucket: bucket, Key: key }),
          );
          return "exists";
        } catch (headErr: any) {
          const code = headErr?.name || headErr?.Code || "";
          const status = headErr?.$metadata?.httpStatusCode;
          if (code !== "NotFound" && code !== "NoSuchKey" && status !== 404) {
            throw headErr;
          }
        }
      }

      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: audioBuffer,
          ContentType: "application/octet-stream",
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
      return "written";
    } catch (err) {
      console.warn(`[Server TTS Cache] S3 write failed for ${key}:`, err);
      return "skipped";
    }
  }

  // Local S3 emulator fallback (strictly confined inside s3_local/)
  try {
    const localPath = resolveConfinedLocalS3Path(key);
    if (!localPath) return "skipped";
    if (!allowOverwrite && fs.existsSync(localPath)) {
      return "exists";
    }
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    const tmpPath = `${localPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, audioBuffer);
    fs.renameSync(tmpPath, localPath);
    return "written";
  } catch (err) {
    console.warn(`[Server TTS Cache] Local cache write failed for ${key}:`, err);
    return "skipped";
  }
}

export function buildValidatedVocabAiCacheKey(
  novelId: unknown,
  version: unknown,
  language: unknown = "en",
): { key: string; novelId: string; bookVersion: "abridged" | "unabridged"; language: string } | null {
  if (typeof novelId !== "string") return null;
  const safeNovelId = novelId.trim().toLowerCase();
  if (!SAFE_NOVEL_ID_RE.test(safeNovelId)) return null;

  if (version !== "abridged" && version !== "unabridged" && version !== "full") return null;
  const normalizedVersion: "abridged" | "unabridged" =
    version === "full" ? "unabridged" : version;

  const rawLang = typeof language === "string" ? language.trim().toLowerCase() : "en";
  const safeLang = SUPPORTED_VOCAB_LANGUAGES.has(rawLang) ? rawLang : "en";

  const key =
    safeLang === "en"
      ? `metadata/vocabulary/${safeNovelId}_${normalizedVersion}_ai_cache_v3.json`
      : `metadata/vocabulary/${safeNovelId}_${normalizedVersion}_${safeLang}_ai_cache_v3.json`;

  return {
    key,
    novelId: safeNovelId,
    bookVersion: normalizedVersion,
    language: safeLang,
  };
}

export function sanitizeNormalizedWordKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}'-]/gu, "")
    .slice(0, 80);
}

function sanitizeDifficulty(raw: unknown): "Elevated" | "Literary" | "Arcane" | undefined {
  if (raw === "Elevated" || raw === "Literary" || raw === "Arcane") {
    return raw;
  }
  return undefined;
}

function sanitizeGeminiVocabEntry(
  raw: Record<string, unknown>,
  now: number,
): ServerVocabAiCacheEntry | null {
  const sourceWord = sanitizeNormalizedWordKey(raw.sourceWord || raw.headword);
  if (!sourceWord) return null;

  const entry: ServerVocabAiCacheEntry = {
    sourceWord,
    updatedAt: now,
  };

  if (typeof raw.headword === "string" && raw.headword.trim()) {
    entry.headword = raw.headword.trim().slice(0, 80);
  }
  if (typeof raw.partOfSpeech === "string" && raw.partOfSpeech.trim()) {
    entry.partOfSpeech = raw.partOfSpeech.trim().slice(0, 60);
  }
  if (typeof raw.phonetic === "string" && raw.phonetic.trim()) {
    entry.phonetic = raw.phonetic.trim().slice(0, 80);
  }
  const diff = sanitizeDifficulty(raw.difficulty);
  if (diff) entry.difficulty = diff;

  if (typeof raw.definition === "string" && raw.definition.trim()) {
    entry.definition = raw.definition.trim().slice(0, 1000);
  }
  if (typeof raw.etymology === "string" && raw.etymology.trim()) {
    entry.etymology = raw.etymology.trim().slice(0, 600);
  }
  if (typeof raw.exampleSentence === "string" && raw.exampleSentence.trim()) {
    entry.exampleSentence = raw.exampleSentence.trim().slice(0, 800);
  }
  if (Array.isArray(raw.synonyms) && raw.synonyms.length > 0) {
    const cleanSyns = raw.synonyms
      .map((s) => (typeof s === "string" ? s.trim().slice(0, 60) : ""))
      .filter(Boolean)
      .slice(0, 6);
    if (cleanSyns.length > 0) entry.synonyms = cleanSyns;
  }

  if (!entry.definition && !entry.etymology && !entry.exampleSentence) {
    return null;
  }
  return entry;
}

async function readExistingVocabCache(params: {
  s3Client: S3Client | null;
  bucket?: string;
  key: string;
}): Promise<ServerVocabAiCacheFile | null> {
  const { s3Client, bucket, key } = params;

  if (s3Client && bucket) {
    try {
      const response = await s3Client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      const text = await response.Body?.transformToString("utf8");
      if (!text) return null;
      const parsed = JSON.parse(text) as Partial<ServerVocabAiCacheFile>;
      if (parsed?.entries && typeof parsed.entries === "object") {
        return parsed as ServerVocabAiCacheFile;
      }
      return null;
    } catch {
      return null;
    }
  }

  try {
    const localPath = resolveConfinedLocalS3Path(key);
    if (!localPath || !fs.existsSync(localPath)) return null;
    const parsed = JSON.parse(
      fs.readFileSync(localPath, "utf8"),
    ) as Partial<ServerVocabAiCacheFile>;
    if (parsed?.entries && typeof parsed.entries === "object") {
      return parsed as ServerVocabAiCacheFile;
    }
    return null;
  } catch {
    return null;
  }
}

export async function lookupServerVocabAiCache(params: {
  s3Client: S3Client | null;
  bucket?: string;
  key: string;
  candidates: Array<{ word: string }>;
  mode: "curate" | "lookup" | "details";
  targetCount: number;
}): Promise<{ hit: boolean; entries: ServerVocabAiCacheEntry[] }> {
  const { s3Client, bucket, key, candidates, mode, targetCount } = params;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return { hit: false, entries: [] };
  }

  const existingFile = await readExistingVocabCache({ s3Client, bucket, key });
  if (!existingFile?.entries) {
    return { hit: false, entries: [] };
  }

  const map = existingFile.entries;
  const hasLookupData = (e?: ServerVocabAiCacheEntry) =>
    Boolean(
      e &&
        e.definition?.trim() &&
        Array.isArray(e.synonyms) &&
        e.synonyms.length > 0,
    );
  const hasDetailsData = (e?: ServerVocabAiCacheEntry) =>
    Boolean(
      e &&
        e.etymology?.trim() &&
        e.exampleSentence?.trim() &&
        e.definition?.trim(),
    );

  if (mode === "lookup" || mode === "details") {
    const matched: ServerVocabAiCacheEntry[] = [];
    for (const c of candidates) {
      const normKey = sanitizeNormalizedWordKey(c.word);
      const cached = normKey ? map[normKey] : undefined;
      const valid =
        mode === "details" ? hasDetailsData(cached) : hasLookupData(cached);
      if (!valid || !cached) {
        return { hit: false, entries: [] };
      }
      matched.push({ ...cached, sourceWord: c.word });
    }
    return { hit: matched.length > 0, entries: matched };
  }

  // mode === "curate": serve cached curated set when a prior full curation exists
  // or when enough requested candidates already have complete cached definitions.
  const candidateWordMap = new Map<string, string>();
  for (const c of candidates) {
    const normKey = sanitizeNormalizedWordKey(c.word);
    if (normKey && !candidateWordMap.has(normKey)) {
      candidateWordMap.set(normKey, c.word);
    }
  }

  if (Array.isArray(existingFile.curatedWords) && existingFile.curatedWords.length > 0) {
    const curatedMatched: ServerVocabAiCacheEntry[] = [];
    for (const w of existingFile.curatedWords) {
      const normKey = sanitizeNormalizedWordKey(w);
      const cached = normKey ? map[normKey] : undefined;
      if (cached && hasLookupData(cached)) {
        curatedMatched.push({
          ...cached,
          sourceWord: candidateWordMap.get(normKey) || cached.sourceWord,
        });
      }
    }
    if (curatedMatched.length >= Math.min(targetCount, 8)) {
      return { hit: true, entries: curatedMatched.slice(0, targetCount) };
    }
  }

  const directMatched: ServerVocabAiCacheEntry[] = [];
  for (const [normKey, origWord] of candidateWordMap.entries()) {
    const cached = map[normKey];
    if (cached && hasLookupData(cached)) {
      directMatched.push({ ...cached, sourceWord: origWord });
    }
  }
  const minThreshold = Math.min(
    targetCount,
    Math.max(1, Math.ceil(candidateWordMap.size * 0.5)),
  );
  if (directMatched.length >= minThreshold) {
    return { hit: true, entries: directMatched.slice(0, targetCount) };
  }

  return { hit: false, entries: [] };
}

/**
 * Merges server-generated Gemini vocabulary definitions/etymologies/examples into a
 * shared write-once-per-field S3 JSON cache so all readers benefit from prior lookups.
 */
export async function mergeServerVocabAiCache(params: {
  s3Client: S3Client | null;
  bucket?: string;
  novelId: string;
  bookVersion: "abridged" | "unabridged" | "full";
  language?: string;
  key: string;
  entries: Array<Record<string, unknown>>;
  allowOverwrite: boolean;
  recordAsCuratedSet?: boolean;
}): Promise<number> {
  const {
    s3Client,
    bucket,
    novelId,
    bookVersion,
    language = "en",
    key,
    entries,
    allowOverwrite,
    recordAsCuratedSet = false,
  } = params;
  if (!Array.isArray(entries) || entries.length === 0) return 0;

  const now = Date.now();
  const existingFile = await readExistingVocabCache({ s3Client, bucket, key });
  const map: Record<string, ServerVocabAiCacheEntry> = {
    ...(existingFile?.entries || {}),
  };

  let changes = 0;

  for (const rawEntry of entries) {
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const clean = sanitizeGeminiVocabEntry(rawEntry, now);
    if (!clean) continue;

    const prev = map[clean.sourceWord];
    if (!prev) {
      if (Object.keys(map).length >= MAX_VOCAB_CACHE_ENTRIES) {
        continue;
      }
      map[clean.sourceWord] = clean;
      changes += 1;
      continue;
    }

    // Write-once per field for non-admin users; fills missing fields (e.g. etymology/exampleSentence)
    let entryChanged = false;
    const merged: ServerVocabAiCacheEntry = { ...prev };
    const fields: Array<keyof ServerVocabAiCacheEntry> = [
      "headword",
      "partOfSpeech",
      "phonetic",
      "difficulty",
      "definition",
      "etymology",
      "exampleSentence",
      "synonyms",
    ];

    for (const field of fields) {
      const nextVal = clean[field];
      const prevVal = prev[field];
      const hasNext = Array.isArray(nextVal) ? nextVal.length > 0 : Boolean(nextVal);
      const hasPrev = Array.isArray(prevVal) ? prevVal.length > 0 : Boolean(prevVal);
      if (hasNext && (!hasPrev || allowOverwrite)) {
        (merged as any)[field] = nextVal;
        entryChanged = true;
      }
    }

    if (entryChanged) {
      merged.updatedAt = now;
      map[clean.sourceWord] = merged;
      changes += 1;
    }
  }

  const nextCuratedWords = recordAsCuratedSet
    ? Array.from(
        new Set(
          entries
            .map((raw) =>
              sanitizeNormalizedWordKey(
                (raw as Record<string, unknown>)?.sourceWord ||
                  (raw as Record<string, unknown>)?.headword,
              ),
            )
            .filter(Boolean),
        ),
      ).slice(0, 60)
    : existingFile?.curatedWords;

  if (changes === 0 && !recordAsCuratedSet) return 0;

  const nextFile: ServerVocabAiCacheFile = {
    version: 3,
    novelId,
    bookVersion,
    ...(language && language !== "en" ? { language } : {}),
    updatedAt: now,
    entries: map,
    ...(nextCuratedWords && nextCuratedWords.length > 0
      ? { curatedWords: nextCuratedWords }
      : {}),
  };
  const payload = JSON.stringify(nextFile);

  if (s3Client && bucket) {
    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: Buffer.from(payload, "utf8"),
          ContentType: "application/json",
          CacheControl: "no-cache",
        }),
      );
      return changes;
    } catch (err) {
      console.warn(`[Server Vocab Cache] S3 write failed for ${key}:`, err);
      return 0;
    }
  }

  try {
    const localPath = resolveConfinedLocalS3Path(key);
    if (!localPath) return 0;
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    const tmpPath = `${localPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, payload, "utf8");
    fs.renameSync(tmpPath, localPath);
    return changes;
  } catch (err) {
    console.warn(`[Server Vocab Cache] Local write failed for ${key}:`, err);
    return 0;
  }
}

// ============================================================================
// Reusable Persistent Reference-Data JSON Cache (In-Memory LRU + S3 + Local Fallback)
// ============================================================================

const PERSISTENT_JSON_MEM_CACHE_MAX = 400;
const persistentJsonMemCache = new Map<string, { storedAt: number; data: unknown }>();
const SAFE_CACHE_KEY_RE = /^reference-cache\/[a-z0-9/_-]{3,220}\.json$/i;

function isSafeReferenceCacheKey(key: string): boolean {
  if (!SAFE_CACHE_KEY_RE.test(key)) return false;
  if (key.includes("..") || key.includes("//") || key.includes("\\")) return false;
  return true;
}

export function sha256CacheHash(input: string, length = 32): string {
  return crypto
    .createHash("sha256")
    .update(input)
    .digest("hex")
    .slice(0, Math.max(8, Math.min(64, length)));
}

export function sanitizeCacheSlug(raw: string, fallback = "item", maxLen = 64): string {
  const slug = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen);
  return slug || fallback;
}

function setMemCacheEntry(key: string, data: unknown): void {
  if (persistentJsonMemCache.has(key)) {
    persistentJsonMemCache.delete(key);
  }
  persistentJsonMemCache.set(key, { storedAt: Date.now(), data });
  if (persistentJsonMemCache.size > PERSISTENT_JSON_MEM_CACHE_MAX) {
    const oldest = persistentJsonMemCache.keys().next().value;
    if (oldest !== undefined) {
      persistentJsonMemCache.delete(oldest);
    }
  }
}

/**
 * Reads a JSON object from bounded in-memory cache -> S3 -> local s3_local fallback.
 * When `maxAgeMs` is provided, entries whose top-level `cachedAt` (ms) is older than
 * `maxAgeMs` are treated as expired cache misses.
 */
export async function readPersistentJsonCache<T>(params: {
  s3Client: S3Client | null;
  bucket?: string;
  key: string;
  maxAgeMs?: number;
}): Promise<T | null> {
  const { s3Client, bucket, key, maxAgeMs } = params;
  if (!isSafeReferenceCacheKey(key)) return null;

  const isFresh = (candidate: any): boolean => {
    if (!candidate || typeof candidate !== "object") return false;
    if (typeof maxAgeMs === "number" && maxAgeMs > 0) {
      const ts = Number(candidate.cachedAt ?? candidate.updatedAt ?? 0);
      if (!Number.isFinite(ts) || ts <= 0 || Date.now() - ts > maxAgeMs) {
        return false;
      }
    }
    return true;
  };

  const memHit = persistentJsonMemCache.get(key);
  if (memHit && isFresh(memHit.data)) {
    return memHit.data as T;
  }

  if (s3Client && bucket) {
    try {
      const response = await s3Client.send(
        new GetObjectCommand({ Bucket: bucket, Key: key }),
      );
      const text = await response.Body?.transformToString("utf8");
      if (!text) return null;
      const parsed = JSON.parse(text);
      if (!isFresh(parsed)) return null;
      setMemCacheEntry(key, parsed);
      return parsed as T;
    } catch (err: any) {
      const code = err?.name || err?.Code || err?.$metadata?.httpStatusCode;
      if (code !== "NoSuchKey" && code !== "NotFound" && code !== 404) {
        console.warn(`[ReferenceCache] S3 read warning for ${key}:`, err?.message || String(err));
      }
    }
  }

  try {
    const localPath = resolveConfinedLocalS3Path(key);
    if (!localPath || !fs.existsSync(localPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(localPath, "utf8"));
    if (!isFresh(parsed)) return null;
    setMemCacheEntry(key, parsed);
    return parsed as T;
  } catch {
    return null;
  }
}

/**
 * Persists a JSON object to bounded in-memory cache + S3 (or confined s3_local fallback).
 */
export async function writePersistentJsonCache(params: {
  s3Client: S3Client | null;
  bucket?: string;
  key: string;
  data: Record<string, unknown>;
  maxBytes?: number;
}): Promise<boolean> {
  const { s3Client, bucket, key, data, maxBytes = 2 * 1024 * 1024 } = params;
  if (!isSafeReferenceCacheKey(key)) return false;

  const envelope = {
    cachedAt: Date.now(),
    ...data,
  };
  const payload = JSON.stringify(envelope);
  if (Buffer.byteLength(payload, "utf8") > maxBytes) {
    console.warn(`[ReferenceCache] Skipping oversized cache entry for ${key}`);
    return false;
  }

  setMemCacheEntry(key, envelope);

  if (s3Client && bucket) {
    try {
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: Buffer.from(payload, "utf8"),
          ContentType: "application/json",
          CacheControl: "no-cache",
        }),
      );
      return true;
    } catch (err: any) {
      console.warn(`[ReferenceCache] S3 write failed for ${key}:`, err?.message || String(err));
      return false;
    }
  }

  try {
    const localPath = resolveConfinedLocalS3Path(key);
    if (!localPath) return false;
    fs.mkdirSync(path.dirname(localPath), { recursive: true });
    const tmpPath = `${localPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, payload, "utf8");
    fs.renameSync(tmpPath, localPath);
    return true;
  } catch (err: any) {
    console.warn(`[ReferenceCache] Local write failed for ${key}:`, err?.message || String(err));
    return false;
  }
}

/**
 * Removes a cached reference-data entry from memory + S3 (or confined s3_local fallback).
 */
export async function deletePersistentJsonCache(params: {
  s3Client: S3Client | null;
  bucket?: string;
  key: string;
}): Promise<void> {
  const { s3Client, bucket, key } = params;
  if (!isSafeReferenceCacheKey(key)) return;

  persistentJsonMemCache.delete(key);

  if (s3Client && bucket) {
    try {
      await s3Client.send(
        new DeleteObjectCommand({ Bucket: bucket, Key: key }),
      );
    } catch {
      // Ignore missing key on invalidation
    }
    return;
  }

  try {
    const localPath = resolveConfinedLocalS3Path(key);
    if (localPath && fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  } catch {
    // Ignore local cleanup errors
  }
}
