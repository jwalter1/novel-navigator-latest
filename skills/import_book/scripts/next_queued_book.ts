import fs from "fs";
import path from "path";
import { NOVELS_METADATA } from "../../../src/data/novels/metadata";
import {
  lookupGreatestBooksEntry,
  registerPersistedGreatestBooksScores,
} from "../../../src/data/greatestBooksScores";
import { REMOVED_IMPORT_QUEUE_IDS } from "../../../src/data/curatedImportQueueSeed";
import {
  compareImportQueueItems,
  findMatchingLibraryNovel,
} from "../../../src/services/importQueueService";
import {
  cleanImportQueueNote,
  isMeaningfulImportQueueNote,
} from "../../../src/data/novelShortOverviews";
import { lookupGreatestBooksListPremise } from "../../../src/data/greatestBooksListPremises";

const PERMANENTLY_REMOVED_IDS = new Set<string>(REMOVED_IMPORT_QUEUE_IDS);

interface QueuedBook {
  id: string;
  title: string;
  author: string;
  year: string;
  genre: string;
  priority: "high" | "normal" | "low";
  status: "queued" | "in_progress" | "imported";
  sourceUrl: string;
  notes: string;
  premise?: string;
  importedNovelId?: string;
  pinned?: boolean;
  pinnedAt?: number;
  createdAt: number;
  updatedAt: number;
  greatestBooksScore: number | null;
}

function normalizeTitle(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeAuthor(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function authorToBibliographySlug(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

function isAlreadyInLibrary(
  title: string,
  author: string,
  importedNovelId?: string,
): string | null {
  if (importedNovelId) {
    const byId = NOVELS_METADATA.find((n) => n.id === importedNovelId);
    if (byId) return byId.id;
  }
  const matched = findMatchingLibraryNovel(title, author, NOVELS_METADATA);
  return matched ? matched.id : null;
}

function loadFirebaseConfig(): {
  projectId: string;
  firestoreDatabaseId: string;
  apiKey: string;
} {
  const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
  return JSON.parse(fs.readFileSync(cfgPath, "utf8"));
}

async function fetchImportQueueFromFirestore(): Promise<QueuedBook[]> {
  const cfg = loadFirebaseConfig();

  const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents:runQuery?key=${cfg.apiKey}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "importQueue" }],
        where: {
          fieldFilter: {
            field: { fieldPath: "status" },
            op: "IN",
            value: {
              arrayValue: {
                values: [
                  { stringValue: "queued" },
                  { stringValue: "in_progress" },
                ],
              },
            },
          },
        },
        limit: 1000,
      },
    }),
  });

  const rows = (await res.json().catch(() => ([]))) as any;
  if (!res.ok) {
    throw new Error(
      `Firestore REST error (${res.status}): ${JSON.stringify(rows)}`,
    );
  }

  const items: QueuedBook[] = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const d = row?.document;
    if (!d) continue;
    const f = d.fields || {};
    const str = (k: string) =>
      typeof f[k]?.stringValue === "string" ? f[k].stringValue.trim() : "";
    const num = (k: string) =>
      Number(f[k]?.integerValue ?? f[k]?.doubleValue ?? 0);
    const priority = (str("priority") || "normal") as QueuedBook["priority"];
    const status = (str("status") || "queued") as QueuedBook["status"];
    const title = str("title");
    if (!title) continue;

    const author = str("author");
    const notes = str("notes");
    const cleanedNote = cleanImportQueueNote(notes);
    const premise =
      (isMeaningfulImportQueueNote(cleanedNote) ? cleanedNote : undefined) ??
      lookupGreatestBooksListPremise(title, author);
    const importedNovelId = str("importedNovelId") || undefined;
    const pinned = f.pinned?.booleanValue === true;
    const pinnedAt = pinned ? num("pinnedAt") || num("updatedAt") : undefined;
    const id = str("id") || String(d.name || "").split("/").pop() || "";
    items.push({
      id,
      title,
      author,
      year: str("year"),
      genre: str("genre"),
      priority,
      status,
      sourceUrl: str("sourceUrl"),
      notes,
      ...(premise ? { premise } : {}),
      importedNovelId,
      ...(pinned ? { pinned: true, pinnedAt } : {}),
      createdAt: num("createdAt"),
      updatedAt: num("updatedAt"),
      greatestBooksScore: lookupGreatestBooksEntry({
        importedNovelId,
        title,
        author,
      }).score,
    });
  }

  return items;
}

/**
 * Hydrates persisted dynamic Greatest Books scores from Firestore's
 * `authorBibliographies/{authorSlug}` documents using per-author GET calls
 * (required because firestore.rules allows `get` and denies `list`), matching
 * the scores hydrated into localStorage by ImportQueueModal / By Author views.
 */
