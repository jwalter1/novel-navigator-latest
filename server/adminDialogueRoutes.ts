import crypto from "crypto";
import fs from "fs";
import path from "path";
import zlib from "zlib";
import type express from "express";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import {
  loadCatalogBundleFromS3,
  withCatalogBundleWriteLock,
  writeCatalogBundleToS3,
  type CatalogStoreDeps,
} from "./catalogStore.ts";
import type { BookVersion, Chapter, Character, DialogueLine } from "../src/types.ts";

const SAFE_NOVEL_ID_RE = /^[a-z0-9-]+$/i;
const MAX_DIALOGUE_TEXT_LENGTH = 10_000;
const MAX_EMOTION_LENGTH = 120;

export interface AdminDialogueRoutesDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  invalidateS3NovelDataCache: (keyOrPrefix: string) => void;
  catalogDeps?: CatalogStoreDeps;
}

export interface DialogueBlockCorrectionInput {
  chapterIndex: unknown;
  sceneIndex: unknown;
  dialogueIndex: unknown;
  characterId?: unknown;
  text: unknown;
  emotion?: unknown;
  modernText?: unknown;
}

export interface DialogueBlockCorrectionResult {
  updatedChapters: Chapter[];
  updatedLine: DialogueLine;
  previousLine: DialogueLine;
}

export interface DialogueBlockBatchItemResult {
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  updatedLine: DialogueLine;
  previousLine: DialogueLine;
}

export interface DialogueBlockBatchCorrectionResult {
  updatedChapters: Chapter[];
  applied: DialogueBlockBatchItemResult[];
}

export class DialogueCorrectionValidationError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parseNonNegativeInt(value: unknown, fieldName: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new DialogueCorrectionValidationError(
      400,
      "INVALID_INDEX",
      `${fieldName} must be a non-negative integer.`,
    );
  }
  return value;
}

/**
 * Pure, deterministic helper that validates and applies an admin correction /
 * character reassignment to a single dialogue block inside a novel's chapters array.
 */
