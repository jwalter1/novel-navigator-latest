import { Readable } from "stream";
import express from "express";
import { beforeEach, describe, expect, it } from "vitest";
import type { S3Client } from "@aws-sdk/client-s3";
import {
  ADMIN_EMAIL,
  requireAdminMiddleware,
  type VerifiedAuthUser,
} from "../server/authAndQuota.ts";
import {
  clearImportErrorQueueInS3,
  enqueueImportErrorsToS3,
  IMPORT_ERROR_QUEUE_S3_KEY,
  loadImportErrorQueueFromS3,
  registerImportErrorQueueRoutes,
  resetImportErrorQueueStateForTests,
  resolveJobErrorsInS3,
  updateImportErrorStatusInS3,
  type ImportErrorQueueNeonStore,
} from "../server/importErrorQueueStore.ts";
import type { ImportErrorQueueEntry } from "../server/importHarness.ts";
import { createAsyncWriteLock } from "../server/s3JsonStore.ts";
import { withTestServer as withServer } from "./helpers/httpTestServer.ts";

function createOfflineNeonStore(): ImportErrorQueueNeonStore {
  return {
    isImportNeonReady: () => false,
    loadImportErrorQueueFromNeon: async () => ({
      exists: false,
      updatedAt: new Date().toISOString(),
      entries: [],
    }),
    saveImportErrorQueueInNeon: async () => undefined,
  };
}

function createMockS3(opts?: { getDelayMs?: number; putDelayMs?: number }) {
  const s3Store = new Map<string, Buffer>();
  const neonStore = createOfflineNeonStore();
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
      neonStore,
    },
    store: s3Store,
    getCounts: () => ({ getCalls, putCalls }),
  };
}

function makeEntry(overrides: Partial<ImportErrorQueueEntry> & { id: string }): ImportErrorQueueEntry {
  const nowIso = "2026-04-01T12:00:00.000Z";
  return {
    jobId: "imp_job_alpha_1",
    novelId: "war-and-peace",
    title: "War and Peace",
    author: "Leo Tolstoy",
    kind: "stage_error",
    stage: "process-chapter",
    severity: "error",
    code: "CHAPTER_STAGE_FAILED",
    message: "Chapter generation timed out",
    params: {},
    status: "open",
    createdAt: nowIso,
    updatedAt: nowIso,
    ...overrides,
  };
}

function attachTestUser(user: VerifiedAuthUser | null) {
  return (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.authUser = user;
    next();
  };
}