async function hydrateAuthorBibliographyScores(items: QueuedBook[]): Promise<void> {
  const authorSlugs = Array.from(
    new Set(
      items
        .filter(
          (item) =>
            item.status !== "imported" &&
            !isAlreadyInLibrary(item.title, item.author) &&
            item.greatestBooksScore === null &&
            item.author.trim().length > 0,
        )
        .map((item) => authorToBibliographySlug(item.author))
        .filter((slug) => slug.length > 0),
    ),
  );

  if (authorSlugs.length === 0) return;

  const cfg = loadFirebaseConfig();
  const discovered: Array<{ title: string; greatestBooksScore?: number | null }> = [];
  const CONCURRENCY = 8;

  for (let i = 0; i < authorSlugs.length; i += CONCURRENCY) {
    const batch = authorSlugs.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (slug) => {
        const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}/documents/authorBibliographies/${encodeURIComponent(slug)}?key=${cfg.apiKey}`;
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const doc = (await res.json()) as any;
          const works = doc?.fields?.works?.arrayValue?.values;
          if (!Array.isArray(works)) return;
          for (const entry of works) {
            const fields = entry?.mapValue?.fields;
            if (!fields) continue;
            const title =
              typeof fields.title?.stringValue === "string"
                ? fields.title.stringValue.trim()
                : "";
            const rawScore =
              fields.greatestBooksScore?.integerValue ??
              fields.greatestBooksScore?.doubleValue;
            const score = rawScore !== undefined ? Number(rawScore) : null;
            if (title && typeof score === "number" && Number.isFinite(score)) {
              discovered.push({ title, greatestBooksScore: score });
            }
          }
        } catch {
          // Ignore individual bibliography fetch failures
        }
      }),
    );
  }

  if (discovered.length > 0) {
    registerPersistedGreatestBooksScores(discovered);
    for (const item of items) {
      item.greatestBooksScore = lookupGreatestBooksEntry({
        importedNovelId: item.importedNovelId,
        title: item.title,
        author: item.author,
      }).score;
    }
  }
}

process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit(0);
  throw err;
});

async function main() {
  const asJson = process.argv.includes("--json");
  const limitIdx = process.argv.indexOf("--limit");
  const limitArg =
    limitIdx >= 0 && process.argv[limitIdx + 1]
      ? Number.parseInt(process.argv[limitIdx + 1], 10)
      : NaN;
  const maxDisplay = Number.isFinite(limitArg) && limitArg > 0 ? limitArg : Infinity;

  // Strictly read the live Firestore importQueue collection without merging static
  // seed entries so items deleted from the queue are never resurrected or picked up.
  const allItems = await fetchImportQueueFromFirestore();
  await hydrateAuthorBibliographyScores(allItems);

  // Titles whose core premise centers on sexual exploitation/abuse of minors are
  // excluded from automated dramatized visual-novel adaptation.
  const EXCLUDED_DRAMATIZATION_TITLES = new Set(["lolita"]);

  const skippedSafety = allItems.filter(
    (item) =>
      item.status !== "imported" &&
      !isAlreadyInLibrary(item.title, item.author) &&
      EXCLUDED_DRAMATIZATION_TITLES.has(normalizeTitle(item.title)),
  );

  const pending = allItems
    .filter((item) => item.status !== "imported")
    .filter((item) => !PERMANENTLY_REMOVED_IDS.has(item.id))
    .filter((item) => !isAlreadyInLibrary(item.title, item.author, item.importedNovelId))
    .filter((item) => !EXCLUDED_DRAMATIZATION_TITLES.has(normalizeTitle(item.title)))
    .sort((a, b) =>
      compareImportQueueItems(a, b, { deferHugoNebulaToBottom: true }),
    );

  const shownPending = Number.isFinite(maxDisplay) ? pending.slice(0, maxDisplay) : pending;

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          totalInFirestore: allItems.length,
          pendingCount: pending.length,
          skippedIneligibleCount: skippedSafety.length,
          next: pending[0] || null,
          pending: shownPending,
        },
        null,
        2,
      ),
    );
    return;
  }

  const skippedNote =
    skippedSafety.length > 0
      ? ` (${skippedSafety.length} skipped as ineligible for visual-novel dramatization)`
      : "";
  console.log(
    `Firestore importQueue: ${allItems.length} active docs, ${pending.length} pending (unimported)${skippedNote}.`,
  );
  if (pending.length === 0) {
    console.log("Queue is empty — no unimported books pending.");
    return;
  }

  console.log("\nPending Queue (ordered by Greatest Books score):");
  shownPending.forEach((item, idx) => {
    const marker = idx === 0 ? ">>> NEXT" : `    #${idx + 1}`;
    const scoreTag =
      item.greatestBooksScore !== null
        ? `GB ${item.greatestBooksScore}`
        : "GB —";
    const pinnedPrefix = item.pinned ? "PINNED | " : "";
    console.log(
      `${marker} [${pinnedPrefix}${scoreTag} | ${item.priority.toUpperCase()} | ${item.status}] "${item.title}" by ${item.author || "Unknown"}${item.year ? ` (${item.year})` : ""}${item.genre ? ` — ${item.genre}` : ""}`,
    );
    if (item.sourceUrl) console.log(`         Source: ${item.sourceUrl}`);
    if (item.premise) console.log(`         Premise: ${item.premise}`);
    if (item.notes && item.notes !== item.premise) console.log(`         Notes: ${item.notes}`);
  });
}

main().catch((err) => {
  console.error("Failed to read import queue:", err);
  process.exit(1);
});
