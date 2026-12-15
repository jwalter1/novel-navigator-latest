import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import {
  archiveLiveAssetVersion,
  createArchiveStorageBackend,
  deleteArchivedAssetVersion,
  getArchivePathsForLiveKey,
  isArchivableStageImageKey,
  isArchivedOrInternalAssetKey,
  listAssetVersions,
  restoreArchivedAssetVersion,
  stripEmbeddedImagesFromJson,
} from "../server/stageImageArchive";
import {
  NANO_BANANA_2_IMAGE_MODEL,
  NANO_BANANA_3_IMAGE_MODEL,
  NANO_BANANA_PRO_IMAGE_MODEL,
  resolveGeminiImageModel,
} from "../server/geminiImageHelper";
import {
  STAGE_IMAGE_MODEL_PRESETS,
  buildStyleGuideAssetCatalog,
} from "../src/lib/backgroundHarness";

const tempDirs: string[] = [];

function createTempArchiveEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stage-archive-test-"));
  tempDirs.push(dir);
  const backend = createArchiveStorageBackend({
    getS3Client: () => null,
    getS3Bucket: () => undefined,
    s3LocalDir: dir,
  });
  return { dir, backend };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Stage Image Versioning & Archival System", () => {
  it("separates archive paths cleanly under /_archive/ and excludes archived/internal keys from live catalogs", () => {
    const liveKey = "novels/animal-farm/pages/unabridged/ch1_s0_p0.jpg";
    const paths = getArchivePathsForLiveKey(liveKey);

    expect(paths.archiveDir).toBe("novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0");
    expect(paths.manifestKey).toBe(
      "novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/versions.json",
    );
    expect(isArchivableStageImageKey(liveKey)).toBe(true);
    expect(isArchivedOrInternalAssetKey(liveKey)).toBe(false);
    expect(
      isArchivedOrInternalAssetKey(
        "novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/v0001_1734123456_a1b2.jpg",
      ),
    ).toBe(true);
    expect(isArchivableStageImageKey("novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/v0001.jpg")).toBe(
      false,
    );

    // Style guide catalog must NEVER confuse archived images with active assets
    const catalog = buildStyleGuideAssetCatalog({
      novelId: "animal-farm",
      novelTitle: "Animal Farm",
      assetFilter: "unabridged",
      existingAssets: [
        { key: liveKey, url: `/api/s3/get?key=${encodeURIComponent(liveKey)}` },
        {
          key: "novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/v0001_1734123456_a1b2.jpg",
          url: "/api/s3/get?key=archived",
        },
        {
          key: "novels/animal-farm/pages/unabridged/ch1_s0_p0_hist_12345.jpg",
          url: "/api/s3/get?key=legacy",
        },
      ],
    });
    expect(catalog.filter((c) => Boolean(c.s3Key)).map((c) => c.s3Key)).toEqual([liveKey]);
  });

  it("archives overridden stage images as real binary files (zero base64 in JSON), snapshots layers, and preserves every version on restore", async () => {
    const { dir, backend } = createTempArchiveEnv();
    const liveKey = "novels/animal-farm/pages/unabridged/ch1_s0_p0.jpg";
    const sidecarKey = "novels/animal-farm/pages/unabridged/ch1_s0_p0.json";
    const bgLayerKey = "novels/animal-farm/pages/unabridged/ch1_s0_p0_layers/background.jpg";
    const fgLayerKey = "novels/animal-farm/pages/unabridged/ch1_s0_p0_layers/foreground.png";

    const v1ImageBytes = Buffer.from("FAKE_JPEG_V1_BARN_MOONLIGHT_BYTES");
    const v1BgBytes = Buffer.from("FAKE_BG_LAYER_V1");
    const v1FgBytes = Buffer.from("FAKE_FG_LAYER_V1");

    // Seed initial live stage image + sidecar + layers
    await backend.writeBuffer(liveKey, v1ImageBytes, "image/jpeg");
    await backend.writeBuffer(bgLayerKey, v1BgBytes, "image/jpeg");
    await backend.writeBuffer(fgLayerKey, v1FgBytes, "image/png");
    await backend.writeBuffer(
      sidecarKey,
      Buffer.from(
        JSON.stringify({
          prompt: "Barn interior bathed in warm lantern light",
          model: "gemini-nano-banana-3",
          provider: "gemini",
          locationName: "Manor Farm Barn",
          generatedAt: "2026-12-01T10:00:00.000Z",
          layers: [
            {
              id: "background",
              kind: "background",
              label: "Barn Backdrop",
              s3Key: bgLayerKey,
              assetUrl: `/api/s3/get?key=${encodeURIComponent(bgLayerKey)}`,
              mimeType: "image/jpeg",
              visible: true,
              editCount: 0,
              updatedAt: "2026-12-01T10:00:00.000Z",
            },
            {
              id: "foreground",
              kind: "foreground",
              label: "Old Major",
              s3Key: fgLayerKey,
              assetUrl: `/api/s3/get?key=${encodeURIComponent(fgLayerKey)}`,
              mimeType: "image/png",
              visible: true,
              editCount: 1,
              updatedAt: "2026-12-01T10:00:00.000Z",
            },
          ],
        }),
        "utf-8",
      ),
      "application/json",
    );

    // Identical bytes should NOT spam a duplicate version
    const identicalRes = await archiveLiveAssetVersion(backend, {
      liveKey,
      reason: "overwrite",
      incomingBuffer: v1ImageBytes,
    });
    expect(identicalRes.archived).toBe(false);
    expect(identicalRes.skippedReason).toBe("identical_content");

    // Overwrite with v2 -> archives v1 + layers first!
    const v2ImageBytes = Buffer.from("FAKE_JPEG_V2_BARN_STORMY_BYTES");
    const archiveV1 = await archiveLiveAssetVersion(backend, {
      liveKey,
      reason: "harness-gemini_nano_banana_2",
      incomingBuffer: v2ImageBytes,
    });
    expect(archiveV1.archived).toBe(true);
    expect(archiveV1.version?.versionNumber).toBe(1);
    expect(archiveV1.version?.archivedKey).toContain("/_archive/pages/unabridged/ch1_s0_p0/v0001_");
    expect(archiveV1.version?.layers).toHaveLength(2);

    // Write v2 live image + update live layers
    await backend.writeBuffer(liveKey, v2ImageBytes, "image/jpeg");
    await backend.writeBuffer(fgLayerKey, Buffer.from("FAKE_FG_LAYER_V2"), "image/png");
    await backend.writeBuffer(
      sidecarKey,
      Buffer.from(
        JSON.stringify({
          prompt: "Barn interior with stormy night sky",
          model: "gemini-3.1-flash-lite-image",
          locationName: "Manor Farm Barn",
        }),
        "utf-8",
      ),
      "application/json",
    );

    // Verify manifest JSON exists and contains ZERO embedded base64 blobs
    const manifestPath = path.join(
      dir,
      "novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/versions.json",
    );
    const rawManifestText = fs.readFileSync(manifestPath, "utf-8");
    expect(rawManifestText).not.toContain("data:image/");
    expect(rawManifestText).not.toContain("base64");

    // Restore v1 -> MUST archive v2 first as v0002, then restore v1 + v1 layers to live!
    const restored = await restoreArchivedAssetVersion(backend, {
      liveKey,
      versionId: archiveV1.version!.versionId,
    });
    expect(restored.backupVersion?.versionNumber).toBe(2);
    expect(restored.restoredLayers).toHaveLength(2);

    const liveAfterRestore = await backend.readBuffer(liveKey);
    expect(liveAfterRestore?.buffer.toString("utf-8")).toBe("FAKE_JPEG_V1_BARN_MOONLIGHT_BYTES");

    const fgAfterRestore = await backend.readBuffer(fgLayerKey);
    expect(fgAfterRestore?.buffer.toString("utf-8")).toBe("FAKE_FG_LAYER_V1");

    const backupV2 = await backend.readBuffer(restored.backupVersion!.archivedKey);
    expect(backupV2?.buffer.toString("utf-8")).toBe("FAKE_JPEG_V2_BARN_STORMY_BYTES");

    // Listing should return v2 (newest) and v1 (older)
    const listing = await listAssetVersions(backend, liveKey);
    expect(listing.versions.map((v) => v.versionNumber)).toEqual([2, 1]);

    // Deleting v2 removes both its binary file and manifest entry
    const deleted = await deleteArchivedAssetVersion(backend, {
      liveKey,
      versionId: restored.backupVersion!.versionId,
    });
    expect(deleted.deleted).toBe(true);
    expect(deleted.remainingVersions.map((v) => v.versionNumber)).toEqual([1]);
    expect(await backend.exists(restored.backupVersion!.archivedKey)).toBe(false);
  });

  it("strips any embedded base64 or data-URI blobs from JSON metadata payloads", () => {
    const fakeBlob = "A".repeat(800);
    const cleaned = stripEmbeddedImagesFromJson({
      prompt: "Warm watercolor meadow",
      base64: fakeBlob,
      nested: {
        dataUri: `data:image/jpeg;base64,${fakeBlob}`,
        keepMe: "novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/v0001.jpg",
      },
    });
    expect((cleaned as any).base64).toBeUndefined();
    expect(cleaned.nested.dataUri).toBeUndefined();
    expect(cleaned.nested.keepMe).toBe(
      "novels/animal-farm/_archive/pages/unabridged/ch1_s0_p0/v0001.jpg",
    );
    expect(cleaned.prompt).toBe("Warm watercolor meadow");
  });
});

