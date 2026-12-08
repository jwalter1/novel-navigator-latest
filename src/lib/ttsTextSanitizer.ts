const EMOJI_AND_ZWJ_RE = /[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D]/gu;
const BRACKET_TAG_RE = /\[[^\]]*\]/g;
const LEADING_TAG_RE = /^\s*\[([a-zA-Z][a-zA-Z\s-]{1,32})\]\s*([\s\S]*)$/;
const SPEAKABLE_CHAR_RE = /[\p{L}\p{N}]/u;

// Known ElevenLabs delivery/audio tags injected by the app (never spoken verbatim if body is empty)
const KNOWN_DELIVERY_TAGS = new Set([
  'whispers',
  'whispering',
  'shouts',
  'shouting',
  'sighs',
  'sighing',
  'soft chuckle',
  'chuckles',
  'laughs',
  'laughing',
  'gasps',
  'gasping',
  'dryly',
  'calmly',
  'warmly',
  'softly',
  'gently',
  'solemnly',
  'urgently',
  'sadly',
  'angrily',
  'nervously',
  'excitedly',
  'sarcastically',
  'quietly',
  'dramatically',
  'thoughtfully',
  'tenderly',
  'gravely',
  'hesitantly',
  'firmly',
  'brightly',
  'wearily',
  'bitterly',
  'proudly',
  'mockingly',
  'fearfully',
  'curiously',
  'playfully',
  'seriously',
  'cheerfully',
  'melancholically',
  'wistfully',
  'earnestly',
  'coldly',
  'lightly',
  'anxiously',
  'joyfully',
  'sorrowfully',
  'sternly',
  'defiantly',
  'pleadingly',
  'mysteriously',
  'tensely',
  'reverently',
  'happily',
  'tense',
  'curious',
  'sad',
  'angry',
  'amused',
  'solemn',
  'tender',
  'fearful',
  'determined',
]);

export function hasSpeakableTextOutsideBrackets(text: string): boolean {
  if (!text) return false;
  const stripped = text.replace(BRACKET_TAG_RE, ' ').replace(EMOJI_AND_ZWJ_RE, ' ');
  return SPEAKABLE_CHAR_RE.test(stripped);
}

export function unwrapBracketsForSpeech(text: string): string {
  return text
    .replace(/\[([^\]]*)\]/g, '$1')
    .replace(EMOJI_AND_ZWJ_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface PreparedClientTtsText {
  speakable: boolean;
  taggedText: string;
  plainText: string;
  cleanTag: string;
}

/**
 * Prepares raw novel dialogue text + optional audio tag for ElevenLabs v4 & Gemini TTS.
 * - Preserves exact original text and cache keys when speakable text already exists outside `[...]`.
 * - Unwraps stage directions / editorial text wrapped entirely in `[...]` (e.g. `[Exit.]`, `[Aside.]`)
 *   so ElevenLabs v4 does not strip them as speaker tags and fail with an empty-text 400 error.
 * - Flags purely decorative/punctuation/emoji lines (e.g. `* * *`, `—`, `...`) as non-speakable.
 */
export function prepareClientTtsText(
  rawText: string,
  audioTag?: string,
): PreparedClientTtsText {
  const safeRaw = typeof rawText === 'string' ? rawText : '';
  const cleanTag = audioTag ? audioTag.replace(/[\[\]]/g, '').trim() : '';

  if (hasSpeakableTextOutsideBrackets(safeRaw)) {
    const hasLeadingTag = /^\s*\[[a-zA-Z][a-zA-Z\s-]{1,32}\]/.test(safeRaw);
    const taggedText = cleanTag && !hasLeadingTag ? `[${cleanTag}] ${safeRaw}` : safeRaw;
    return {
      speakable: true,
      taggedText,
      plainText: safeRaw,
      cleanTag,
    };
  }

  // Raw text had no speakable letters/digits outside [...] and emojis.
  // Check if unwrapping square brackets reveals a stage direction (e.g. "[Exit.]", "[Enter Hamlet.]").
  const unwrapped = unwrapBracketsForSpeech(safeRaw);
  if (SPEAKABLE_CHAR_RE.test(unwrapped)) {
    const taggedText = cleanTag ? `[${cleanTag}] ${unwrapped}` : unwrapped;
    return {
      speakable: true,
      taggedText,
      plainText: unwrapped,
      cleanTag,
    };
  }

  return {
    speakable: false,
    taggedText: '',
    plainText: '',
    cleanTag,
  };
}

export interface SanitizedServerTtsText {
  speakable: boolean;
  text: string;
}

/**
 * Server-side sanitizer for `/api/tts/elevenlabs` protecting both current web builds and
 * older installed mobile app builds from ElevenLabs v4 empty-text errors.
 */
export function sanitizeServerElevenLabsText(rawText: string): SanitizedServerTtsText {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { speakable: false, text: '' };
  }

  if (hasSpeakableTextOutsideBrackets(rawText)) {
    return { speakable: true, text: rawText };
  }

  const leadingMatch = rawText.match(LEADING_TAG_RE);
  if (leadingMatch) {
    const leadingTag = leadingMatch[1].trim();
    const rest = leadingMatch[2] || '';
    const unwrappedRest = unwrapBracketsForSpeech(rest);
    if (SPEAKABLE_CHAR_RE.test(unwrappedRest)) {
      return { speakable: true, text: `[${leadingTag}] ${unwrappedRest}` };
    }
    if (!rest.trim() && !KNOWN_DELIVERY_TAGS.has(leadingTag.toLowerCase())) {
      return { speakable: true, text: leadingTag };
    }
    return { speakable: false, text: '' };
  }

  const unwrapped = unwrapBracketsForSpeech(rawText);
  if (SPEAKABLE_CHAR_RE.test(unwrapped)) {
    return { speakable: true, text: unwrapped };
  }

  return { speakable: false, text: '' };
}
