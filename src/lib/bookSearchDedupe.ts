export interface DedupeableBookCandidate {
  title: string;
  author: string;
  isCurated?: boolean;
  editionCount?: number;
}

const LEADING_ARTICLE_REGEX =
  /^(?:the|a|an|el|la|los|las|le|les|un|una|une)\s+/i;

const STUDY_GUIDE_OR_EDITION_SUFFIX_REGEX =
  /(?:\s*[-–—:,]\s*|\s+)(?:notes|study\s+guide|reading\s+guide|literature\s+guide|cliffs?\s*notes|spark\s*notes|york\s+notes|coles\s+notes|summary|annotated|unabridged|abridged|illustrated|complete(?:\s+and\s+unabridged)?|deluxe|revised|definitive|edition|classics?|modern\s+library|penguin\s+classics|wordsworth\s+classics|oxford\s+world'?s\s+classics|bantam\s+classics|signet\s+classics|dover\s+thrift|(?:a\s+)?graphic\s+novel)\s*$/i;

const EDITION_COLON_SUBTITLE_REGEX =
  /:\s*(?:a\s+novel|a\s+play|novel|play|edition|annotated|illustrated|unabridged|abridged|complete|text|notes|study\s+guide|summary|classic|classics|oxford|penguin|bantam|signet|dover|modern\s+library|wordsworth|cliffs?\s*notes|spark\s*notes|or\b).*$/i;

function normalizeBaseText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .replace(/&/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isLatinText(raw: string): boolean {
  return /[a-z]/i.test(String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
}

export function extractAuthorSurname(rawAuthor: string): string {
  const cleaned = normalizeBaseText(rawAuthor)
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    !cleaned ||
    cleaned === 'unknown' ||
    cleaned === 'unknown author' ||
    cleaned === 'various' ||
    cleaned === 'anonymous'
  ) {
    return '';
  }
  const tokens = cleaned.split(' ').filter((t) => t.length > 0 && !/^(?:jr|sr|ii|iii|iv)$/.test(t));
  return tokens.length > 0 ? tokens[tokens.length - 1] : '';
}

function surnameMatchesSet(word: string, surnames: Set<string>): boolean {
  if (!word) return false;
  if (surnames.has(word)) return true;
  // Match minor transliteration variants such as "dostoyevsky" vs "dostoevsky"
  if (word.length >= 6) {
    const prefix = word.slice(0, 5);
    for (const s of surnames) {
      if (s.length >= 6 && s.slice(0, 5) === prefix) {
        return true;
      }
    }
  }
  return false;
}

export interface CanonicalBookTitleInfo {
  key: string;
  exactWithArticleKey: string;
  isDerivativeOrVariant: boolean;
}

export function canonicalizeBookTitle(
  rawTitle: string,
  rawAuthor?: string,
  knownAuthorSurnames?: Set<string>,
): CanonicalBookTitleInfo {
  let working = normalizeBaseText(rawTitle);
  let isDerivativeOrVariant = false;

  // 1. Strip parenthetical / bracketed edition tags: (1818 text), (Oxford Playscripts), [Illustrated]
  const withoutParens = working
    .replace(/\s*\([^)]*\)/g, ' ')
    .replace(/\s*\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (withoutParens && withoutParens !== working) {
    isDerivativeOrVariant = true;
    working = withoutParens;
  }

  // 2. Strip trailing ", by <Author>" / " by <Author>"
  const byAuthorMatch = working.match(/^(.{3,}?)(?:,\s*|\s+)by\s+[a-z][a-z.\s'-]{2,}$/i);
  if (byAuthorMatch && byAuthorMatch[1].trim().length >= 3) {
    isDerivativeOrVariant = true;
    working = byAuthorMatch[1].trim();
  }

  // 3. Strip possessive author prefixes ("Mary Shelley's Frankenstein", "F. Scott Fitzgerald's The Great Gatsby", "Dostoyevsky's Crime and Punishment")
  // while preserving genuine character-possessive titles ("Alice's Adventures in Wonderland", "Ender's Game", "Gulliver's Travels").
  const possessiveMatch = working.match(/^([a-z][a-z.\s-]{1,42})'s\s+(.+)$/i);
  if (possessiveMatch) {
    const prefixRaw = possessiveMatch[1].trim();
    const rest = possessiveMatch[2].trim();
    const prefixWords = prefixRaw
      .replace(/[^a-z0-9\s]+/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const prefixLastWord = prefixWords[prefixWords.length - 1] || '';
    const ownSurname = rawAuthor ? extractAuthorSurname(rawAuthor) : '';
    const matchesOwnAuthor =
      Boolean(ownSurname) &&
      (prefixLastWord === ownSurname ||
        (ownSurname.length >= 6 &&
          prefixLastWord.length >= 6 &&
          prefixLastWord.slice(0, 5) === ownSurname.slice(0, 5)));
    const matchesKnownAuthor = Boolean(
      knownAuthorSurnames && surnameMatchesSet(prefixLastWord, knownAuthorSurnames),
    );
    const looksLikeFullAuthorName = prefixWords.length >= 2 && rest.replace(/[^a-z0-9]/g, '').length >= 4;

    if (
      rest.replace(/[^a-z0-9]/g, '').length >= 4 &&
      (matchesOwnAuthor || matchesKnownAuthor || looksLikeFullAuthorName)
    ) {
      isDerivativeOrVariant = true;
      working = rest;
    }
  }

  // 4. Strip classic alternative titles ("; or, The Modern Prometheus", ", or The White Whale", "Moby Dick or The White Whale")
  const altTitleMatch = working.match(/^(.{3,}?)(?:;\s*or\b|,\s*or\s+(?:the|a|an)\b|,\s*or,|\s+or\s+(?:the|a|an)\b).*$/i);
  if (altTitleMatch && altTitleMatch[1].replace(/[^a-z0-9]/g, '').length >= 4) {
    working = altTitleMatch[1].trim();
  }

  // 5. Strip edition/guide colon subtitles (": Annotated Edition", ": A Novel", ": Study Guide")
  const withoutEditionColon = working.replace(EDITION_COLON_SUBTITLE_REGEX, '').trim();
  if (withoutEditionColon && withoutEditionColon !== working && withoutEditionColon.replace(/[^a-z0-9]/g, '').length >= 4) {
    isDerivativeOrVariant = true;
    working = withoutEditionColon;
  }

  // 6. Strip trailing edition/study-guide noise words (loop in case of multiple like "Annotated Edition")
  for (let i = 0; i < 3; i++) {
    const next = working.replace(STUDY_GUIDE_OR_EDITION_SUFFIX_REGEX, '').trim();
    if (!next || next === working || next.replace(/[^a-z0-9]/g, '').length < 3) break;
    isDerivativeOrVariant = true;
    working = next;
  }

  const exactWithArticleKey = working.replace(/[^a-z0-9]+/g, '');
  const withoutLeadingArticle = working.replace(LEADING_ARTICLE_REGEX, '').trim();
  const key = (withoutLeadingArticle || working).replace(/[^a-z0-9]+/g, '');

  return {
    key,
    exactWithArticleKey: exactWithArticleKey || key,
    isDerivativeOrVariant,
  };
}

/**
 * Deduplicates book search results across curated catalogs and Open Library results,
 * collapsing alternate editions, study guides, possessive/by-author variants, subtitles,
 * translators/adapters sharing the same canonical title, and omnibus duplicates.
 */
export function deduplicateBookCandidates<T extends DedupeableBookCandidate>(
  items: T[],
  options?: { query?: string; maxResults?: number },
): T[] {
  const query = (options?.query || '').trim();
  const queryIsLatin = !query || isLatinText(query);
  const maxResults = options?.maxResults;

  // First pass: collect known author surnames so possessive titles like "Dostoyevsky's Crime and Punishment"
  // or "Shakespeare's Hamlet" collapse cleanly into the canonical work.
  const knownAuthorSurnames = new Set<string>();
  for (const item of items) {
    const surname = extractAuthorSurname(item.author);
    if (surname && surname.length >= 3) {
      knownAuthorSurnames.add(surname);
    }
  }

  type KeptMeta = {
    item: T;
    titleKey: string;
    exactWithArticleKey: string;
    authorSurname: string;
  };

  const kept: KeptMeta[] = [];
  const seenPairs = new Set<string>();
  const seenByTitleKey = new Map<string, KeptMeta[]>();

  for (const item of items) {
    const rawTitle = String(item.title || '').trim();
    const rawAuthor = String(item.author || '').trim();
    if (!rawTitle) continue;

    // When the user searched in Latin script, skip pure non-Latin foreign-script editions
    // (e.g. "Преступление и наказание" alongside "Crime and Punishment").
    if (queryIsLatin && !item.isCurated && !isLatinText(rawTitle)) {
      continue;
    }

    const authorSurname = extractAuthorSurname(rawAuthor);
    const titleInfo = canonicalizeBookTitle(rawTitle, rawAuthor, knownAuthorSurnames);
    if (!titleInfo.key) continue;

    // Skip omnibus editions like "The Great Gatsby / The Last Tycoon" or "Dune, Dune Messiah, Children of Dune"
    // when we already have the component works by the same author.
    if (!item.isCurated && (rawTitle.includes('/') || rawTitle.includes(','))) {
      const hasSlash = rawTitle.includes('/');
      const rawSegments = rawTitle.split(hasSlash ? '/' : ',');
      if (rawSegments.length >= 2) {
        const segmentKeys = rawSegments
          .map((seg) => canonicalizeBookTitle(seg, rawAuthor, knownAuthorSurnames).key)
          .filter((k) => k.length >= 4);
        const matchingSegments = segmentKeys.filter((segKey) => {
          const matches = seenByTitleKey.get(segKey);
          return Boolean(
            matches?.some(
              (m) =>
                !authorSurname ||
                !m.authorSurname ||
                m.authorSurname === authorSurname,
            ),
          );
        });
        if (hasSlash ? matchingSegments.length >= 1 : matchingSegments.length >= 2) {
          continue;
        }
      }
    }

    const pairKey = `${titleInfo.key}|${authorSurname}`;
    if (seenPairs.has(pairKey)) continue;

    const existingSameTitle = seenByTitleKey.get(titleInfo.key);
    if (existingSameTitle && existingSameTitle.length > 0) {
      // Allow two genuinely distinct curated classics that share a canonical title
      // (e.g. "Invisible Man" by Ralph Ellison vs "The Invisible Man" by H. G. Wells).
      const allExistingDifferentAuthor = existingSameTitle.every(
        (m) => m.authorSurname && authorSurname && m.authorSurname !== authorSurname,
      );
      if (item.isCurated && allExistingDifferentAuthor) {
        // Keep distinct curated classic
      } else {
        // For non-curated results sharing a canonical title with an already-kept book:
        // Collapse translators, adapters, study guides, and same-title duplicates.
        const hasExactTitleMatch = existingSameTitle.some(
          (m) => m.exactWithArticleKey === titleInfo.exactWithArticleKey,
        );
        const hasCuratedMatch = existingSameTitle.some((m) => Boolean(m.item.isCurated));
        const hasSameAuthorVariant = existingSameTitle.some(
          (m) =>
            !authorSurname ||
            !m.authorSurname ||
            m.authorSurname === authorSurname ||
            (authorSurname.length >= 6 &&
              m.authorSurname.length >= 6 &&
              authorSurname.slice(0, 5) === m.authorSurname.slice(0, 5)),
        );

        const shouldCollapse =
          hasSameAuthorVariant ||
          hasExactTitleMatch ||
          hasCuratedMatch ||
          titleInfo.isDerivativeOrVariant ||
          !isLatinText(rawAuthor) ||
          (item.editionCount ?? 0) < 25;

        if (shouldCollapse) continue;
      }
    }

    const meta: KeptMeta = {
      item,
      titleKey: titleInfo.key,
      exactWithArticleKey: titleInfo.exactWithArticleKey,
      authorSurname,
    };
    kept.push(meta);
    seenPairs.add(pairKey);
    if (!seenByTitleKey.has(titleInfo.key)) {
      seenByTitleKey.set(titleInfo.key, [meta]);
    } else {
      seenByTitleKey.get(titleInfo.key)!.push(meta);
    }

    if (maxResults && kept.length >= maxResults) {
      break;
    }
  }

  return kept.map((k) => k.item);
}
