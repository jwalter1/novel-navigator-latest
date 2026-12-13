import http from "http";
import express from "express";
import { describe, expect, it, vi } from "vitest";
import {
  cleanDisplayAuthor,
  cleanDisplayTitle,
  deduplicateBookSearchResults,
  findClassicFuzzyMatch,
  registerImportSearchRoutes,
  sanitizeSpellingCandidateTitle,
} from "../server/importSearchRoutes.ts";
import {
  classifyShortAdaptations,
  registerCatalogMetadataRoutes,
} from "../server/catalogMetadataRoutes.ts";
import { ADMIN_EMAIL } from "../server/authAndQuota.ts";
import type { NovelMetadata } from "../src/types.ts";

async function withServer<T>(
  app: express.Express,
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("importSearchRoutes helpers & route contract", () => {
  it("cleans Project Gutenberg display titles and download-count author artifacts", () => {
    expect(cleanDisplayTitle("The Project Gutenberg's Pride and Prejudice")).toBe(
      "The Pride and Prejudice",
    );
    expect(cleanDisplayTitle("Project Gutenberg's Moby-Dick")).toBe("Moby-Dick");
    expect(cleanDisplayAuthor("1234 downloads")).toBe("Unknown Author");
    expect(cleanDisplayAuthor("  Jane   Austen ")).toBe("Jane Austen");
  });

  it("deduplicates books by normalized title+author and prefers known authors over unknown", () => {
    const deduped = deduplicateBookSearchResults([
      {
        id: "1",
        title: "Pride and Prejudice (Illustrated)",
        author: "Unknown Author",
        languages: ["en"],
        textUrl: "https://example.com/1.txt",
      },
      {
        id: "2",
        title: "Pride and Prejudice",
        author: "Jane Austen",
        languages: ["en"],
        textUrl: "https://example.com/2.txt",
      },
      {
        id: "3",
        title: "Pride and Prejudice [Annotated]",
        author: "Austen, Jane",
        languages: ["en"],
        textUrl: "https://example.com/3.txt",
      },
    ]);

    expect(deduped).toHaveLength(1);
    expect(deduped[0].id).toBe("2");
    expect(deduped[0].author).toBe("Jane Austen");
  });

  it("fuzzy-matches misspelled classic titles and filters non-book spelling suggestions", () => {
    expect(findClassicFuzzyMatch("odisey")).toBe("The Odyssey");
    expect(findClassicFuzzyMatch("monty cristo")).toBe("The Count of Monte Cristo");
    expect(findClassicFuzzyMatch("zz")).toBeNull();
    expect(sanitizeSpellingCandidateTitle("Dracula (novel)")).toBe("Dracula");
    expect(sanitizeSpellingCandidateTitle("Monte Cristo sandwich")).toBeNull();
  });

  it("returns empty books immediately when /api/import/search query is blank", async () => {
    const app = express();
    registerImportSearchRoutes(app, { getGenAI: () => null });

    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/import/search?q=   `);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        books: [],
        correctedQuery: null,
      });
    });
  });
});

describe("catalogMetadataRoutes helpers & route contract", () => {
  it("classifies short adaptations below maxRatio and sorts lowest ratio first", () => {
    const novels: NovelMetadata[] = [
      { id: "war-and-peace", title: "War and Peace", author: "Leo Tolstoy", originalPageLength: 1200 } as NovelMetadata,
      { id: "gatsby", title: "The Great Gatsby", author: "F. Scott Fitzgerald", originalPageLength: 180 } as NovelMetadata,
      { id: "moby", title: "Moby-Dick", author: "Herman Melville", originalPageLength: 600 } as NovelMetadata,
      { id: "no-orig", title: "No Original Length", author: "Anon" } as NovelMetadata,
    ];
    const pageCounts = {
      "war-and-peace": { unabridgedBookPages: 120 }, // 10% < 20%
      gatsby: { unabridgedBookPages: 150 }, // 83.3% >= 20%
      moby: {}, // missing unabridged count
    };

    const result = classifyShortAdaptations(novels, pageCounts, 0.2);
    expect(result.adaptedWithOriginalCount).toBe(3);
    expect(result.matched).toHaveLength(1);
    expect(result.matched[0].novelId).toBe("war-and-peace");
    expect(result.matched[0].ratioPct).toBe(10);
    expect(result.matched[0].targetPages).toBe(600);
    expect(result.excludedOverThreshold).toHaveLength(1);
    expect(result.excludedOverThreshold[0].novelId).toBe("gatsby");
    expect(result.missingUnabridgedCount).toEqual(["moby"]);
  });

  it("requires admin auth and returns clean 500 error when S3 is unconfigured", async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      if (req.headers["x-test-admin"] === "1") {
        req.authUser = { uid: "admin", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true };
      } else {
        req.authUser = null;
      }
      next();
    });

    registerCatalogMetadataRoutes(app, {
      getGenAI: () => null,
      getS3Client: () => null,
      getS3Bucket: () => undefined,
      staticCatalogDeps: {
        getS3Client: () => null,
        getS3Bucket: () => undefined,
        onCoreCatalogLoaded: vi.fn(),
        onThematicCatalogLoaded: vi.fn(),
      },
    });

    await withServer(app, async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/admin/catalog/backfill-translators`, {
        method: "POST",
      });
      expect(unauth.status).toBe(401);

      const adminNoS3 = await fetch(`${baseUrl}/api/admin/catalog/backfill-work-ids`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-admin": "1" },
        body: JSON.stringify({ dryRun: true }),
      });
      expect(adminNoS3.status).toBe(500);
      const body = await adminNoS3.json();
      expect(body.error).toBe("WORK_AUTHORITY_BACKFILL_FAILED");
    });
  });
});
