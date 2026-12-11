import type { NovelMetadata } from "../src/types.ts";
import { getDirectWikipediaUrl } from "../src/lib/wikipediaUrl.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
  type WorkAuthorityIds,
} from "../src/lib/workAuthorityId.ts";

// Strictly allowlisted HTTPS authority endpoints
const EN_WIKIPEDIA_API_BASE = "https://en.wikipedia.org/w/api.php";
const WIKIDATA_API_BASE = "https://www.wikidata.org/w/api.php";
const OPEN_LIBRARY_SEARCH_BASE = "https://openlibrary.org/search.json";

const USER_AGENT =
  "VisualLibraryCatalog/1.0 (https://visual-library.app; catalog-authority-resolver)";
const FETCH_TIMEOUT_MS = 12_000;
const WIKI_BATCH_SIZE = 45;
const WIKIDATA_BATCH_SIZE = 45;
const MAX_CONCURRENCY = 6;

const DISQUALIFYING_P31_IDS = new Set<string>([
  "Q5", // human
  "Q4167410", // Wikimedia disambiguation page
  "Q13406463", // Wikimedia list article
  "Q11266439", // Wikimedia template
  "Q4167836", // Wikimedia category
  "Q11424", // film
  "Q24862", // short film
  "Q506240", // television film
  "Q5398426", // television series
  "Q15416", // television program
  "Q21191270", // television series episode
  "Q7889", // video game
  "Q482994", // album
  "Q134556", // single
  "Q7366", // song
  "Q105543609", // musical work/composition
  "Q515", // city
  "Q6256", // country
  "Q43229", // organization
  "Q215380", // musical group
  "Q3305213", // painting
  "Q101352", // family name
  "Q202444", // given name
  "Q11879590", // female given name
  "Q12308941", // male given name
  "Q95074", // fictional character
  "Q15632617", // fictional human
]);

const WRITTEN_WORK_P31_IDS = new Set<string>([
  "Q7725634", // literary work
  "Q47461344", // written work
  "Q8261", // novel
  "Q149537", // novella
  "Q49084", // short story
  "Q1279564", // short story collection
  "Q25379", // play
  "Q19798645", // dramatic work
  "Q116476516", // dramatic work (Wikidata literary subclass)
  "Q80930", // tragedy
  "Q40831", // comedy
  "Q5185279", // poem
  "Q37484", // epic poem
  "Q182357", // narrative poem
  "Q12106333", // poetry collection
  "Q35760", // essay
  "Q58854", // essay collection
  "Q213051", // non-fiction
  "Q27801", // non-fiction book
  "Q20540385", // non-fiction literature
  "Q36279", // biography
  "Q4184", // autobiography
  "Q112983", // memoir
  "Q571", // book
  "Q277759", // book series
  "Q1667921", // novel series
  "Q7725310", // trilogy
  "Q105420", // anthology
  "Q2668072", // collection
  "Q693", // fable
  "Q699", // fairy tale
  "Q1254596", // treatise
  "Q131539", // dialogue
  "Q1631107", // philosophical work
  "Q179461", // religious text
  "Q2915731", // sacred text
  "Q223642", // book of the Bible
  "Q191067", // article
  "Q13442814", // scholarly article
  "Q11826511", // scientific publication
  "Q192581", // speech
  "Q861911", // oration
  "Q133492", // letter
  "Q1097949", // epistle
  "Q220898", // manifesto
  "Q12827256", // chronicle
  "Q234460", // text
  "Q49848", // document
  "Q386724", // work
  "Q17537576", // creative work
  "Q3331189", // version, edition or translation
  "Q15980158", // non-fiction work
  "Q28869365", // literary trilogy
  "Q1643932", // tabletop/book? no, skip
  "Q25713732", // ancient text
  "Q663106", // folktale
  "Q1318295", // narrative
  "Q213924", // legend
  "Q1261026", // printed matter
  "Q35773", // pamphlet
  "Q185598", // diary
  "Q41298", // magazine
  "Q1002697", // periodical
  "Q1792644", // art style -> skip below
]);
WRITTEN_WORK_P31_IDS.delete("Q1643932");
WRITTEN_WORK_P31_IDS.delete("Q1792644");

const LITERARY_DESC_RE =
  /\b(novel|novella|short story|short stories|play|tragedy|comedy|drama|poem|poetry|epic|essay|essays|book|treatise|dialogue|memoir|biography|autobiography|anthology|collection|fable|fables|fairy tale|tales|chronicle|text|scripture|bible|manifesto|pamphlet|satire|trilogy|series|letters|epistle|writings|work by|philosophical|literary|non-fiction|nonfiction|stories|verse|sermon|speech|diary|journal|manual|handbook|history of|chronicles|confessions)\b/i;

const GENERIC_AUTHOR_RE =
  /^(various|anonymous|unknown|traditional|multiple authors?|folk|bible|ancient|editors?)$/i;

export interface WorkAuthorityBookInput {
  id: string;
  title: string;
  author: string;
  year?: string;
  wikipediaUrl?: string;
  homepage?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
}

export interface WorkAuthorityResolutionItem {
  id: string;
  title: string;
  author: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  wikipediaUrl?: string;
  sources: string[];
}