describe("createAsyncWriteLock & importErrorQueueStore", () => {
  beforeEach(() => {
    resetImportErrorQueueStateForTests();
  });

  it("serializes queued async callbacks and does not poison subsequent callers when an earlier holder throws", async () => {
    const lock = createAsyncWriteLock();
    const events: string[] = [];

    const first = lock.withLock(async () => {
      events.push("first:start");
      await new Promise((r) => setTimeout(r, 15));
      events.push("first:throw");
      throw new Error("boom");
    });
    const second = lock.withLock(async () => {
      events.push("second:start");
      await new Promise((r) => setTimeout(r, 5));
      events.push("second:end");
      return 42;
    });

    await expect(first).rejects.toThrow("boom");
    await expect(second).resolves.toBe(42);
    expect(events).toEqual(["first:start", "first:throw", "second:start", "second:end"]);
  });

  it("serializes concurrent enqueues, status updates, and job resolutions without losing entries", async () => {
    const s3 = createMockS3({ getDelayMs: 12, putDelayMs: 12 });

    await Promise.all([
      enqueueImportErrorsToS3(s3.deps, [makeEntry({ id: "err_concurrent_1", jobId: "imp_job_1" })]),
      enqueueImportErrorsToS3(s3.deps, [makeEntry({ id: "err_concurrent_2", jobId: "imp_job_2" })]),
      enqueueImportErrorsToS3(s3.deps, [makeEntry({ id: "err_concurrent_3", jobId: "imp_job_3" })]),
    ]);

    let state = await loadImportErrorQueueFromS3(s3.deps, true);
    expect(state.entries.map((e) => e.id).sort()).toEqual([
      "err_concurrent_1",
      "err_concurrent_2",
      "err_concurrent_3",
    ]);
    expect(s3.store.has(IMPORT_ERROR_QUEUE_S3_KEY)).toBe(true);

    // Concurrently resolve job 1, dismiss entry 2, and enqueue entry 4.
    await Promise.all([
      resolveJobErrorsInS3(s3.deps, "imp_job_1"),
      updateImportErrorStatusInS3(s3.deps, "err_concurrent_2", "dismissed"),
      enqueueImportErrorsToS3(s3.deps, [makeEntry({ id: "err_concurrent_4", jobId: "imp_job_4" })]),
    ]);

    state = await loadImportErrorQueueFromS3(s3.deps, true);
    const byId = new Map(state.entries.map((e) => [e.id, e]));
    expect(byId.get("err_concurrent_1")?.status).toBe("resolved");
    expect(byId.get("err_concurrent_2")?.status).toBe("dismissed");
    expect(byId.get("err_concurrent_3")?.status).toBe("open");
    expect(byId.get("err_concurrent_4")?.status).toBe("open");

    const cleared = await clearImportErrorQueueInS3(s3.deps, "resolved");
    expect(cleared).toEqual({ removedCount: 2, remainingCount: 2 });

    state = await loadImportErrorQueueFromS3(s3.deps, true);
    expect(state.entries.map((e) => e.id).sort()).toEqual([
      "err_concurrent_3",
      "err_concurrent_4",
    ]);
  });

  it("enforces admin auth, validation, 503 unavailability, and write-lock serialization on /api/import/error-queue*", async () => {
    const s3 = createMockS3({ getDelayMs: 10, putDelayMs: 10 });
    await enqueueImportErrorsToS3(s3.deps, [
      makeEntry({ id: "err_http_alpha1", jobId: "imp_http_1", novelId: "hamlet" }),
      makeEntry({ id: "err_http_beta2", jobId: "imp_http_2", novelId: "macbeth", kind: "validation" }),
    ]);

    const buildApp = (user: VerifiedAuthUser | null, unconfigured = false) => {
      const app = express();
      app.use(express.json());
      app.use(attachTestUser(user));
      app.use("/api/import", requireAdminMiddleware);
      registerImportErrorQueueRoutes(
        app,
        unconfigured
          ? {
              getS3Client: () => null,
              getS3Bucket: () => undefined,
              neonStore: createOfflineNeonStore(),
            }
          : s3.deps,
      );
      return app;
    };

    // Non-admin user blocked by /api/import admin guard
    await withServer(
      buildApp({ uid: "reader-1", email: "reader@example.com", emailVerified: true, isAdmin: false }),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/import/error-queue`);
        expect(res.status).toBe(403);
      },
    );

    // 503 when neither Neon nor S3 is configured
    await withServer(
      buildApp({ uid: "admin-1", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true }, true),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/import/error-queue`);
        expect(res.status).toBe(503);
      },
    );

    // Verified admin: validation checks + serialized concurrent status updates + clear
    await withServer(
      buildApp({ uid: "admin-1", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true }),
      async (baseUrl) => {
        const badFilter = await fetch(`${baseUrl}/api/import/error-queue?jobId=../bad`);
        expect(badFilter.status).toBe(400);

        const badId = await fetch(`${baseUrl}/api/import/error-queue/bad_id/status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "resolved" }),
        });
        expect(badId.status).toBe(400);

        // Concurrent status updates on both entries do not overwrite one another.
        const [u1, u2] = await Promise.all([
          fetch(`${baseUrl}/api/import/error-queue/err_http_alpha1/status`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "resolved" }),
          }),
          fetch(`${baseUrl}/api/import/error-queue/err_http_beta2/status`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "dismissed" }),
          }),
        ]);
        expect(u1.status).toBe(200);
        expect(u2.status).toBe(200);

        const listRes = await fetch(`${baseUrl}/api/import/error-queue?status=all&refresh=1`);
        expect(listRes.status).toBe(200);
        const listJson = await listRes.json();
        expect(listJson.counts).toMatchObject({
          total: 2,
          open: 0,
          resolved: 1,
          dismissed: 1,
        });

        const clearRes = await fetch(`${baseUrl}/api/import/error-queue/clear`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope: "job", jobId: "imp_http_1" }),
        });
        expect(clearRes.status).toBe(200);
        const clearJson = await clearRes.json();
        expect(clearJson).toEqual({
          success: true,
          removedCount: 1,
          remainingCount: 1,
        });
      },
    );
  });
});
