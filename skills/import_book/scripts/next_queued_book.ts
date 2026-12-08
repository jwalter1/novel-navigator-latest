import fs from "fs";
import path from "path";
import { NOVELS_METADATA } from "../../../src/data/novels/metadata";
import {
  lookupGreatestBooksEntry,
  registerPersistedGreatestBooksScores,
} from "../../../src/data/greatestBooksScores";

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
  createdAt: number;
  updatedAt: number;
  greatestBooksScore: number | null;
}

const PRIORITY_RANK: Record<string, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

const STATUS_RANK: Record<string, number> = {
  in_progress: 0,
  queued: 1,
  imported: 2,
};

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

function isAlreadyInLibrary(title: string, author: string): string | null {
  const targetTitle = normalizeTitle(title);
  const targetAuthor = normalizeAuthor(author);
  const targetLastName = targetAuthor.split(" ").pop() || "";

  for (const novel of NOVELS_METADATA) {
    const nTitle = normalizeTitle(novel.title);
    if (!nTitle || !targetTitle) continue;
    if (nTitle === targetTitle) {
      return novel.id;
    }
    const nAuthor = normalizeAuthor(novel.author);
    const sameAuthor =
      targetAuthor &&
      nAuthor &&
      (nAuthor === targetAuthor ||
        (targetLastName.length >= 4 && nAuthor.includes(targetLastName)));
    if (
      sameAuthor &&
      (nTitle.includes(targetTitle) || targetTitle.includes(nTitle))
    ) {
      return novel.id;
    }
  }
  return null;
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
        limit: 500,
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

    items.push({
      id: str("id") || String(d.name || "").split("/").pop() || "",
      title,
      author: str("author"),
      year: str("year"),
      genre: str("genre"),
      priority,
      status,
      sourceUrl: str("sourceUrl"),
      notes: str("notes"),
      createdAt: num("createdAt"),
      updatedAt: num("updatedAt"),
      greatestBooksScore: lookupGreatestBooksEntry({ title }).score,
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
      item.greatestBooksScore = lookupGreatestBooksEntry({ title: item.title }).score;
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
    .filter((item) => !isAlreadyInLibrary(item.title, item.author))
    .filter((item) => !EXCLUDED_DRAMATIZATION_TITLES.has(normalizeTitle(item.title)))
    .sort((a, b) => {
      const sDiff = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9);
      if (sDiff !== 0) return sDiff;
      const aGb = lookupGreatestBooksEntry({ title: a.title });
      const bGb = lookupGreatestBooksEntry({ title: b.title });
      if (aGb.score !== null && bGb.score === null) return -1;
      if (aGb.score === null && bGb.score !== null) return 1;
      if (aGb.score !== null && bGb.score !== null) {
        if (aGb.score !== bGb.score) return bGb.score - aGb.score;
        if (aGb.rank !== bGb.rank) return aGb.rank - bGb.rank;
      }
      const pDiff =
        (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
      if (pDiff !== 0) return pDiff;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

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
    console.log(
      `${marker} [${scoreTag} | ${item.priority.toUpperCase()} | ${item.status}] "${item.title}" by ${item.author || "Unknown"}${item.year ? ` (${item.year})` : ""}${item.genre ? ` — ${item.genre}` : ""}`,
    );
    if (item.sourceUrl) console.log(`         Source: ${item.sourceUrl}`);
    if (item.notes) console.log(`         Notes: ${item.notes}`);
  });
}

main().catch((err) => {
  console.error("Failed to read import queue:", err);
  process.exit(1);
});