export interface WorkAuthorityCatalogResolution {
  updates: Map<string, WorkAuthorityResolutionItem>;
  resolvedCount: number;
  withWikidataCount: number;
  withOpenLibraryCount: number;
  withBothCount: number;
  unresolved: Array<{ id: string; title: string; author: string }>;
}

interface WikidataEntitySummary {
  id: string;
  label?: string;
  description?: string;
  aliases: string[];
  p31: string[];
  p50: string[]; // author QIDs
  p629: string[]; // edition or translation of (work QID)
  p648: string[]; // Open Library IDs
  enwikiTitle?: string;
}

interface OpenLibrarySearchDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  id_wikidata?: string[];
  edition_count?: number;
}

function normalizeAscii(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalizeTitleForMatch(title: string): string {
  return normalizeAscii(title)
    .replace(/\([^)]*\)/g, " ")
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .replace(/^(?:the|a|an)\s+/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleCoreBeforeSubtitle(title: string): string {
  const beforeColon = String(title || "").split(/[:;—–]/)[0] || title;
  return normalizeTitleForMatch(beforeColon);
}

function tokenizeWords(text: string): string[] {
  return normalizeTitleForMatch(text)
    .split(" ")
    .filter((w) => w.length >= 2);
}

function titlesReasonablyMatch(bookTitle: string, candidateTitle: string): boolean {
  const a = normalizeTitleForMatch(bookTitle);
  const b = normalizeTitleForMatch(candidateTitle);
  if (!a || !b) return false;
  if (a === b) return true;

  const aCore = titleCoreBeforeSubtitle(bookTitle);
  const bCore = titleCoreBeforeSubtitle(candidateTitle);
  if (aCore && bCore && (aCore === bCore || aCore === b || a === bCore)) {
    return true;
  }

  if (a.length >= 5 && b.length >= 5 && (a.includes(b) || b.includes(a))) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    if (ratio >= 0.55) return true;
  }

  const aWords = tokenizeWords(aCore || a);
  const bWords = tokenizeWords(bCore || b);
  if (aWords.length === 0 || bWords.length === 0) return false;
  const bSet = new Set(bWords);
  let overlap = 0;
  for (const w of aWords) {
    if (bSet.has(w)) overlap += 1;
  }
  const minLen = Math.min(aWords.length, bWords.length);
  const maxLen = Math.max(aWords.length, bWords.length);
  if (minLen >= 2 && overlap === minLen && minLen / maxLen >= 0.5) return true;
  if (overlap >= 2 && overlap / maxLen >= 0.65) return true;
  return false;
}

function extractAuthorSurnames(author: string): string[] {
  const clean = String(author || "").trim();
  if (!clean || GENERIC_AUTHOR_RE.test(clean)) return [];

  const parts = clean.split(/\s*(?:,|;|&|\band\b|\/)\s*/i);
  const surnames = new Set<string>();
  for (const part of parts) {
    const tokens = normalizeAscii(part)
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !/^(jr|sr|ii|iii|iv|dr|st|sir|lord|lady|von|van|de|la|du|le|el|al)$/i.test(t));
    if (tokens.length > 0) {
      const last = tokens[tokens.length - 1];
      if (last.length >= 3) surnames.add(last);
      // Also handle hyphenated surnames or single-name classical authors (Plato, Homer, Virgil)
      for (const piece of last.split("-")) {
        if (piece.length >= 3) surnames.add(piece);
      }
      if (tokens.length === 1 && tokens[0].length >= 3) {
        surnames.add(tokens[0]);
      }
    }
  }
  return Array.from(surnames);
}

function authorMatchesCandidateNames(bookAuthor: string, candidateNames: string[]): boolean {
  const clean = String(bookAuthor || "").trim();
  if (!clean || GENERIC_AUTHOR_RE.test(clean)) return true;
  if (candidateNames.length === 0) return false;

  const bookSurnames = extractAuthorSurnames(clean);
  const normBookAuthor = normalizeAscii(clean).replace(/[^a-z0-9\s]/g, " ");

  for (const cand of candidateNames) {
    const normCand = normalizeAscii(cand).replace(/[^a-z0-9\s]/g, " ");
    if (!normCand.trim()) continue;
    if (normCand.includes(normBookAuthor.trim()) || normBookAuthor.includes(normCand.trim())) {
      return true;
    }
    const candTokens = new Set(normCand.split(/\s+/).filter((t) => t.length >= 2));
    for (const surname of bookSurnames) {
      if (candTokens.has(surname)) return true;
      // Handle transliteration variants like Dostoevsky / Dostoyevsky, Tolstoy / Tolstoi, Chekhov / Tchekhov
      for (const tok of candTokens) {
        if (tok.length >= 4 && surname.length >= 4 && levenshteinDistance(tok, surname) <= 2) {
          return true;
        }
      }
    }
  }
  return false;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[b.length];
}

function extractEnWikipediaTitleFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (!/^(?:en\.)?wikipedia\.org$/i.test(parsed.hostname)) return undefined;
    // Skip section anchors like Hans_Christian_Andersen#Fairy_tales (usually author pages)
    if (parsed.hash && parsed.hash.length > 1) return undefined;
    const match = parsed.pathname.match(/^\/wiki\/([^/?#]+)$/);
    if (!match) return undefined;
    const decoded = decodeURIComponent(match[1]).replace(/_/g, " ").trim();
    if (!decoded || /^Special:/i.test(decoded)) return undefined;
    return decoded;
  } catch {
    return undefined;
  }
}

async function fetchJsonSafe<T>(url: string, retries = 1): Promise<T | null> {
  // Defense-in-depth host allowlist
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.protocol !== "https:" ||
    (parsed.hostname !== "en.wikipedia.org" &&
      parsed.hostname !== "www.wikidata.org" &&
      parsed.hostname !== "openlibrary.org")
  ) {
    return null;
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.status === 429 || response.status >= 500) {
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
          continue;
        }
        return null;
      }
      if (!response.ok) return null;
      return (await response.json()) as T;
    } catch {
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(Math.max(1, concurrency), Math.max(1, items.length)) },
    async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await worker(items[index], index);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

/**
 * Batch-resolves English Wikipedia article titles -> Wikidata QIDs via MediaWiki pageprops.
 */
async function batchFetchWikipediaQids(
  titles: string[],
): Promise<Map<string, string>> {
  const uniqueTitles = Array.from(
    new Set(titles.map((t) => t.trim()).filter(Boolean)),
  );
  const titleToQid = new Map<string, string>();
  if (uniqueTitles.length === 0) return titleToQid;

  const chunks: string[][] = [];
  for (let i = 0; i < uniqueTitles.length; i += WIKI_BATCH_SIZE) {
    chunks.push(uniqueTitles.slice(i, i + WIKI_BATCH_SIZE));
  }

  await runWithConcurrency(chunks, 4, async (chunk) => {
    const params = new URLSearchParams({
      action: "query",
      prop: "pageprops",
      ppprop: "wikibase_item",
      redirects: "1",
      format: "json",
      formatversion: "2",
      titles: chunk.join("|"),
    });
    const data = await fetchJsonSafe<{
      query?: {
        normalized?: Array<{ from: string; to: string }>;
        redirects?: Array<{ from: string; to: string }>;
        pages?: Array<{
          title?: string;
          missing?: boolean;
          pageprops?: { wikibase_item?: string };
        }>;
      };
    }>(`${EN_WIKIPEDIA_API_BASE}?${params.toString()}`);

    const query = data?.query;
    if (!query) return;

    const normalizedMap = new Map<string, string>();
    for (const n of query.normalized || []) {
      normalizedMap.set(n.from, n.to);
    }
    const redirectMap = new Map<string, string>();
    for (const r of query.redirects || []) {
      redirectMap.set(r.from, r.to);
    }
    const finalTitleToQid = new Map<string, string>();
    for (const page of query.pages || []) {
      if (page.missing || !page.title) continue;
      const qid = normalizeWikidataId(page.pageprops?.wikibase_item);
      if (qid) {
        finalTitleToQid.set(page.title, qid);
      }
    }

    for (const orig of chunk) {
      let cur = normalizedMap.get(orig) || orig;
      for (let hops = 0; hops < 5; hops++) {
        const next = redirectMap.get(cur);
        if (!next || next === cur) break;
        cur = next;
      }
      const qid = finalTitleToQid.get(cur);
      if (qid) {
        titleToQid.set(orig, qid);
        titleToQid.set(cur, qid);
      }
    }
  });

  return titleToQid;
}

function extractClaimEntityIds(claims: any, prop: string): string[] {
  const list = claims?.[prop];
  if (!Array.isArray(list)) return [];
  const ids: string[] = [];
  for (const statement of list) {
    const id = statement?.mainsnak?.datavalue?.value?.id;
    const normalized = normalizeWikidataId(id);
    if (normalized) ids.push(normalized);
  }
  return ids;
}

function extractClaimStrings(claims: any, prop: string): string[] {
  const list = claims?.[prop];
  if (!Array.isArray(list)) return [];
  const values: string[] = [];
  for (const statement of list) {
    const val = statement?.mainsnak?.datavalue?.value;
    if (typeof val === "string" && val.trim()) {
      values.push(val.trim());
    }
  }
  return values;
}

/**
 * Batch-fetches Wikidata entity summaries (P31, P50, P629, P648, English label/description/aliases).
 */