export function applyDialogueBlockCorrection(
  chapters: Chapter[],
  characters: Record<string, Character> | null,
  input: DialogueBlockCorrectionInput,
): DialogueBlockCorrectionResult {
  if (!Array.isArray(chapters) || chapters.length === 0) {
    throw new DialogueCorrectionValidationError(
      404,
      "CHAPTERS_NOT_FOUND",
      "Novel chapters could not be loaded.",
    );
  }

  const chapterIndex = parseNonNegativeInt(input.chapterIndex, "chapterIndex");
  const sceneIndex = parseNonNegativeInt(input.sceneIndex, "sceneIndex");
  const dialogueIndex = parseNonNegativeInt(input.dialogueIndex, "dialogueIndex");

  const chapter = chapters[chapterIndex];
  if (!chapter || !Array.isArray(chapter.scenes)) {
    throw new DialogueCorrectionValidationError(
      404,
      "CHAPTER_OUT_OF_RANGE",
      `Chapter index ${chapterIndex} does not exist.`,
    );
  }

  const scene = chapter.scenes[sceneIndex];
  if (!scene || !Array.isArray(scene.dialogue)) {
    throw new DialogueCorrectionValidationError(
      404,
      "SCENE_OUT_OF_RANGE",
      `Scene index ${sceneIndex} does not exist in chapter ${chapterIndex}.`,
    );
  }

  const existingLine = scene.dialogue[dialogueIndex];
  if (!existingLine || typeof existingLine !== "object") {
    throw new DialogueCorrectionValidationError(
      404,
      "DIALOGUE_OUT_OF_RANGE",
      `Dialogue index ${dialogueIndex} does not exist in chapter ${chapterIndex}, scene ${sceneIndex}.`,
    );
  }

  if (typeof input.text !== "string") {
    throw new DialogueCorrectionValidationError(
      400,
      "INVALID_TEXT",
      "Dialogue text must be a string.",
    );
  }
  const cleanedText = input.text.trim();
  if (!cleanedText) {
    throw new DialogueCorrectionValidationError(
      400,
      "EMPTY_TEXT",
      "Dialogue text cannot be empty.",
    );
  }
  if (cleanedText.length > MAX_DIALOGUE_TEXT_LENGTH) {
    throw new DialogueCorrectionValidationError(
      400,
      "TEXT_TOO_LONG",
      `Dialogue text cannot exceed ${MAX_DIALOGUE_TEXT_LENGTH} characters.`,
    );
  }

  // Resolve speaker assignment: null / "" / "narrator" => Narrator (omit characterId)
  let nextCharacterId: string | undefined;
  if (
    input.characterId === undefined ||
    input.characterId === null ||
    (typeof input.characterId === "string" &&
      (input.characterId.trim() === "" ||
        input.characterId.trim().toLowerCase() === "narrator"))
  ) {
    nextCharacterId = undefined;
  } else if (typeof input.characterId === "string") {
    const trimmedCharId = input.characterId.trim();
    if (characters && !(trimmedCharId in characters)) {
      throw new DialogueCorrectionValidationError(
        400,
        "INVALID_CHARACTER_ID",
        `Character "${trimmedCharId}" was not found in this book's cast.`,
      );
    }
    nextCharacterId = trimmedCharId;
  } else {
    throw new DialogueCorrectionValidationError(
      400,
      "INVALID_CHARACTER_ID",
      "characterId must be a string or null.",
    );
  }

  const nextLine: DialogueLine = { ...existingLine, text: cleanedText };
  if (nextCharacterId) {
    nextLine.characterId = nextCharacterId;
  } else {
    delete nextLine.characterId;
  }

  if (input.emotion !== undefined) {
    if (input.emotion === null || input.emotion === "") {
      delete nextLine.emotion;
    } else if (typeof input.emotion === "string") {
      const cleanedEmotion = input.emotion.trim().slice(0, MAX_EMOTION_LENGTH);
      if (cleanedEmotion) {
        nextLine.emotion = cleanedEmotion;
      } else {
        delete nextLine.emotion;
      }
    } else {
      throw new DialogueCorrectionValidationError(
        400,
        "INVALID_EMOTION",
        "emotion must be a string or null.",
      );
    }
  }

  if (input.modernText !== undefined) {
    if (input.modernText === null || input.modernText === "") {
      delete nextLine.modernText;
    } else if (typeof input.modernText === "string") {
      const cleanedModern = input.modernText.trim();
      if (cleanedModern.length > MAX_DIALOGUE_TEXT_LENGTH) {
        throw new DialogueCorrectionValidationError(
          400,
          "MODERN_TEXT_TOO_LONG",
          `modernText cannot exceed ${MAX_DIALOGUE_TEXT_LENGTH} characters.`,
        );
      }
      if (cleanedModern) {
        nextLine.modernText = cleanedModern;
      } else {
        delete nextLine.modernText;
      }
    } else {
      throw new DialogueCorrectionValidationError(
        400,
        "INVALID_MODERN_TEXT",
        "modernText must be a string or null.",
      );
    }
  }

  const updatedDialogue = scene.dialogue.slice();
  updatedDialogue[dialogueIndex] = nextLine;

  const updatedScenes = chapter.scenes.slice();
  updatedScenes[sceneIndex] = { ...scene, dialogue: updatedDialogue };

  const updatedChapters = chapters.slice();
  updatedChapters[chapterIndex] = { ...chapter, scenes: updatedScenes };

  return {
    updatedChapters,
    updatedLine: nextLine,
    previousLine: existingLine,
  };
}

/**
 * Pure, atomic batch helper that validates and applies multiple dialogue block
 * corrections in order without mutating the input chapters array.
 */
export function applyDialogueBlockCorrectionsBatch(
  chapters: Chapter[],
  characters: Record<string, Character> | null,
  edits: DialogueBlockCorrectionInput[],
): DialogueBlockBatchCorrectionResult {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new DialogueCorrectionValidationError(
      400,
      "EMPTY_EDITS",
      "At least one dialogue edit is required.",
    );
  }
  if (edits.length > 500) {
    throw new DialogueCorrectionValidationError(
      400,
      "TOO_MANY_EDITS",
      "A single commit cannot exceed 500 dialogue edits.",
    );
  }

  let workingChapters = chapters;
  const applied: DialogueBlockBatchItemResult[] = [];
  for (const edit of edits) {
    const res = applyDialogueBlockCorrection(workingChapters, characters, edit);
    workingChapters = res.updatedChapters;
    applied.push({
      chapterIndex: edit.chapterIndex as number,
      sceneIndex: edit.sceneIndex as number,
      dialogueIndex: edit.dialogueIndex as number,
      updatedLine: res.updatedLine,
      previousLine: res.previousLine,
    });
  }

  return {
    updatedChapters: workingChapters,
    applied,
  };
}

