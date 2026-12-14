import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import {
  getImportStoreRequiredRelations,
  hashDistributedLockKey,
  type NeonDistributedLockAcquireResult,
  type NeonHeadlessBatchControl,
  type NeonHeadlessBatchItemRecord,
  type NeonWorkerInstanceRow,
} from "../src/db/importStore.ts";
import {
  HeadlessImportWorker,
  type HeadlessImportWorkerDeps,
  type HeadlessJobSnapshotLike,
} from "../server/headlessImportWorker.ts";
import type { DistributedImportStoreAdapter } from "../server/distributedImportCoordinator.ts";

/**
 * In-memory faithful implementation of DistributedImportStoreAdapter mirroring
 * Neon PostgreSQL transactional claiming, lease expiry reclamation, distributed
 * book/job locks, and worker heartbeats so multi-container concurrency can be
 * verified deterministically without network dependencies.
 */
function createInMemoryDistributedStore() {
  let batchState: any = null;
  let batchControl: NeonHeadlessBatchControl | null = null;
  const workers = new Map<string, NeonWorkerInstanceRow>();
  const items = new Map<string, NeonHeadlessBatchItemRecord<any>>();
  const locks = new Map<
    string,
    {
      lockKey: string;
      ownerInstanceId: string;
      ownerId: string;
      jobId: string | null;
      title: string | null;
      leaseExpiresAt: number;
      updatedAt: number;
    }
  >();

  const itemKey = (batchId: string, itemId: string) => `${batchId}::${itemId}`;

  const reclaimExpired = (batchId: string, now = Date.now()): number => {
    let count = 0;
    for (const row of items.values()) {
      if (
        row.batchId === batchId &&
        (row.status === "running" || row.status === "resolving") &&
        row.leaseExpiresAt !== null &&
        row.leaseExpiresAt <= now
      ) {
        const nextStatus = row.jobId ? "paused" : "pending";
        row.status = nextStatus;
        row.ownerInstanceId = null;
        row.leaseExpiresAt = null;
        row.updatedAt = now;
        row.entry = {
          ...row.entry,
          status: nextStatus,
          ownerInstanceId: null,
          updatedAt: now,
        };
        count += 1;
      }
    }
    return count;
  };

  const acquireLocksSync = (params: {
    lockKeys: string[];
    ownerInstanceId: string;
    ownerId: string;
    jobId?: string | null;
    title?: string | null;
    leaseMs?: number;
  }): NeonDistributedLockAcquireResult => {
    const now = Date.now();
    const leaseExpiresAt = now + Math.max(5_000, params.leaseMs ?? 90_000);
    const unique = Array.from(new Set(params.lockKeys.filter(Boolean))).sort();
    for (const key of unique) {
      const existing = locks.get(key);
      if (
        existing &&
        existing.leaseExpiresAt > now &&
        !(existing.ownerInstanceId === params.ownerInstanceId && existing.ownerId === params.ownerId)
      ) {
        return {
          acquired: false,
          conflict: {
            lockKey: existing.lockKey,
            ownerInstanceId: existing.ownerInstanceId,
            ownerId: existing.ownerId,
            jobId: existing.jobId,
            title: existing.title,
            leaseExpiresAt: existing.leaseExpiresAt,
          },
        };
      }
    }
    for (const key of unique) {
      locks.set(key, {
        lockKey: key,
        ownerInstanceId: params.ownerInstanceId,
        ownerId: params.ownerId,
        jobId: params.jobId ?? null,
        title: params.title ?? null,
        leaseExpiresAt,
        updatedAt: now,
      });
    }
    return { acquired: true };
  };

  const adapter: DistributedImportStoreAdapter = {
    isReady: () => true,
    ensureReady: async () => true,
    readBatchState: async () => (batchState ? JSON.parse(JSON.stringify(batchState)) : null),
    writeBatchState: async (state) => {
      batchState = JSON.parse(JSON.stringify(state));
    },
    readBatchControl: async () => (batchControl ? { ...batchControl } : null),
    writeBatchControl: async (signal) => {
      batchControl = { ...signal };
    },
    upsertWorkerInstanceHeartbeat: async (row) => {
      workers.set(row.instanceId, { ...row });
    },
    listLiveWorkerInstances: async (staleThresholdMs = 45_000) => {
      const cutoff = Date.now() - staleThresholdMs;
      return Array.from(workers.values())
        .filter((w) => w.lastHeartbeatAt >= cutoff && w.status !== "draining")
        .sort((a, b) => b.lastHeartbeatAt - a.lastHeartbeatAt);
    },
    markWorkerInstanceDraining: async (instanceId) => {
      const existing = workers.get(instanceId);
      if (existing) {
        existing.status = "draining";
        existing.activeSlots = 0;
      }
    },
    seedHeadlessBatchItems: async ({ batchId, items: rows, replaceOtherBatches }) => {
      if (replaceOtherBatches !== false) {
        items.clear();
      } else {
        for (const k of Array.from(items.keys())) {
          if (k.startsWith(`${batchId}::`)) items.delete(k);
        }
      }
      const now = Date.now();
      for (const row of rows) {
        items.set(itemKey(batchId, row.entry.item.id), {
          batchId,
          itemId: row.entry.item.id,
          position: row.position,
          status: row.entry.status || "pending",
          ownerInstanceId: row.entry.ownerInstanceId ?? null,
          leaseExpiresAt: null,
          jobId: row.entry.jobId ?? null,
          bookLockKeys: [...row.bookLockKeys],
          entry: JSON.parse(JSON.stringify(row.entry)),
          updatedAt: Number(row.entry.updatedAt || now),
        });
      }
    },
    upsertHeadlessBatchItems: async ({ batchId, items: rows, onlyWhenUnleased }) => {
      const now = Date.now();
      for (const row of rows) {
        const key = itemKey(batchId, row.entry.item.id);
        const existing = items.get(key);
        if (
          onlyWhenUnleased &&
          existing &&
          existing.ownerInstanceId &&
          existing.leaseExpiresAt &&
          existing.leaseExpiresAt > now
        ) {
          continue;
        }
        items.set(key, {
          batchId,
          itemId: row.entry.item.id,
          position: row.position,
          status: row.entry.status || "pending",
          ownerInstanceId: onlyWhenUnleased ? null : row.entry.ownerInstanceId ?? null,
          leaseExpiresAt: null,
          jobId: row.entry.jobId ?? existing?.jobId ?? null,
          bookLockKeys: [...row.bookLockKeys],
          entry: JSON.parse(JSON.stringify(row.entry)),
          updatedAt: Number(row.entry.updatedAt || now),
        });
      }
    },
    reclaimStaleHeadlessBatchItems: async (batchId, nowMs) => reclaimExpired(batchId, nowMs),
    claimNextHeadlessBatchItem: async ({ batchId, ownerInstanceId, leaseMs, excludeItemIds }) => {
      const now = Date.now();
      reclaimExpired(batchId, now);
      const excluded = new Set(excludeItemIds || []);
      const candidates = Array.from(items.values())
        .filter(
          (r) =>
            r.batchId === batchId &&
            (r.status === "pending" || r.status === "paused") &&
            !excluded.has(r.itemId),
        )
        .sort((a, b) => {
          const ap = a.status === "paused" ? 0 : 1;
          const bp = b.status === "paused" ? 0 : 1;
          if (ap !== bp) return ap - bp;
          return a.position - b.position;
        });

      for (const row of candidates) {
        const lockRes = acquireLocksSync({
          lockKeys: row.bookLockKeys,
          ownerInstanceId,
          ownerId: `batch:${row.itemId}`,
          jobId: row.jobId,
          title: row.entry?.item?.title || "",
          leaseMs,
        });
        if (!lockRes.acquired) continue;

        const nextStatus = row.jobId ? "running" : "resolving";
        const leaseExpiresAt = now + Math.max(15_000, leaseMs);
        row.status = nextStatus;
        row.ownerInstanceId = ownerInstanceId;
        row.leaseExpiresAt = leaseExpiresAt;
        row.updatedAt = now;
        row.entry = {
          ...JSON.parse(JSON.stringify(row.entry)),
          status: nextStatus,
          ownerInstanceId,
          updatedAt: now,
        };
        return {
          ...row,
          entry: JSON.parse(JSON.stringify(row.entry)),
        };
      }
      return null;
    },
    renewHeadlessBatchItemLease: async ({
      batchId,
      itemId,
      ownerInstanceId,
      leaseMs,
      entry,
      bookLockKeys,
    }) => {
      const row = items.get(itemKey(batchId, itemId));
      if (!row || row.ownerInstanceId !== ownerInstanceId) {
        return false;
      }
      const now = Date.now();
      const leaseExpiresAt = now + Math.max(15_000, leaseMs);
      row.status = entry.status;
      row.leaseExpiresAt = leaseExpiresAt;
      row.jobId = entry.jobId ?? row.jobId;
      if (bookLockKeys) row.bookLockKeys = [...bookLockKeys];
      row.entry = {
        ...JSON.parse(JSON.stringify(entry)),
        ownerInstanceId,
        updatedAt: now,
      };
      row.updatedAt = now;
      for (const lock of locks.values()) {
        if (lock.ownerInstanceId === ownerInstanceId && lock.ownerId === `batch:${itemId}`) {
          lock.leaseExpiresAt = leaseExpiresAt;
          lock.updatedAt = now;
        }
      }
      return true;
    },
    releaseHeadlessBatchItem: async ({ batchId, itemId, ownerInstanceId, entry }) => {
      const row = items.get(itemKey(batchId, itemId));
      const now = Date.now();
      if (row && (row.ownerInstanceId === ownerInstanceId || row.ownerInstanceId === null)) {
        row.status = entry.status;
        row.ownerInstanceId = null;
        row.leaseExpiresAt = null;
        row.jobId = entry.jobId ?? row.jobId;
        row.entry = {
          ...JSON.parse(JSON.stringify(entry)),
          ownerInstanceId: null,
          updatedAt: now,
        };
        row.updatedAt = now;
      }
      for (const [k, lock] of locks.entries()) {
        if (lock.ownerInstanceId === ownerInstanceId && lock.ownerId === `batch:${itemId}`) {
          locks.delete(k);
        }
      }
    },
    listHeadlessBatchItems: async (batchId) =>
      Array.from(items.values())
        .filter((r) => r.batchId === batchId)
        .sort((a, b) => a.position - b.position)
        .map((r) => ({ ...r, entry: JSON.parse(JSON.stringify(r.entry)) })),
    deleteHeadlessBatchItems: async (batchId, itemIds) => {
      for (const [k, row] of items.entries()) {
        if (!batchId || (row.batchId === batchId && (!itemIds || itemIds.includes(row.itemId)))) {
          items.delete(k);
        }
      }
    },
    acquireDistributedLocks: async (params) => acquireLocksSync(params),
    renewDistributedLocksByOwner: async ({ ownerInstanceId, ownerId, leaseMs }) => {
      const now = Date.now();
      const leaseExpiresAt = now + Math.max(5_000, leaseMs ?? 90_000);
      let count = 0;
      for (const lock of locks.values()) {
        if (lock.ownerInstanceId === ownerInstanceId && lock.ownerId === ownerId) {
          lock.leaseExpiresAt = leaseExpiresAt;
          lock.updatedAt = now;
          count += 1;
        }
      }
      return count;
    },
    releaseDistributedLocksByOwner: async ({ ownerInstanceId, ownerId }) => {
      for (const [k, lock] of locks.entries()) {
        if (lock.ownerInstanceId === ownerInstanceId && lock.ownerId === ownerId) {
          locks.delete(k);
        }
      }
    },
    requestDistributedJobCancel: async (jobId, ownerInstanceId = "admin", ttlMs = 600_000) => {
      const now = Date.now();
      locks.set(`cancel:${jobId}`, {
        lockKey: `cancel:${jobId}`,
        ownerInstanceId,
        ownerId: "cancel",
        jobId,
        title: "cancel_requested",
        leaseExpiresAt: now + ttlMs,
        updatedAt: now,
      });
    },
    isDistributedJobCancelRequested: async (jobId, sinceMs) => {
      const row = locks.get(`cancel:${jobId}`);
      if (!row || row.leaseExpiresAt <= Date.now()) return false;
      if (typeof sinceMs === "number" && row.updatedAt < sinceMs) return false;
      return true;
    },
    clearDistributedJobCancel: async (jobId) => {
      locks.delete(`cancel:${jobId}`);
    },
    withDistributedLock: async (lockName, fn, opts) => {
      const ownerInstanceId = opts?.ownerInstanceId || "test";
      const ownerId = `mutex:${Math.random().toString(36).slice(2)}`;
      const deadline = Date.now() + (opts?.waitTimeoutMs ?? 5_000);
      while (Date.now() < deadline) {
        const res = acquireLocksSync({
          lockKeys: [`mutex:${lockName}`],
          ownerInstanceId,
          ownerId,
          leaseMs: opts?.leaseMs ?? 15_000,
        });
        if (res.acquired) {
          try {
            return await fn();
          } finally {
            for (const [k, lock] of locks.entries()) {
              if (lock.ownerInstanceId === ownerInstanceId && lock.ownerId === ownerId) {
                locks.delete(k);
              }
            }
          }
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error(`Lock timeout: ${lockName}`);
    },
  };

  return {
    adapter,
    items,
    workers,
    locks,
    expireItemLease(batchId: string, itemId: string) {
      const row = items.get(itemKey(batchId, itemId));
      if (row) {
        row.leaseExpiresAt = Date.now() - 5_000;
      }
    },
  };
}

function createMockWorkerDeps(params: {
  workerInstanceId: string;
  distributedStore: DistributedImportStoreAdapter;
  processedLog: Array<{ workerId: string; title: string; jobId: string }>;
  jobs: Map<string, HeadlessJobSnapshotLike>;
  stepDelayMs?: number;
  stepsPerBook?: number;
  s3Ready?: boolean;
  geminiReady?: boolean;
}): HeadlessImportWorkerDeps {
  const stepDelayMs = params.stepDelayMs ?? 15;
  const stepsPerBook = params.stepsPerBook ?? 2;
  const stepCounts = new Map<string, number>();

  return {
    workerInstanceId: params.workerInstanceId,
    distributedStore: params.distributedStore,
    distributedDiscoveryIntervalMs: 250,
    distributedPeerWaitMs: 60,
    getS3Client: () => (params.s3Ready === false ? null : ({} as any)),
    getS3Bucket: () => (params.s3Ready === false ? undefined : "mock-bucket"),
    getGenAI: () => (params.geminiReady === false ? null : ({} as any)),
    searchMultiArchiveSources: vi.fn().mockResolvedValue({ results: [] }),
    researchAdaptationMaterial: vi.fn().mockResolvedValue({
      synopsis: "Mock synopsis",
      recommendedChapters: 2,
    }),
    captureReimportSnapshot: vi.fn(),
    analyzeBookSource: vi.fn(async (body) => ({
      analysisToken: `tok_${Math.random().toString(36).slice(2, 8)}`,
      entry: { title: body.titleHint },
      metrics: {
        suggestedId: String(body.titleHint || "book")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-"),
        suggestedTitle: body.titleHint || "Untitled",
        suggestedAuthor: body.authorHint || "Unknown",
        wordCount: 10000,
        chapterCount: 2,
        sourceKind: "url",
        recommendedBookMode: "public_domain",
      } as any,
      estimate: { estimatedCostUsd: 0.05 } as any,
      capabilities: {
        s3Ready: true,
        geminiReady: true,
        sqlReady: true,
        elevenLabsReady: false,
      },
    })),
    createBookImportJob: vi.fn(async (payload) => {
      const jobId = `job_${payload.novelId}_${Math.random().toString(36).slice(2, 6)}`;
      const snap: HeadlessJobSnapshotLike = {
        jobId,
        novelId: payload.novelId,
        queueItemId: payload.queueItemId,
        title: payload.title,
        author: payload.author,
        status: "running",
        stage: "metadata",
        stageLabel: "Metadata",
        progressPercent: 10,
        completedChapters: 0,
        totalChapters: 2,
        hasScratchCheckpoint: true,
        actualCostUsd: 0.01,
        logs: [],
        error: null,
        options: (payload.options || {}) as any,
      };
      params.jobs.set(jobId, snap);
      return snap;
    }),
    stepBookImportJob: vi.fn(async (jobId) => {
      await new Promise((r) => setTimeout(r, stepDelayMs));
      const snap = params.jobs.get(jobId)!;
      const nextStep = (stepCounts.get(jobId) || 0) + 1;
      stepCounts.set(jobId, nextStep);
      snap.completedChapters = Math.min(snap.totalChapters, nextStep);
      snap.progressPercent = Math.min(95, Math.round((nextStep / stepsPerBook) * 90));
      if (nextStep >= stepsPerBook) {
        snap.status = "awaiting_review";
        snap.stage = "review";
        snap.stageLabel = "Awaiting review";
        return { job: { ...snap }, hasMoreSteps: false };
      }
      return { job: { ...snap }, hasMoreSteps: true };
    }),
    publishBookImportJob: vi.fn(async (jobId) => {
      const snap = params.jobs.get(jobId)!;
      snap.status = "completed";
      snap.stage = "completed";
      snap.stageLabel = "Published";
      snap.progressPercent = 100;
      params.processedLog.push({
        workerId: params.workerInstanceId,
        title: snap.title,
        jobId,
      });
      return { ...snap };
    }),
    cancelBookImportJob: vi.fn(async (jobId) => {
      const snap = params.jobs.get(jobId)!;
      snap.status = "cancelled";
      return { ...snap };
    }),
    getBookImportJob: vi.fn(async (jobId) => {
      const snap = params.jobs.get(jobId);
      return snap ? { ...snap } : null;
    }),
  };
}

async function waitForCondition(
  predicate: () => Promise<boolean>,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("Timed out waiting for distributed worker condition.");
}

describe("Distributed Multi-Container Import Worker & Neon Schema", () => {
  it("registers all 4 distributed coordination tables in Neon DDL and hashes lock keys deterministically", () => {
    const relations = getImportStoreRequiredRelations();
    expect(relations).toContain("import_worker_instances");
    expect(relations).toContain("headless_batch_items");
    expect(relations).toContain("import_distributed_locks");
    expect(relations).toContain("import_analysis_sessions");

    const k1 = hashDistributedLockKey("catalog_manifest_write");
    const k2 = hashDistributedLockKey("catalog_manifest_write");
    const k3 = hashDistributedLockKey("reimport_queue_write");
    expect(k1).toEqual(k2);
    expect(k1).not.toEqual(k3);
    expect(Number.isInteger(k1[0])).toBe(true);
    expect(Number.isInteger(k1[1])).toBe(true);
  });

  it("distributes a multi-book batch across two live containers with zero duplicates and aggregates live worker status", async () => {
    const store = createInMemoryDistributedStore();
    const jobs = new Map<string, HeadlessJobSnapshotLike>();
    const processedLog: Array<{ workerId: string; title: string; jobId: string }> = [];

    const workerA = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "container-alpha",
        distributedStore: store.adapter,
        processedLog,
        jobs,
        stepDelayMs: 25,
        stepsPerBook: 2,
      }),
    );
    const workerB = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "container-beta",
        distributedStore: store.adapter,
        processedLog,
        jobs,
        stepDelayMs: 25,
        stepsPerBook: 2,
      }),
    );

    try {
      // Pre-flight warmup on both containers registers both instances
      const warmA = await workerA.runWarmupCheck();
      const warmB = await workerB.runWarmupCheck();
      expect(warmA.ready).toBe(true);
      expect(warmA.distributedMode).toBe(true);
      expect(warmB.liveWorkerCount).toBe(2);

      // Start a 6-book batch on Container A (concurrency=1 per container so Container B must help!)
      const batchItems = Array.from({ length: 6 }, (_, i) => ({
        id: `item-${i + 1}`,
        title: `Classic Novel ${i + 1}`,
        author: `Author ${i + 1}`,
        sourceUrl: `https://www.gutenberg.org/ebooks/${100 + i}`,
        mode: "import" as const,
      }));

      await workerA.startBatch({
        mode: "import",
        items: batchItems,
        settings: { concurrency: 1, autoPublish: true },
      });

      // Warmup nudge on Container B immediately joins the running batch
      await workerB.runWarmupCheck();

      await waitForCondition(async () => {
        const status = await workerA.getStatus();
        return status.state.status === "completed";
      }, 6_000);

      const finalStatus = await workerB.getStatus();
      expect(finalStatus.state.status).toBe("completed");
      expect(finalStatus.distributedMode).toBe(true);
      expect(finalStatus.liveWorkerCount).toBe(2);
      expect(finalStatus.state.items.every((e) => e.status === "completed")).toBe(true);

      // Every book was published EXACTLY once, and BOTH containers processed work!
      expect(processedLog.length).toBe(6);
      const uniqueTitles = new Set(processedLog.map((p) => p.title));
      expect(uniqueTitles.size).toBe(6);

      const workersThatProcessed = new Set(processedLog.map((p) => p.workerId));
      expect(workersThatProcessed.has("container-alpha")).toBe(true);
      expect(workersThatProcessed.has("container-beta")).toBe(true);
    } finally {
      await workerA.stopBackgroundTimers();
      await workerB.stopBackgroundTimers();
    }
  });

  it("reclaims an expired item lease from a dead container and completes it on a healthy container", async () => {
    const store = createInMemoryDistributedStore();
    const jobs = new Map<string, HeadlessJobSnapshotLike>();
    const processedLog: Array<{ workerId: string; title: string; jobId: string }> = [];

    // Seed a batch with 1 item stuck in 'running' owned by a dead container whose lease expired
    const batchId = "batch_stale_recovery";
    const staleEntry = {
      item: {
        id: "stale-item-1",
        title: "Recovered Masterpiece",
        author: "Jane Author",
        sourceUrl: "https://www.gutenberg.org/ebooks/999",
        mode: "import" as const,
      },
      status: "running" as const,
      statusMessage: "Running on dead container",
      progressPercent: 20,
      actualCostUsd: 0,
      error: null,
      logs: [],
      updatedAt: Date.now() - 120_000,
      ownerInstanceId: "dead-container",
    };

    await store.adapter.writeBatchState({
      version: 1,
      batchId,
      mode: "import",
      status: "running",
      startedAt: Date.now() - 120_000,
      updatedAt: Date.now() - 120_000,
      finishedAt: null,
      ownerInstanceId: "dead-container",
      ownerHeartbeatAt: Date.now() - 120_000,
      activeItemId: "stale-item-1",
      activeItemIds: ["stale-item-1"],
      skipRequestedItemId: null,
      skipRequestedItemIds: [],
      notice: null,
      settings: { concurrency: 1, autoPublish: true },
      items: [staleEntry],
    });
    await store.adapter.seedHeadlessBatchItems({
      batchId,
      items: [
        {
          entry: staleEntry,
          bookLockKeys: ["title:recovered masterpiece|jane author"],
          position: 0,
        },
      ],
    });
    store.expireItemLease(batchId, "stale-item-1");

    const healthyWorker = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "healthy-container",
        distributedStore: store.adapter,
        processedLog,
        jobs,
        stepDelayMs: 10,
        stepsPerBook: 1,
      }),
    );

    try {
      await healthyWorker.bootstrapAutoResume();
      await waitForCondition(async () => {
        const st = await healthyWorker.getStatus();
        return st.state.status === "completed";
      }, 4_000);

      expect(processedLog.length).toBe(1);
      expect(processedLog[0].workerId).toBe("healthy-container");
      expect(processedLog[0].title).toBe("Recovered Masterpiece");
    } finally {
      await healthyWorker.stopBackgroundTimers();
    }
  });

  it("blocks duplicate single-book background runs across containers and propagates remote cancel", async () => {
    const store = createInMemoryDistributedStore();
    const jobs = new Map<string, HeadlessJobSnapshotLike>([
      [
        "job_single_1",
        {
          jobId: "job_single_1",
          novelId: "moby-dick",
          title: "Moby-Dick",
          author: "Herman Melville",
          status: "running",
          stage: "chapters",
          stageLabel: "Chapters",
          progressPercent: 10,
          completedChapters: 0,
          totalChapters: 10,
          hasScratchCheckpoint: true,
          actualCostUsd: 0.01,
          logs: [],
          error: null,
          options: {} as any,
        },
      ],
    ]);
    const processedLog: Array<{ workerId: string; title: string; jobId: string }> = [];

    const workerA = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "container-a",
        distributedStore: store.adapter,
        processedLog,
        jobs,
        stepDelayMs: 30,
        stepsPerBook: 20,
      }),
    );
    const workerB = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "container-b",
        distributedStore: store.adapter,
        processedLog,
        jobs,
        stepDelayMs: 30,
        stepsPerBook: 20,
      }),
    );

    try {
      const started = await workerA.startSingleJobBackground("job_single_1");
      expect(started.backgroundRunning).toBe(true);

      // Container B attempting to start the same book must receive 409 DUPLICATE_BOOK_ACTIVE
      await expect(workerB.startSingleJobBackground("job_single_1")).rejects.toMatchObject({
        status: 409,
        code: "DUPLICATE_BOOK_ACTIVE",
      });

      // Calling stopSingleJobBackground on Container B remotely halts Container A's loop
      workerB.stopSingleJobBackground("job_single_1");

      await waitForCondition(async () => !workerA.isSingleJobBackgroundRunning("job_single_1"), 3_000);
      expect(workerA.isSingleJobBackgroundRunning("job_single_1")).toBe(false);
    } finally {
      await workerA.stopBackgroundTimers();
      await workerB.stopBackgroundTimers();
    }
  });

  it("reports not ready from warmup check when S3 or Gemini is unconfigured, and guards warmup route with requireAdminMiddleware", async () => {
    const store = createInMemoryDistributedStore();
    const worker = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "container-unconfigured",
        distributedStore: store.adapter,
        processedLog: [],
        jobs: new Map(),
        s3Ready: false,
        geminiReady: true,
      }),
    );

    try {
      const warmup = await worker.runWarmupCheck();
      expect(warmup.ready).toBe(false);
      expect(warmup.checks.neonReady).toBe(true);
      expect(warmup.checks.s3Ready).toBe(false);
      expect(warmup.checks.geminiReady).toBe(true);
    } finally {
      await worker.stopBackgroundTimers();
    }

    // Verify route registration security contract in server/bookImportPipeline.ts
    const pipelineSource = fs.readFileSync(
      path.resolve(process.cwd(), "server/bookImportPipeline.ts"),
      "utf8",
    );
    expect(pipelineSource).toMatch(
      /app\.post\(\s*["']\/api\/import\/headless\/warmup["']\s*,\s*requireAdminMiddleware\s*,/,
    );
  });

  it("auto-finalizes a batch stuck in paused status when all distributed items have completed", async () => {
    const store = createInMemoryDistributedStore();
    const now = Date.now();
    const batchId = "batch_mxllh6eq_c1dd9f";

    await store.adapter.writeBatchState({
      version: 1,
      batchId,
      status: "paused",
      mode: "import",
      startedAt: now - 60_000,
      updatedAt: now - 10_000,
      finishedAt: null,
      ownerInstanceId: null,
      ownerHeartbeatAt: null,
      activeItemId: null,
      activeItemIds: [],
      skipRequestedItemIds: [],
      settings: {
        autoPublish: true,
        concurrency: 2,
        bookMode: "auto",
      },
      notice:
        "Pause requested — stopping active books cleanly at their next checkpoint (S3 checkpoints preserved)…",
      items: [
        {
          item: { id: "it-1", mode: "import", title: "Book One", author: "Author A" },
          status: "completed",
          statusMessage: "Published",
          progressPercent: 100,
          publishedNovelId: "book-one",
          updatedAt: now - 20_000,
        },
        {
          item: { id: "it-2", mode: "import", title: "Book Two", author: "Author B" },
          status: "paused",
          statusMessage: "Paused",
          progressPercent: 60,
          updatedAt: now - 30_000,
        },
      ],
    });

    // Authoritative distributed item rows show both books completed
    await store.adapter.upsertHeadlessBatchItems({
      batchId,
      items: [
        {
          itemId: "it-1",
          position: 0,
          status: "completed",
          bookLockKeys: ["novel:book-one"],
          entry: {
            item: { id: "it-1", mode: "import", title: "Book One", author: "Author A" },
            status: "completed",
            statusMessage: "Published",
            progressPercent: 100,
            publishedNovelId: "book-one",
            updatedAt: now - 20_000,
          },
        },
        {
          itemId: "it-2",
          position: 1,
          status: "completed",
          bookLockKeys: ["novel:book-two"],
          entry: {
            item: { id: "it-2", mode: "import", title: "Book Two", author: "Author B" },
            status: "completed",
            statusMessage: "Published",
            progressPercent: 100,
            publishedNovelId: "book-two",
            updatedAt: now - 5_000,
          },
        },
      ],
      onlyWhenUnleased: false,
    });

    const worker = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "container-healer",
        distributedStore: store.adapter,
        processedLog: [],
        jobs: new Map(),
      }),
    );

    try {
      const status = await worker.getStatus();
      expect(status.state.batchId).toBe(batchId);
      expect(status.state.status).toBe("completed");
      expect(status.state.finishedAt).toBeTruthy();
      expect(status.state.notice).toContain("Batch finished: 2 published");

      // Verify persisted cluster batch state was also updated to completed
      const persisted = await store.adapter.readBatchState<any>();
      expect(persisted.status).toBe("completed");

      const history = await worker.getBatchHistory(true);
      expect(history[0]?.batchId).toBe(batchId);
      expect(history[0]?.status).toBe("completed");
      expect(history[0]?.pausedOrPendingCount).toBe(0);
    } finally {
      await worker.stopBackgroundTimers();
    }
  });

  it("reports live and actively utilized worker instance counts across heartbeats and running items", async () => {
    const store = createInMemoryDistributedStore();
    const now = Date.now();
    const batchId = "batch_utilization_test";

    await store.adapter.upsertWorkerInstanceHeartbeat({
      instanceId: "container-busy-peer",
      hostname: "host-peer-1",
      activeSlots: 2,
      maxSlots: 3,
      activeBatchId: batchId,
      status: "busy",
      startedAt: now - 60_000,
      lastHeartbeatAt: now,
    });
    await store.adapter.upsertWorkerInstanceHeartbeat({
      instanceId: "container-idle-peer",
      hostname: "host-peer-2",
      activeSlots: 0,
      maxSlots: 3,
      activeBatchId: null,
      status: "ready",
      startedAt: now - 60_000,
      lastHeartbeatAt: now,
    });

    await store.adapter.writeBatchState({
      version: 1,
      batchId,
      status: "running",
      mode: "import",
      startedAt: now - 30_000,
      updatedAt: now - 1_000,
      finishedAt: null,
      ownerInstanceId: "container-busy-peer",
      ownerHeartbeatAt: now,
      activeItemId: "it-1",
      activeItemIds: ["it-1", "it-2"],
      skipRequestedItemIds: [],
      settings: { autoPublish: true, concurrency: 3 },
      notice: null,
      items: [
        {
          item: { id: "it-1", mode: "import", title: "Novel A", author: "Author A" },
          status: "running",
          statusMessage: "Importing",
          progressPercent: 40,
          ownerInstanceId: "container-busy-peer",
          updatedAt: now,
        },
        {
          item: { id: "it-2", mode: "import", title: "Novel B", author: "Author B" },
          status: "running",
          statusMessage: "Importing",
          progressPercent: 15,
          ownerInstanceId: "container-unregistered-owner",
          updatedAt: now,
        },
      ],
    });
    await store.adapter.upsertHeadlessBatchItems({
      batchId,
      items: [
        {
          itemId: "it-1",
          position: 0,
          status: "running",
          ownerInstanceId: "container-busy-peer",
          leaseExpiresAt: now + 60_000,
          bookLockKeys: ["novel:novel-a"],
          entry: {
            item: { id: "it-1", mode: "import", title: "Novel A", author: "Author A" },
            status: "running",
            statusMessage: "Importing",
            progressPercent: 40,
            ownerInstanceId: "container-busy-peer",
            updatedAt: now,
          },
        },
        {
          itemId: "it-2",
          position: 1,
          status: "running",
          ownerInstanceId: "container-unregistered-owner",
          leaseExpiresAt: now + 60_000,
          bookLockKeys: ["novel:novel-b"],
          entry: {
            item: { id: "it-2", mode: "import", title: "Novel B", author: "Author B" },
            status: "running",
            statusMessage: "Importing",
            progressPercent: 15,
            ownerInstanceId: "container-unregistered-owner",
            updatedAt: now,
          },
        },
      ],
      onlyWhenUnleased: false,
    });

    const servingWorker = new HeadlessImportWorker(
      createMockWorkerDeps({
        workerInstanceId: "container-serving-self",
        distributedStore: store.adapter,
        processedLog: [],
        jobs: new Map(),
      }),
    );

    try {
      const status = await servingWorker.getStatus();
      // 4 total: busy-peer, unregistered-owner (synthesized from running item), idle-peer, serving-self
      expect(status.liveWorkerCount).toBe(4);
      expect(status.activeWorkerCount).toBe(2);
      expect(status.liveWorkers?.map((w) => w.instanceId).slice(0, 2)).toEqual([
        "container-busy-peer",
        "container-unregistered-owner",
      ]);
      expect(status.liveWorkers?.[0]?.activeSlots).toBe(2);
      expect(status.liveWorkers?.[1]?.activeSlots).toBe(1);
    } finally {
      await servingWorker.stopBackgroundTimers();
    }
  });
});
