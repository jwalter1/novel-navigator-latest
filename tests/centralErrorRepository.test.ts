import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import { withTestServer as withServer } from "./helpers/httpTestServer.ts";
import {
  batchUpdateCentralErrorStatus,
  captureRouteError,
  centralErrorExpressErrorHandler,
  centralErrorRequestMiddleware,
  computeErrorFingerprint,
  formatErrorAsBugfixMarkdown,
  getCentralErrorById,
  pruneCentralErrors,
  queryCentralErrorDashboard,
  recordCentralError,
  registerCentralErrorRepositoryRoutes,
  resetCentralErrorRepositoryForTests,
  sanitizeValueForErrorLog,
  updateCentralErrorStatus,
} from "../server/centralErrorRepository.ts";

async function withTestServer(
  setup: (app: express.Express) => void,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  setup(app);
  await withServer(app, fn);
}

describe("Central Error Repository", () => {
  afterEach(() => {
    resetCentralErrorRepositoryForTests();
  });

  it("deeply redacts secrets and large base64 blobs while preserving full diagnostic bugfix context", () => {
    const fakeBase64 = "A".repeat(1200);
    const sanitized = sanitizeValueForErrorLog({
      authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.supersecret.sig",
      apiKey: "AIzaSyD1234567890123456789012345678901",
      cookie: "session=abc123",
      imageBase64: fakeBase64,
      nested: {
        prompt: "Snowy bridge gate at dusk with lantern bearer",
        note: "Header was Bearer secretToken999 and key sk-proj-abcdefghijklmnopqrstuvwxyz12345",
        beatId: "b3",
        layerAction: "add_layer",
      },
    }) as Record<string, any>;

    expect(sanitized.authorization).toBe("[REDACTED]");
    expect(sanitized.apiKey).toBe("[REDACTED]");
    expect(sanitized.cookie).toBe("[REDACTED]");
    expect(sanitized.imageBase64).toContain("omitted");
    expect(sanitized.nested.prompt).toBe("Snowy bridge gate at dusk with lantern bearer");
    expect(sanitized.nested.beatId).toBe("b3");
    expect(sanitized.nested.layerAction).toBe("add_layer");
    expect(sanitized.nested.note).not.toContain("secretToken999");
    expect(sanitized.nested.note).not.toContain("sk-proj-");
    expect(sanitized.nested.note).toContain("[REDACTED]");
  });

  it("preserves full stack traces, error codes, syscalls, and cause chains, and groups identical fingerprints", async () => {
    const rootCause = Object.assign(new Error("spawn identify ENOENT"), {
      code: "ENOENT",
      syscall: "spawn identify",
    });
    const wrapped1 = new Error("Composite failed for /tmp/nb3-comp-11111/layer_0.png", {
      cause: rootCause,
    });
    const wrapped2 = new Error("Composite failed for /tmp/nb3-comp-99999/layer_0.png", {
      cause: rootCause,
    });

    const rec1 = recordCentralError({
      source: "server",
      module: "Nano Banana Layering",
      httpStatus: 500,
      novelId: "the-castle",
      error: wrapped1,
      context: { beatId: "b2", layerAction: "add_layer", parentLayersCount: 1 },
    });
    const rec2 = recordCentralError({
      source: "server",
      module: "Nano Banana Layering",
      httpStatus: 500,
      novelId: "the-castle",
      error: wrapped2,
      context: { beatId: "b3", layerAction: "add_layer", parentLayersCount: 2 },
    });

    expect(rec1.fingerprint).toBe(rec2.fingerprint);
    expect(rec1.stack).toContain("Composite failed");
    expect(rec1.causeChain).toHaveLength(1);
    expect(rec1.causeChain?.[0]).toMatchObject({
      message: "spawn identify ENOENT",
      code: "ENOENT",
      syscall: "spawn identify",
    });

    const dash = await queryCentralErrorDashboard({ range: "all" });
    expect(dash.kpis.totalEvents).toBe(2);
    expect(dash.kpis.uniqueFingerprints).toBe(1);
    expect(dash.groups[0].count).toBe(2);
    expect(dash.groups[0].novelIds).toEqual(["the-castle"]);

    // Bulk resolve by fingerprint
    const updated = await updateCentralErrorStatus({
      id: rec1.id,
      status: "resolved",
      resolutionNote: "Replaced ImageMagick with sharp",
      resolvedBy: "jwalter1@gmail.com",
      applyToFingerprint: true,
    });
    expect(updated?.updatedCount).toBe(2);

    const openDash = await queryCentralErrorDashboard({ range: "all", status: "open" });
    expect(openDash.kpis.totalEvents).toBe(0);

    const md = formatErrorAsBugfixMarkdown(rec1, { occurrenceCount: 2 });
    expect(md).toContain("## Stack Trace");
    expect(md).toContain("## Underlying Cause Chain");
    expect(md).toContain("spawn identify ENOENT");
    expect(md).toContain("parentLayersCount");
    expect(md).toContain("Replaced ImageMagick with sharp");
  });

  it("auto-captures HTTP 500s, correlates X-Request-Id across server + client, avoids duplicates, and ignores benign S3 404s", async () => {
    await withTestServer(
      (app) => {
        app.use("/api", centralErrorRequestMiddleware);
        registerCentralErrorRepositoryRoutes(app);

        // Route that uses captureRouteError inside catch
        app.post("/api/test-caught-500", (req, res) => {
          try {
            const err = Object.assign(new Error("spawn convert ENOENT"), {
              code: "ENOENT",
              syscall: "spawn convert",
            });
            throw err;
          } catch (err: any) {
            captureRouteError(err, {
              module: "Nano Banana Layering",
              httpStatus: 500,
              novelId: "the-castle",
              context: { layerAction: req.body?.action },
            });
            return res.status(500).json({ error: err.message });
          }
        });

        // Route that returns 500 without calling captureRouteError (middleware still captures!)
        app.post("/api/test-auto-500", (_req, res) => {
          return res.status(500).json({ error: "Database connection failed" });
        });

        // Benign S3 asset 404 (should NOT clutter the central error repository)
        app.get("/api/s3/get", (_req, res) => {
          return res.status(404).json({ error: "Not found" });
        });

        // Unhandled exception caught by centralErrorExpressErrorHandler
        app.get("/api/test-throw", () => {
          throw new Error("Unexpected crash in route");
        });

        app.use("/api", centralErrorExpressErrorHandler);
      },
      async (baseUrl) => {
        // 1. Caught 500 should create exactly ONE server record with stack + request body + response body
        const res1 = await fetch(`${baseUrl}/api/test-caught-500`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "add_layer", apiKey: "sk-secret12345678901234567890" }),
        });
        expect(res1.status).toBe(500);
        const reqId1 = res1.headers.get("X-Request-Id");
        expect(reqId1).toMatch(/^req_/);

        // 2. Client reports correlated storyboard-harness error using the same X-Request-Id
        const clientRes = await fetch(`${baseUrl}/api/error-logs/client`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "storyboard-harness",
            severity: "fatal",
            module: "Storyboard Harness",
            message: "Beat 3 failed: spawn convert ENOENT",
            httpStatus: 500,
            requestId: reqId1,
            novelId: "the-castle",
            context: { beatId: "b3", attempt: 1, maxAttempts: 1 },
            breadcrumbs: [{ timestamp: new Date().toISOString(), type: "harness", message: "Started Beat 3" }],
          }),
        });
        expect(clientRes.status).toBe(201);
        const clientJson = (await clientRes.json()) as { id: string };

        // 3. Auto-captured 500 without manual captureRouteError
        const res2 = await fetch(`${baseUrl}/api/test-auto-500`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ novelId: "animal-farm" }),
        });
        expect(res2.status).toBe(500);

        // 4. Benign S3 404 is ignored
        const res3 = await fetch(`${baseUrl}/api/s3/get?key=novels/test/missing.jpg`);
        expect(res3.status).toBe(404);

        // 5. Unhandled throw is caught by centralErrorExpressErrorHandler
        const res4 = await fetch(`${baseUrl}/api/test-throw`);
        expect(res4.status).toBe(500);
        const throwBody = (await res4.json()) as { errorId?: string; requestId?: string };
        expect(throwBody.errorId).toMatch(/^err_/);
        expect(throwBody.requestId).toMatch(/^req_/);

        // Wait a tick for response finish listeners
        await new Promise((r) => setTimeout(r, 20));

        const dash = await queryCentralErrorDashboard({ range: "all" });
        // Expect 4 total: caught-500 (1, not 2!), client harness (1), auto-500 (1), unhandled-throw (1)
        expect(dash.kpis.totalEvents).toBe(4);

        // Verify correlation between client harness error and server stack trace via requestId
        const detail = await getCentralErrorById(clientJson.id);
        expect(detail).not.toBeNull();
        expect(detail?.relatedRequestRecords).toHaveLength(1);
        expect(detail?.relatedRequestRecords[0].source).toBe("server");
        expect(detail?.relatedRequestRecords[0].errorCode).toBe("ENOENT");
        expect((detail?.relatedRequestRecords[0].request?.body as any)?.apiKey).toBe("[REDACTED]");
        expect((detail?.relatedRequestRecords[0].request?.body as any)?.action).toBe("add_layer");
        expect(detail?.bugfixMarkdown).toContain("Correlated Events");
        expect(detail?.bugfixMarkdown).toContain("Pre-Crash Breadcrumbs");

        // Verify client cannot spoof source: "server"
        const spoofRes = await fetch(`${baseUrl}/api/error-logs/client`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ source: "server", message: "Attempted spoof" }),
        });
        expect(spoofRes.status).toBe(201);
        const spoofJson = (await spoofRes.json()) as { id: string };
        const spoofDetail = await getCentralErrorById(spoofJson.id);
        expect(spoofDetail?.record.source).toBe("client");

        // Verify pruning works
        const pruned = await pruneCentralErrors("all");
        expect(pruned.removedCount).toBe(5);
        expect(pruned.remainingCount).toBe(0);
      },
    );
  });

  it("normalizes dynamic UUIDs and numeric IDs when computing fingerprints", () => {
    const fpA = computeErrorFingerprint({
      source: "server",
      module: "Image Generation",
      route: "/api/novels/12345/beats",
      httpStatus: 500,
      message: "Failed job imp_abc12345 for 550e8400-e29b-41d4-a716-446655440000 at 2026-12-13T10:00:00Z",
    });
    const fpB = computeErrorFingerprint({
      source: "server",
      module: "Image Generation",
      route: "/api/novels/99999/beats",
      httpStatus: 500,
      message: "Failed job imp_zzz98765 for 111e2222-e29b-41d4-a716-446655449999 at 2026-12-13T23:59:59Z",
    });
    expect(fpA).toBe(fpB);
  });

  it("batch updates multiple selected fingerprints and event IDs via POST /api/admin/error-logs/batch-status", async () => {
    const r1 = recordCentralError({
      source: "server",
      module: "Book Import Pipeline",
      message: "AUTHENTICATION_REQUIRED",
      httpStatus: 401,
    });
    const r2 = recordCentralError({
      source: "server",
      module: "Book Import Pipeline",
      message: "AUTHENTICATION_REQUIRED",
      httpStatus: 401,
    });
    const r3 = recordCentralError({
      source: "client",
      module: "Reader UI",
      message: "Network timeout while loading audio",
      httpStatus: 504,
    });
    expect(r1.fingerprint).toBe(r2.fingerprint);
    expect(r3.fingerprint).not.toBe(r1.fingerprint);

    await withTestServer(
      (app) => {
        registerCentralErrorRepositoryRoutes(app);
      },
      async (baseUrl) => {
        // 1. Validation: empty targets rejected with 400
        const badRes = await fetch(`${baseUrl}/api/admin/error-logs/batch-status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "resolved", fingerprints: [] }),
        });
        expect(badRes.status).toBe(400);

        // 2. Batch resolve both fingerprints (3 events across 2 issues)
        const okRes = await fetch(`${baseUrl}/api/admin/error-logs/batch-status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fingerprints: [r1.fingerprint, r3.fingerprint],
            status: "resolved",
            resolutionNote: "Fixed in commit c92c989",
          }),
        });
        expect(okRes.status).toBe(200);
        const okData = (await okRes.json()) as {
          ok: boolean;
          updatedCount: number;
          matchedFingerprints: number;
        };
        expect(okData.ok).toBe(true);
        expect(okData.updatedCount).toBe(3);
        expect(okData.matchedFingerprints).toBe(2);

        const d1 = await getCentralErrorById(r1.id);
        const d2 = await getCentralErrorById(r2.id);
        const d3 = await getCentralErrorById(r3.id);
        expect(d1?.record.status).toBe("resolved");
        expect(d2?.record.status).toBe("resolved");
        expect(d3?.record.status).toBe("resolved");
        expect(d1?.record.resolutionNote).toBe("Fixed in commit c92c989");

        // 3. Batch reopen a single event ID without applyToFingerprint
        const singleRes = await batchUpdateCentralErrorStatus({
          ids: [r3.id],
          status: "open",
          applyToFingerprint: false,
        });
        expect(singleRes.updatedCount).toBe(1);
        expect((await getCentralErrorById(r3.id))?.record.status).toBe("open");
        expect((await getCentralErrorById(r1.id))?.record.status).toBe("resolved");
      },
    );
  });
});
