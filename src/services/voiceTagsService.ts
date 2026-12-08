import { useEffect, useMemo, useState } from "react";

export type VoiceTagsMap = Record<string, string[]>;

const STORAGE_KEY = "elevenLabsVoiceTags";
const MAX_TAGGED_VOICES = 200;
const MAX_TAGS_PER_VOICE = 15;
const MAX_TAG_LENGTH = 32;

const tagEvents = new EventTarget();
const TAG_CHANGE_EVENT = "elevenlabs-voice-tags-changed";

export const SUGGESTED_VOICE_TAGS = [
  "Narrator",
  "Protagonist",
  "Villain",
  "Mentor",
  "Warm",
  "Deep",
  "Commanding",
  "Gentle",
  "Elderly",
  "Youthful",
  "Aristocratic",
  "Dramatic",
];

export function sanitizeVoiceTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned || cleaned.startsWith("data:")) return null;
  return cleaned.length > MAX_TAG_LENGTH
    ? cleaned.slice(0, MAX_TAG_LENGTH).trim()
    : cleaned;
}

export function sanitizeVoiceTagsList(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const seenLower = new Set<string>();
  const cleaned: string[] = [];
  for (const item of tags) {
    const tag = sanitizeVoiceTag(item);
    if (!tag) continue;
    const lower = tag.toLowerCase();
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);
    cleaned.push(tag);
    if (cleaned.length >= MAX_TAGS_PER_VOICE) break;
  }
  return cleaned;
}

export function sanitizeVoiceTagsMap(input: unknown): VoiceTagsMap {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const result: VoiceTagsMap = {};
  let count = 0;
  for (const [rawVoiceId, rawTags] of Object.entries(
    input as Record<string, unknown>,
  )) {
    const voiceId = typeof rawVoiceId === "string" ? rawVoiceId.trim() : "";
    if (!voiceId || voiceId.length > 128 || voiceId.startsWith("data:")) {
      continue;
    }
    const tags = sanitizeVoiceTagsList(rawTags);
    if (tags.length > 0) {
      result[voiceId] = tags;
      count += 1;
      if (count >= MAX_TAGGED_VOICES) break;
    }
  }
  return result;
}

export function getElevenLabsVoiceTagsMap(): VoiceTagsMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return sanitizeVoiceTagsMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function saveElevenLabsVoiceTagsMap(map: VoiceTagsMap) {
  const sanitized = sanitizeVoiceTagsMap(map);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage write errors
  }
  tagEvents.dispatchEvent(new Event(TAG_CHANGE_EVENT));
}

export function replaceElevenLabsVoiceTags(map: VoiceTagsMap): VoiceTagsMap {
  const sanitized = sanitizeVoiceTagsMap(map);
  saveElevenLabsVoiceTagsMap(sanitized);
  return sanitized;
}

export function addTagToElevenLabsVoice(
  voiceId: string,
  rawTag: string,
): VoiceTagsMap {
  const cleanVoiceId = voiceId.trim();
  const cleanTag = sanitizeVoiceTag(rawTag);
  const current = getElevenLabsVoiceTagsMap();
  if (!cleanVoiceId || !cleanTag) return current;

  const existing = current[cleanVoiceId] || [];
  if (
    existing.some((t) => t.toLowerCase() === cleanTag.toLowerCase()) ||
    existing.length >= MAX_TAGS_PER_VOICE
  ) {
    return current;
  }

  const next: VoiceTagsMap = {
    ...current,
    [cleanVoiceId]: [...existing, cleanTag],
  };
  saveElevenLabsVoiceTagsMap(next);
  return next;
}

export function removeTagFromElevenLabsVoice(
  voiceId: string,
  tagToRemove: string,
): VoiceTagsMap {
  const cleanVoiceId = voiceId.trim();
  const current = getElevenLabsVoiceTagsMap();
  if (!cleanVoiceId || !current[cleanVoiceId]) return current;

  const targetLower = tagToRemove.trim().toLowerCase();
  const remaining = current[cleanVoiceId].filter(
    (t) => t.toLowerCase() !== targetLower,
  );
  const next: VoiceTagsMap = { ...current };
  if (remaining.length > 0) {
    next[cleanVoiceId] = remaining;
  } else {
    delete next[cleanVoiceId];
  }
  saveElevenLabsVoiceTagsMap(next);
  return next;
}

export function subscribeElevenLabsVoiceTags(listener: () => void): () => void {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) {
      listener();
    }
  };
  tagEvents.addEventListener(TAG_CHANGE_EVENT, listener);
  window.addEventListener("storage", handleStorage);
  return () => {
    tagEvents.removeEventListener(TAG_CHANGE_EVENT, listener);
    window.removeEventListener("storage", handleStorage);
  };
}

export function useElevenLabsVoiceTags() {
  const [voiceTagsMap, setVoiceTagsMap] = useState<VoiceTagsMap>(() =>
    getElevenLabsVoiceTagsMap(),
  );

  useEffect(() => {
    setVoiceTagsMap(getElevenLabsVoiceTagsMap());
    return subscribeElevenLabsVoiceTags(() => {
      setVoiceTagsMap(getElevenLabsVoiceTagsMap());
    });
  }, []);

  const allAssignedTags = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    Object.values(voiceTagsMap).forEach((tags) => {
      tags.forEach((tag) => {
        const lower = tag.toLowerCase();
        const existing = counts.get(lower);
        if (existing) {
          existing.count += 1;
        } else {
          counts.set(lower, { label: tag, count: 1 });
        }
      });
    });
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((entry) => entry.label);
  }, [voiceTagsMap]);

  return {
    voiceTagsMap,
    allAssignedTags,
    getTagsForVoice: (voiceId?: string) =>
      voiceId ? voiceTagsMap[voiceId] || [] : [],
    addVoiceTag: addTagToElevenLabsVoice,
    removeVoiceTag: removeTagFromElevenLabsVoice,
    replaceVoiceTags: replaceElevenLabsVoiceTags,
  };
}
