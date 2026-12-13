import type { Express } from "express";
import { Type, type GoogleGenAI } from "@google/genai";

export interface ImportSearchRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
}

export interface BookSearchResult {
  id: string;
  title: string;
  author: string;
  languages: string[];
  textUrl: string;
}

export const CLASSIC_BOOK_TITLES: readonly string[] = [
  "Pride and Prejudice",
  "Sense and Sensibility",
  "Emma",
  "Persuasion",
  "Mansfield Park",
  "Northanger Abbey",
  "Dracula",
  "Frankenstein",
  "Jane Eyre",
  "Wuthering Heights",
  "The Great Gatsby",
  "Moby-Dick",
  "The Odyssey",
  "The Iliad",
  "A Tale of Two Cities",
  "Great Expectations",
  "Oliver Twist",
  "David Copperfield",
  "A Christmas Carol",
  "Bleak House",
  "The Picture of Dorian Gray",
  "Alice's Adventures in Wonderland",
  "Through the Looking-Glass",
  "The Adventures of Sherlock Holmes",
  "The Hound of the Baskervilles",
  "A Study in Scarlet",
  "The Count of Monte Cristo",
  "The Three Musketeers",
  "Les Miserables",
  "The Hunchback of Notre-Dame",
  "Crime and Punishment",
  "The Brothers Karamazov",
  "War and Peace",
  "Anna Karenina",
  "Don Quixote",
  "Little Women",
  "Adventures of Huckleberry Finn",
  "The Adventures of Tom Sawyer",
  "Treasure Island",
  "Strange Case of Dr. Jekyll and Mr. Hyde",
  "Kidnapped",
  "The Call of the Wild",
  "White Fang",
  "Heart of Darkness",
  "Robinson Crusoe",
  "Gulliver's Travels",
  "The Scarlet Letter",
  "The Time Machine",
  "The War of the Worlds",
  "The Invisible Man",
  "The Island of Doctor Moreau",
  "Twenty Thousand Leagues Under the Seas",
  "Around the World in Eighty Days",
  "Journey to the Center of the Earth",
  "The Wizard of Oz",
  "Peter Pan",
  "Anne of Green Gables",
  "The Secret Garden",
  "Black Beauty",
  "Heidi",
  "The Jungle Book",
  "Metamorphosis",
  "The Republic",
  "The Prince",
  "Art of War",
  "Meditations",
  "Paradise Lost",
  "Divine Comedy",
  "Beowulf",
  "The Canterbury Tales",
  "Hamlet",
  "Macbeth",
  "Romeo and Juliet",
  "Othello",
  "King Lear",
  "The Tempest",
  "A Midsummer Night's Dream",
  "Candide",
  "Madame Bovary",
  "Middlemarch",
  "Vanity Fair",
  "Tess of the d'Urbervilles",
  "Far from the Madding Crowd",
  "The Turn of the Screw",
  "The Portrait of a Lady",
  "Ethan Frome",
  "The Awakening",
  "My Antonia",
  "Walden",
  "Leaves of Grass",
  "Ulysses",
  "Dubliners",
  "A Portrait of the Artist as a Young Man",
  "The Yellow Wallpaper",
  "The Legend of Sleepy Hollow",
  "Rip Van Winkle",
  "Uncle Tom's Cabin",
  "The Red Badge of Courage",
  "The Last of the Mohicans",
  "Ivanhoe",
  "The Phantom of the Opera",
  "Grimms' Fairy Tales",
  "Aesop's Fables",
  "The Arabian Nights",
  "The Swiss Family Robinson",
];

