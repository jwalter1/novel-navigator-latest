import http from "http";
import zlib from "zlib";
import express from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invalidateServerCatalogCache,
  isValidSafeCoverUrl,
  registerStaticCatalogRoutes,
  updateNovelCoverInS3Catalog,
  updateThematicBackgroundsInS3Catalog,
  withCatalogBundleWriteLock,
  type CatalogStoreDeps,
  type CoreCatalogBundlePayload,
  type ThematicCatalogBundlePayload,
} from "../server/catalogStore.ts";
import {
  buildVoiceDesignDescription,
  extractElevenLabsErrorMessage,
  isElevenLabsConcurrencyError,
} from "../server/elevenLabsTtsRoutes.ts";

async function withServer<T>(
  app: express.Express,
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function makeCoreBundle(coverImage = "/covers/hamlet.jpg"): CoreCatalogBundlePayload {
  return {
    version: "2026-01-01T00:00:00.000Z",
    novelsMetadata: [
      {
        id: "hamlet",
        title: "Hamlet",
        author: "William Shakespeare",
        year: "1603",
        description: "Tragedy of the Prince of Denmark.",
        coverImage,
        accentColor: "#c4a77d",
      },
    ],
    novelPageCounts: {},
    novelShortOverviews: {},
    greatestBooksScores: { hamlet: 99 },
    unimportedGreatestBooksScores: {},
    greatestAuthorsScores: {},
  };
}

function makeThemesBundle(): ThematicCatalogBundlePayload {
  return {
    version: "2026-01-01T00:00:00.000Z",
    novelThemes: {
      hamlet: { castle: "/themes/elsinore.jpg" },
    },
  };
}

function toAsyncBody(buf: Buffer): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator]() {
      yield buf;
    },
  };
}

describe("catalogStore serialization, URL validation, and HTTP ETag caching", () => {
  beforeEach(() => {
    invalidateServerCatalogCache();
  });

  it("serializes mutations under withCatalogBundleWriteLock even if an earlier task throws", async () => {
    const order: string[] = [];

    const t1 = withCatalogBundleWriteLock("core", async () => {
      order.push("t1-start");
      await new Promise((r) => setTimeout(r, 20));
      order.push("t1-end");
      return "ok-1";
    });

    const t2 = withCatalogBundleWriteLock("core", async () => {
      order.push("t2-throw");
      throw new Error("boom");
    });

    const t3 = withCatalogBundleWriteLock("core", async () => {
      order.push("t3-start");
      order.push("t3-end");
      return "ok-3";
    });

    await expect(t1).resolves.toBe("ok-1");
    await expect(t2).rejects.toThrow("boom");
    await expect(t3).resolves.toBe("ok-3");
    expect(order).toEqual(["t1-start", "t1-end", "t2-throw", "t3-start", "t3-end"]);
  });

  it("validates safe cover URLs and rejects protocol-relative or script URLs", () => {
    expect(isValidSafeCoverUrl("/covers/hamlet.jpg")).toBe(true);
    expect(isValidSafeCoverUrl("https://cdn.example.com/covers/hamlet.jpg")).toBe(true);
    expect(isValidSafeCoverUrl("//evil.example.com/cover.jpg")).toBe(false);
    expect(isValidSafeCoverUrl("javascript:alert(1)")).toBe(false);
    expect(isValidSafeCoverUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isValidSafeCoverUrl("   ")).toBe(false);
  });

  it("coalesces concurrent S3 loads, serves ETag/304, and sets no-store on ?refresh=1", async () => {
    let s3GetCount = 0;
    const coreGz = zlib.gzipSync(Buffer.from(JSON.stringify(makeCoreBundle()), "utf8"));

    const fakeS3 = {
      send: vi.fn(async () => {
        s3GetCount += 1;
        await new Promise((r) => setTimeout(r, 15));
        return { Body: toAsyncBody(coreGz) };
      }),
    };

    const deps: CatalogStoreDeps = {
      getS3Client: () => fakeS3 as any,
      getS3Bucket: () => "test-bucket",
      onCoreCatalogLoaded: vi.fn(),
    };

    const app = express();
    registerStaticCatalogRoutes(app, deps);

    await withServer(app, async (baseUrl) => {
      // Two concurrent misses should coalesce into 1 S3 GetObject call
      const [res1, res2] = await Promise.all([
        fetch(`${baseUrl}/api/catalog/core`),
        fetch(`${baseUrl}/api/catalog/core`),
      ]);
      expect(res1.status).toBe(200);
      expect(res2.status).toBe(200);
      expect(s3GetCount).toBe(1);

      const etag = res1.headers.get("etag");
      expect(etag).toBeTruthy();
      expect(res1.headers.get("cache-control")).toContain("stale-while-revalidate=86400");

      // Matching If-None-Match returns 304 without re-hitting S3
      const res304 = await fetch(`${baseUrl}/api/catalog/core`, {
        headers: { "If-None-Match": etag! },
      });
      expect(res304.status).toBe(304);
      expect(s3GetCount).toBe(1);

      // ?refresh=1 bypasses TTL and sets Cache-Control: no-store
      const resRefresh = await fetch(`${baseUrl}/api/catalog/core?refresh=1`, {
        headers: { "If-None-Match": etag! },
      });
      expect(resRefresh.status).toBe(200);
      expect(resRefresh.headers.get("cache-control")).toBe("no-store");
      expect(s3GetCount).toBe(2);
    });
  });

  it("updates cover and thematic backgrounds in S3 under write lock with strict input validation", async () => {
    const store = new Map<string, Buffer>([
      [
        "catalog-data/core-catalog.json.gz",
        zlib.gzipSync(Buffer.from(JSON.stringify(makeCoreBundle()), "utf8")),
      ],
      [
        "catalog-data/thematic-backgrounds.json.gz",
        zlib.gzipSync(Buffer.from(JSON.stringify(makeThemesBundle()), "utf8")),
      ],
    ]);

    const fakeS3 = {
      send: vi.fn(async (cmd: any) => {
        const key = cmd.input.Key as string;
        if (cmd.constructor.name === "PutObjectCommand") {
          store.set(key, Buffer.from(cmd.input.Body));
          return {};
        }
        const buf = store.get(key);
        if (!buf) throw new Error(`Missing key ${key}`);
        return { Body: toAsyncBody(buf) };
      }),
    };

    const deps: CatalogStoreDeps = {
      getS3Client: () => fakeS3 as any,
      getS3Bucket: () => "test-bucket",
    };

    await expect(
      updateNovelCoverInS3Catalog("../bad", "/covers/x.jpg", deps),
    ).rejects.toThrow("Invalid novelId");
    await expect(
      updateNovelCoverInS3Catalog("hamlet", "javascript:evil()", deps),
    ).rejects.toThrow("Invalid coverUrl");

    const coverResult = await updateNovelCoverInS3Catalog(
      "hamlet",
      "/covers/hamlet-v2.jpg",
      deps,
    );
    expect(coverResult.updated).toBe(true);
    expect(coverResult.novel?.coverImage).toBe("/covers/hamlet-v2.jpg");

    const themeResult = await updateThematicBackgroundsInS3Catalog(
      "hamlet",
      {
        "valid_scene": "/themes/ghost-parapet.jpg",
        "bad key with spaces": "/themes/ignored.jpg",
        "unsafe_url": "javascript:alert(1)",
      },
      deps,
    );
    expect(themeResult).toEqual({ updated: true, keyCount: 1 });
  });
});

