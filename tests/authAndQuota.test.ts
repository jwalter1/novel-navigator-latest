import fs from "fs";
import os from "os";
import path from "path";
import express from "express";
import { describe, expect, it } from "vitest";
import {
  ADMIN_EMAIL,
  enforceApiQuota,
  getQuotaLimits,
  guardS3AccessMiddleware,
  handleQuotaStatusRequest,
  requireAdminMiddleware,
  requireVerifiedAuthMiddleware,
  type VerifiedAuthUser,
} from "../server/authAndQuota.ts";
import {
  createLocalS3EmulatorMiddleware,
  isValidEmulatorNovelId,
  resolveSafeLocalS3Path,
} from "../server/localS3Emulator.ts";
import { withTestServer as withServer } from "./helpers/httpTestServer.ts";

function attachTestUser(user: VerifiedAuthUser | null) {
  return (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.authUser = user;
    next();
  };
}

describe("authAndQuota middleware & quota invariants", () => {
  it("returns higher daily limits for authenticated readers than guests", () => {
    const guest = getQuotaLimits(false);
    const authed = getQuotaLimits(true);
    expect(authed.ai).toBeGreaterThan(guest.ai);
    expect(authed.tts).toBeGreaterThan(guest.tts);
  });

  it("enforces requireAdminMiddleware (401 guest, 403 non-admin, 200 verified admin)", async () => {
    const mkApp = (user: VerifiedAuthUser | null) => {
      const app = express();
      app.use(attachTestUser(user));
      app.post("/api/admin/ping", requireAdminMiddleware, (_req, res) => {
        res.json({ ok: true });
      });
      return app;
    };

    await withServer(mkApp(null), async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/admin/ping`, { method: "POST" });
      expect(res.status).toBe(401);
    });

    await withServer(
      mkApp({ uid: "u1", email: "reader@example.com", emailVerified: true, isAdmin: false }),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/admin/ping`, { method: "POST" });
        expect(res.status).toBe(403);
      },
    );

    await withServer(
      mkApp({ uid: "admin1", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true }),
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/admin/ping`, { method: "POST" });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true });
      },
    );
  });

  it("enforces requireVerifiedAuthMiddleware (401 guest, 403 unverified email, 200 verified)", async () => {
    const mkApp = (user: VerifiedAuthUser | null) => {
      const app = express();
      app.use(attachTestUser(user));
      app.post("/api/verified-only", requireVerifiedAuthMiddleware, (_req, res) => {
        res.json({ ok: true });
      });
      return app;
    };

    await withServer(mkApp(null), async (baseUrl) => {
      expect((await fetch(`${baseUrl}/api/verified-only`, { method: "POST" })).status).toBe(401);
    });

    await withServer(
      mkApp({ uid: "u2", email: "unverified@example.com", emailVerified: false, isAdmin: false }),
      async (baseUrl) => {
        expect((await fetch(`${baseUrl}/api/verified-only`, { method: "POST" })).status).toBe(403);
      },
    );

    await withServer(
      mkApp({ uid: "u3", email: "verified@example.com", emailVerified: true, isAdmin: false }),
      async (baseUrl) => {
        expect((await fetch(`${baseUrl}/api/verified-only`, { method: "POST" })).status).toBe(200);
      },
    );
  });

  it("enforces S3 namespace isolation and traversal blocking in guardS3AccessMiddleware", async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const role = req.headers["x-test-role"];
      if (role === "alice") {
        req.authUser = { uid: "alice", email: "alice@example.com", emailVerified: true, isAdmin: false };
      } else if (role === "admin") {
        req.authUser = { uid: "admin", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true };
      } else {
        req.authUser = null;
      }
      next();
    });
    app.use("/api/s3", guardS3AccessMiddleware);
    app.post("/api/s3/put-object-post", (_req, res) => res.json({ ok: true }));
    app.post("/api/s3/upload-json-post", (_req, res) => res.json({ ok: true }));
    app.post("/api/s3/copy", (_req, res) => res.json({ ok: true }));
    app.post("/api/s3/clear-novel", (_req, res) => res.json({ ok: true }));
    app.get("/api/s3/get", (_req, res) => res.json({ ok: true }));
    app.get("/api/s3/list", (_req, res) => res.json({ ok: true }));

    await withServer(app, async (baseUrl) => {
      // Traversal & null-byte blocked across key, sourceKey, destinationKey, novelId
      const nullByte = await fetch(`${baseUrl}/api/s3/get?key=novels/a%00b.json`);
      expect(nullByte.status).toBe(400);

      const copyTraversal = await fetch(`${baseUrl}/api/s3/copy`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "admin" },
        body: JSON.stringify({ sourceKey: "../secret.txt", destinationKey: "novels/a.txt" }),
      });
      expect(copyTraversal.status).toBe(400);

      const novelIdTraversal = await fetch(`${baseUrl}/api/s3/clear-novel?novelId=../other`, {
        method: "POST",
        headers: { "x-test-role": "admin" },
      });
      expect(novelIdTraversal.status).toBe(400);

      // Guest cannot write via /api/s3/upload-json-post
      const guestUploadJsonPost = await fetch(`${baseUrl}/api/s3/upload-json-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "novels/hamlet/hacked.json", data: {} }),
      });
      expect(guestUploadJsonPost.status).toBe(401);

      // Alice cannot write outside users/alice/ via /api/s3/upload-json-post
      const aliceOutsideUploadJsonPost = await fetch(`${baseUrl}/api/s3/upload-json-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "alice" },
        body: JSON.stringify({ key: "novels/hamlet/hacked.json", data: {} }),
      });
      expect(aliceOutsideUploadJsonPost.status).toBe(403);

      // Alice can write inside users/alice/ but NOT users/bob/
      const ownWrite = await fetch(`${baseUrl}/api/s3/put-object-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "alice" },
        body: JSON.stringify({ key: "users/alice/settings.json" }),
      });
      expect(ownWrite.status).toBe(200);

      const otherWrite = await fetch(`${baseUrl}/api/s3/put-object-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "alice" },
        body: JSON.stringify({ key: "users/bob/settings.json" }),
      });
      expect(otherWrite.status).toBe(403);

      // Alice cannot read Bob's namespace or list root
      const otherRead = await fetch(`${baseUrl}/api/s3/get?key=users/bob/progress.json`, {
        headers: { "x-test-role": "alice" },
      });
      expect(otherRead.status).toBe(403);

      const aliceRootList = await fetch(`${baseUrl}/api/s3/list`, {
        headers: { "x-test-role": "alice" },
      });
      expect(aliceRootList.status).toBe(403);

      // Admin can write anywhere and list root
      const adminWrite = await fetch(`${baseUrl}/api/s3/put-object-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-test-role": "admin" },
        body: JSON.stringify({ key: "novels/hamlet/cover.jpg" }),
      });
      expect(adminWrite.status).toBe(200);

      const adminList = await fetch(`${baseUrl}/api/s3/list`, {
        headers: { "x-test-role": "admin" },
      });
      expect(adminList.status).toBe(200);
    });
  });

  it("enforces path confinement and route contracts in localS3Emulator", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "novel-nav-s3-emu-"));
    try {
      expect(resolveSafeLocalS3Path(tmpDir, "../escape.txt")).toBeNull();
      expect(resolveSafeLocalS3Path(tmpDir, "a/../../escape.txt")).toBeNull();
      expect(resolveSafeLocalS3Path(tmpDir, "novels/a\0b.json")).toBeNull();
      expect(resolveSafeLocalS3Path(tmpDir, "   ")).toBeNull();
      const safe = resolveSafeLocalS3Path(tmpDir, "users/alice/prefs.json");
      expect(safe).toBe(path.join(tmpDir, "users", "alice", "prefs.json"));

      expect(isValidEmulatorNovelId("pride-and-prejudice")).toBe(true);
      expect(isValidEmulatorNovelId("../etc")).toBe(false);
      expect(isValidEmulatorNovelId("a/b")).toBe(false);

      const app = express();
      app.use(express.json());
      app.use(
        "/api/s3",
        createLocalS3EmulatorMiddleware({
          getS3Client: () => null,
          getS3Bucket: () => undefined,
          s3LocalDir: tmpDir,
        }),
      );

      await withServer(app, async (baseUrl) => {
        const putRes = await fetch(`${baseUrl}/api/s3/put-object-post`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key: "users/alice/prefs.json", data: { theme: "parchment" } }),
        });
        expect(putRes.status).toBe(200);

        const existsRes = await fetch(`${baseUrl}/api/s3/exists?key=users/alice/prefs.json`);
        expect(existsRes.status).toBe(200);
        expect((await existsRes.json()).exists).toBe(true);

        const getRes = await fetch(`${baseUrl}/api/s3/get?key=users/alice/prefs.json`);
        expect(getRes.status).toBe(200);
        expect(await getRes.json()).toEqual({ theme: "parchment" });

        const badClear = await fetch(`${baseUrl}/api/s3/clear-novel?novelId=../escape`, {
          method: "POST",
        });
        expect(badClear.status).toBe(400);

        const badKey = await fetch(`${baseUrl}/api/s3/get?key=../../etc/passwd`);
        expect(badKey.status).toBe(400);
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("exempts admin from enforceApiQuota and returns unlimited headers & quota status", async () => {
    const app = express();
    app.use((req, _res, next) => {
      const role = req.headers["x-test-role"];
      if (role === "admin") {
        req.authUser = { uid: "admin", email: ADMIN_EMAIL, emailVerified: true, isAdmin: true };
      } else {
        req.authUser = {
          uid: `quota-test-user-${Date.now()}-${Math.random().toString(36).slice(2)}`,
          email: "reader@example.com",
          emailVerified: true,
          isAdmin: false,
        };
      }
      next();
    });
    app.get("/api/quota/status", handleQuotaStatusRequest);
    app.post("/api/ai-costly", enforceApiQuota("ai", 999_999), (_req, res) => {
      res.json({ ok: true });
    });

    await withServer(app, async (baseUrl) => {
      // Admin bypasses even huge cost
      const adminAi = await fetch(`${baseUrl}/api/ai-costly`, {
        method: "POST",
        headers: { "x-test-role": "admin" },
      });
      expect(adminAi.status).toBe(200);
      expect(adminAi.headers.get("x-api-quota-limit")).toBe("unlimited");

      const adminStatus = await fetch(`${baseUrl}/api/quota/status`, {
        headers: { "x-test-role": "admin" },
      });
      expect(adminStatus.status).toBe(200);
      const adminJson = await adminStatus.json();
      expect(adminJson.unlimited).toBe(true);
      expect(adminJson.isAdmin).toBe(true);

      // Regular reader hits 429 cleanly when cost exceeds daily limit
      const readerAi = await fetch(`${baseUrl}/api/ai-costly`, { method: "POST" });
      expect(readerAi.status).toBe(429);
      const errBody = await readerAi.json();
      expect(errBody.error).toBe("DAILY_QUOTA_EXCEEDED");
    });
  });
});