export function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function cleanDisplayTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\bthe\s+project\s+gutenberg(?:'s|’s)?\s+/gi, "The ")
    .replace(/\bproject\s+gutenberg(?:'s|’s)?\s+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanDisplayAuthor(rawAuthor: string): string {
  const cleaned = rawAuthor.replace(/\s+/g, " ").trim();
  if (!cleaned || /^\d+\s+downloads?$/i.test(cleaned)) {
    return "Unknown Author";
  }
  return cleaned;
}

export function normalizeSearchKey(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’"`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normalizeTitleForDedupe(title: string): string {
  return normalizeSearchKey(
    title
      .replace(/\((?:illustrated|abridged|unabridged|annotated|complete|edition)\)/gi, "")
      .replace(/\[(?:illustrated|abridged|unabridged|annotated|complete|edition)\]/gi, ""),
  );
}

export function normalizeAuthorForDedupe(author: string): string {
  const norm = normalizeSearchKey(author);
  if (!norm || norm === "unknown" || norm === "unknown author" || norm === "various") {
    return "";
  }
  return norm.split(" ").filter(Boolean).sort().join(" ");
}

export function deduplicateBookSearchResults(items: BookSearchResult[]): BookSearchResult[] {
  const deduped: BookSearchResult[] = [];
  const seenIds = new Set<string>();
  const seenKeyToIdx = new Map<string, number>();
  const seenTitleKnownIdx = new Map<string, number>();
  const seenTitleUnknownIdx = new Map<string, number>();

  for (const item of items) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);

    const titleKey = normalizeTitleForDedupe(item.title);
    const authorKey = normalizeAuthorForDedupe(item.author);
    if (!titleKey) continue;

    const pairKey = `${titleKey}::${authorKey}`;
    if (seenKeyToIdx.has(pairKey)) continue;

    if (!authorKey && seenTitleKnownIdx.has(titleKey)) {
      continue;
    }

    if (authorKey && seenTitleUnknownIdx.has(titleKey)) {
      const unknownIdx = seenTitleUnknownIdx.get(titleKey)!;
      deduped[unknownIdx] = item;
      seenTitleUnknownIdx.delete(titleKey);
      seenKeyToIdx.set(pairKey, unknownIdx);
      seenTitleKnownIdx.set(titleKey, unknownIdx);
      continue;
    }

    const idx = deduped.length;
    deduped.push(item);
    seenKeyToIdx.set(pairKey, idx);
    if (authorKey) {
      if (!seenTitleKnownIdx.has(titleKey)) {
        seenTitleKnownIdx.set(titleKey, idx);
      }
    } else {
      seenTitleUnknownIdx.set(titleKey, idx);
    }

    if (deduped.length >= 20) break;
  }

  return deduped;
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

function stripLeadingArticles(s: string): string {
  return normalizeSearchKey(s)
    .replace(/^(the|a|an)\s+/g, "")
    .trim();
}

export function findClassicFuzzyMatch(rawQuery: string): string | null {
  const qNorm = normalizeSearchKey(rawQuery);
  const qCore = stripLeadingArticles(rawQuery);
  if (!qCore || qCore.length < 3) return null;

  let bestTitle: string | null = null;
  let bestScore = 0;

  for (const title of CLASSIC_BOOK_TITLES) {
    const tNorm = normalizeSearchKey(title);
    const tCore = stripLeadingArticles(title);

    const maxLenFull = Math.max(qNorm.length, tNorm.length);
    const simFull = 1 - levenshteinDistance(qNorm, tNorm) / maxLenFull;

    const maxLenCore = Math.max(qCore.length, tCore.length);
    const simCore = 1 - levenshteinDistance(qCore, tCore) / maxLenCore;

    let score = Math.max(simFull, simCore);

    // Also match well-known short forms like "odisey" -> "The Odyssey", "monty cristo" -> "The Count of Monte Cristo"
    const titleWords = tCore.split(" ").filter((w) => w.length >= 4);
    if (titleWords.length === 1) {
      const wordSim =
        1 - levenshteinDistance(qCore, titleWords[0]) / Math.max(qCore.length, titleWords[0].length);
      score = Math.max(score, wordSim);
    } else if (tCore.includes(" ")) {
      const tail = titleWords.slice(-2).join(" ");
      if (tail.length >= 6) {
        const tailSim =
          1 - levenshteinDistance(qCore, tail) / Math.max(qCore.length, tail.length);
        score = Math.max(score, tailSim * 0.96);
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestTitle = title;
    }
  }

  return bestScore >= 0.7 ? bestTitle : null;
}

export function sanitizeSpellingCandidateTitle(raw: string): string | null {
  const s = raw
    .replace(/\s*\((?:novel|book|novella|play|story|poem|\d{4}\s+novel|tv series|film)\)\s*$/i, "")
    .trim();
  if (!s || /\b(?:syndrome|effect|sandwich|film|tv series|video game|album|song)\b/i.test(s)) {
    return null;
  }
  return s;
}

export function registerImportSearchRoutes(
  app: Express,
  deps: ImportSearchRoutesDeps,
): void {
  const { getGenAI } = deps;

  // Book Search Proxy by Title (with deduplication & spell-correction)
  app.get("/api/import/search", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      return res.json({ success: true, books: [], correctedQuery: null });
    }

    const fetchOpdsAndFallback = async (term: string): Promise<BookSearchResult[]> => {
      const rawResults: BookSearchResult[] = [];

      // Primary: Fast OPDS catalog search (text editions only, skip audiobooks)
      try {
        const opdsRes = await fetch(
          `https://www.gutenberg.org/ebooks/search.opds/?query=${encodeURIComponent(term)}`,
          {
            signal: AbortSignal.timeout(8000),
            headers: { Accept: "application/atom+xml, application/xml, text/xml" },
          },
        );

        if (opdsRes.ok) {
          const xml = await opdsRes.text();
          const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) || [];

          for (const entry of entries) {
            const idMatch = entry.match(/\/ebooks\/(\d+)\.opds/);
            if (!idMatch) continue;
            const id = idMatch[1];

            // Skip audiobook-only records (amarok.png icon) which lack .txt.utf-8 files
            const thumbMatch = entry.match(/image\/thumbnail"[^>]*href="([^"]+)"/i);
            if (thumbMatch && /amarok\.png/i.test(thumbMatch[1])) {
              continue;
            }

            const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/);
            const authorMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/);

            const title = titleMatch
              ? cleanDisplayTitle(decodeXmlEntities(titleMatch[1]))
              : "Untitled";
            const author = authorMatch
              ? cleanDisplayAuthor(decodeXmlEntities(authorMatch[1]))
              : "Unknown Author";

            rawResults.push({
              id,
              title: title || "Untitled",
              author,
              languages: [],
              textUrl: `https://www.gutenberg.org/ebooks/${id}.txt.utf-8`,
            });
          }
        }
      } catch (opdsErr) {
        console.warn("OPDS catalog search failed, trying fallback:", opdsErr);
      }

      const dedupedOpds = deduplicateBookSearchResults(rawResults);
      if (dedupedOpds.length > 0) {
        return dedupedOpds;
      }

      // Fallback: Open Library title search mapped to plain-text editions
      try {
        const olRes = await fetch(
          `https://openlibrary.org/search.json?title=${encodeURIComponent(term)}&fields=title,author_name,language,id_project_gutenberg&limit=25`,
          {
            signal: AbortSignal.timeout(8000),
            headers: { Accept: "application/json" },
          },
        );
        if (olRes.ok) {
          const olData = (await olRes.json()) as { docs?: any[] };
          const docs = Array.isArray(olData?.docs) ? olData.docs : [];
          const olItems: BookSearchResult[] = [];

          for (const doc of docs) {
            const pgIds = Array.isArray(doc?.id_project_gutenberg)
              ? doc.id_project_gutenberg
              : [];
            const firstId = pgIds.find(
              (v: unknown) => typeof v === "string" && /^\d+$/.test(v),
            );
            if (!firstId) continue;

            const authors = Array.isArray(doc?.author_name)
              ? doc.author_name.filter(
                  (a: unknown): a is string =>
                    typeof a === "string" && a.trim().length > 0,
                )
              : [];

            olItems.push({
              id: firstId,
              title: cleanDisplayTitle(String(doc?.title || "Untitled")),
              author:
                authors.length > 0 ? authors.slice(0, 2).join("; ") : "Unknown Author",
              languages: Array.isArray(doc?.language)
                ? doc.language.slice(0, 2)
                : [],
              textUrl: `https://www.gutenberg.org/ebooks/${firstId}.txt.utf-8`,
            });
          }

          return deduplicateBookSearchResults(olItems);
        }
      } catch (olErr) {
        console.warn("Open Library fallback failed:", olErr);
      }

      return [];
    };

    const resolveSpellingCandidates = async (rawQuery: string): Promise<string[]> => {
      const candidates: string[] = [];
      const pushCandidate = (val?: string | null) => {
        if (!val) return;
        const cleaned = sanitizeSpellingCandidateTitle(val);
        if (!cleaned) return;
        if (normalizeSearchKey(cleaned) === normalizeSearchKey(rawQuery)) return;
        if (!candidates.some((c) => normalizeSearchKey(c) === normalizeSearchKey(cleaned))) {
          candidates.push(cleaned);
        }
      };

      const classicMatch = findClassicFuzzyMatch(rawQuery);
      pushCandidate(classicMatch);

      const externalTasks: Promise<void>[] = [];

      // Optional Gemini correction when GEMINI_API_KEY is available
      const gAI = getGenAI();
      if (gAI) {
        externalTasks.push(
          (async () => {
            try {
              const aiRes = await Promise.race([
                gAI.models.generateContent({
                  model: "gemini-4-hydrogen",
                  contents: `A user searched for a book title or author in a library catalog and may have misspelled it: "${rawQuery}".
Return the single most likely correctly spelled book title (just the title, no extra commentary).`,
                  config: {
                    responseMimeType: "application/json",
                    responseSchema: {
                      type: Type.OBJECT,
                      properties: {
                        correctedTitle: { type: Type.STRING },
                      },
                      required: ["correctedTitle"],
                    },
                  },
                }),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error("AI spell timeout")), 2500),
                ),
              ]);
              const parsed = JSON.parse(aiRes.text || "{}") as { correctedTitle?: string };
              if (parsed?.correctedTitle) {
                pushCandidate(parsed.correctedTitle);
              }
            } catch {
              // Fall back cleanly to non-AI spell resolvers
            }
          })(),
        );
      }

      // Wikipedia Opensearch + Suggestion
      externalTasks.push(
        (async () => {
          try {
            const [openRes, searchRes] = await Promise.all([
              fetch(
                `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(rawQuery)}&limit=5&format=json`,
                { signal: AbortSignal.timeout(2500) },
              ).then((r) => (r.ok ? r.json() : null)),
              fetch(
                `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(rawQuery)}&srinfo=suggestion&srlimit=3&format=json`,
                { signal: AbortSignal.timeout(2500) },
              ).then((r) => (r.ok ? r.json() : null)),
            ]);
            const suggestion = searchRes?.query?.searchinfo?.suggestion;
            if (typeof suggestion === "string") pushCandidate(suggestion);
            const hits = Array.isArray(openRes?.[1]) ? openRes[1] : [];
            for (const hit of hits) {
              if (typeof hit === "string") pushCandidate(hit);
            }
          } catch {
            // Ignore timeout/network failure
          }
        })(),
      );

      // Datamuse phrase suggestion
      externalTasks.push(
        (async () => {
          try {
            const dm = await fetch(
              `https://api.datamuse.com/sug?s=${encodeURIComponent(rawQuery)}&max=5`,
              { signal: AbortSignal.timeout(2500) },
            ).then((r) => (r.ok ? r.json() : []));
            if (Array.isArray(dm)) {
              for (const entry of dm) {
                if (typeof entry?.word === "string") pushCandidate(entry.word);
              }
            }
          } catch {
            // Ignore timeout/network failure
          }
        })(),
      );

      await Promise.all(externalTasks);
      return candidates.slice(0, 4);
    };

    try {
      let books = await fetchOpdsAndFallback(q);
      let correctedQuery: string | null = null;

      // If no results found for the raw query, attempt spelling correction and re-search
      if (books.length === 0) {
        const candidates = await resolveSpellingCandidates(q);
        for (const candidate of candidates) {
          const retryBooks = await fetchOpdsAndFallback(candidate);
          if (retryBooks.length > 0) {
            books = retryBooks;
            correctedQuery = candidate;
            break;
          }
        }
      }

      res.json({ success: true, books, correctedQuery });
    } catch (error: any) {
      console.error("Book search failed:", error);
      res.status(502).json({
        success: false,
        error: "Unable to search books right now. Please try again.",
        message: error?.message,
      });
    }
  });
}
