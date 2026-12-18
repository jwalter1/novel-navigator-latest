import express from "express";
import { describe, expect, it } from "vitest";
import { ADMIN_EMAIL, type VerifiedAuthUser } from "../server/authAndQuota.ts";
import {
  registerImportCatalogAndQueueRoutes,
  type ImportQueueNeonStore,
} from "../server/importQueueRoutes.ts";
import type { NeonImportQueueRow } from "../src/db/importStore.ts";
import { withTestServer } from "./helpers/httpTestServer.ts";

function createInMemoryQueueNeonStore(initialRows: NeonImportQueueRow[] = []): {
  store: Map<string, NeonImportQueueRow>;
  deletedIds: Set<string>;
  neon: ImportQueueNeonStore;
} {
  const store = new Map<string, NeonImportQueueRow>(initialRows.map((r) => [r.id, r]));
  const deletedIds = new Set<string>();

  const neon: ImportQueueNeonStore = {
    isImportNeonReady: () => true,
    listImportQueueItemsFromNeon: async () => Array.from(store.values()),
    getImportQueueItemFromNeon: async (id) => store.get(id) ?? null,
    upsertImportQueueItemInNeon: async (item) => {
      store.set(item.id, item);
      return item;
    },
    batchUpsertImportQueueItemsInNeon: async (items) => {
      for (const item of items) store.set(item.id, item);
      return items;
    },
    deleteImportQueueItemFromNeon: async (id) => {
      deletedIds.add(id);
      return store.delete(id);
    },
    batchDeleteImportQueueItemsFromNeon: async (ids) => {
      const removed: string[] = [];
      for (const id of ids) {
        deletedIds.add(id);
        if (store.delete(id)) removed.push(id);
      }
      return removed;
    },
    hasAnyImportQueueItemsInNeon: async () => store.size > 0,
    isImportQueueIdDeletedInNeon: async (id) => deletedIds.has(id),
    getDeletedImportQueueIdsFromNeon: async (ids) =>
      new Set(ids.filter((id) => deletedIds.has(id))),
  };

  return { store, deletedIds, neon };
}

function createTestApp(neon: ImportQueueNeonStore) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const adminUser: VerifiedAuthUser = {
      uid: "admin-uid",
      email: ADMIN_EMAIL,
      emailVerified: true,
      isAdmin: true,
    };
    req.authUser = adminUser;
    next();
  });
  registerImportCatalogAndQueueRoutes(app, {
    getS3Client: () => null,
    getS3Bucket: () => undefined,
    importQueueNeonStore: neon,
  });
  return app;
}

