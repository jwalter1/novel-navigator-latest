import os from "os";
import {
  acquireDistributedLocksInNeon,
  claimNextHeadlessBatchItemInNeon,
  clearDistributedJobCancelInNeon,
  deleteHeadlessBatchItemsInNeon,
  ensureImportNeonSchema,
  isDistributedJobCancelRequestedInNeon,
  isImportNeonReady,
  listHeadlessBatchItemsFromNeon,
  listLiveWorkerInstancesFromNeon,
  markWorkerInstanceDrainingInNeon,
  readHeadlessBatchControlFromNeon,
  readHeadlessBatchStateFromNeon,
  reclaimStaleHeadlessBatchItemsInNeon,
  releaseDistributedLocksByOwnerInNeon,
  releaseHeadlessBatchItemInNeon,
  renewDistributedLocksByOwnerInNeon,
  renewHeadlessBatchItemLeaseInNeon,
  requestDistributedJobCancelInNeon,
  seedHeadlessBatchItemsInNeon,
  upsertHeadlessBatchItemsInNeon,
  upsertWorkerInstanceHeartbeatInNeon,
  withPostgresDistributedLock,
  writeHeadlessBatchControlInNeon,
  writeHeadlessBatchStateInNeon,
  type NeonDistributedLockAcquireResult,
  type NeonHeadlessBatchControl,
  type NeonHeadlessBatchItemRecord,
  type NeonWorkerInstanceRow,
} from "../src/db/importStore.ts";

export type DistributedWorkerInstanceInfo = NeonWorkerInstanceRow;

export interface HeadlessWarmupResponse {
  instanceId: string;
  ready: boolean;
  distributedMode: boolean;
  checks: {
    neonReady: boolean;
    s3Ready: boolean;
    geminiReady: boolean;
  };
  activeSlots: number;
  maxSlots: number;
  activeBatchId: string | null;
  liveWorkers: DistributedWorkerInstanceInfo[];
  liveWorkerCount: number;
  checkedAt: number;
}

export interface DistributedImportStoreAdapter {
  isReady: () => boolean;
  ensureReady: () => Promise<boolean>;
  readBatchState: <T = any>() => Promise<T | null>;
  writeBatchState: (state: any) => Promise<void>;
  readBatchControl: () => Promise<NeonHeadlessBatchControl | null>;
  writeBatchControl: (signal: NeonHeadlessBatchControl) => Promise<void>;
  upsertWorkerInstanceHeartbeat: (row: DistributedWorkerInstanceInfo) => Promise<void>;
  listLiveWorkerInstances: (staleThresholdMs?: number) => Promise<DistributedWorkerInstanceInfo[]>;
  markWorkerInstanceDraining: (instanceId: string) => Promise<void>;
  seedHeadlessBatchItems: <
    T extends {
      item: { id: string; novelId?: string; title: string; author: string };
      status: string;
      jobId?: string;
      ownerInstanceId?: string | null;
      updatedAt?: number;
    },
  >(params: {
    batchId: string;
    items: Array<{ entry: T; bookLockKeys: string[]; position: number }>;
    replaceOtherBatches?: boolean;
  }) => Promise<void>;
  upsertHeadlessBatchItems: <
    T extends {
      item: { id: string };
      status: string;
      jobId?: string;
      ownerInstanceId?: string | null;
      updatedAt?: number;
    },
  >(params: {
    batchId: string;
    items: Array<{ entry: T; bookLockKeys: string[]; position: number }>;
    onlyWhenUnleased?: boolean;
  }) => Promise<void>;
  reclaimStaleHeadlessBatchItems: (batchId: string, nowMs?: number) => Promise<number>;
  claimNextHeadlessBatchItem: <T = any>(params: {
    batchId: string;
    ownerInstanceId: string;
    leaseMs: number;
    excludeItemIds?: string[];
  }) => Promise<NeonHeadlessBatchItemRecord<T> | null>;
  renewHeadlessBatchItemLease: <
    T extends { status: string; jobId?: string; updatedAt?: number },
  >(params: {
    batchId: string;
    itemId: string;
    ownerInstanceId: string;
    leaseMs: number;
    entry: T;
    bookLockKeys?: string[];
  }) => Promise<boolean>;
  releaseHeadlessBatchItem: <
    T extends { status: string; jobId?: string; updatedAt?: number },
  >(params: {
    batchId: string;
    itemId: string;
    ownerInstanceId: string;
    entry: T;
  }) => Promise<void>;
  listHeadlessBatchItems: <T = any>(batchId: string) => Promise<NeonHeadlessBatchItemRecord<T>[]>;
  deleteHeadlessBatchItems: (batchId?: string | null, itemIds?: string[]) => Promise<void>;
  acquireDistributedLocks: (params: {
    lockKeys: string[];
    ownerInstanceId: string;
    ownerId: string;
    jobId?: string | null;
    title?: string | null;
    leaseMs?: number;
  }) => Promise<NeonDistributedLockAcquireResult>;
  renewDistributedLocksByOwner: (params: {
    ownerInstanceId: string;
    ownerId: string;
    leaseMs?: number;
  }) => Promise<number>;
  releaseDistributedLocksByOwner: (params: {
    ownerInstanceId: string;
    ownerId: string;
  }) => Promise<void>;
  requestDistributedJobCancel: (
    jobId: string,
    ownerInstanceId?: string,
    ttlMs?: number,
  ) => Promise<void>;
  isDistributedJobCancelRequested: (jobId: string, sinceMs?: number) => Promise<boolean>;
  clearDistributedJobCancel: (jobId: string) => Promise<void>;
  withDistributedLock: <T>(
    lockName: string,
    fn: () => Promise<T>,
    opts?: {
      ownerInstanceId?: string;
      leaseMs?: number;
      waitTimeoutMs?: number;
      pollMs?: number;
    },
  ) => Promise<T>;
}

