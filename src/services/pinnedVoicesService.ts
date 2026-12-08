import { useEffect, useState } from "react";

export interface PinnedElevenLabsVoice {
  voice_id: string;
  public_owner_id?: string;
  name: string;
  category?: string;
  accent?: string;
  age?: string;
  gender?: string;
  description?: string;
  descriptive?: string;
  use_case?: string;
  preview_url?: string;
  is_added_by_user?: boolean;
  pinnedAt: number;
}

const STORAGE_KEY = "pinnedElevenLabsVoices";
const MAX_PINNED_VOICES = 50;
const pinEvents = new EventTarget();
const PIN_CHANGE_EVENT = "pinned-elevenlabs-voices-changed";

function sanitizeString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("data:")) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function sanitizePinnedElevenLabsVoice(
  input: Partial<PinnedElevenLabsVoice> & { voice_id?: string; name?: string },
): PinnedElevenLabsVoice | null {
  const voiceId = sanitizeString(input.voice_id, 128);
  const name = sanitizeString(input.name, 120);
  if (!voiceId || !name) return null;

  const result: PinnedElevenLabsVoice = {
    voice_id: voiceId,
    name,
    pinnedAt:
      typeof input.pinnedAt === "number" && Number.isFinite(input.pinnedAt)
        ? input.pinnedAt
        : Date.now(),
  };

  const publicOwnerId = sanitizeString(input.public_owner_id, 128);
  if (publicOwnerId) result.public_owner_id = publicOwnerId;

  const category = sanitizeString(input.category, 64);
  if (category) result.category = category;

  const accent = sanitizeString(input.accent, 64);
  if (accent) result.accent = accent;

  const age = sanitizeString(input.age, 64);
  if (age) result.age = age;

  const gender = sanitizeString(input.gender, 64);
  if (gender) result.gender = gender;

  const description = sanitizeString(input.description, 400);
  if (description) result.description = description;

  const descriptive = sanitizeString(input.descriptive, 80);
  if (descriptive) result.descriptive = descriptive;

  const useCase = sanitizeString(input.use_case, 80);
  if (useCase) result.use_case = useCase;

  const previewUrl = sanitizeString(input.preview_url, 600);
  if (previewUrl) result.preview_url = previewUrl;

  if (typeof input.is_added_by_user === "boolean") {
    result.is_added_by_user = input.is_added_by_user;
  }

  return result;
}

export function sanitizePinnedVoicesList(
  list: unknown,
): PinnedElevenLabsVoice[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const cleaned: PinnedElevenLabsVoice[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const sanitized = sanitizePinnedElevenLabsVoice(item as any);
    if (sanitized && !seen.has(sanitized.voice_id)) {
      seen.add(sanitized.voice_id);
      cleaned.push(sanitized);
      if (cleaned.length >= MAX_PINNED_VOICES) break;
    }
  }
  return cleaned;
}

export function getPinnedElevenLabsVoices(): PinnedElevenLabsVoice[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizePinnedVoicesList(parsed);
  } catch {
    return [];
  }
}

function savePinnedElevenLabsVoices(voices: PinnedElevenLabsVoice[]) {
  const sanitized = sanitizePinnedVoicesList(voices);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage write errors
  }
  pinEvents.dispatchEvent(new Event(PIN_CHANGE_EVENT));
}

export function replacePinnedElevenLabsVoices(
  voices: PinnedElevenLabsVoice[],
): PinnedElevenLabsVoice[] {
  const sanitized = sanitizePinnedVoicesList(voices);
  savePinnedElevenLabsVoices(sanitized);
  return sanitized;
}

export function isElevenLabsVoicePinned(voiceId: string): boolean {
  if (!voiceId) return false;
  return getPinnedElevenLabsVoices().some((v) => v.voice_id === voiceId);
}

export function togglePinElevenLabsVoice(
  voice: Partial<PinnedElevenLabsVoice> & {
    voice_id: string;
    name: string;
    labels?: Record<string, string>;
  },
): { pinned: boolean; voices: PinnedElevenLabsVoice[] } {
  const current = getPinnedElevenLabsVoices();
  const existingIdx = current.findIndex((v) => v.voice_id === voice.voice_id);
  if (existingIdx >= 0) {
    const next = current.filter((v) => v.voice_id !== voice.voice_id);
    savePinnedElevenLabsVoices(next);
    return { pinned: false, voices: next };
  }

  const enriched: Partial<PinnedElevenLabsVoice> & {
    voice_id: string;
    name: string;
  } = {
    ...voice,
    accent: voice.accent || voice.labels?.accent,
    age: voice.age || voice.labels?.age,
    gender: voice.gender || voice.labels?.gender,
    descriptive: voice.descriptive || voice.labels?.descriptive,
    use_case: voice.use_case || voice.labels?.use_case,
    pinnedAt: Date.now(),
  };

  const sanitized = sanitizePinnedElevenLabsVoice(enriched);
  if (!sanitized) {
    return { pinned: false, voices: current };
  }

  const next = [sanitized, ...current].slice(0, MAX_PINNED_VOICES);
  savePinnedElevenLabsVoices(next);
  return { pinned: true, voices: next };
}

export function unpinElevenLabsVoice(voiceId: string): PinnedElevenLabsVoice[] {
  const current = getPinnedElevenLabsVoices();
  const next = current.filter((v) => v.voice_id !== voiceId);
  if (next.length !== current.length) {
    savePinnedElevenLabsVoices(next);
  }
  return next;
}

export function subscribePinnedElevenLabsVoices(
  listener: () => void,
): () => void {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) {
      listener();
    }
  };
  pinEvents.addEventListener(PIN_CHANGE_EVENT, listener);
  window.addEventListener("storage", handleStorage);
  return () => {
    pinEvents.removeEventListener(PIN_CHANGE_EVENT, listener);
    window.removeEventListener("storage", handleStorage);
  };
}

export function usePinnedElevenLabsVoices() {
  const [pinnedVoices, setPinnedVoices] = useState<PinnedElevenLabsVoice[]>(() =>
    getPinnedElevenLabsVoices(),
  );

  useEffect(() => {
    setPinnedVoices(getPinnedElevenLabsVoices());
    return subscribePinnedElevenLabsVoices(() => {
      setPinnedVoices(getPinnedElevenLabsVoices());
    });
  }, []);

  const pinnedVoiceIdSet = new Set(pinnedVoices.map((v) => v.voice_id));

  return {
    pinnedVoices,
    pinnedVoiceIdSet,
    isVoicePinned: (voiceId: string) => pinnedVoiceIdSet.has(voiceId),
    togglePinVoice: togglePinElevenLabsVoice,
    unpinVoice: unpinElevenLabsVoice,
    replacePinnedVoices: replacePinnedElevenLabsVoices,
  };
}
