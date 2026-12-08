// Lightweight on-demand loader for the 10k and 100k common English word lexicons.
// Keeps both large word lists (104 KB + 794 KB) out of the initial application bundle.

const CORE_FALLBACK_COMMON_WORDS = new Set([
  'a', 'about', 'after', 'all', 'also', 'am', 'an', 'and', 'any', 'are', 'as', 'at',
  'back', 'be', 'been', 'before', 'being', 'best', 'better', 'big', 'bill', 'black',
  'blue', 'bob', 'body', 'book', 'boy', 'bright', 'brother', 'brown', 'but', 'by',
  'call', 'came', 'can', 'case', 'chance', 'child', 'city', 'clear', 'close', 'come',
  'could', 'count', 'cross', 'dark', 'day', 'dead', 'dear', 'death', 'deep', 'did',
  'do', 'doctor', 'does', 'done', 'door', 'down', 'duke', 'each', 'early', 'earth',
  'east', 'end', 'even', 'ever', 'every', 'eye', 'face', 'fair', 'faith', 'fall',
  'far', 'father', 'fear', 'feel', 'few', 'field', 'find', 'fine', 'fire', 'first',
  'five', 'for', 'form', 'four', 'frank', 'free', 'friend', 'from', 'full', 'general',
  'gentle', 'get', 'girl', 'give', 'go', 'god', 'gold', 'good', 'grace', 'grant',
  'gray', 'great', 'green', 'grey', 'ground', 'had', 'half', 'hall', 'hand', 'happy',
  'hard', 'has', 'have', 'he', 'head', 'hear', 'heart', 'help', 'her', 'here', 'high',
  'hill', 'him', 'his', 'hold', 'home', 'hope', 'hour', 'house', 'how', 'i', 'if',
  'in', 'into', 'is', 'it', 'its', 'jack', 'joy', 'just', 'keep', 'kind', 'king',
  'knew', 'know', 'lady', 'land', 'large', 'last', 'late', 'law', 'lead', 'leave',
  'left', 'less', 'let', 'life', 'light', 'like', 'line', 'little', 'live', 'long',
  'look', 'lord', 'love', 'low', 'made', 'main', 'major', 'make', 'man', 'many',
  'march', 'mark', 'master', 'may', 'me', 'mean', 'men', 'might', 'mile', 'mind',
  'mine', 'miss', 'moment', 'moon', 'more', 'morning', 'most', 'mother', 'much',
  'must', 'my', 'name', 'near', 'need', 'never', 'new', 'next', 'night', 'no', 'noble',
  'north', 'not', 'now', 'of', 'off', 'old', 'on', 'once', 'one', 'only', 'open', 'or',
  'order', 'other', 'our', 'out', 'over', 'own', 'page', 'pale', 'part', 'pass', 'past',
  'pay', 'peace', 'people', 'place', 'plain', 'play', 'point', 'poor', 'power',
  'present', 'prince', 'put', 'queen', 'quick', 'quiet', 'quite', 'rain', 'read',
  'real', 'red', 'rest', 'rich', 'right', 'river', 'road', 'rock', 'room', 'rose',
  'round', 'run', 'sad', 'safe', 'said', 'same', 'saw', 'say', 'sea', 'see', 'seem',
  'seen', 'self', 'send', 'sense', 'set', 'shall', 'she', 'short', 'should', 'show',
  'side', 'sight', 'silver', 'simple', 'since', 'sir', 'sister', 'sit', 'six', 'sky',
  'sleep', 'small', 'smile', 'smith', 'snow', 'so', 'soft', 'some', 'son', 'soon',
  'soul', 'sound', 'south', 'speak', 'spirit', 'spring', 'stand', 'star', 'start',
  'state', 'stay', 'still', 'stone', 'stood', 'stop', 'story', 'strange', 'street',
  'strong', 'such', 'summer', 'sun', 'sure', 'sweet', 'take', 'talk', 'tall', 'tell',
  'ten', 'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they',
  'thing', 'think', 'this', 'those', 'though', 'thought', 'three', 'through', 'time',
  'to', 'today', 'told', 'too', 'took', 'top', 'toward', 'town', 'tree', 'true', 'try',
  'turn', 'two', 'under', 'until', 'up', 'upon', 'us', 'use', 'very', 'voice', 'wait',
  'walk', 'wall', 'want', 'war', 'warm', 'was', 'watch', 'water', 'way', 'we', 'weak',
  'well', 'went', 'were', 'west', 'what', 'when', 'where', 'which', 'while', 'white',
  'who', 'whole', 'whom', 'whose', 'why', 'wide', 'wife', 'wild', 'will', 'wind',
  'window', 'winter', 'wise', 'wish', 'with', 'within', 'without', 'woman', 'women',
  'wood', 'word', 'work', 'world', 'would', 'write', 'wrong', 'year', 'yes', 'yet',
  'you', 'young', 'your',
]);

