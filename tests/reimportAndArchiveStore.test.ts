import { Readable } from "stream";
import express from "express";
import { beforeEach, describe, expect, it } from "vitest";
import type { S3Client } from "@aws-sdk/client-s3";
import { ADMIN_EMAIL, requireAdminMiddleware, type VerifiedAuthUser } from "../server/authAndQuota.ts";
import { registerImportCatalogAndQueueRoutes } from "../server/importQueueRoutes.ts";
import {
  CATALOG_MANIFEST_S3_KEY,
  resetCatalogManifestStateForTests,
  upsertCatalogManifestRecord,
  type ImportedCatalogManifestNeonStore,
} from "../server/importedCatalogManifest.ts";
import {
  archiveBookInS3,
  archiveMatchingReimportEntriesInS3,
  ARCHIVED_BOOKS_S3_KEY,
  batchRemoveReimportQueueEntries,
  bulkUpsertReimportQueueInS3,
  dismissReimportQueueEntry,
  getArchivedBookIdsSet,
  loadArchivedBooksStateFromS3,
  loadReimportQueueStateFromS3,
  markReimportCompletedInS3,
  REIMPORT_QUEUE_S3_KEY,
  resetReimportAndArchiveStateForTests,
  unarchiveBookInS3,
  upsertSingleReimportQueueEntry,
  type ReimportAndArchiveNeonStore,
} from "../server/reimportAndArchiveStore.ts";
import { withTestServer as withServer } from "./helpers/httpTestServer.ts";

function createOfflineNeonStore(): {
  reimportNeon: ReimportAndArchiveNeonStore;
  manifestNeon: ImportedCatalogManifestNeonStore;
} {
  return {
    reimportNeon: {
      isImportNeonReady: () => false,
      loadReimportQueueStateFromNeon: async () => null,
      saveReimportQueueStateInNeon: async () => undefined,
      loadArchivedBooksStateFromNeon: async () => null,
      saveArchivedBooksStateInNeon: async () => undefined,
    },
    manifestNeon: {
      isImportNeonReady: () => false,
      listImportedNovelsFromNeon: async () => [],
      upsertImportedNovelInNeon: async () => undefined,
      bulkUpsertImportedNovelsInNeon: async () => 0,
      deleteImportedNovelFromNeon: async () => undefined,
      markImportQueueMatchingBookImportedInNeon: async () => undefined,
    },
  };
}

function createMockS3(opts?: { getDelayMs?: number; putDelayMs?: number }) {
  const s3Store = new Map<string, Buffer>();
  const { reimportNeon, manifestNeon } = createOfflineNeonStore();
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
      neonStore: reimportNeon,
    },
    manifestDeps: {
      getS3Client: () => client,
      getS3Bucket: () => "test-bucket",
      neonStore: manifestNeon,
    },
    store: s3Store,
    getCounts: () => ({ getCalls, putCalls }),
  };
}

function attachTestUser(user: VerifiedAuthUser | null) {
  return (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.authUser = user;
    next();
  };
}

describe("reimportAndArchiveStore", () => {
  beforeEach(() => {
    resetReimportAndArchiveStateForTests();
    resetCatalogManifestStateForTests();
  });

  it("serializes concurrent archive and unarchive writes without losing IDs", async () => {
    const s3 = createMockS3({ getDelayMs: 12, putDelayMs: 12 });

    // Fire 3 concurrent archives; without withArchivedBooksWriteLock, last write wins & drops earlier IDs.
    await Promise.all([
      archiveBookInS3(s3.deps, "war-and-peace"),
      archiveBookInS3(s3.deps, "anna-karenina"),
      archiveBookInS3(s3.deps, "brothers-karamazov"),
    ]);

    const archivedSet = await getArchivedBookIdsSet(s3.deps);
    expect(Array.from(archivedSet).sort()).toEqual([
      "anna-karenina",
      "brothers-karamazov",
      "war-and-peace",
    ]);

    // Concurrently unarchive one and archive another.
    await Promise.all([
      unarchiveBookInS3(s3.deps, "anna-karenina"),
      archiveBookInS3(s3.deps, "crime-and-punishment"),
    ]);

    const reloaded = await loadArchivedBooksStateFromS3(s3.deps, true);
    expect(reloaded.archivedIds.sort()).toEqual([
      "brothers-karamazov",
      "crime-and-punishment",
      "war-and-peace",
    ]);
    expect(reloaded.archivedAt["anna-karenina"]).toBeUndefined();
    expect(s3.store.has(ARCHIVED_BOOKS_S3_KEY)).toBe(true);
  });

  it("serializes concurrent single, bulk, and dismiss reimport queue writes cleanly", async () => {
    const s3 = createMockS3({ getDelayMs: 12, putDelayMs: 12 });

    await Promise.all([
      upsertSingleReimportQueueEntry(s3.deps, {
        novelId: "moby-dick",
        severity: "high",
        reason: "Needs full chapter dialogue normalization",
      }),
      upsertSingleReimportQueueEntry(s3.deps, {
        novelId: "don-quixote",
        severity: "critical",
        reason: "Truncated ending fix",
      }),
      bulkUpsertReimportQueueInS3(s3.deps, [
        { novelId: "odyssey", severity: "standard", reason: "Clean verse formatting" },
        { novelId: "iliad", severity: "high", reason: "Preserve speaker IDs" },
      ]),
    ]);

    let state = await loadReimportQueueStateFromS3(s3.deps, true);
    expect(state.customItems.map((c) => c.novelId).sort()).toEqual([
      "don-quixote",
      "iliad",
      "moby-dick",
      "odyssey",
    ]);
    expect(s3.store.has(REIMPORT_QUEUE_S3_KEY)).toBe(true);

    // Concurrently dismiss one and complete another.
    await Promise.all([
      dismissReimportQueueEntry(s3.deps, "odyssey"),
      markReimportCompletedInS3(s3.deps, "moby-dick"),
    ]);

    state = await loadReimportQueueStateFromS3(s3.deps, true);
    expect(state.customItems.map((c) => c.novelId).sort()).toEqual([
      "don-quixote",
      "iliad",
    ]);
    expect(state.completedIds["moby-dick"]).toBeTruthy();

    await batchRemoveReimportQueueEntries(s3.deps, ["don-quixote"]);
    state = await loadReimportQueueStateFromS3(s3.deps, true);
    expect(state.customItems.map((c) => c.novelId)).toEqual(["iliad"]);
  });

  it("archives matching reimport entries by novelId, queueItemId, or canonical title + author", async () => {
    const s3 = createMockS3();
    await bulkUpsertReimportQueueInS3(s3.deps, [
      {
        novelId: "brothers-karamazov-v2",
        reason: "Retry failed run",
        title: "The Brothers Karamazov",
        author: "Fyodor Dostoevsky",
        queueItemId: "q-bk-1",
        category: "Error",
      },
      {
        novelId: "unrelated-book",
        reason: "Other pending item",
        title: "Middlemarch",
        author: "George Eliot",
      },
    ]);

    const removed = await archiveMatchingReimportEntriesInS3(s3.deps, [
      {
        novelId: "brothers-karamazov",
        title: "Brothers Karamazov",
        author: "Dostoevsky",
      },
    ]);

    expect(removed).toBe(1);
    const reloaded = await loadReimportQueueStateFromS3(s3.deps, true);
    expect(reloaded.customItems.map((c) => c.novelId)).toEqual(["unrelated-book"]);
  });
});

