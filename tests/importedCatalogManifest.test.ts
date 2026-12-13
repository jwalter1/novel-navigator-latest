import { Readable } from "stream";
import { beforeEach, describe, expect, it } from "vitest";
import type { S3Client } from "@aws-sdk/client-s3";
import type { ImportedCatalogRecord } from "../src/lib/dynamicCatalog.ts";
import type { NovelMetadata } from "../src/types.ts";
import {
  CATALOG_MANIFEST_S3_KEY,
  invalidateServerCatalogManifestCache,
  loadCatalogManifestFromS3,
  loadImportedCatalogNovelsFromS3,
  patchImportedCatalogManifestOriginalPageLengths,
  patchImportedCatalogManifestTranslators,
  patchImportedCatalogManifestWorkAuthorityIds,
  removeCatalogManifestRecord,
  resetCatalogManifestStateForTests,
  upsertCatalogManifestRecord,
  type ImportedCatalogManifestNeonStore,
} from "../server/importedCatalogManifest.ts";

function makeRecord(id: string, overrides?: Partial<NovelMetadata>): ImportedCatalogRecord {
  return {
    id,
    metadata: {
      id,
      title: `Title ${id}`,
      author: "Fyodor Dostoevsky",
      year: "1866",
      description: "A test novel.",
      genre: "Literary Fiction",
      coverImage: `/api/s3/covers/${id}.jpg`,
      accentColor: "#c27d38",
      ...overrides,
    },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function createFakeNeonStore(initialReady = false) {
  let ready = initialReady;
  const rows = new Map<string, ImportedCatalogRecord>();
  const markImportedCalls: Array<{ novelId: string; title?: string; author?: string }> = [];

  const store: ImportedCatalogManifestNeonStore = {
    isImportNeonReady: () => ready,
    listImportedNovelsFromNeon: async () => Array.from(rows.values()),
    upsertImportedNovelInNeon: async (rec) => {
      rows.set(rec.id, rec);
    },
    bulkUpsertImportedNovelsInNeon: async (recs) => {
      for (const r of recs) rows.set(r.id, r);
      return recs.length;
    },
    deleteImportedNovelFromNeon: async (id) => {
      rows.delete(id);
    },
    markImportQueueMatchingBookImportedInNeon: async (arg) => {
      markImportedCalls.push(arg);
    },
  };

  return {
    store,
    rows,
    markImportedCalls,
    setReady: (v: boolean) => {
      ready = v;
    },
  };
}

function createMockS3(opts?: { getDelayMs?: number; putDelayMs?: number; neonReady?: boolean }) {
  const s3Store = new Map<string, Buffer>();
  const fakeNeon = createFakeNeonStore(Boolean(opts?.neonReady));
  let getCalls = 0;
  let putCalls = 0;

  const client = {
    send: async (command: any) => {
      const name = command?.constructor?.name || "";
      const key = command?.input?.Key as string;
      if (name === "GetObjectCommand") {
        getCalls += 1;
        if (opts?.getDelayMs) {
          await new Promise((r) => setTimeout(r, opts.getDelayMs));
        }
        const buf = s3Store.get(key);
        if (!buf) {
          const err: any = new Error("NoSuchKey");
          err.name = "NoSuchKey";
          throw err;
        }
        return { Body: Readable.from([buf]) };
      }
      if (name === "PutObjectCommand") {
        putCalls += 1;
        if (opts?.putDelayMs) {
          await new Promise((r) => setTimeout(r, opts.putDelayMs));
        }
        const body = command?.input?.Body;
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");
        s3Store.set(key, buf);
        return {};
      }
      throw new Error(`Unexpected S3 command: ${name}`);
    },
  } as unknown as S3Client;

  return {
    deps: {
      getS3Client: () => client,
      getS3Bucket: () => "test-bucket",
      neonStore: fakeNeon.store,
    },
    store: s3Store,
    neon: fakeNeon,
    getCounts: () => ({ getCalls, putCalls }),
  };
}

describe("importedCatalogManifest", () => {
  beforeEach(() => {
    resetCatalogManifestStateForTests();
  });

  it("caches reads by TTL, generates deterministic ETag, and respects invalidation", async () => {
    const s3 = createMockS3();
    await upsertCatalogManifestRecord(s3.deps, makeRecord("crime-and-punishment"));

    const first = await loadCatalogManifestFromS3(s3.deps, false);
    const second = await loadCatalogManifestFromS3(s3.deps, false);
    expect(first.etag).toBe(second.etag);
    expect(first.payload.records).toHaveLength(1);
    const countsAfterCachedRead = s3.getCounts();

    invalidateServerCatalogManifestCache();
    const third = await loadCatalogManifestFromS3(s3.deps, false);
    expect(third.etag).toBe(first.etag);
    expect(s3.getCounts().getCalls).toBe(countsAfterCachedRead.getCalls + 1);
  });

  it("supports upsert and remove lifecycle on S3", async () => {
    const s3 = createMockS3();
    expect(await upsertCatalogManifestRecord(s3.deps, makeRecord("book-a"))).toBe(true);
    expect(await upsertCatalogManifestRecord(s3.deps, makeRecord("book-b"))).toBe(true);

    let novels = await loadImportedCatalogNovelsFromS3(s3.deps, false);
    expect(novels.map((n) => n.id)).toEqual(["book-b", "book-a"]);

    expect(await removeCatalogManifestRecord(s3.deps, "book-a")).toBe(true);
    novels = await loadImportedCatalogNovelsFromS3(s3.deps, true);
    expect(novels.map((n) => n.id)).toEqual(["book-b"]);
  });

  it("serializes concurrent translator, page-length, and authority-ID patches with zero lost updates", async () => {
    const s3 = createMockS3({ getDelayMs: 15, putDelayMs: 15 });
    await upsertCatalogManifestRecord(s3.deps, makeRecord("brothers-karamazov"));

    // Fire all 3 patchers simultaneously; without withCatalogManifestWriteLock, the last
    // writer would clobber the earlier two fields on S3.
    const [tCount, pCount, aCount] = await Promise.all([
      patchImportedCatalogManifestTranslators(
        s3.deps,
        new Map([["brothers-karamazov", "Constance Garnett"]]),
      ),
      patchImportedCatalogManifestOriginalPageLengths(
        s3.deps,
        new Map([["brothers-karamazov", 824]]),
      ),
      patchImportedCatalogManifestWorkAuthorityIds(
        s3.deps,
        new Map([
          [
            "brothers-karamazov",
            { wikidataId: "q183157", openLibraryWorkId: "ol166957w" },
          ],
        ]),
      ),
    ]);

    expect(tCount).toBe(1);
    expect(pCount).toBe(1);
    expect(aCount).toBe(1);

    const persistedRaw = s3.store.get(CATALOG_MANIFEST_S3_KEY)?.toString("utf8");
    expect(persistedRaw).toBeTruthy();
    const persisted = JSON.parse(persistedRaw!);
    const rec = persisted.records.find((r: ImportedCatalogRecord) => r.id === "brothers-karamazov");
    expect(rec.metadata.translatedBy).toBe("Constance Garnett");
    expect(rec.metadata.originalPageLength).toBe(824);
    expect(rec.metadata.wikidataId).toBe("Q183157");
    expect(rec.metadata.openLibraryWorkId).toBe("OL166957W");
  });

  it("skips S3 writes when a patch is an idempotent no-op", async () => {
    const s3 = createMockS3();
    await upsertCatalogManifestRecord(
      s3.deps,
      makeRecord("idiots-guide", {
        translatedBy: "Constance Garnett",
        originalPageLength: 512,
        wikidataId: "Q12345",
      }),
    );
    const putCallsBefore = s3.getCounts().putCalls;

    expect(
      await patchImportedCatalogManifestTranslators(
        s3.deps,
        new Map([["idiots-guide", "Constance Garnett"]]),
      ),
    ).toBe(0);
    expect(
      await patchImportedCatalogManifestOriginalPageLengths(
        s3.deps,
        new Map([["idiots-guide", 512]]),
      ),
    ).toBe(0);
    expect(
      await patchImportedCatalogManifestWorkAuthorityIds(
        s3.deps,
        new Map([["idiots-guide", { wikidataId: "q12345" }]]),
      ),
    ).toBe(0);

    expect(s3.getCounts().putCalls).toBe(putCallsBefore);
  });

  it("persists to Neon and marks matching import queue items when Neon is ready", async () => {
    const s3 = createMockS3({ neonReady: true });
    const rec = makeRecord("war-and-peace", { title: "War and Peace", author: "Leo Tolstoy" });

    expect(await upsertCatalogManifestRecord(s3.deps, rec)).toBe(true);
    expect(s3.neon.rows.has("war-and-peace")).toBe(true);
    expect(s3.neon.markImportedCalls).toEqual([
      { novelId: "war-and-peace", title: "War and Peace", author: "Leo Tolstoy" },
    ]);
    expect(s3.getCounts().putCalls).toBe(0);

    const patched = await patchImportedCatalogManifestOriginalPageLengths(
      s3.deps,
      new Map([["war-and-peace", 1225]]),
    );
    expect(patched).toBe(1);
    expect(s3.neon.rows.get("war-and-peace")?.metadata.originalPageLength).toBe(1225);
  });
});