async function batchFetchWikidataEntities(
  qids: string[],
  cache: Map<string, WikidataEntitySummary>,
): Promise<void> {
  const missing = Array.from(
    new Set(
      qids
        .map((q) => normalizeWikidataId(q))
        .filter((q): q is string => Boolean(q && !cache.has(q))),
    ),
  );
  if (missing.length === 0) return;

  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += WIKIDATA_BATCH_SIZE) {
    chunks.push(missing.slice(i, i + WIKIDATA_BATCH_SIZE));
  }

  await runWithConcurrency(chunks, 4, async (chunk) => {
    const params = new URLSearchParams({
      action: "wbgetentities",
      ids: chunk.join("|"),
      props: "claims|labels|descriptions|aliases|sitelinks",
      languages: "en",
      sitefilter: "enwiki",
      format: "json",
    });
    const data = await fetchJsonSafe<{ entities?: Record<string, any> }>(
      `${WIKIDATA_API_BASE}?${params.toString()}`,
    );
    const entities = data?.entities;
    if (!entities) return;

    for (const [key, raw] of Object.entries(entities)) {
      const id = normalizeWikidataId(raw?.id || key);
      if (!id || raw?.missing !== undefined) continue;
      const aliases: string[] = Array.isArray(raw?.aliases?.en)
        ? raw.aliases.en
            .map((a: any) => (typeof a?.value === "string" ? a.value : ""))
            .filter(Boolean)
        : [];
      cache.set(id, {
        id,
        label: typeof raw?.labels?.en?.value === "string" ? raw.labels.en.value : undefined,
        description:
          typeof raw?.descriptions?.en?.value === "string"
            ? raw.descriptions.en.value
            : undefined,
        aliases,
        p31: extractClaimEntityIds(raw?.claims, "P31"),
        p50: extractClaimEntityIds(raw?.claims, "P50"),
        p629: extractClaimEntityIds(raw?.claims, "P629"),
        p648: extractClaimStrings(raw?.claims, "P648"),
        enwikiTitle:
          typeof raw?.sitelinks?.enwiki?.title === "string"
            ? raw.sitelinks.enwiki.title
            : undefined,
      });
    }
  });
}

async function batchFetchWikidataLabels(
  qids: string[],
  labelCache: Map<string, string[]>,
): Promise<void> {
  const missing = Array.from(
    new Set(
      qids
        .map((q) => normalizeWikidataId(q))
        .filter((q): q is string => Boolean(q && !labelCache.has(q))),
    ),
  );
  if (missing.length === 0) return;

  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += WIKIDATA_BATCH_SIZE) {
    chunks.push(missing.slice(i, i + WIKIDATA_BATCH_SIZE));
  }

  await runWithConcurrency(chunks, 4, async (chunk) => {
    const params = new URLSearchParams({
      action: "wbgetentities",
      ids: chunk.join("|"),
      props: "labels|aliases",
      languages: "en",
      format: "json",
    });
    const data = await fetchJsonSafe<{ entities?: Record<string, any> }>(
      `${WIKIDATA_API_BASE}?${params.toString()}`,
    );
    const entities = data?.entities;
    if (!entities) return;

    for (const [key, raw] of Object.entries(entities)) {
      const id = normalizeWikidataId(raw?.id || key);
      if (!id) continue;
      const names: string[] = [];
      if (typeof raw?.labels?.en?.value === "string") {
        names.push(raw.labels.en.value);
      }
      if (Array.isArray(raw?.aliases?.en)) {
        for (const alias of raw.aliases.en) {
          if (typeof alias?.value === "string") names.push(alias.value);
        }
      }
      labelCache.set(id, names);
    }
  });
}

function extractOpenLibraryWorkIdFromWikidata(
  entity: WikidataEntitySummary,
): string | undefined {
  for (const raw of entity.p648) {
    const workId = normalizeOpenLibraryWorkId(raw);
    if (workId) return workId;
  }
  return undefined;
}

function isWrittenWorkEntity(entity: WikidataEntitySummary): boolean {
  const hasDisqualifying = entity.p31.some((id) => DISQUALIFYING_P31_IDS.has(id));
  const hasWrittenWorkP31 = entity.p31.some((id) => WRITTEN_WORK_P31_IDS.has(id));
  if (hasDisqualifying && !hasWrittenWorkP31) return false;
  // Unconditionally reject human / disambiguation / list / category pages
  if (
    entity.p31.includes("Q5") ||
    entity.p31.includes("Q4167410") ||
    entity.p31.includes("Q13406463") ||
    entity.p31.includes("Q4167836")
  ) {
    return false;
  }
  if (hasWrittenWorkP31) return true;
  if (entity.description && LITERARY_DESC_RE.test(entity.description)) return true;
  if (entity.p50.length > 0 && extractOpenLibraryWorkIdFromWikidata(entity)) return true;
  return false;
}

function verifyWikidataEntityForBook(
  entity: WikidataEntitySummary,
  book: WorkAuthorityBookInput,
  authorLabelCache: Map<string, string[]>,
  options: { fromDirectOverride: boolean },
): boolean {
  if (!isWrittenWorkEntity(entity)) return false;

  // Curated direct Wikipedia URL overrides are already hand-vetted for the right book
  // once we verify the Wikidata item is a literary/written work (not an author or disambiguation page).
  if (options.fromDirectOverride) {
    return true;
  }

  // Verify title matches label, aliases, or enwiki title
  const candidateTitles = [
    entity.label,
    entity.enwikiTitle,
    ...entity.aliases,
  ].filter((t): t is string => Boolean(t));
  const titleMatches = candidateTitles.some((t) =>
    titlesReasonablyMatch(book.title, t),
  );
  if (!titleMatches) return false;

  // Verify author when book has a specific non-generic author
  const bookSurnames = extractAuthorSurnames(book.author);
  if (bookSurnames.length === 0) return true;

  const p50Names: string[] = [];
  for (const authorQid of entity.p50) {
    const names = authorLabelCache.get(authorQid);
    if (names) p50Names.push(...names);
  }
  if (p50Names.length > 0) {
    return authorMatchesCandidateNames(book.author, p50Names);
  }

  // Fallback: check English description for author surname (e.g. "1859 novel by Ivan Goncharov")
  if (entity.description && authorMatchesCandidateNames(book.author, [entity.description])) {
    return true;
  }

  // If neither P50 nor description mentions an author, only accept if title is very specific (3+ words)
  return tokenizeWords(book.title).length >= 3;
}