async function readStreamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof body === "string") return Buffer.from(body, "utf8");
  if (
    typeof (body as { transformToByteArray?: () => Promise<Uint8Array> })
      .transformToByteArray === "function"
  ) {
    const arr = await (
      body as { transformToByteArray: () => Promise<Uint8Array> }
    ).transformToByteArray();
    return Buffer.from(arr);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | Buffer | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function loadNovelJsonFile<T>(
  deps: AdminDialogueRoutesDeps,
  novelId: string,
  fileName: string,
): Promise<{ data: T | null; localRawPath?: string; localGzPath?: string }> {
  const baseDir = path.join(process.cwd(), "data", "novels", novelId);
  const rawPath = path.join(baseDir, fileName);
  const gzPath = `${rawPath}.gz`;

  if (fs.existsSync(rawPath)) {
    const parsed = JSON.parse(fs.readFileSync(rawPath, "utf8")) as T;
    return { data: parsed, localRawPath: rawPath };
  }
  if (fs.existsSync(gzPath)) {
    const gzBuf = fs.readFileSync(gzPath);
    const parsed = JSON.parse(zlib.gunzipSync(gzBuf).toString("utf8")) as T;
    return { data: parsed, localGzPath: gzPath };
  }

  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3Client && bucket) {
    const s3Key = `novel-data/${novelId}/${fileName}.gz`;
    try {
      const resp = await s3Client.send(
        new GetObjectCommand({ Bucket: bucket, Key: s3Key }),
      );
      const buf = await readStreamToBuffer(resp.Body);
      if (buf.length > 0) {
        const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
        const jsonStr = isGzip
          ? zlib.gunzipSync(buf).toString("utf8")
          : buf.toString("utf8");
        return { data: JSON.parse(jsonStr) as T };
      }
    } catch (err: any) {
      if (err?.name !== "NoSuchKey" && err?.$metadata?.httpStatusCode !== 404) {
        throw err;
      }
    }
  }

  return { data: null };
}

async function bumpCatalogEditionHash(
  deps: AdminDialogueRoutesDeps,
  novelId: string,
  version: BookVersion,
  contentHash: string,
): Promise<void> {
  if (!deps.catalogDeps) return;
  try {
    await withCatalogBundleWriteLock("core", async () => {
      const loaded = await loadCatalogBundleFromS3("core", deps.catalogDeps!);
      if (!loaded?.payload?.novelPageCounts) return;
      const existing = loaded.payload.novelPageCounts[novelId];
      if (!existing) return;
      const hashField = version === "unabridged" ? "unabridgedHash" : "abridgedHash";
      if (existing[hashField] === contentHash) return;
      loaded.payload.novelPageCounts[novelId] = {
        ...existing,
        [hashField]: contentHash,
      };
      await writeCatalogBundleToS3("core", loaded.payload, deps.catalogDeps!);
    });
  } catch (err) {
    console.warn(
      `[AdminDialogue] Non-fatal: could not bump catalog hash for ${novelId} (${version}):`,
      err,
    );
  }
}

/**
 * Registers admin routes for correcting and reassigning dialogue blocks.
 * Must be registered AFTER `app.use("/api/admin", requireAdminMiddleware)`.
 */