describe("import queue deletion tombstones & migration guard", () => {
  const confusionRow: NeonImportQueueRow = {
    id: "iq_1796888328665_sjjoeoys",
    title: "Confusion of Feelings",
    author: "Stefan Zweig",
    year: "1927",
    genre: "Psychological Fiction",
    priority: "normal",
    status: "queued",
    createdByUid: "admin-uid",
    createdAt: 1796888328665,
    updatedAt: 1796888328665,
  };

  const otherRow: NeonImportQueueRow = {
    id: "iq_other_book_1",
    title: "Being and Nothingness",
    author: "Jean-Paul Sartre",
    priority: "normal",
    status: "imported",
    createdByUid: "admin-uid",
    createdAt: 1796888328667,
    updatedAt: 1797070543889,
  };

  it("prevents resurrecting a deleted queue item via POST, batch, PATCH, or migrate", async () => {
    const { store, deletedIds, neon } = createInMemoryQueueNeonStore([confusionRow, otherRow]);
    const app = createTestApp(neon);

    await withTestServer(app, async (baseUrl) => {
      // 1. Delete Confusion of Feelings
      const delRes = await fetch(`${baseUrl}/api/import-queue/${confusionRow.id}`, {
        method: "DELETE",
      });
      expect(delRes.status).toBe(200);
      expect(store.has(confusionRow.id)).toBe(false);
      expect(deletedIds.has(confusionRow.id)).toBe(true);

      // 2. Stale client POST /api/import-queue with the deleted ID must not resurrect it
      const postRes = await fetch(`${baseUrl}/api/import-queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: confusionRow }),
      });
      expect(postRes.status).toBe(200);
      const postData = await postRes.json();
      expect(postData.skippedDeleted).toBe(true);
      expect(store.has(confusionRow.id)).toBe(false);

      // 3. Stale client POST /api/import-queue/batch with the deleted ID must skip it
      const batchRes = await fetch(`${baseUrl}/api/import-queue/batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [confusionRow] }),
      });
      expect(batchRes.status).toBe(200);
      const batchData = await batchRes.json();
      expect(batchData.items).toEqual([]);
      expect(store.has(confusionRow.id)).toBe(false);

      // 4. Stale client PATCH /api/import-queue/:id must return 404 and not resurrect it
      const patchRes = await fetch(`${baseUrl}/api/import-queue/${confusionRow.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "queued" }),
      });
      expect(patchRes.status).toBe(404);
      expect(store.has(confusionRow.id)).toBe(false);

      // 5. Older client POST /api/import-queue/migrate must not re-import legacy Firestore docs
      const migrateRes = await fetch(`${baseUrl}/api/import-queue/migrate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [confusionRow] }),
      });
      expect(migrateRes.status).toBe(200);
      const migrateData = await migrateRes.json();
      expect(migrateData.migratedCount).toBe(0);
      expect(migrateData.alreadyMigrated).toBe(true);
      expect(store.has(confusionRow.id)).toBe(false);
    });
  });

  it("blocks legacy Firestore migration even for items deleted before tombstones existed when Neon is non-empty", async () => {
    // Simulate a book deleted before tombstones existed (not in deletedIds, not in store, but store has other rows)
    const { store, neon } = createInMemoryQueueNeonStore([otherRow]);
    const app = createTestApp(neon);

    await withTestServer(app, async (baseUrl) => {
      const migrateRes = await fetch(`${baseUrl}/api/import-queue/migrate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [confusionRow] }),
      });
      expect(migrateRes.status).toBe(200);
      const data = await migrateRes.json();
      expect(data.migratedCount).toBe(0);
      expect(data.alreadyMigrated).toBe(true);
      expect(store.has(confusionRow.id)).toBe(false);
    });
  });

  it("allows intentionally re-adding the same book under a new queue ID after deletion", async () => {
    const { store, neon } = createInMemoryQueueNeonStore([confusionRow]);
    const app = createTestApp(neon);

    await withTestServer(app, async (baseUrl) => {
      await fetch(`${baseUrl}/api/import-queue/${confusionRow.id}`, { method: "DELETE" });
      expect(store.has(confusionRow.id)).toBe(false);

      const newId = "iq_1797600000000_newbook1";
      const reAddRes = await fetch(`${baseUrl}/api/import-queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item: {
            ...confusionRow,
            id: newId,
            createdAt: 1797600000000,
            updatedAt: 1797600000000,
          },
        }),
      });
      expect(reAddRes.status).toBe(200);
      const data = await reAddRes.json();
      expect(data.item?.id).toBe(newId);
      expect(store.has(newId)).toBe(true);
    });
  });

  it("records tombstones for batch-delete as well", async () => {
    const { store, deletedIds, neon } = createInMemoryQueueNeonStore([confusionRow, otherRow]);
    const app = createTestApp(neon);

    await withTestServer(app, async (baseUrl) => {
      const delRes = await fetch(`${baseUrl}/api/import-queue/batch-delete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [confusionRow.id] }),
      });
      expect(delRes.status).toBe(200);
      expect(deletedIds.has(confusionRow.id)).toBe(true);
      expect(store.has(confusionRow.id)).toBe(false);

      const postRes = await fetch(`${baseUrl}/api/import-queue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: confusionRow }),
      });
      expect(postRes.status).toBe(200);
      expect(store.has(confusionRow.id)).toBe(false);
    });
  });
});