describe("registerImportCatalogAndQueueRoutes HTTP contracts", () => {
  beforeEach(() => {
    resetReimportAndArchiveStateForTests();
    resetCatalogManifestStateForTests();
  });

  it("enforces admin auth on mutating archive/reimport endpoints and serves bundled bootstrap ETags", async () => {
    const s3 = createMockS3({ getDelayMs: 10, putDelayMs: 10 });
    await upsertCatalogManifestRecord(s3.manifestDeps, {
      id: "hamlet",
      metadata: {
        id: "hamlet",
        title: "Hamlet",
        author: "William Shakespeare",
        year: "1601",
        description: "Tragedy of the Prince of Denmark.",
        genre: ["Tragedy"],
        coverImage: "/images/covers/hamlet.jpg",
        accentColor: "#4a7c8f",
      },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(s3.store.has(CATALOG_MANIFEST_S3_KEY)).toBe(true);

    const buildApp = (user: VerifiedAuthUser | null) => {
      const app = express();
      app.use(express.json());
      app.use(attachTestUser(user));
      app.use("/api/admin", requireAdminMiddleware);
      registerImportCatalogAndQueueRoutes(app, {
        ...s3.deps,
        manifestNeonStore: s3.manifestDeps.neonStore,
      });
      return app;
    };

    // Unauthenticated visitor rejected on mutating admin routes
    await withServer(buildApp(null), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/catalog/archived`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId: "hamlet" }),
      });
      expect(res.status).toBe(401);
    });

    // Non-admin user rejected (403)
    await withServer(
      buildApp({ uid: "reader-1", email: "reader@example.com", emailVerified: true, isAdmin: false }),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/import-queue/reimport`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelId: "hamlet" }),
        });
        expect(res.status).toBe(403);
      },
    );

    // Verified admin succeeds, concurrent archive calls do not clobber, invalid IDs return 400
    await withServer(
      buildApp({ uid: "admin-1", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true }),
      async (baseUrl) => {
        const invalidRes = await fetch(`${baseUrl}/api/catalog/archived`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelId: "../bad_id!" }),
        });
        expect(invalidRes.status).toBe(400);

        const [a1, a2] = await Promise.all([
          fetch(`${baseUrl}/api/catalog/archived`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ novelId: "hamlet" }),
          }),
          fetch(`${baseUrl}/api/catalog/archived`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ novelId: "macbeth" }),
          }),
        ]);
        expect(a1.status).toBe(200);
        expect(a2.status).toBe(200);

        const bootstrapRes = await fetch(`${baseUrl}/api/catalog/bootstrap`);
        expect(bootstrapRes.status).toBe(200);
        const etag = bootstrapRes.headers.get("etag");
        expect(etag).toBeTruthy();
        const bootstrapJson = await bootstrapRes.json();
        expect(bootstrapJson.records).toHaveLength(1);
        expect(bootstrapJson.archivedIds.sort()).toEqual(["hamlet", "macbeth"]);

        const notModifiedRes = await fetch(`${baseUrl}/api/catalog/bootstrap`, {
          headers: { "If-None-Match": etag! },
        });
        expect(notModifiedRes.status).toBe(304);

        const delRes = await fetch(`${baseUrl}/api/catalog/archived/hamlet`, {
          method: "DELETE",
        });
        expect(delRes.status).toBe(200);
        const delJson = await delRes.json();
        expect(delJson.archivedIds).toEqual(["macbeth"]);
      },
    );
  });
});