export function registerAdminDialogueRoutes(
  app: express.Express,
  deps: AdminDialogueRoutesDeps,
): void {
  app.patch("/api/admin/novels/:novelId/dialogue", async (req, res) => {
    const { novelId } = req.params;
    if (!SAFE_NOVEL_ID_RE.test(novelId)) {
      return res.status(400).json({
        error: "INVALID_NOVEL_ID",
        message: "Invalid novelId parameter.",
      });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const rawVersion = body.version;
    if (rawVersion !== "abridged" && rawVersion !== "unabridged") {
      return res.status(400).json({
        error: "INVALID_VERSION",
        message: 'version must be "abridged" or "unabridged".',
      });
    }
    const version: BookVersion = rawVersion;
    const editionFile = version === "unabridged" ? "unabridged.json" : "abridged.json";

    try {
      const [chaptersLoad, charactersLoad] = await Promise.all([
        loadNovelJsonFile<Chapter[]>(deps, novelId, editionFile),
        loadNovelJsonFile<Record<string, Character>>(deps, novelId, "characters.json"),
      ]);

      if (!chaptersLoad.data) {
        return res.status(404).json({
          error: "EDITION_NOT_FOUND",
          message: `Could not find ${editionFile} for "${novelId}".`,
        });
      }

      const rawEdits: DialogueBlockCorrectionInput[] = Array.isArray(body.edits)
        ? body.edits
        : [
            {
              chapterIndex: body.chapterIndex,
              sceneIndex: body.sceneIndex,
              dialogueIndex: body.dialogueIndex,
              characterId: body.characterId,
              text: body.text,
              emotion: body.emotion,
              modernText: body.modernText,
            },
          ];

      const { updatedChapters, applied } = applyDialogueBlockCorrectionsBatch(
        chaptersLoad.data,
        charactersLoad.data,
        rawEdits,
      );

      const serializedJson = JSON.stringify(updatedChapters);
      const gzBuffer = zlib.gzipSync(Buffer.from(serializedJson, "utf8"), {
        level: 9,
      });
      const contentHash = crypto
        .createHash("sha256")
        .update(gzBuffer)
        .digest("hex")
        .slice(0, 12);

      const persistedTo: string[] = [];

      // Persist to S3 if configured
      const s3Client = deps.getS3Client();
      const bucket = deps.getS3Bucket();
      if (s3Client && bucket) {
        const s3Key = `novel-data/${novelId}/${editionFile}.gz`;
        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: s3Key,
            Body: gzBuffer,
            ContentType: "application/json; charset=utf-8",
            ContentEncoding: "gzip",
            CacheControl: "public, max-age=86400",
          }),
        );
        persistedTo.push("s3");
      }

      // Update local disk file if present (or if S3 is not configured)
      if (chaptersLoad.localRawPath) {
        fs.writeFileSync(chaptersLoad.localRawPath, serializedJson, "utf8");
        persistedTo.push("local-json");
      }
      if (chaptersLoad.localGzPath || persistedTo.length === 0) {
        const targetGzPath =
          chaptersLoad.localGzPath ||
          path.join(process.cwd(), "data", "novels", novelId, `${editionFile}.gz`);
        fs.mkdirSync(path.dirname(targetGzPath), { recursive: true });
        fs.writeFileSync(targetGzPath, gzBuffer);
        persistedTo.push("local-gz");
      }

      deps.invalidateS3NovelDataCache(`novel-data/${novelId}/`);
      await bumpCatalogEditionHash(deps, novelId, version, contentHash);

      const lastApplied = applied[applied.length - 1];
      console.log(
        `[AdminDialogue] Committed ${applied.length} edit(s) to ${novelId} (${version}) [${persistedTo.join(", ")}] by ${req.authUser?.email || req.authUser?.uid || "admin"}`,
      );

      return res.status(200).json({
        success: true,
        novelId,
        version,
        appliedCount: applied.length,
        edits: applied.map((item) => ({
          chapterIndex: item.chapterIndex,
          sceneIndex: item.sceneIndex,
          dialogueIndex: item.dialogueIndex,
          dialogue: item.updatedLine,
        })),
        // Backwards-compatible single-edit fields
        chapterIndex: lastApplied.chapterIndex,
        sceneIndex: lastApplied.sceneIndex,
        dialogueIndex: lastApplied.dialogueIndex,
        dialogue: lastApplied.updatedLine,
        contentHash,
        persistedTo,
      });
    } catch (err: any) {
      if (err instanceof DialogueCorrectionValidationError) {
        return res.status(err.status).json({
          error: err.code,
          message: err.message,
        });
      }
      console.error(`[AdminDialogue] Failed to update ${novelId} (${version}):`, err);
      return res.status(500).json({
        error: "DIALOGUE_UPDATE_FAILED",
        message: err?.message || "Failed to save dialogue correction.",
      });
    }
  });
}
