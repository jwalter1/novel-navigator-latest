
/**
 * Concise, high-concept ~10–15 word overviews for all library books in the
 * same style as the Import Queue (no character names, no author or edition boilerplate).
 * Hydrated dynamically at runtime from S3 (`catalog-data/core-catalog.json.gz`).
 */
export const NOVEL_SHORT_OVERVIEWS: Record<string, string> = {};

const BOILERPLATE_QUEUE_NOTE_RE =
  /^(?:public domain\b|post-1930 copyrighted\b|copyrighted (?:classic|work)\b|original \d{4}\b|requires original dramatized\b|project gutenberg\b|verbatim public-domain\b|an original (?:dramatized|transformative)\b|the complete verbatim\b|\d{4}\s+(?:pulitzer|nobel|hugo|nebula|booker|national book)\b|(?:pulitzer|nobel|hugo|nebula|booker|national book|modern library|oprah book club)\b|classic\s+[\w-]+\s+(?:novel|work|classic)\s+by\b)/i;

const RELATED_TO_PREFIX_RE =
  /^related\s+to\s+(?:"[^"]*"|“[^”]*”|'[^']*'|[^—–:\n]+?)\s*(?:\([^)]*\)\s*)*(?:[—–:\-]\s*|\.\s+)/i;

const RELATED_TO_ONLY_RE = /^related\s+to\b/i;

const TRAILING_RELATED_TO_RE =
  /\s*(?:\(\s*related\s+to\b[^)]*\)|[—–\-]\s*related\s+to\b.*)$/i;

/**
 * Strips leading or trailing "Related to <Book> (<reason>) — " annotations from
 * Import Queue notes so only the standalone book premise remains.
 */
export function cleanImportQueueNote(note?: string | null): string {
  if (!note) return '';
  let cleaned = note.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned.replace(RELATED_TO_PREFIX_RE, '').trim();
  }

  if (RELATED_TO_ONLY_RE.test(cleaned)) {
    return '';
  }

  cleaned = cleaned.replace(TRAILING_RELATED_TO_RE, '').trim();
  return cleaned;
}

/**
 * Returns true when an Import Queue note is a genuine book overview rather than
 * technical import/copyright seed boilerplate (e.g., "Public domain (Project Gutenberg).").
 */
export function isMeaningfulImportQueueNote(note?: string | null): boolean {
  const cleaned = cleanImportQueueNote(note);
  if (cleaned.length < 14) return false;
  return !BOILERPLATE_QUEUE_NOTE_RE.test(cleaned);
}

const ABBREVIATION_BEFORE_PERIOD_RE =
  /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|St|Prof|Rev|Sr|Jr|Gen|Col|Lt|Sgt|Capt|Hon|Vol|No|Ch|Fig|Eq|vs|etc|ca|c|p|pp|e\.g|i\.e|U\.S|U\.K|B\.C|A\.D|B\.C\.E|C\.E|[A-Z])$/i;

export function extractFirstSentence(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  const sentenceEndRe = /([.!?])(?:["'”’)\]]*)(?=\s|$)/g;
  let match: RegExpExecArray | null;
  while ((match = sentenceEndRe.exec(cleaned)) !== null) {
    const punct = match[1];
    const punctIndex = match.index;
    if (punct === '.') {
      const before = cleaned.slice(0, punctIndex);
      if (ABBREVIATION_BEFORE_PERIOD_RE.test(before)) continue;
      if (cleaned[punctIndex + 1] === '.' || cleaned[punctIndex - 1] === '.') continue;
    }
    return cleaned.slice(0, match.index + match[0].length).trim();
  }
  return cleaned;
}

/**
 * Returns a crisp ~10–15 word quick overview for a library book, matching the Import Queue style.
 * Priority:
 *   1. Curated character-name-free high-concept overview in NOVEL_SHORT_OVERVIEWS.
 *   2. Exact non-boilerplate note from the user's Import Queue or By-Author cache (if provided).
 *   3. Clean fallback condenser for any newly imported books.
 */
export function getQuickBookOverview(
  novelId: string,
  fallbackDescription?: string,
  importQueueNote?: string | null,
): string {
  const curated = NOVEL_SHORT_OVERVIEWS[novelId];
  if (curated) return curated;

  const cleanedQueueNote = cleanImportQueueNote(importQueueNote);
  if (isMeaningfulImportQueueNote(cleanedQueueNote)) {
    return cleanedQueueNote;
  }

  if (!fallbackDescription) return '';

  let cleaned = fallbackDescription
    .replace(
      /\s*\((?:not verbatim copyrighted text|Copyrighted work:[^)]*|Project Gutenberg[^)]*|public domain[^)]*)\)\.?/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();

  cleaned = extractFirstSentence(cleaned);
  const words = cleaned.split(' ');
  if (words.length <= 18) return cleaned;

  const dashIdx = cleaned.indexOf('—');
  if (dashIdx > 24) {
    const beforeDash = cleaned.slice(0, dashIdx).trim();
    const beforeWords = beforeDash.split(' ');
    if (beforeWords.length >= 8 && beforeWords.length <= 20) {
      return /[.!?]$/.test(beforeDash) ? beforeDash : `${beforeDash}.`;
    }
  }

  return `${words.slice(0, 15).join(' ').replace(/[,;:\-–—]+$/, '')}…`;
}

export function wrapTooltipTwoLines(text: string): string {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 36) return cleaned;

  const words = cleaned.split(' ');
  if (words.length < 4) return cleaned;

  const half = cleaned.length / 2;
  let bestSplitIdx = -1;
  let bestDiff = Infinity;
  let runningLen = 0;

  for (let i = 0; i < words.length - 1; i++) {
    runningLen += (i > 0 ? 1 : 0) + words[i].length;
    const diff = Math.abs(runningLen - half);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplitIdx = i + 1;
    }
  }

  if (bestSplitIdx <= 0 || bestSplitIdx >= words.length) return cleaned;
  return `${words.slice(0, bestSplitIdx).join(' ')}\n${words.slice(bestSplitIdx).join(' ')}`;
}