describe("Nano Banana 2 Preset & Model Resolution", () => {
  it("exposes Nano Banana 2 in STAGE_IMAGE_MODEL_PRESETS with multi-asset style and character grounding", () => {
    const nb2 = STAGE_IMAGE_MODEL_PRESETS.gemini_nano_banana_2;
    expect(nb2).toBeDefined();
    expect(nb2.provider).toBe("gemini");
    expect(nb2.model).toBe("gemini-3.1-flash-lite-image");
    expect(nb2.supportsReferenceGrounding).toBe(true);
    expect(nb2.maxStyleRefs).toBe(4);
    expect(nb2.maxCharacterRefs).toBe(3);
    expect(nb2.supportsContinuityRef).toBe(true);
    expect(nb2.shortLabel).toBe("Nano Banana 2");
  });

  it("resolves Nano Banana 2, Pro, and 3 model aliases accurately", () => {
    expect(resolveGeminiImageModel("nano-banana-2")).toBe(NANO_BANANA_2_IMAGE_MODEL);
    expect(resolveGeminiImageModel("nano-banana-2-lite")).toBe(NANO_BANANA_2_IMAGE_MODEL);
    expect(resolveGeminiImageModel("gemini-nano-banana-2")).toBe(NANO_BANANA_2_IMAGE_MODEL);
    expect(resolveGeminiImageModel("nano-banana-pro")).toBe(NANO_BANANA_PRO_IMAGE_MODEL);
    expect(resolveGeminiImageModel("nano-banana-3")).toBe(NANO_BANANA_3_IMAGE_MODEL);
  });
});
