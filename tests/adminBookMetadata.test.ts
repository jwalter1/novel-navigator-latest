import { Readable } from "stream";
import zlib from "zlib";
import express from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  registerCatalogMetadataRoutes,
  validateBasicBookMetadataPatch,
} from "../server/catalogMetadataRoutes.ts";
import {
  CATALOG_MANIFEST_S3_KEY,
  patchImportedCatalogManifestBasicMetadata,
  resetCatalogManifestStateForTests,
  upsertCatalogManifestRecord,
  type ImportedCatalogManifestNeonStore,
} from "../server/importedCatalogManifest.ts";
import {
  invalidateServerCatalogCache,
  type CoreCatalogBundlePayload,
} from "../server/catalogStore.ts";

const CORE_CATALOG_S3_KEY = "catalog-data/core-catalog.json.gz";
import { ADMIN_EMAIL } from "../server/authAndQuota.ts";
import type { ImportedCatalogRecord } from "../src/lib/dynamicCatalog.ts";
import type { NovelMetadata } from "../src/types.ts";
import { withTestServer as withServer } from "./helpers/httpTestServer.ts";

function makeRecord(id: string, overrides?: Partial<NovelMetadata>, shortOverview?: string): ImportedCatalogRecord {
  return {
    id,
    metadata: {
      id,
      title: "Crime and Punishment",
      author: "Fyodor Dostoevsky",
      year: "1866",
      description: "A student grapples with guilt in Saint Petersburg.",
      genre: "Literary Fiction",
      coverImage: `/api/s3/covers/${id}.jpg`,
      accentColor: "#c27d38",
      ...overrides,
    },
    shortOverview,
    storageMode: "s3",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function createMockS3AndNeon(opts?: { neonReady?: boolean }) {
  const s3Store = new Map<string, Buffer>();
  const neonRows = new Map<string, ImportedCatalogRecord>();
  const neonReady = Boolean(opts?.neonReady);

  const neonStore: ImportedCatalogManifestNeonStore = {
    isImportNeonReady: () => neonReady,
    listImportedNovelsFromNeon: async () => Array.from(neonRows.values()),
    upsertImportedNovelInNeon: async (rec) => {
      neonRows.set(rec.id, rec);
    },
    bulkUpsertImportedNovelsInNeon: async (recs) => {
      for (const r of recs) neonRows.set(r.id, r);
      return recs.length;
    },
    deleteImportedNovelFromNeon: async (id) => {
      neonRows.delete(id);
    },
    markImportQueueMatchingBookImportedInNeon: async () => {},
  };

  const client = {
    send: async (command: any) => {
      const name = command?.constructor?.name || "";
      const key = command?.input?.Key as string;
      if (name === "GetObjectCommand") {
        const buf = s3Store.get(key);
        if (!buf) {
          const err: any = new Error("NoSuchKey");
          err.name = "NoSuchKey";
          throw err;
        }
        return { Body: Readable.from([buf]) };
      }
      if (name === "PutObjectCommand") {
        const body = command?.input?.Body;
        const buf = Buffer.isBuffer(body)
          ? body
          : body instanceof Uint8Array
            ? Buffer.from(body)
            : Buffer.from(String(body), "utf8");
        s3Store.set(key, buf);
        return {};
      }
      throw new Error(`Unexpected S3 command: ${name}`);
    },
  } as unknown as S3Client;

  return {
    client,
    s3Store,
    neonRows,
    neonStore,
    manifestDeps: {
      getS3Client: () => client,
      getS3Bucket: () => "test-bucket",
      neonStore,
    },
  };
}

beforeEach(() => {
  resetCatalogManifestStateForTests();
  invalidateServerCatalogCache();
});

describe("validateBasicBookMetadataPatch", () => {
  it("sanitizes valid fields and supports publicationDate / shortOverview aliases", () => {
    const res = validateBasicBookMetadataPatch({
      title: "  Crime\u0000  and   Punishment  ",
      author: " Fyodor   Dostoevsky ",
      publicationDate: " 1866 (Serialized) ",
      description: "Line one.\r\n\r\nLine two.\u0007  ",
      shortOverview: "A broke student commits murder and spirals into conscience.",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.patch).toEqual({
      title: "Crime and Punishment",
      author: "Fyodor Dostoevsky",
      year: "1866 (Serialized)",
      description: "Line one.\n\nLine two.",
      shortOverview: "A broke student commits murder and spirals into conscience.",
      premiseProvided: true,
    });
  });

  it("allows clearing description and premise while rejecting blank required fields or empty patches", () => {
    const clearRes = validateBasicBookMetadataPatch({
      description: "   ",
      premise: "",
    });
    expect(clearRes.ok).toBe(true);
    if (clearRes.ok) {
      expect(clearRes.patch.description).toBe("");
      expect(clearRes.patch.shortOverview).toBe("");
      expect(clearRes.patch.premiseProvided).toBe(true);
    }

    expect(validateBasicBookMetadataPatch({}).ok).toBe(false);
    expect(validateBasicBookMetadataPatch(null).ok).toBe(false);
    expect(validateBasicBookMetadataPatch({ title: "   " }).ok).toBe(false);
    expect(validateBasicBookMetadataPatch({ author: "" }).ok).toBe(false);
    expect(validateBasicBookMetadataPatch({ year: "  " }).ok).toBe(false);
    expect(validateBasicBookMetadataPatch({ title: "A".repeat(241) }).ok).toBe(false);
    expect(validateBasicBookMetadataPatch({ premise: "P".repeat(401) }).ok).toBe(false);
    expect(validateBasicBookMetadataPatch({ description: "D".repeat(2501) }).ok).toBe(false);
  });
});

describe("patchImportedCatalogManifestBasicMetadata", () => {
  it("updates metadata fields and clears shortOverview when empty", async () => {
    const mock = createMockS3AndNeon({ neonReady: false });
    await upsertCatalogManifestRecord(
      mock.manifestDeps,
      makeRecord("crime-and-punishment", undefined, "Old premise"),
    );

    const updated = await patchImportedCatalogManifestBasicMetadata(
      mock.manifestDeps,
      "crime-and-punishment",
      {
        title: "Crime & Punishment",
        year: "1866",
        shortOverview: "A desperate student tests his moral limits in St. Petersburg.",
      },
    );
    expect(updated.updated).toBe(true);
    expect(updated.record?.metadata.title).toBe("Crime & Punishment");
    expect(updated.record?.shortOverview).toBe(
      "A desperate student tests his moral limits in St. Petersburg.",
    );

    const cleared = await patchImportedCatalogManifestBasicMetadata(
      mock.manifestDeps,
      "crime-and-punishment",
      { shortOverview: "" },
    );
    expect(cleared.updated).toBe(true);
    expect(cleared.record?.shortOverview).toBeUndefined();

    const missing = await patchImportedCatalogManifestBasicMetadata(
      mock.manifestDeps,
      "does-not-exist",
      { title: "Nope" },
    );
    expect(missing.updated).toBe(false);
  });
});

describe("Admin book metadata GET & PATCH routes", () => {
  function buildTestApp(mock: ReturnType<typeof createMockS3AndNeon>) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      if (req.headers["x-test-role"] === "admin") {
        req.authUser = { uid: "admin-1", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true };
      } else if (req.headers["x-test-role"] === "reader") {
        req.authUser = { uid: "user-1", email: "reader@example.com", emailVerified: true, isAdmin: false };
      } else {
        req.authUser = null;
      }
      next();
    });

    registerCatalogMetadataRoutes(app, {
      getGenAI: () => null,
      getS3Client: () => mock.client,
      getS3Bucket: () => "test-bucket",
      neonStore: mock.neonStore,
      staticCatalogDeps: {
        getS3Client: () => mock.client,
        getS3Bucket: () => "test-bucket",
        onCoreCatalogLoaded: vi.fn(),
        onThematicCatalogLoaded: vi.fn(),
      },
    });
    return app;
  }

  it("enforces admin authentication, validates novelId, and updates core + imported + per-novel metadata", async () => {
    const mock = createMockS3AndNeon({ neonReady: false });

    const corePayload: CoreCatalogBundlePayload = {
      version: "2026-01-01T00:00:00.000Z",
      novelsMetadata: [
        {
          id: "crime-and-punishment",
          title: "Crime and Punishment",
          author: "Fyodor Dostoevsky",
          year: "1866",
          description: "Original description.",
          genre: "Literary Fiction",
          coverImage: "/api/s3/covers/crime-and-punishment.jpg",
          accentColor: "#c27d38",
        },
      ],
      novelPageCounts: {},
      novelShortOverviews: {
        "crime-and-punishment": "Original premise.",
      },
      greatestBooksScores: {},
      unimportedGreatestBooksScores: {},
      greatestAuthorsScores: {},
    };

    mock.s3Store.set(
      CORE_CATALOG_S3_KEY,
      zlib.gzipSync(Buffer.from(JSON.stringify(corePayload), "utf8")),
    );
    await upsertCatalogManifestRecord(
      mock.manifestDeps,
      makeRecord("crime-and-punishment", { description: "Original description." }, "Original premise."),
    );
    mock.s3Store.set(
      "novels/crime-and-punishment/metadata.json",
      Buffer.from(
        JSON.stringify({
          id: "crime-and-punishment",
          title: "Crime and Punishment",
          author: "Fyodor Dostoevsky",
          year: "1866",
          description: "Original description.",
          extraField: "keep-me",
        }),
        "utf8",
      ),
    );

    const app = buildTestApp(mock);

    await withServer(app, async (baseUrl) => {
      // Unauthenticated -> 401
      const unauthGet = await fetch(`${baseUrl}/api/admin/catalog/novels/crime-and-punishment/metadata`);
      expect(unauthGet.status).toBe(401);

      // Non-admin -> 403
      const readerPatch = await fetch(
        `${baseUrl}/api/admin/catalog/novels/crime-and-punishment/metadata`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-test-role": "reader" },
          body: JSON.stringify({ title: "Hacked" }),
        },
      );
      expect(readerPatch.status).toBe(403);

      // Invalid novelId -> 400
      const badId = await fetch(`${baseUrl}/api/admin/catalog/novels/Bad_ID!/metadata`, {
        headers: { "x-test-role": "admin" },
      });
      expect(badId.status).toBe(400);

      // Unknown book -> 404
      const notFound = await fetch(`${baseUrl}/api/admin/catalog/novels/unknown-book/metadata`, {
        headers: { "x-test-role": "admin" },
      });
      expect(notFound.status).toBe(404);

      // Valid PATCH by admin
      const patchRes = await fetch(
        `${baseUrl}/api/admin/catalog/novels/crime-and-punishment/metadata`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-test-role": "admin" },
          body: JSON.stringify({
            title: "Crime and Punishment (Revised)",
            author: "Fyodor M. Dostoevsky",
            year: "1866",
            description: "Updated editorial description of Raskolnikov's ordeal.",
            premise: "An impoverished student commits murder and faces relentless psychological reckoning.",
          }),
        },
      );
      expect(patchRes.status).toBe(200);
      const patchBody = await patchRes.json();
      expect(patchBody.success).toBe(true);
      expect(patchBody.updatedCore).toBe(true);
      expect(patchBody.updatedImported).toBe(true);
      expect(patchBody.updatedNovelMetadataFile).toBe(true);
      expect(patchBody.metadata.title).toBe("Crime and Punishment (Revised)");
      expect(patchBody.metadata.author).toBe("Fyodor M. Dostoevsky");
      expect(patchBody.metadata.description).toBe(
        "Updated editorial description of Raskolnikov's ordeal.",
      );
      expect(patchBody.premise).toBe(
        "An impoverished student commits murder and faces relentless psychological reckoning.",
      );

      // Verify S3 per-novel metadata.json preserved unrelated fields and updated basic fields
      const rawPerNovel = JSON.parse(
        mock.s3Store.get("novels/crime-and-punishment/metadata.json")!.toString("utf8"),
      );
      expect(rawPerNovel.title).toBe("Crime and Punishment (Revised)");
      expect(rawPerNovel.extraField).toBe("keep-me");

      // Verify S3 manifest updated
      const rawManifest = JSON.parse(
        mock.s3Store.get(CATALOG_MANIFEST_S3_KEY)!.toString("utf8"),
      );
      expect(rawManifest.records[0].metadata.author).toBe("Fyodor M. Dostoevsky");
      expect(rawManifest.records[0].shortOverview).toBe(
        "An impoverished student commits murder and faces relentless psychological reckoning.",
      );

      // Verify S3 core catalog bundle updated
      const rawCore = JSON.parse(
        zlib.gunzipSync(mock.s3Store.get(CORE_CATALOG_S3_KEY)!).toString("utf8"),
      );
      expect(rawCore.novelsMetadata[0].title).toBe("Crime and Punishment (Revised)");
      expect(rawCore.novelShortOverviews["crime-and-punishment"]).toBe(
        "An impoverished student commits murder and faces relentless psychological reckoning.",
      );

      // Verify subsequent GET reflects updated values
      const getRes = await fetch(
        `${baseUrl}/api/admin/catalog/novels/crime-and-punishment/metadata`,
        { headers: { "x-test-role": "admin" } },
      );
      expect(getRes.status).toBe(200);
      const getBody = await getRes.json();
      expect(getBody.metadata.title).toBe("Crime and Punishment (Revised)");
      expect(getBody.premise).toBe(
        "An impoverished student commits murder and faces relentless psychological reckoning.",
      );
      expect(getBody.sources).toEqual({ inCore: true, inImported: true });

      // Clearing premise removes it from both core and imported
      const clearRes = await fetch(
        `${baseUrl}/api/admin/catalog/novels/crime-and-punishment/metadata`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-test-role": "admin" },
          body: JSON.stringify({ premise: "" }),
        },
      );
      expect(clearRes.status).toBe(200);
      const clearBody = await clearRes.json();
      expect(clearBody.premise).toBe("");

      const afterClearGet = await fetch(
        `${baseUrl}/api/admin/catalog/novels/crime-and-punishment/metadata`,
        { headers: { "x-test-role": "admin" } },
      );
      const afterClearBody = await afterClearGet.json();
      expect(afterClearBody.premise).toBe("");
    });
  });
});