describe("elevenLabsTtsRoutes pure helpers", () => {
  it("detects ElevenLabs 400/429 concurrency saturation errors accurately", () => {
    expect(
      isElevenLabsConcurrencyError(429, {
        detail: { status: "too_many_concurrent_requests", message: "Limit hit" },
      }),
    ).toBe(true);
    expect(
      isElevenLabsConcurrencyError(400, {
        message: "Too many concurrent requests for this plan",
      }),
    ).toBe(true);
    expect(
      isElevenLabsConcurrencyError(500, {
        detail: { status: "too_many_concurrent_requests" },
      }),
    ).toBe(false);
    expect(isElevenLabsConcurrencyError(429, { detail: { status: "quota_exceeded" } })).toBe(
      false,
    );
  });

  it("builds deduplicated voice design descriptions with accent strength tiers", () => {
    expect(
      buildVoiceDesignDescription("A resonant theatrical narrator.", {
        age: "old",
        gender: "male",
        accent: "British",
        accentStrength: 1.8,
      }),
    ).toBe("A resonant theatrical narrator (older, male, strong british accent)");

    // Avoid duplicating traits already mentioned in the prompt
    expect(
      buildVoiceDesignDescription("An elderly female voice with a gentle British lilt.", {
        age: "old",
        gender: "female",
        accent: "British",
        accentStrength: 0.4,
      }),
    ).toBe("An elderly female voice with a gentle British lilt.");
  });

  it("extracts readable ElevenLabs error messages across payload formats", () => {
    expect(
      extractElevenLabsErrorMessage({ detail: { message: "Voice not found" } }, "fallback"),
    ).toBe("Voice not found");
    expect(extractElevenLabsErrorMessage({ detail: "Bad request" }, "fallback")).toBe(
      "Bad request",
    );
    expect(
      extractElevenLabsErrorMessage(
        { detail: [{ msg: "text too short" }, { msg: "invalid voice" }] },
        "fallback",
      ),
    ).toBe("text too short; invalid voice");
    expect(extractElevenLabsErrorMessage({}, "Custom fallback")).toBe("Custom fallback");
  });
});
