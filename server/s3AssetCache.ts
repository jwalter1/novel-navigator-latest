import fs from "fs";
import path from "path";
import {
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

export interface ServerVocabAiCacheFile {
  version: 3;
  novelId: string;
  bookVersion: "abridged" | "full";
  updatedAt: number;
  entries: Record<string, ServerVocabAiCacheEntry>;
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

  const prefix = safeNovelId ? `novels/${safeNovelId}/audio/` : "audio/";
  const docId = `${rawCharId}_${safeVoiceId}_${hashAudioText(text)}`;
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
): { key: string; novelId: string; bookVersion: "abridged" | "full" } | null {
  if (typeof novelId !== "string") return null;
  const safeNovelId = novelId.trim().toLowerCase();
  if (!SAFE_NOVEL_ID_RE.test(safeNovelId)) return null;

  if (version !== "abridged" && version !== "full") return null;

  return {
    key: `metadata/vocabulary/${safeNovelId}_${version}_ai_cache_v3.json`,
    novelId: safeNovelId,
    bookVersion: version,
  };
}

function sanitizeNormalizedWordKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9'-]/g, "")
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

/**
 * Merges server-generated Gemini vocabulary definitions/etymologies/examples into a
 * shared write-once-per-field S3 JSON cache so all readers benefit from prior lookups.
 */
export async function mergeServerVocabAiCache(params: {
  s3Client: S3Client | null;
  bucket?: string;
  novelId: string;
  bookVersion: "abridged" | "full";
  key: string;
  entries: Array<Record<string, unknown>>;
  allowOverwrite: boolean;
}): Promise<number> {
  const { s3Client, bucket, novelId, bookVersion, key, entries, allowOverwrite } = params;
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

  if (changes === 0) return 0;

  const nextFile: ServerVocabAiCacheFile = {
    version: 3,
    novelId,
    bookVersion,
    updatedAt: now,
    entries: map,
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