async function resolveCanonicalWorkEntity(
  qid: string,
  entityCache: Map<string, WikidataEntitySummary>,
): Promise<WikidataEntitySummary | undefined> {
  let entity = entityCache.get(qid);
  if (!entity) return undefined;
  // Only follow P629 ("edition or translation of") when the entity is strictly
  // a version/edition/translation (Q3331189) and NOT already a primary enwiki work.
  const isStrictEdition =
    entity.p31.includes("Q3331189") &&
    !entity.enwikiTitle &&
    !entity.p31.some((id) => id !== "Q3331189" && WRITTEN_WORK_P31_IDS.has(id));
  if (isStrictEdition && entity.p629.length > 0) {
    const parentWorkQid = entity.p629[0];
    if (!entityCache.has(parentWorkQid)) {
      await batchFetchWikidataEntities([parentWorkQid], entityCache);
    }
    const parentEntity = entityCache.get(parentWorkQid);
    if (parentEntity && isWrittenWorkEntity(parentEntity)) {
      entity = parentEntity;
    }
  }
  return entity;
}

async function searchOpenLibraryForBook(
  book: WorkAuthorityBookInput,
): Promise<{ openLibraryWorkId?: string; candidateWikidataId?: string }> {
  const cleanTitle = book.title.trim();
  const cleanAuthor = book.author.trim();
  const hasSpecificAuthor = Boolean(cleanAuthor && !GENERIC_AUTHOR_RE.test(cleanAuthor));
  // Open Library's author= parameter matches individual authors much better than "Author A & Author B"
  const primaryAuthorQuery = hasSpecificAuthor
    ? cleanAuthor.split(/\s*(?:&|,|;|\band\b|\/)\s*/i)[0]?.trim() || cleanAuthor
    : "";

  const params = new URLSearchParams({
    title: cleanTitle,
    fields: "key,title,author_name,first_publish_year,id_wikidata,edition_count",
    limit: "6",
  });
  if (primaryAuthorQuery) {
    params.set("author", primaryAuthorQuery);
  }

  let data = await fetchJsonSafe<{ docs?: OpenLibrarySearchDoc[] }>(
    `${OPEN_LIBRARY_SEARCH_BASE}?${params.toString()}`,
  );

  // Retry once with title core before subtitle if initial search returned nothing
  if ((!data?.docs || data.docs.length === 0) && /[:;—–(]/.test(cleanTitle)) {
    const shortTitle = cleanTitle.split(/[:;—–(]/)[0]?.trim();
    if (shortTitle && shortTitle.length >= 3) {
      const retryParams = new URLSearchParams({
        title: shortTitle,
        fields: "key,title,author_name,first_publish_year,id_wikidata,edition_count",
        limit: "6",
      });
      if (primaryAuthorQuery) {
        retryParams.set("author", primaryAuthorQuery);
      }
      data = await fetchJsonSafe<{ docs?: OpenLibrarySearchDoc[] }>(
        `${OPEN_LIBRARY_SEARCH_BASE}?${retryParams.toString()}`,
      );
    }
  }

  const docs = data?.docs || [];
  let bestDoc: OpenLibrarySearchDoc | null = null;
  let bestScore = -1;

  for (const doc of docs) {
    const workId = normalizeOpenLibraryWorkId(doc.key);
    if (!workId || !doc.title) continue;
    if (!titlesReasonablyMatch(cleanTitle, doc.title)) continue;
    if (hasSpecificAuthor) {
      const authors = Array.isArray(doc.author_name) ? doc.author_name : [];
      if (!authorMatchesCandidateNames(cleanAuthor, authors)) continue;
    }

    const exactTitleBonus =
      normalizeTitleForMatch(cleanTitle) === normalizeTitleForMatch(doc.title) ? 1000 : 0;
    const wikidataBonus = Array.isArray(doc.id_wikidata) && doc.id_wikidata.length > 0 ? 500 : 0;
    const editionScore = Math.min(400, Number(doc.edition_count) || 0);
    const score = exactTitleBonus + wikidataBonus + editionScore;
    if (score > bestScore) {
      bestScore = score;
      bestDoc = doc;
    }
  }

  if (!bestDoc) return {};
  const openLibraryWorkId = normalizeOpenLibraryWorkId(bestDoc.key);
  const candidateWikidataId = Array.isArray(bestDoc.id_wikidata)
    ? bestDoc.id_wikidata.map((q) => normalizeWikidataId(q)).find(Boolean)
    : undefined;
  return { openLibraryWorkId, candidateWikidataId };
}

async function searchWikipediaTitlesForBook(
  book: WorkAuthorityBookInput,
): Promise<string[]> {
  const cleanTitle = book.title.trim();
  const surnames = extractAuthorSurnames(book.author);
  const query =
    surnames.length > 0
      ? `"${cleanTitle}" ${surnames[0]}`
      : `"${cleanTitle}" book OR novel OR poem OR play`;

  const params = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: query,
    srlimit: "4",
    format: "json",
    formatversion: "2",
  });
  const data = await fetchJsonSafe<{
    query?: { search?: Array<{ title?: string }> };
  }>(`${EN_WIKIPEDIA_API_BASE}?${params.toString()}`);

  const results = (data?.query?.search || [])
    .map((item) => (typeof item.title === "string" ? item.title.trim() : ""))
    .filter(Boolean);
  return results.slice(0, 3);
}