export function getWorkerHostname(): string {
  try {
    return String(process.env.K_REVISION || os.hostname() || "local").slice(0, 120);
  } catch {
    return "local";
  }
}

export function createNeonDistributedStoreAdapter(): DistributedImportStoreAdapter {
  return {
    isReady: () => isImportNeonReady(),
    ensureReady: () => ensureImportNeonSchema(),
    readBatchState: readHeadlessBatchStateFromNeon,
    writeBatchState: writeHeadlessBatchStateInNeon,
    readBatchControl: readHeadlessBatchControlFromNeon,
    writeBatchControl: writeHeadlessBatchControlInNeon,
    upsertWorkerInstanceHeartbeat: upsertWorkerInstanceHeartbeatInNeon,
    listLiveWorkerInstances: listLiveWorkerInstancesFromNeon,
    markWorkerInstanceDraining: markWorkerInstanceDrainingInNeon,
    seedHeadlessBatchItems: seedHeadlessBatchItemsInNeon,
    upsertHeadlessBatchItems: upsertHeadlessBatchItemsInNeon,
    reclaimStaleHeadlessBatchItems: reclaimStaleHeadlessBatchItemsInNeon,
    claimNextHeadlessBatchItem: claimNextHeadlessBatchItemInNeon,
    renewHeadlessBatchItemLease: renewHeadlessBatchItemLeaseInNeon,
    releaseHeadlessBatchItem: releaseHeadlessBatchItemInNeon,
    listHeadlessBatchItems: listHeadlessBatchItemsFromNeon,
    deleteHeadlessBatchItems: deleteHeadlessBatchItemsInNeon,
    acquireDistributedLocks: acquireDistributedLocksInNeon,
    renewDistributedLocksByOwner: renewDistributedLocksByOwnerInNeon,
    releaseDistributedLocksByOwner: releaseDistributedLocksByOwnerInNeon,
    requestDistributedJobCancel: requestDistributedJobCancelInNeon,
    isDistributedJobCancelRequested: isDistributedJobCancelRequestedInNeon,
    clearDistributedJobCancel: clearDistributedJobCancelInNeon,
    withDistributedLock: withPostgresDistributedLock,
  };
}