let top10kSet: Set<string> | null = null;
let load10kPromise: Promise<Set<string>> | null = null;

let extended100kSet: Set<string> | null = null;
let load100kPromise: Promise<Set<string>> | null = null;

/**
 * Lazily loads the top-10,000 common English words chunk (~104 KB) once on demand.
 */
export async function ensureTop10kCommonWordsLoaded(): Promise<Set<string>> {
  if (top10kSet) return top10kSet;
  if (!load10kPromise) {
    load10kPromise = import('./top10000CommonWordsData').then((mod) => {
      top10kSet = mod.TOP_10000_COMMON_WORDS;
      return top10kSet;
    });
  }
  return load10kPromise;
}

/**
 * Non-blocking warm-up for the top-10k lexicon (e.g., when entering reader view).
 */
export function preloadTop10kCommonWords(): void {
  if (top10kSet || load10kPromise) return;
  void ensureTop10kCommonWordsLoaded().catch(() => {
    load10kPromise = null;
  });
}

/**
 * Lazily loads both the 10,000-word core lexicon and the 100,000-word extended lexicon
 * (~104 KB + ~794 KB async chunks) once on demand when extracting or curating vocabulary.
 */
export async function ensureCommonWordsLoaded(): Promise<Set<string>> {
  const [coreSet, fullSet] = await Promise.all([
    ensureTop10kCommonWordsLoaded(),
    (async () => {
      if (extended100kSet) return extended100kSet;
      if (!load100kPromise) {
        load100kPromise = import('./top100000CommonWords').then((mod) => {
          extended100kSet = mod.TOP_100000_COMMON_WORDS;
          return extended100kSet;
        });
      }
      return load100kPromise;
    })(),
  ]);
  void coreSet;
  return fullSet;
}

/**
 * Returns true if the word belongs to the loaded common English word lexicons
 * or is a standard inflection of a core top-10,000 common word.
 */
export function isCommonEnglishWord(word: string): boolean {
  const w = word.toLowerCase();
  const baseSet = top10kSet;
  if (!baseSet) {
    preloadTop10kCommonWords();
  }

  if (baseSet ? baseSet.has(w) : CORE_FALLBACK_COMMON_WORDS.has(w)) return true;
  if (extended100kSet?.has(w)) return true;

  const lookup = baseSet ?? CORE_FALLBACK_COMMON_WORDS;

  // Regular plurals & 3rd-person singular (-s, -es, -ies -> -y)
  if (w.endsWith('ies') && w.length > 4 && lookup.has(w.slice(0, -3) + 'y')) return true;
  if (w.endsWith('es') && w.length > 4 && (lookup.has(w.slice(0, -2)) || lookup.has(w.slice(0, -1)))) return true;
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 4 && lookup.has(w.slice(0, -1))) return true;

  // Past tense / participle (-ed, -d, -ied -> -y, doubled final consonant)
  if (w.endsWith('ied') && w.length > 4 && lookup.has(w.slice(0, -3) + 'y')) return true;
  if (w.endsWith('ed') && w.length > 4) {
    const stem = w.slice(0, -2);
    if (lookup.has(stem) || lookup.has(w.slice(0, -1))) return true;
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && lookup.has(stem.slice(0, -1))) return true;
  }

  // Present participle / gerund (-ing, silent-e restore, doubled final consonant)
  if (w.endsWith('ing') && w.length > 5) {
    const stem = w.slice(0, -3);
    if (lookup.has(stem) || lookup.has(stem + 'e')) return true;
    if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && lookup.has(stem.slice(0, -1))) return true;
  }

  // Common adverb / comparative / superlative / noun-form stems (-ly, -er, -est, -ness)
  if (w.endsWith('ly') && w.length > 4) {
    const stem = w.slice(0, -2);
    if (lookup.has(stem) || (w.endsWith('ily') && lookup.has(w.slice(0, -3) + 'y'))) return true;
  }
  if (w.endsWith('er') && w.length > 4) {
    const stem = w.slice(0, -2);
    if (lookup.has(stem) || lookup.has(w.slice(0, -1))) return true;
  }
  if (w.endsWith('est') && w.length > 5) {
    const stem = w.slice(0, -3);
    if (lookup.has(stem) || lookup.has(w.slice(0, -2))) return true;
  }
  if (w.endsWith('ness') && w.length > 6) {
    const stem = w.slice(0, -4);
    if (lookup.has(stem) || (stem.endsWith('i') && lookup.has(stem.slice(0, -1) + 'y'))) return true;
  }

  return false;
}