function buildEnWikipediaUrlFromTitle(title?: string): string | undefined {
  const clean = String(title || "").trim();
  if (!clean) return undefined;
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(clean.replace(/\s+/g, "_")).replace(/%2F/gi, "/")}`;
}

/**
 * Resolves verified canonical work-level authority IDs (`wikidataId` and `openLibraryWorkId`)
 * plus canonical `wikipediaUrl` across an entire catalog using Wikipedia `pageprops`,
 * Wikidata `wbgetentities` (P31/P50/P629/P648/enwiki), and Open Library Search API.
 */
export async function resolveWorkAuthorityIdsForCatalog(
  books: WorkAuthorityBookInput[],
  options?: { overwriteExisting?: boolean },
): Promise<WorkAuthorityCatalogResolution> {
  const overwriteExisting = Boolean(options?.overwriteExisting);
  const stateByBookId = new Map<
    string,
    {
      book: WorkAuthorityBookInput;
      wikidataId?: string;
      openLibraryWorkId?: string;
      wikipediaUrl?: string;
      sources: Set<string>;
      changed: boolean;
    }
  >();

  for (const book of books) {
    const existingWiki = overwriteExisting
      ? undefined
      : normalizeWikidataId(book.wikidataId);
    const existingOl = overwriteExisting
      ? undefined
      : normalizeOpenLibraryWorkId(book.openLibraryWorkId);
    const existingWikipediaUrl = overwriteExisting
      ? undefined
      : getDirectWikipediaUrl(book);
    stateByBookId.set(book.id, {
      book,
      wikidataId: existingWiki,
      openLibraryWorkId: existingOl,
      wikipediaUrl: existingWikipediaUrl,
      sources: new Set<string>(),
      changed: false,
    });
  }

  const entityCache = new Map<string, WikidataEntitySummary>();
  const authorLabelCache = new Map<string, string[]>();

  // -------------------------------------------------------------------------
  // STAGE 1: Direct Wikipedia URL overrides + exact title Wikipedia lookup
  // -------------------------------------------------------------------------
  const directTitleByBookId = new Map<string, { title: string; fromOverride: boolean }>();
  const stage1Titles: string[] = [];

  for (const state of stateByBookId.values()) {
    if (state.wikidataId && state.openLibraryWorkId && state.wikipediaUrl) continue;
    const directUrl = getDirectWikipediaUrl(state.book);
    const directTitle = extractEnWikipediaTitleFromUrl(directUrl);
    if (directTitle) {
      directTitleByBookId.set(state.book.id, { title: directTitle, fromOverride: true });
      stage1Titles.push(directTitle);
    } else if (!state.wikidataId) {
      const cleanTitle = state.book.title.trim();
      if (cleanTitle) {
        directTitleByBookId.set(state.book.id, { title: cleanTitle, fromOverride: false });
        stage1Titles.push(cleanTitle);
      }
    }
  }

  const stage1TitleToQid = await batchFetchWikipediaQids(stage1Titles);

  // Collect all candidate QIDs (plus any already-present wikidataIds that need P648 or enwiki URL)
  const stage1Qids: string[] = [];
  for (const state of stateByBookId.values()) {
    if (state.wikidataId && (!state.openLibraryWorkId || !state.wikipediaUrl)) {
      stage1Qids.push(state.wikidataId);
    }
    const candidate = directTitleByBookId.get(state.book.id);
    if (candidate) {
      const qid = stage1TitleToQid.get(candidate.title);
      if (qid) stage1Qids.push(qid);
    }
  }

  await batchFetchWikidataEntities(stage1Qids, entityCache);

  // Follow any P629 parent work links in batch
  const p629Parents: string[] = [];
  for (const entity of entityCache.values()) {
    if (entity.p629.length > 0) p629Parents.push(entity.p629[0]);
  }
  if (p629Parents.length > 0) {
    await batchFetchWikidataEntities(p629Parents, entityCache);
  }

  // Batch-fetch P50 author labels for all fetched entities so author verification is deterministic
  const allP50Qids: string[] = [];
  for (const entity of entityCache.values()) {
    for (const authorQid of entity.p50) allP50Qids.push(authorQid);
  }
  await batchFetchWikidataLabels(allP50Qids, authorLabelCache);

  for (const state of stateByBookId.values()) {
    // If book already has wikidataId, pull P648 and/or enwiki URL if missing
    if (state.wikidataId && (!state.openLibraryWorkId || !state.wikipediaUrl)) {
      const existingEntity = await resolveCanonicalWorkEntity(state.wikidataId, entityCache);
      if (existingEntity) {
        if (!state.openLibraryWorkId) {
          const olFromP648 = extractOpenLibraryWorkIdFromWikidata(existingEntity);
          if (olFromP648) {
            state.openLibraryWorkId = olFromP648;
            state.sources.add("wikidata_p648");
            state.changed = true;
          }
        }
        if (!state.wikipediaUrl && existingEntity.enwikiTitle) {
          const wikiUrl = buildEnWikipediaUrlFromTitle(existingEntity.enwikiTitle);
          if (wikiUrl) {
            state.wikipediaUrl = wikiUrl;
            state.sources.add("wikidata_enwiki");
            state.changed = true;
          }
        }
      }
    }

    if (state.wikidataId) continue;

    const candidate = directTitleByBookId.get(state.book.id);
    if (!candidate) continue;
    const rawQid = stage1TitleToQid.get(candidate.title);
    if (!rawQid) continue;

    const entity = await resolveCanonicalWorkEntity(rawQid, entityCache);
    if (!entity) continue;

    if (
      verifyWikidataEntityForBook(entity, state.book, authorLabelCache, {
        fromDirectOverride: candidate.fromOverride,
      })
    ) {
      state.wikidataId = entity.id;
      state.sources.add(candidate.fromOverride ? "wikipedia_override" : "wikipedia_title");
      state.changed = true;
      if (!state.wikipediaUrl && entity.enwikiTitle) {
        const wikiUrl = buildEnWikipediaUrlFromTitle(entity.enwikiTitle);
        if (wikiUrl) state.wikipediaUrl = wikiUrl;
      }
      if (!state.openLibraryWorkId) {
        const olFromP648 = extractOpenLibraryWorkIdFromWikidata(entity);
        if (olFromP648) {
          state.openLibraryWorkId = olFromP648;
          state.sources.add("wikidata_p648");
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // STAGE 2: Open Library Search API (for missing openLibraryWorkId or wikidataId)
  // -------------------------------------------------------------------------
  const needsOpenLibrary = Array.from(stateByBookId.values()).filter(
    (s) => !s.openLibraryWorkId || !s.wikidataId,
  );

  const olCandidateWikiByBookId = new Map<string, string>();
  await runWithConcurrency(needsOpenLibrary, MAX_CONCURRENCY, async (state) => {
    const result = await searchOpenLibraryForBook(state.book);
    if (result.openLibraryWorkId && !state.openLibraryWorkId) {
      state.openLibraryWorkId = result.openLibraryWorkId;
      state.sources.add("openlibrary_search");
      state.changed = true;
    }
    if (result.candidateWikidataId && !state.wikidataId) {
      olCandidateWikiByBookId.set(state.book.id, result.candidateWikidataId);
    }
  });

  // Verify any candidate Wikidata IDs discovered via Open Library
  if (olCandidateWikiByBookId.size > 0) {
    const candQids = Array.from(olCandidateWikiByBookId.values());
    await batchFetchWikidataEntities(candQids, entityCache);

    const newP629: string[] = [];
    const newP50: string[] = [];
    for (const qid of candQids) {
      const entity = entityCache.get(qid);
      if (!entity) continue;
      if (entity.p629.length > 0) newP629.push(entity.p629[0]);
      for (const a of entity.p50) newP50.push(a);
    }
    if (newP629.length > 0) await batchFetchWikidataEntities(newP629, entityCache);
    for (const qid of newP629) {
      const entity = entityCache.get(qid);
      if (entity) {
        for (const a of entity.p50) newP50.push(a);
      }
    }
    await batchFetchWikidataLabels(newP50, authorLabelCache);

    for (const [bookId, rawQid] of olCandidateWikiByBookId.entries()) {
      const state = stateByBookId.get(bookId);
      if (!state || state.wikidataId) continue;
      const entity = await resolveCanonicalWorkEntity(rawQid, entityCache);
      if (!entity) continue;
      if (
        verifyWikidataEntityForBook(entity, state.book, authorLabelCache, {
          fromDirectOverride: false,
        })
      ) {
        state.wikidataId = entity.id;
        state.sources.add("openlibrary_wikidata");
        state.changed = true;
        if (!state.wikipediaUrl && entity.enwikiTitle) {
          const wikiUrl = buildEnWikipediaUrlFromTitle(entity.enwikiTitle);
          if (wikiUrl) state.wikipediaUrl = wikiUrl;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // STAGE 3: Wikipedia Search fallback for any books still missing wikidataId
  // -------------------------------------------------------------------------
  const stillMissingWiki = Array.from(stateByBookId.values()).filter(
    (s) => !s.wikidataId,
  );
  if (stillMissingWiki.length > 0) {
    const searchCandidatesByBookId = new Map<string, string[]>();
    const allSearchTitles: string[] = [];

    await runWithConcurrency(stillMissingWiki, MAX_CONCURRENCY, async (state) => {
      const titles = await searchWikipediaTitlesForBook(state.book);
      if (titles.length > 0) {
        searchCandidatesByBookId.set(state.book.id, titles);
        for (const t of titles) allSearchTitles.push(t);
      }
    });

    const searchTitleToQid = await batchFetchWikipediaQids(allSearchTitles);
    const searchQids = Array.from(new Set(searchTitleToQid.values()));
    await batchFetchWikidataEntities(searchQids, entityCache);

    const searchP629: string[] = [];
    const searchP50: string[] = [];
    for (const qid of searchQids) {
      const entity = entityCache.get(qid);
      if (!entity) continue;
      if (entity.p629.length > 0) searchP629.push(entity.p629[0]);
      for (const a of entity.p50) searchP50.push(a);
    }
    if (searchP629.length > 0) await batchFetchWikidataEntities(searchP629, entityCache);
    for (const qid of searchP629) {
      const entity = entityCache.get(qid);
      if (entity) {
        for (const a of entity.p50) searchP50.push(a);
      }
    }
    await batchFetchWikidataLabels(searchP50, authorLabelCache);

    for (const state of stillMissingWiki) {
      const candidateTitles = searchCandidatesByBookId.get(state.book.id) || [];
      for (const title of candidateTitles) {
        const rawQid = searchTitleToQid.get(title);
        if (!rawQid) continue;
        const entity = await resolveCanonicalWorkEntity(rawQid, entityCache);
        if (!entity) continue;
        if (
          verifyWikidataEntityForBook(entity, state.book, authorLabelCache, {
            fromDirectOverride: false,
          })
        ) {
          state.wikidataId = entity.id;
          state.sources.add("wikipedia_search");
          state.changed = true;
          if (!state.wikipediaUrl && entity.enwikiTitle) {
            const wikiUrl = buildEnWikipediaUrlFromTitle(entity.enwikiTitle);
            if (wikiUrl) state.wikipediaUrl = wikiUrl;
          }
          if (!state.openLibraryWorkId) {
            const olFromP648 = extractOpenLibraryWorkIdFromWikidata(entity);
            if (olFromP648) {
              state.openLibraryWorkId = olFromP648;
              state.sources.add("wikidata_p648");
            }
          }
          break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Assemble final summary & delta map
  // -------------------------------------------------------------------------
  const updates = new Map<string, WorkAuthorityResolutionItem>();
  let resolvedCount = 0;
  let withWikidataCount = 0;
  let withOpenLibraryCount = 0;
  let withBothCount = 0;
  const unresolved: Array<{ id: string; title: string; author: string }> = [];

  for (const state of stateByBookId.values()) {
    const prevWiki = normalizeWikidataId(state.book.wikidataId);
    const prevOl = normalizeOpenLibraryWorkId(state.book.openLibraryWorkId);
    const prevWikipediaUrl = getDirectWikipediaUrl(state.book);
    const nextWiki = state.wikidataId;
    const nextOl = state.openLibraryWorkId;
    const nextWikipediaUrl = state.wikipediaUrl;

    if (nextWiki) withWikidataCount += 1;
    if (nextOl) withOpenLibraryCount += 1;
    if (nextWiki && nextOl) withBothCount += 1;
    if (nextWiki || nextOl) {
      resolvedCount += 1;
    } else {
      unresolved.push({
        id: state.book.id,
        title: state.book.title,
        author: state.book.author,
      });
    }

    if (
      (nextWiki && nextWiki !== prevWiki) ||
      (nextOl && nextOl !== prevOl) ||
      (nextWikipediaUrl && nextWikipediaUrl !== prevWikipediaUrl)
    ) {
      updates.set(state.book.id, {
        id: state.book.id,
        title: state.book.title,
        author: state.book.author,
        ...(nextWiki ? { wikidataId: nextWiki } : {}),
        ...(nextOl ? { openLibraryWorkId: nextOl } : {}),
        ...(nextWikipediaUrl ? { wikipediaUrl: nextWikipediaUrl } : {}),
        sources: Array.from(state.sources),
      });
    }
  }

  return {
    updates,
    resolvedCount,
    withWikidataCount,
    withOpenLibraryCount,
    withBothCount,
    unresolved,
  };
}

/**
 * Resolves canonical work-level authority IDs (`wikidataId`, `openLibraryWorkId`)
 * and canonical `wikipediaUrl` for a single book (used during new book imports & reimports).
 */
export async function resolveWorkAuthorityIdsForBook(
  book: WorkAuthorityBookInput,
): Promise<WorkAuthorityIds & { wikipediaUrl?: string }> {
  const result = await resolveWorkAuthorityIdsForCatalog([book], {
    overwriteExisting: false,
  });
  const updated = result.updates.get(book.id);
  const wikidataId = normalizeWikidataId(updated?.wikidataId ?? book.wikidataId);
  const openLibraryWorkId = normalizeOpenLibraryWorkId(
    updated?.openLibraryWorkId ?? book.openLibraryWorkId,
  );
  const wikipediaUrl = updated?.wikipediaUrl ?? getDirectWikipediaUrl(book);
  return {
    ...(wikidataId ? { wikidataId } : {}),
    ...(openLibraryWorkId ? { openLibraryWorkId } : {}),
    ...(wikipediaUrl ? { wikipediaUrl } : {}),
  };
}
