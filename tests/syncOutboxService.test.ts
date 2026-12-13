import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, mockApiFetch, mockApiKeepalivePost } = vi.hoisted(() => ({
  mockAuth: { currentUser: { uid: "user-1" } as { uid: string } | null },
  mockApiFetch: vi.fn(),
  mockApiKeepalivePost: vi.fn(),
}));

vi.mock("../src/firebase", () => ({
  auth: mockAuth,
}));

vi.mock("../src/lib/apiAuthFetch", () => ({
  apiFetch: mockApiFetch,
  apiKeepalivePost: mockApiKeepalivePost,
}));

vi.mock("../src/services/cloudSyncStatusService", () => ({
  beginCloudSyncOperation: () => ({
    succeed: vi.fn(),
    fail: vi.fn(),
    cancel: vi.fn(),
  }),
}));

import {
  buildProgressOutboxKey,
  enqueueProgressSync,
  enqueueReadingHistorySync,
  enqueueReadingSessionSync,
  flushSyncOutbox,
  flushSyncOutboxKeepalive,
  hasPendingOutboxItems,
  removeOutboxHistory,
  removeOutboxProgress,
  removeOutboxSessions,
  setActiveSyncOutboxUser,
} from "../src/services/syncOutboxService.ts";

class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
}

describe("syncOutboxService local-first durability & keepalive invariants", () => {
  let storage: MemoryStorage;
  let uidCounter = 0;

  function nextUid(): string {
    uidCounter += 1;
    const uid = `user-outbox-${uidCounter}`;
    mockAuth.currentUser = { uid };
    setActiveSyncOutboxUser(uid);
    return uid;
  }

  beforeEach(() => {
    storage = new MemoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("navigator", { onLine: true });
    mockApiFetch.mockReset();
    mockApiKeepalivePost.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("normalizes version-scoped progress keys deterministically", () => {
    expect(buildProgressOutboxKey("hamlet", "abridged")).toBe("hamlet::abridged");
    expect(buildProgressOutboxKey("hamlet", "unabridged")).toBe("hamlet::unabridged");
    expect(buildProgressOutboxKey("hamlet", undefined)).toBe("hamlet::");
    expect(buildProgressOutboxKey("hamlet", "custom-invalid")).toBe("hamlet::");
  });

  it("flushes enqueued progress, strips internal seq, and clears confirmed items", async () => {
    const uid = nextUid();
    mockApiFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        savedProgressKeys: ["crime-and-punishment::abridged"],
      }),
    });

    enqueueProgressSync(uid, {
      novelId: "crime-and-punishment",
      version: "abridged",
      sceneProgress: { "0-0": 5 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    expect(hasPendingOutboxItems(uid)).toBe(true);
    await flushSyncOutbox(uid);

    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockApiFetch.mock.calls[0];
    expect(url).toBe("/api/user/sync-batch");
    const body = JSON.parse(init.body);
    expect(body.progress).toHaveLength(1);
    expect(body.progress[0].novelId).toBe("crime-and-punishment");
    expect("seq" in body.progress[0]).toBe(false);
    expect(hasPendingOutboxItems(uid)).toBe(false);
    expect(storage.getItem(`visual_library_sync_outbox_v1:${uid}`)).toBeNull();
  });

  it("preserves newer mid-flight edits via sequence-checked ack clearing", async () => {
    const uid = nextUid();
    let resolveFirstFetch!: (value: unknown) => void;
    const firstFetchPromise = new Promise((resolve) => {
      resolveFirstFetch = resolve;
    });

    let callCount = 0;
    mockApiFetch.mockImplementation(async (_url: string, init: { body: string }) => {
      callCount += 1;
      if (callCount === 1) {
        return firstFetchPromise;
      }
      const parsed = JSON.parse(init.body);
      expect(parsed.progress[0].sceneProgress["0-0"]).toBe(9);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          savedProgressKeys: ["moby-dick::unabridged"],
        }),
      };
    });

    enqueueProgressSync(uid, {
      novelId: "moby-dick",
      version: "unabridged",
      sceneProgress: { "0-0": 3 },
      updatedAt: "2026-01-01T00:00:01.000Z",
    });

    const flushPromise = flushSyncOutbox(uid);

    // User advances further while the first batch request is still in-flight
    enqueueProgressSync(uid, {
      novelId: "moby-dick",
      version: "unabridged",
      sceneProgress: { "0-0": 9 },
      updatedAt: "2026-01-01T00:00:02.000Z",
    });

    resolveFirstFetch({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        savedProgressKeys: ["moby-dick::unabridged"],
      }),
    });

    await flushPromise;

    // The first ack must NOT drop seq #2; runFlushLoop continues and flushes seq #2 as well
    expect(callCount).toBe(2);
    expect(hasPendingOutboxItems(uid)).toBe(false);
  });

  it("retains queued entries on 401/403 auth expiry without data loss", async () => {
    const uid = nextUid();
    mockApiFetch.mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: "TOKEN_EXPIRED" }),
    });

    enqueueProgressSync(uid, {
      novelId: "frankenstein",
      version: "abridged",
      sceneProgress: { "1-0": 2 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    await flushSyncOutbox(uid);
    expect(hasPendingOutboxItems(uid)).toBe(true);
    expect(storage.getItem(`visual_library_sync_outbox_v1:${uid}`)).toContain("frankenstein");
  });

  it("enforces the 52 KB keepalive cap and deduplicates back-to-back unload flushes", () => {
    const uid = nextUid();
    let resolveKeepalive!: (value: unknown) => void;
    mockApiKeepalivePost.mockReturnValue(
      new Promise((resolve) => {
        resolveKeepalive = resolve;
      }),
    );

    enqueueReadingSessionSync(uid, "sess-1", { id: "sess-1", durationSec: 120 });
    const hugePadding = "x".repeat(2000);
    const bulkHistory = Array.from({ length: 40 }, (_, i) => ({
      id: `hist-${i}`,
      dateKey: "2026-01-01",
      text: hugePadding,
    }));
    enqueueReadingHistorySync(uid, bulkHistory);

    const firstSent = flushSyncOutboxKeepalive(uid);
    const secondDeduped = flushSyncOutboxKeepalive(uid);

    expect(firstSent).toBe(true);
    expect(secondDeduped).toBe(true);
    // Deduplicated within 400ms window -> only 1 keepalive POST fired
    expect(mockApiKeepalivePost).toHaveBeenCalledTimes(1);

    const [endpoint, bodyJson] = mockApiKeepalivePost.mock.calls[0];
    expect(endpoint).toBe("/api/user/sync-batch");
    const byteLen = new TextEncoder().encode(bodyJson).byteLength;
    expect(byteLen).toBeLessThanOrEqual(52_000);

    const parsed = JSON.parse(bodyJson);
    expect(parsed.sessions).toHaveLength(1);
    expect(parsed.historyEntries.length).toBeGreaterThan(0);
    expect(parsed.historyEntries.length).toBeLessThan(40);

    resolveKeepalive({ ok: false, json: async () => null });
  });

  it("supports targeted outbox removals across progress, sessions, and history", () => {
    const uid = nextUid();
    enqueueProgressSync(uid, {
      novelId: "iliad",
      version: "abridged",
      sceneProgress: { "0-0": 1 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    enqueueReadingSessionSync(uid, "s1", { id: "s1" });
    enqueueReadingHistorySync(uid, [
      { id: "h1", dateKey: "2026-01-01" },
      { id: "h2", dateKey: "2026-01-02" },
    ]);

    removeOutboxProgress(uid, "iliad", "abridged");
    removeOutboxSessions(uid, ["s1"]);
    removeOutboxHistory(uid, { dateKey: "2026-01-01" });
    expect(hasPendingOutboxItems(uid)).toBe(true);

    removeOutboxHistory(uid, { entryIds: ["h2"] });
    expect(hasPendingOutboxItems(uid)).toBe(false);
  });
});
