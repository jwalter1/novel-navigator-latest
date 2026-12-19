import fs from "fs";
import path from "path";
import zlib from "zlib";
import type { Express } from "express";
import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { ThinkingLevel, Type, type GoogleGenAI } from "@google/genai";
import { sanitizeVisualPrompt } from "../src/lib/visualPromptSanitizer.ts";
import { prepareRuntimeChapters } from "../src/lib/progressChecksums.ts";
import {
  normalizeOpenLibraryWorkId,
  normalizeWikidataId,
} from "../src/lib/workAuthorityId.ts";
import type { NovelMetadata } from "../src/types.ts";
import {
  matchQuotesByEmbeddings,
  retrieveCandidatePassagesByEmbeddings,
} from "../src/db/semanticSearch.ts";
import { withApiCostContext } from "./apiCostTracker.ts";
import {
  getServerCatalogNovelById,
  type CatalogStoreDeps,
} from "./catalogStore.ts";
import { loadImportedCatalogNovelsFromS3 } from "./importedCatalogManifest.ts";
import {
  appendDiscoveredRelatedBooksToCache,
  type RelatedBooksDeps,
} from "./geminiRelatedBooks.ts";
import { getOrDiscoverValidatedHighlights } from "./geminiHighlightsDiscovery.ts";
import { formatGeminiRouteError, withGeminiRetry } from "./geminiRouteUtils.ts";
import {
  buildValidatedVocabAiCacheKey,
  lookupServerVocabAiCache,
  mergeServerVocabAiCache,
  readPersistentJsonCache,
  sanitizeCacheSlug,
  sha256CacheHash,
  writePersistentJsonCache,
} from "./s3AssetCache.ts";
import {
  analyzeChapterBackgroundTransitions,
  craftPlotFocusedBeatPrompt,
  type ActiveVisualState,
  type BackgroundPacingMode,
  type BackgroundVisualKind,
  type CharacterVisualGuide,
  type KnownLocationState,
  type StoryPageInput,
} from "./backgroundTransitionDirector.ts";

export interface ReaderAiRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
  rootDir: string;
  staticCatalogDeps: CatalogStoreDeps;
  relatedBooksDeps: RelatedBooksDeps;
  getCachedS3NovelData: (key: string) => { gzBuffer: Buffer } | null;
  setCachedS3NovelData: (key: string, gzBuffer: Buffer) => void;
  withS3GetSlot: <T>(operation: () => Promise<T>) => Promise<T>;
  sendS3WithRetry: <T>(operation: () => Promise<T>, maxAttempts?: number) => Promise<T>;
}

interface CachedAuthorWork {
  title: string;
  year: string;
  genre: string;
  notes: string;
  greatestBooksScore?: number;
}

interface CachedAuthorEntry {
  canonicalAuthor: string;
  works: CachedAuthorWork[];
  updatedAt: number;
  schemaVersion: number;
}

const AUTHOR_WORKS_SCHEMA_VERSION = 2;
const AUTHOR_WORKS_CACHE_MAX_ENTRIES = 500;

export const ALLOWED_IMPORT_QUEUE_GENRES = [
  "Adventure",
  "Coming-of-Age",
  "Drama",
  "Dystopian",
  "Epic",
  "Expressionist",
  "Fantasy",
  "Folklore",
  "Gothic Fiction",
  "Historical Fiction",
  "Literary Fiction",
  "Modernist",
  "Mystery",
  "Mythology",
  "Nonfiction",
  "Philosophical Fiction",
  "Philosophy",
  "Political Science",
  "Psychological Fiction",
  "Religious",
  "Romance",
  "Russian Literature",
  "Satire",
  "Science Fiction",
  "Tragedy",
];
const ALLOWED_IMPORT_QUEUE_GENRE_SET = new Set(ALLOWED_IMPORT_QUEUE_GENRES);

export function normalizeAuthorCacheKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Registers reader-facing Gemini AI & discovery routes:
 * - `POST /api/companion`
 * - `POST /api/distill-visual-prompt`
 * - `POST /api/chat`
 * - `POST /api/vocabulary/curate`
 * - `POST /api/related-books/discover`
 * - `POST /api/highlights/discover-popular`
 * - `POST /api/import-queue/author-works`
 *
 * IMPORTANT: Must be registered AFTER `requireAdminMiddleware` on
 * `/api/distill-visual-prompt` and `enforceApiQuota("ai", ...)` on reader routes.
 */
export function registerReaderAiRoutes(
  app: Express,
  deps: ReaderAiRoutesDeps,
): void {
  const {
    getGenAI,
    getS3Client,
    getS3Bucket,
    rootDir,
    staticCatalogDeps,
    relatedBooksDeps,
    getCachedS3NovelData,
    setCachedS3NovelData,
    withS3GetSlot,
    sendS3WithRetry,
  } = deps;

  // Companion Insights Route (with persistent S3 + memory cache)
  app.post("/api/companion", async (req, res) => {
    const rawPrompt = typeof req.body?.prompt === "string" ? req.body.prompt : "";
    const prompt = rawPrompt.trim();
    if (!prompt) {
      return res.status(400).json({ error: "Missing prompt" });
    }
    if (prompt.length > 12000) {
      return res.status(400).json({ error: "Prompt is too long" });
    }

    const rawNovelId =
      typeof req.body?.novelId === "string" ? req.body.novelId.trim().toLowerCase() : "";
    const safeNovelScope = /^[a-z0-9-]{1,100}$/.test(rawNovelId) ? rawNovelId : "general";
    const forceRefresh = Boolean(req.body?.forceRefresh) && Boolean(req.authUser?.isAdmin);

    const normalizedPromptForCache = prompt.replace(/\s+/g, " ").trim();
    const companionCacheKey = `reference-cache/companion/${safeNovelScope}/${sha256CacheHash(normalizedPromptForCache, 32)}.json`;

    try {
      if (!forceRefresh) {
        const cached = await readPersistentJsonCache<{ text?: string }>({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: companionCacheKey,
        });
        if (cached && typeof cached.text === "string" && cached.text.trim()) {
          return res.json({ success: true, text: cached.text, cached: true });
        }
      }

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      console.log("[Server Companion] Generating companion insights...");
      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-helium",
          contents: prompt,
        }),
      );

      const text = (response.text || "").trim();
      if (!text) {
        throw new Error("Empty companion response returned from Gemini.");
      }

      void writePersistentJsonCache({
        s3Client: getS3Client(),
        bucket: getS3Bucket(),
        key: companionCacheKey,
        data: {
          version: 1,
          novelId: safeNovelScope,
          text,
        },
      }).catch((err) => {
        console.warn("[Server Companion] Background cache write failed:", err);
      });

      res.json({ success: true, text, cached: false });
    } catch (error: any) {
      console.error("Companion failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to generate companion insights",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Distill Literary Scene Text into Concrete Visual Image Prompt
  app.post("/api/distill-visual-prompt", async (req, res) => {
    const {
      novelTitle,
      author,
      chapterTitle,
      sceneTitle,
      sceneDescription,
      focusText,
      passageText,
      stylePrompt,
      scope,
    } = req.body || {};

    if (!novelTitle && !passageText && !sceneDescription) {
      return res.status(400).json({ error: "Missing scene context" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      const safeNovelTitle = sanitizeVisualPrompt(novelTitle || "a literary work");
      const safeAuthorPhrase = author ? ` by ${sanitizeVisualPrompt(author)}` : "";
      const safeChapterTitle = sanitizeVisualPrompt(chapterTitle || "");
      const safeSceneTitle = sanitizeVisualPrompt(sceneTitle || "");
      const safeSceneDescription = sanitizeVisualPrompt(sceneDescription || "");
      const safeFocusText = sanitizeVisualPrompt(focusText || "");
      const safePassageText = sanitizeVisualPrompt(passageText || "");
      const safeStylePrompt = sanitizeVisualPrompt(stylePrompt || "");

      const instruction = `You are a visual director converting a specific passage from "${safeNovelTitle}"${safeAuthorPhrase} into a concrete background illustration prompt for an image generation model.

CRITICAL RULES:
1. Base the physical setting, room or exterior location, architecture, objects, lighting, time of day, weather, and props STRICTLY on the provided Scene Description and Passage Text below.
2. NEVER default to an exterior village or snowy outdoor landscape if the passage takes place indoors (for example: inside a tavern barroom, a cramped bedroom, a wooden cottage parlor, a steaming bathhouse kitchen, a crowded file-filled office, a cold schoolroom, or a narrow corridor). Only include snow or exteriors if this specific passage takes place outdoors or is seen through a window described in the text.
3. Translate spoken dialogue or abstract narration into what is physically visible in that exact room or environment at that moment.
4. Preserve visual continuity with the Style Aesthetic notes WITHOUT letting the style notes contradict the scene's actual indoor/outdoor location.
5. Output ONLY a vivid, cohesive 2 to 3 sentence visual prompt (under 95 words) using purely descriptive visual terms rather than copyrighted proper names. Do NOT include quotes, markdown, labels, speech bubbles, text overlays, or watermarks.`;

      const userContent = `Scope: ${scope || "scene"}
Chapter: ${safeChapterTitle}
Scene Title: ${safeSceneTitle}
Scene Setting Description: ${safeSceneDescription || "None provided"}
${safeFocusText ? `Primary Passage Focus:\n${safeFocusText}\n` : ""}
Full Scene Excerpt:
${safePassageText || "None provided"}

Art Style & Palette Aesthetic:
${safeStylePrompt || "Atmospheric painterly realism, evocative lighting."}`;

      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-helium",
          contents: userContent,
          config: {
            systemInstruction: instruction,
          },
        }),
      );

      const distilled = sanitizeVisualPrompt((response.text || "").trim());
      if (!distilled) {
        throw new Error("Empty prompt returned from Gemini");
      }

      res.json({ success: true, prompt: distilled });
    } catch (error: any) {
      console.error("[Server VisualPrompt] Failed:", error?.message || error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to distill visual prompt",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Analyze sequential story pages to detect setting, time/weather, and dramatic action transitions
  app.post("/api/analyze-background-transitions", async (req, res) => {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, any>;
    const rawPages = Array.isArray(body.pages) ? body.pages : [];
    if (rawPages.length === 0) {
      return res.status(400).json({ error: "Missing pages array" });
    }
    if (rawPages.length > 250) {
      return res.status(400).json({
        error: "Too many pages in a single analysis request (max 250 per chapter call)",
      });
    }

    const rawPacing = String(body.pacing || "balanced").trim().toLowerCase();
    const pacing: BackgroundPacingMode =
      rawPacing === "focused" || rawPacing === "cinematic" || rawPacing === "per_page"
        ? rawPacing
        : "balanced";
    const allowLocationReuse = pacing === "per_page" ? false : body.allowLocationReuse !== false;
    const illustrateActionScenes = body.illustrateActionScenes !== false;

    const characterVisualGuides: CharacterVisualGuide[] = Array.isArray(
      body.characterVisualGuides,
    )
      ? body.characterVisualGuides
          .filter(
            (c: any) =>
              c &&
              typeof c.name === "string" &&
              c.name.trim() &&
              typeof c.description === "string" &&
              c.description.trim(),
          )
          .slice(0, 24)
          .map((c: any, idx: number) => ({
            id: String(c.id || `char-${idx}`).slice(0, 80),
            name: String(c.name).trim().slice(0, 80),
            description: String(c.description).trim().slice(0, 240),
          }))
      : [];

    const sanitizedPages: StoryPageInput[] = rawPages.map((p: any, idx: number) => ({
      index: Number.isInteger(Number(p?.index)) ? Number(p.index) : idx,
      chapterIndex: Number.isInteger(Number(p?.chapterIndex)) ? Number(p.chapterIndex) : 0,
      sceneIndex: Number.isInteger(Number(p?.sceneIndex)) ? Number(p.sceneIndex) : 0,
      pageIndex: Number.isInteger(Number(p?.pageIndex)) ? Number(p.pageIndex) : 0,
      sceneId: String(p?.sceneId || `scene-${idx}`).slice(0, 120),
      sceneTitle: String(p?.sceneTitle || "").slice(0, 160),
      backgroundDescription:
        typeof p?.backgroundDescription === "string"
          ? p.backgroundDescription.slice(0, 500)
          : undefined,
      speaker: typeof p?.speaker === "string" ? p.speaker.slice(0, 80) : undefined,
      text: String(p?.text || "").slice(0, 1200),
      isIntroScene: Boolean(p?.isIntroScene),
    }));

    const initialActiveState: ActiveVisualState | null =
      body.initialActiveState && typeof body.initialActiveState === "object"
        ? {
            settingKey: String(body.initialActiveState.settingKey || "").slice(0, 80),
            locationName: String(body.initialActiveState.locationName || "").slice(0, 120),
            visualKind:
              body.initialActiveState.visualKind === "action_illustration"
                ? "action_illustration"
                : "environment",
            indoorOutdoor:
              body.initialActiveState.indoorOutdoor === "indoor" ||
              body.initialActiveState.indoorOutdoor === "outdoor"
                ? body.initialActiveState.indoorOutdoor
                : "mixed",
            timeOfDay: String(body.initialActiveState.timeOfDay || "unspecified").slice(0, 60),
            visualSummary: String(body.initialActiveState.visualSummary || "").slice(0, 240),
            anchorPageKey:
              typeof body.initialActiveState.anchorPageKey === "string"
                ? body.initialActiveState.anchorPageKey.slice(0, 120)
                : undefined,
            activeLayers: Array.isArray(body.initialActiveState.activeLayers)
              ? body.initialActiveState.activeLayers
                  .filter((l: any) => l && typeof l.id === "string" && l.id.trim())
                  .slice(0, 8)
                  .map((l: any) => ({
                    id: String(l.id).trim().slice(0, 40),
                    kind:
                      l.kind === "background" ||
                      l.kind === "foreground" ||
                      l.kind === "object" ||
                      l.kind === "text"
                        ? l.kind
                        : "object",
                    label: String(l.label || l.id).trim().slice(0, 80),
                  }))
              : undefined,
          }
        : null;

    const progressiveLayering = Boolean(body.progressiveLayering);
    const recyclePreGeneratedAssets = Boolean(body.recyclePreGeneratedAssets);
    const rewindDirection =
      typeof body.rewindDirection === "string" ? body.rewindDirection.trim().slice(0, 500) : undefined;

    const knownLocations: KnownLocationState[] = Array.isArray(body.knownLocations)
      ? body.knownLocations
          .filter((loc: any) => loc && typeof loc.settingKey === "string" && loc.settingKey.trim())
          .slice(-40)
          .map((loc: any) => ({
            settingKey: String(loc.settingKey).slice(0, 80),
            locationName: String(loc.locationName || "").slice(0, 120),
            visualKind:
              loc.visualKind === "action_illustration"
                ? "action_illustration"
                : "environment",
            indoorOutdoor:
              loc.indoorOutdoor === "indoor" || loc.indoorOutdoor === "outdoor"
                ? loc.indoorOutdoor
                : "mixed",
            timeOfDay: String(loc.timeOfDay || "unspecified").slice(0, 60),
            visualSummary: String(loc.visualSummary || "").slice(0, 240),
            anchorPageKey:
              typeof loc.anchorPageKey === "string" ? loc.anchorPageKey.slice(0, 120) : undefined,
            ...(loc.preGenerated ? { preGenerated: true } : {}),
            ...(loc.hasLayers ? { hasLayers: true } : {}),
          }))
      : [];

    const abortController = new AbortController();
    const handleClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on("close", handleClientClose);

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      const result = await analyzeChapterBackgroundTransitions({
        gAI,
        novelTitle: String(body.novelTitle || "Novel").slice(0, 200),
        author: typeof body.author === "string" ? body.author.slice(0, 120) : undefined,
        chapterTitle:
          typeof body.chapterTitle === "string" ? body.chapterTitle.slice(0, 200) : undefined,
        stylePrompt:
          typeof body.stylePrompt === "string" ? body.stylePrompt.slice(0, 600) : undefined,
        pacing,
        allowLocationReuse,
        illustrateActionScenes,
        progressiveLayering,
        recyclePreGeneratedAssets,
        rewindDirection,
        characterVisualGuides,
        pages: sanitizedPages,
        initialActiveState: initialActiveState?.settingKey ? initialActiveState : null,
        knownLocations,
        withGeminiRetry,
        signal: abortController.signal,
      });

      if (abortController.signal.aborted || res.writableEnded) {
        return;
      }

      res.json({
        success: true,
        ...result,
      });
    } catch (error: any) {
      if (abortController.signal.aborted || error?.name === "AbortError" || res.writableEnded) {
        return;
      }
      console.error("[Server BackgroundDirector] Analysis failed:", error?.message || error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to analyze story background transitions",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    } finally {
      res.off("close", handleClientClose);
    }
  });

  // Craft a bespoke, plot-point-focused custom prompt for a specific storyboard beat
  app.post("/api/craft-beat-visual-prompt", async (req, res) => {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, any>;
    const rawPages = Array.isArray(body.coveredPages) ? body.coveredPages : [];
    if (rawPages.length === 0) {
      return res.status(400).json({ error: "Missing coveredPages array" });
    }

    const visualKind: BackgroundVisualKind =
      String(body.visualKind || "").trim().toLowerCase() === "action_illustration"
        ? "action_illustration"
        : "environment";

    const indoorOutdoor =
      body.indoorOutdoor === "indoor" || body.indoorOutdoor === "outdoor"
        ? body.indoorOutdoor
        : "mixed";

    const characterVisualGuides: CharacterVisualGuide[] = Array.isArray(
      body.characterVisualGuides,
    )
      ? body.characterVisualGuides
          .filter(
            (c: any) =>
              c &&
              typeof c.name === "string" &&
              c.name.trim() &&
              typeof c.description === "string" &&
              c.description.trim(),
          )
          .slice(0, 24)
          .map((c: any, idx: number) => ({
            id: String(c.id || `char-${idx}`).slice(0, 80),
            name: String(c.name).trim().slice(0, 80),
            description: String(c.description).trim().slice(0, 240),
          }))
      : [];

    const coveredPages = rawPages.slice(0, 20).map((p: any, idx: number) => ({
      label: typeof p?.label === "string" ? p.label.slice(0, 80) : `Page ${idx + 1}`,
      sceneTitle: typeof p?.sceneTitle === "string" ? p.sceneTitle.slice(0, 160) : undefined,
      backgroundDescription:
        typeof p?.backgroundDescription === "string"
          ? p.backgroundDescription.slice(0, 500)
          : undefined,
      speaker: typeof p?.speaker === "string" ? p.speaker.slice(0, 80) : undefined,
      text: String(p?.text || "").slice(0, 1200),
    }));

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      const crafted = await craftPlotFocusedBeatPrompt({
        gAI,
        novelTitle: String(body.novelTitle || "Novel").slice(0, 200),
        author: typeof body.author === "string" ? body.author.slice(0, 120) : undefined,
        chapterTitle:
          typeof body.chapterTitle === "string" ? body.chapterTitle.slice(0, 200) : undefined,
        stylePrompt:
          typeof body.stylePrompt === "string" ? body.stylePrompt.slice(0, 600) : undefined,
        locationName: String(body.locationName || "Story Setting").slice(0, 120),
        indoorOutdoor,
        timeOfDay:
          typeof body.timeOfDay === "string" ? body.timeOfDay.slice(0, 60) : "unspecified",
        visualKind,
        currentPlotPoint:
          typeof body.currentPlotPoint === "string"
            ? body.currentPlotPoint.slice(0, 240)
            : undefined,
        customDirection:
          typeof body.customDirection === "string"
            ? body.customDirection.slice(0, 400)
            : undefined,
        precedingSummary:
          typeof body.precedingSummary === "string"
            ? body.precedingSummary.slice(0, 400)
            : undefined,
        characterVisualGuides,
        coveredPages,
        withGeminiRetry,
      });

      res.json({
        success: true,
        ...crafted,
      });
    } catch (error: any) {
      console.error("[Server BackgroundDirector] Beat prompt craft failed:", error?.message || error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to craft plot-focused stage image prompt",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Context-Aware Interactive Book Chat Route
  app.post("/api/chat", async (req, res) => {
    const { message, history, context } = req.body || {};
    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Missing message" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      const bookTitle = context?.novelTitle || "this book";
      const author = context?.author ? ` by ${context.author}` : "";
      const version = context?.version ? ` (${context.version} edition)` : "";
      const chapterInfo = context?.chapterTitle
        ? `Chapter ${(context.chapterIndex ?? 0) + 1}: ${context.chapterTitle}`
        : "Unknown Chapter";
      const sceneInfo = context?.sceneTitle
        ? `Scene ${(context.sceneIndex ?? 0) + 1}: ${context.sceneTitle}`
        : "Unknown Scene";
      const sceneDesc = context?.sceneDescription
        ? `\nScene Setting: ${context.sceneDescription}`
        : "";
      const speakerInfo = context?.speaker
        ? `\nCurrent Speaker: ${context.speaker}`
        : "";
      const currentLine = context?.currentLine
        ? `\nCurrent Passage Being Read:\n"${context.currentLine}"`
        : "";
      const surroundingLines =
        Array.isArray(context?.surroundingLines) && context.surroundingLines.length > 0
          ? `\n\nRecent Preceding Lines in This Scene:\n${context.surroundingLines
              .map((l: { speaker?: string; text: string }) =>
                l.speaker ? `- ${l.speaker}: ${l.text}` : `- ${l.text}`,
              )
              .join("\n")}`
          : "";
      const charactersSummary = context?.charactersSummary
        ? `\n\nKey Characters Reference:\n${context.charactersSummary}`
        : "";

      const systemInstruction = `You are an insightful, engaging literary companion helping a reader currently reading "${bookTitle}"${author}${version}.

Current Reading Position:
- ${chapterInfo}
- ${sceneInfo}${sceneDesc}${speakerInfo}${currentLine}${surroundingLines}${charactersSummary}

Guidelines:
1. Ground your answers in the exact passage, scene, and reading position provided above, as well as accurate literary knowledge of "${bookTitle}"${author}.
2. Respect the reader's current place in the book: do NOT reveal major plot spoilers from chapters or scenes after their current position unless they explicitly ask for later plot details or a full-book overview.
3. Explain philosophy, symbolism, historical/literary references, character motivations, or archaic phrasing clearly and accessibly.
4. Keep responses focused, well-structured with clean Markdown, and directly helpful to someone actively reading on the page.`;

      const normalizedHistory = Array.isArray(history)
        ? history
            .filter(
              (turn: any) =>
                turn &&
                (turn.role === "user" || turn.role === "model") &&
                typeof turn.text === "string" &&
                turn.text.trim().length > 0,
            )
            .slice(-30)
            .map((turn: { role: "user" | "model"; text: string }) => ({
              role: turn.role,
              parts: [{ text: turn.text }],
            }))
        : [];

      console.log(
        `[Server Chat] Book="${bookTitle}" Pos="${chapterInfo} / ${sceneInfo}" Turns=${normalizedHistory.length}`,
      );

      const chat = gAI.chats.create({
        model: "gemini-helium",
        history: normalizedHistory,
        config: {
          systemInstruction,
        },
      });

      const response = await withGeminiRetry(() =>
        chat.sendMessage({ message: message.trim() }),
      );
      const replyText = response.text || "";

      if (!replyText.trim()) {
        throw new Error("Empty response received from Gemini");
      }

      res.json({ success: true, text: replyText });
    } catch (error: any) {
      console.error("[Server Chat] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to generate chat response",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Curate & Enrich Book Vocabulary Builder Route
  const VOCAB_LANGUAGE_NAMES: Record<string, string> = {
    es: "Spanish (Español)",
    fr: "French (Français)",
    de: "German (Deutsch)",
    it: "Italian (Italiano)",
    pt: "Portuguese (Português)",
    ru: "Russian (Русский)",
    uk: "Ukrainian (Українська)",
    el: "Greek (Ελληνικά)",
    ja: "Japanese (日本語)",
    zh: "Simplified Chinese (简体中文)",
    ko: "Korean (한국어)",
    ar: "Arabic (العربية)",
    he: "Hebrew (עברית)",
    arc: "Classical Literary Aramaic (ארמית)",
    pi: "Pāli (Romanized IAST)",
  };

  app.post("/api/vocabulary/curate", async (req, res) => {
    const {
      novelId,
      version,
      novelTitle,
      author,
      year,
      candidates,
      mode = "curate",
      targetCount = 24,
      language = "en",
      wordLanguage,
    } = req.body || {};

    if (!Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ error: "Missing vocabulary candidates" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const safeCandidates = candidates
        .slice(0, 48)
        .filter((c: any) => c && typeof c.word === "string" && c.word.trim())
        .map((c: any) => ({
          word: String(c.word).trim().slice(0, 80),
          passage: String(c.passage || "").trim().slice(0, 500),
          speaker: String(c.speaker || "").trim().slice(0, 80),
          chapterTitle: String(c.chapterTitle || "").trim().slice(0, 140),
          sceneTitle: String(c.sceneTitle || "").trim().slice(0, 140),
          surroundingContext: String(c.surroundingContext || "").trim().slice(0, 600),
        }));

      if (safeCandidates.length === 0) {
        return res.status(400).json({ error: "No valid vocabulary candidates provided" });
      }

      const isLookup = mode === "lookup";
      const isDetails = mode === "details";
      const safeMode: "curate" | "lookup" | "details" = isDetails
        ? "details"
        : isLookup
          ? "lookup"
          : "curate";
      const rawLang = typeof language === "string" ? language.trim().toLowerCase() : "en";
      const safeLang = rawLang in VOCAB_LANGUAGE_NAMES ? rawLang : "en";
      const languageName = VOCAB_LANGUAGE_NAMES[safeLang];
      const safeWordLang =
        typeof wordLanguage === "string" && wordLanguage.trim().toLowerCase() === safeLang
          ? safeLang
          : "en";
      const isNonEnglish = safeLang !== "en" && Boolean(languageName);
      const isNativeTargetWords = isNonEnglish && safeWordLang === safeLang;

      const cappedTarget = Math.min(Math.max(Number(targetCount) || 24, 1), safeCandidates.length);
      const forceRefresh = Boolean(req.body?.forceRefresh) && Boolean(req.authUser?.isAdmin);
      const vocabCacheTarget = buildValidatedVocabAiCacheKey(novelId, version, safeLang);

      // Check shared persistent S3 vocabulary cache BEFORE invoking Gemini
      if (vocabCacheTarget && !forceRefresh) {
        const cachedLookup = await lookupServerVocabAiCache({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: vocabCacheTarget.key,
          candidates: safeCandidates,
          mode: safeMode,
          targetCount: cappedTarget,
        });
        if (cachedLookup.hit && cachedLookup.entries.length > 0) {
          return res.json({
            success: true,
            entries: cachedLookup.entries,
            cached: true,
          });
        }
      }

      const langDirective = isNonEnglish
        ? isNativeTargetWords
          ? `\nLANGUAGE REQUIREMENT: Write ALL explanatory fields ("partOfSpeech", "definition", "synonyms", "etymology", "exampleSentence") natively and naturally in ${languageName}. Set "headword" to the canonical dictionary lemma in ${languageName} and provide accurate IPA "phonetic" for ${languageName}. Keep "difficulty" strictly as one of the exact English enum tokens: "Elevated", "Literary", or "Arcane".`
          : `\nLANGUAGE REQUIREMENT: The candidate words are from the source text, and the reader's language is ${languageName}. Keep "headword" as the canonical word form from the text with its accurate IPA "phonetic", and write ALL explanatory fields ("partOfSpeech", "definition", "synonyms", "etymology", "exampleSentence") natively and naturally in ${languageName} (include the closest ${languageName} literary equivalents in "synonyms"). Keep "difficulty" strictly as one of the exact English enum tokens: "Elevated", "Literary", or "Arcane".`
        : "";

      const systemInstruction = isDetails
        ? `You are a distinguished literary lexicographer providing origin, etymology, and a modern usage example for a specific word from "${novelTitle || "this book"}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}.
Provide:
1. "etymology": concise, accurate word origin and root history (1-2 sentences, e.g. Latin/Greek/Old French roots and semantic evolution).
2. "exampleSentence": a clear, natural modern usage example sentence showing how the word is used in contemporary writing or speech today (not a quote from the book).
3. Also provide accurate "definition", "partOfSpeech", "phonetic" (IPA), "difficulty" ("Elevated", "Literary", or "Arcane"), and 3-4 "synonyms" grounded in the passage context.
4. Match "sourceWord" EXACTLY to the input candidate's "word" field.${langDirective}`
        : isLookup
          ? `You are a distinguished literary lexicographer helping a reader understand a specific word from "${novelTitle || "this book"}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}.
Rules:
1. ALWAYS return exactly 1 entry in "entries" for the requested candidate word — NEVER omit or skip it, even if it is an everyday word, inflected form, dialect/archaic spelling, hyphenated compound, or proper-like term.
2. Match "sourceWord" EXACTLY (character-for-character) to the input candidate's "word" field.
3. ALWAYS provide a clear, non-empty "definition" (1-2 crisp sentences grounded in the passage and scene context), accurate "partOfSpeech", IPA "phonetic", "difficulty" strictly one of "Elevated", "Literary", or "Arcane", and ALWAYS provide 3-4 accurate, non-empty "synonyms" matching this contextual sense (if the word is archaic, dialectal, or proper-adjacent, supply 3-4 closest contextual equivalents or descriptive single-word/short-phrase synonyms).${langDirective}`
          : isNativeTargetWords
            ? `You are a distinguished literary lexicographer curating a native ${languageName} Vocabulary Builder for "${novelTitle || "this book"}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}.
From the candidate words extracted verbatim from the ${languageName} text, select up to ${cappedTarget} of the most rewarding, challenging, literary, archaic, philosophical, or evocative words that an educated ${languageName} reader might not immediately know or might want to master.

Selection rules:
1. STRICTLY exclude everyday common ${languageName} words (including simple inflections and familiar terms) as well as proper nouns (character names, cities, countries, rivers, nationalities).
2. Prefer genuinely rare, advanced, literary, archaic, philosophical, or specialized vocabulary whose meaning deepens comprehension of the scene.
3. Match "sourceWord" EXACTLY (character-for-character, lowercase) to the input candidate's "word" field so results map back reliably.
4. Ground the definition in the exact passage and surrounding scene provided. Keep definitions crisp (1-2 sentences), synonyms to 3-4 accurate words, and difficulty strictly one of: "Elevated", "Literary", or "Arcane".${langDirective}`
            : `You are a distinguished literary lexicographer curating a Vocabulary Builder for "${novelTitle || "this book"}"${author ? ` by ${author}` : ""}${year ? ` (${year})` : ""}.
From the candidate words extracted verbatim from the book, select up to ${cappedTarget} of the most rewarding, challenging, literary, archaic, philosophical, or evocative words that an educated reader might not immediately know or might want to master.

Selection rules:
1. STRICTLY exclude any word that is among the 100,000 most common English words (including simple inflections and everyday or moderately familiar words) as well as proper nouns (character names, cities, countries, rivers, nationalities).
2. Prefer genuinely rare, advanced, literary, archaic, philosophical, or specialized vocabulary whose meaning deepens comprehension of the scene.
3. Match "sourceWord" EXACTLY (character-for-character, lowercase) to the input candidate's "word" field so results map back reliably.
4. Ground the definition in the exact passage and surrounding scene provided. Keep definitions crisp (1-2 sentences), synonyms to 3-4 accurate words, and difficulty strictly one of: "Elevated", "Literary", or "Arcane".${langDirective}`;

      const promptPayload = safeCandidates
        .map(
          (c, idx) =>
            `${idx + 1}. word: "${c.word}"\n   location: ${c.chapterTitle || "Chapter"} · ${c.sceneTitle || "Scene"}${c.speaker ? ` (${c.speaker})` : ""}\n   passage: "${c.passage}"${c.surroundingContext ? `\n   context: ${c.surroundingContext}` : ""}`,
        )
        .join("\n\n");

      console.log(
        `[Server Vocabulary] Curating (${mode}) for "${novelTitle || "Book"}" from ${safeCandidates.length} candidates...`,
      );

      const entryProperties: Record<string, any> = {
        sourceWord: {
          type: Type.STRING,
          description: "Exact input candidate word string for deterministic matching.",
        },
        headword: {
          type: Type.STRING,
          description: "Canonical dictionary headword/lemma (e.g. lowercase base form).",
        },
        partOfSpeech: {
          type: Type.STRING,
          description: "Grammatical part of speech as used in the passage (e.g. adjective, noun, verb).",
        },
        phonetic: {
          type: Type.STRING,
          description: "Clean IPA pronunciation guide, e.g. /ɪˈfɛm.ər.əl/.",
        },
        difficulty: {
          type: Type.STRING,
          description: "One of: Elevated, Literary, Arcane.",
        },
        definition: {
          type: Type.STRING,
          description: "Clear dictionary definition matching how the word is used in this passage.",
        },
        synonyms: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "3 to 4 accurate synonyms matching this contextual sense.",
        },
      };

      const requiredFields = [
        "sourceWord",
        "headword",
        "partOfSpeech",
        "phonetic",
        "difficulty",
        "definition",
        "synonyms",
      ];

      if (isDetails) {
        entryProperties.etymology = {
          type: Type.STRING,
          description: "Concise word origin / root history.",
        };
        entryProperties.exampleSentence = {
          type: Type.STRING,
          description: "A clear modern-day usage example sentence using the word naturally.",
        };
        requiredFields.push("etymology", "exampleSentence");
      }

      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-helium",
          contents: `Analyze these candidate words with their exact book context:\n\n${promptPayload}`,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                entries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: entryProperties,
                    required: requiredFields,
                  },
                },
              },
              required: ["entries"],
            },
          },
        }),
      );

      const rawJson = (response.text || "{}").trim();
      const parsed = JSON.parse(rawJson);
      const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];

      if (vocabCacheTarget && entries.length > 0) {
        void mergeServerVocabAiCache({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          novelId: vocabCacheTarget.novelId,
          bookVersion: vocabCacheTarget.bookVersion,
          language: vocabCacheTarget.language,
          key: vocabCacheTarget.key,
          entries,
          allowOverwrite: Boolean(req.authUser?.isAdmin),
          recordAsCuratedSet: safeMode === "curate",
        }).catch((err) => {
          console.warn("[Server Vocabulary] Background S3 cache merge failed:", err);
        });
      }

      res.json({ success: true, entries, cached: false });
    } catch (error: any) {
      console.error("[Server Vocabulary] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to curate vocabulary entries",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Discover additional related books not yet imported into the user's library
  app.post("/api/related-books/discover", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const title =
        typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
      if (!title) {
        return res.status(400).json({ error: "Missing book title" });
      }

      const rawNovelId =
        typeof body.novelId === "string" ? body.novelId.trim().toLowerCase() : "";
      const safeNovelId = /^[a-z0-9-]{1,100}$/.test(rawNovelId) ? rawNovelId : "";
      const author =
        typeof body.author === "string" ? body.author.trim().slice(0, 160) : "";
      const year =
        typeof body.year === "string" ? body.year.trim().slice(0, 40) : "";
      const description =
        typeof body.description === "string" ? body.description.trim().slice(0, 500) : "";
      const genres: string[] = Array.isArray(body.genres)
        ? body.genres
            .filter((g: unknown): g is string => typeof g === "string" && g.trim().length > 0)
            .slice(0, 8)
            .map((g: string) => g.trim().slice(0, 60))
        : [];
      const moods: string[] = Array.isArray(body.moods)
        ? body.moods
            .filter((m: unknown): m is string => typeof m === "string" && m.trim().length > 0)
            .slice(0, 8)
            .map((m: string) => m.trim().slice(0, 60))
        : [];
      const excludeTitles: string[] = Array.isArray(body.excludeTitles)
        ? body.excludeTitles
            .filter((t: unknown): t is string => typeof t === "string" && t.trim().length > 0)
            .slice(0, 120)
            .map((t: string) => t.trim().slice(0, 180))
        : [];
      const requestedCount = Number(body.count);
      const count = Number.isFinite(requestedCount)
        ? Math.min(12, Math.max(3, Math.round(requestedCount)))
        : 6;
      const forceRefresh = Boolean(body.forceRefresh) && Boolean(req.authUser?.isAdmin);

      const discoverScope = safeNovelId || sanitizeCacheSlug(title, "book", 48);
      const normalizedExcludes = Array.from(
        new Set(excludeTitles.map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim())),
      )
        .filter(Boolean)
        .sort();
      const discoverFingerprint = JSON.stringify({
        title: title.toLowerCase(),
        author: author.toLowerCase(),
        count,
        exclude: normalizedExcludes,
      });
      const discoverCacheKey = `reference-cache/related-discover/${discoverScope}/${sha256CacheHash(discoverFingerprint, 24)}.json`;

      if (!forceRefresh) {
        const cachedDiscovery = await readPersistentJsonCache<{ books?: any[] }>({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: discoverCacheKey,
        });
        if (cachedDiscovery && Array.isArray(cachedDiscovery.books) && cachedDiscovery.books.length > 0) {
          if (safeNovelId) {
            void appendDiscoveredRelatedBooksToCache(
              safeNovelId,
              cachedDiscovery.books,
              relatedBooksDeps,
            );
          }
          return res.json({
            success: true,
            books: cachedDiscovery.books,
            cached: true,
          });
        }
      }

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const systemInstruction = `You are a literary curator recommending real, notable published books for a reader's import queue.
Rules:
- Recommend ONLY real, published, well-established books (classic or modern). Never invent books, authors, or publication years.
- Every recommendation must have a clear, substantive connection to the source work (same author, direct intellectual/literary lineage, companion work, or shared genre, themes, and mood).
- NEVER recommend the source book itself or any title listed in the Excluded Titles list (including close variants or subtitles of those titles).
- Keep each blurb concise (1-2 crisp sentences, max 180 characters) and each reason short (2-5 words, e.g., "Same Author", "Companion Work · Philosophy", "Gothic · Psychological").`;

      const bookContextLines = [
        `Source Title: ${title}`,
        author ? `Author: ${author}` : null,
        year ? `Year: ${year}` : null,
        genres.length > 0 ? `Genres: ${genres.join(", ")}` : null,
        moods.length > 0 ? `Moods: ${moods.join(", ")}` : null,
        description ? `Description: ${description}` : null,
      ].filter(Boolean);

      const excludeBlock =
        excludeTitles.length > 0
          ? `\n\nExcluded Titles (DO NOT return any of these):\n${excludeTitles.map((t) => `- ${t}`).join("\n")}`
          : "";

      const prompt = `Suggest exactly ${count} additional related books for the following work:\n\n${bookContextLines.join("\n")}${excludeBlock}`;

      const response = await withGeminiRetry(() =>
        gAI.models.generateContent({
          model: "gemini-helium",
          contents: prompt,
          config: {
            systemInstruction,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                books: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: {
                        type: Type.STRING,
                        description: "Exact published title of the recommended book.",
                      },
                      author: {
                        type: Type.STRING,
                        description: "Author full name.",
                      },
                      year: {
                        type: Type.STRING,
                        description: "Original publication year (e.g. '1880' or 'c. 380 BCE').",
                      },
                      genre: {
                        type: Type.STRING,
                        description: "Primary genre label (e.g. 'Philosophical Fiction', 'History').",
                      },
                      blurb: {
                        type: Type.STRING,
                        description: "Concise 1-2 sentence description of the book.",
                      },
                      reason: {
                        type: Type.STRING,
                        description: "Short connection label (e.g. 'Same Author', 'Companion Work', 'Gothic · Tragedy').",
                      },
                    },
                    required: ["title", "author", "year", "genre", "blurb", "reason"],
                  },
                },
              },
              required: ["books"],
            },
          },
        }),
      );

      const rawJson = (response.text || "{}").trim();
      const parsed = JSON.parse(rawJson);
      const rawBooks = Array.isArray(parsed?.books) ? parsed.books : [];

      const seenKeys = new Set<string>();
      const books = rawBooks
        .map((item: any) => {
          const itemTitle =
            typeof item?.title === "string" ? item.title.trim().slice(0, 180) : "";
          const itemAuthor =
            typeof item?.author === "string" ? item.author.trim().slice(0, 140) : "";
          if (!itemTitle || !itemAuthor) return null;

          const dedupeKey = `${itemTitle.toLowerCase().replace(/[^a-z0-9]+/g, "")}::${itemAuthor.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
          if (seenKeys.has(dedupeKey)) return null;
          seenKeys.add(dedupeKey);

          const itemYear =
            typeof item?.year === "string" ? item.year.trim().slice(0, 32) : "";
          const itemGenre =
            typeof item?.genre === "string" && item.genre.trim()
              ? item.genre.trim().slice(0, 60)
              : genres[0] || "Literature";
          const itemBlurb =
            typeof item?.blurb === "string" && item.blurb.trim()
              ? item.blurb.trim().slice(0, 260)
              : `A notable related work by ${itemAuthor}.`;
          const itemReason =
            typeof item?.reason === "string" && item.reason.trim()
              ? item.reason.trim().slice(0, 60)
              : itemGenre;

          const slug = `${itemTitle}-${itemAuthor}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 64);

          return {
            id: `discovered-${slug || Date.now().toString(36)}`,
            title: itemTitle,
            author: itemAuthor,
            year: itemYear,
            genre: itemGenre,
            blurb: itemBlurb,
            reason: itemReason,
          };
        })
        .filter((b: unknown): b is NonNullable<typeof b> => Boolean(b));

      if (books.length > 0) {
        void writePersistentJsonCache({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: discoverCacheKey,
          data: {
            version: 1,
            novelId: safeNovelId || undefined,
            title,
            author,
            books,
          },
        }).catch((err) => {
          console.warn("[Server Related Books Discover] Cache write failed:", err);
        });

        if (safeNovelId) {
          void appendDiscoveredRelatedBooksToCache(
            safeNovelId,
            books,
            relatedBooksDeps,
          );
        }
      }

      res.json({ success: true, books, cached: false });
    } catch (error: any) {
      console.error("[Server Related Books Discover] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to discover additional related books",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Discover popular or theme-focused highlights from a book via two-stage Gemini pipeline
  // (Call 1: discovery, Call 2: canonical-book quotation validation), cached in S3 unless regenerated
  app.post("/api/highlights/discover-popular", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const rawNovelId =
        typeof body.novelId === "string" ? body.novelId.trim() : "";
      const novelId = /^[a-z0-9][a-z0-9_-]{0,120}$/i.test(rawNovelId)
        ? rawNovelId
        : "";

      // Resolve canonical metadata from S3 catalog (core + imported) when novelId is provided
      let canonicalMeta: NovelMetadata | undefined;
      if (novelId) {
        canonicalMeta = await getServerCatalogNovelById(novelId, staticCatalogDeps);
        if (!canonicalMeta) {
          const importedList = await loadImportedCatalogNovelsFromS3(
            {
              getS3Client,
              getS3Bucket,
            },
            false,
          ).catch(() => [] as NovelMetadata[]);
          canonicalMeta = importedList.find((n) => n.id === novelId);
        }
      }

      const bookTitle =
        canonicalMeta?.title?.trim().slice(0, 200) ||
        (typeof body.bookTitle === "string"
          ? body.bookTitle.trim().slice(0, 200)
          : "");
      if (!bookTitle) {
        return res.status(400).json({
          error: "Invalid request",
          message: "Book title is required.",
        });
      }

      const author =
        canonicalMeta?.author?.trim().slice(0, 160) ||
        (typeof body.author === "string" ? body.author.trim().slice(0, 160) : "");
      const translatedBy =
        canonicalMeta?.translatedBy?.trim().slice(0, 160) ||
        (typeof body.translatedBy === "string"
          ? body.translatedBy.trim().slice(0, 160)
          : "");
      const year =
        canonicalMeta?.year?.trim().slice(0, 32) ||
        (typeof body.year === "string" ? body.year.trim().slice(0, 32) : "");
      const wikidataId =
        normalizeWikidataId(canonicalMeta?.wikidataId) ||
        normalizeWikidataId(body.wikidataId);
      const openLibraryWorkId =
        normalizeOpenLibraryWorkId(canonicalMeta?.openLibraryWorkId) ||
        normalizeOpenLibraryWorkId(body.openLibraryWorkId);
      const description = canonicalMeta?.description?.trim().slice(0, 360) || "";

      const version: "abridged" | "unabridged" | undefined =
        body.version === "abridged" || body.version === "unabridged"
          ? body.version
          : undefined;
      const rawCustomPrompt =
        typeof body.prompt === "string" ? body.prompt.trim().slice(0, 600) : "";
      const requestedCount = Number(body.count);
      const count = Number.isFinite(requestedCount)
        ? Math.min(15, Math.max(3, Math.round(requestedCount)))
        : 8;
      const regenerate = Boolean(body.regenerate);

      const existingQuotes: string[] = Array.isArray(body.existingQuotes)
        ? Array.from(
            new Set<string>(
              body.existingQuotes
                .filter(
                  (q: unknown): q is string =>
                    typeof q === "string" && q.trim().length > 0,
                )
                .map((q: string) => q.trim().slice(0, 140)),
            ),
          ).slice(0, 40)
        : [];

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const loadNovelEditionData = async (
        targetNovelId: string,
        requestedVersion?: "abridged" | "unabridged",
      ) => {
        if (!/^[a-z0-9][a-z0-9_-]{0,120}$/i.test(targetNovelId)) return null;
        const novelsRoot = path.resolve(process.cwd(), "data", "novels");
        const novelBaseDir = path.resolve(novelsRoot, targetNovelId);
        if (!novelBaseDir.startsWith(novelsRoot + path.sep)) return null;

        const readNovelFile = async (fileName: string): Promise<any | null> => {
          const rawPath = path.resolve(novelBaseDir, fileName);
          const gzPath = `${rawPath}.gz`;
          if (!rawPath.startsWith(novelBaseDir + path.sep)) return null;
          if (fs.existsSync(rawPath)) {
            try {
              return JSON.parse(await fs.promises.readFile(rawPath, "utf8"));
            } catch {
              return null;
            }
          }
          if (fs.existsSync(gzPath)) {
            try {
              const gz = await fs.promises.readFile(gzPath);
              return JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
            } catch {
              return null;
            }
          }
          const s3 = getS3Client();
          const bucket = getS3Bucket();
          if (!s3 || !bucket) return null;
          const s3Key = `novel-data/${targetNovelId}/${fileName}.gz`;
          const cachedPart = getCachedS3NovelData(s3Key);
          if (cachedPart) {
            try {
              return JSON.parse(zlib.gunzipSync(cachedPart.gzBuffer).toString("utf8"));
            } catch {
              // Fall through to S3 read
            }
          }
          try {
            const response = await withS3GetSlot(() =>
              sendS3WithRetry(() =>
                s3.send(new GetObjectCommand({ Bucket: bucket, Key: s3Key })),
              ),
            );
            if (!response.Body) return null;
            const chunks: Buffer[] = [];
            for await (const chunk of response.Body as any) {
              chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
            }
            const gzBuf = Buffer.concat(chunks);
            setCachedS3NovelData(s3Key, gzBuf);
            return JSON.parse(zlib.gunzipSync(gzBuf).toString("utf8"));
          } catch {
            return null;
          }
        };

        const primaryVersion: "abridged" | "unabridged" =
          requestedVersion === "abridged" ? "abridged" : "unabridged";
        const [metadataRaw, charactersRaw, primaryChaptersRaw] = await Promise.all([
          readNovelFile("metadata.json"),
          readNovelFile("characters.json"),
          readNovelFile(`${primaryVersion}.json`),
        ]);
        let chaptersRaw = primaryChaptersRaw;
        let resolvedVersion: "abridged" | "unabridged" = primaryVersion;
        if (!chaptersRaw && primaryVersion === "abridged") {
          chaptersRaw = await readNovelFile("unabridged.json");
          resolvedVersion = "unabridged";
        }
        if (!Array.isArray(chaptersRaw)) return null;
        const hideChapterNumbering = Boolean(metadataRaw?.hideChapterNumbering);
        return {
          version: resolvedVersion,
          chapters: prepareRuntimeChapters(chaptersRaw, hideChapterNumbering),
          characters:
            charactersRaw && typeof charactersRaw === "object" ? charactersRaw : {},
        };
      };

      const { result, cached } = await getOrDiscoverValidatedHighlights(
        {
          book: {
            ...(novelId ? { novelId } : {}),
            bookTitle,
            ...(author ? { author } : {}),
            ...(translatedBy ? { translatedBy } : {}),
            ...(year ? { year } : {}),
            ...(wikidataId ? { wikidataId } : {}),
            ...(openLibraryWorkId ? { openLibraryWorkId } : {}),
            ...(description ? { description } : {}),
          },
          editionVersion: version,
          customPrompt: rawCustomPrompt || undefined,
          count,
          existingQuotes,
          regenerate,
        },
        {
          getGenAI,
          getS3Client,
          getS3Bucket,
          withRetry: withGeminiRetry,
          loadNovelEditionData,
          retrieveCandidatePassagesByEmbeddings,
          matchQuotesByEmbeddings,
        },
      );

      res.setHeader("Cache-Control", "no-store");
      res.json({
        success: true,
        bookTitle: result.bookTitle,
        promptUsed: result.promptUsed,
        cached,
        regenerated: regenerate,
        generatedAt: result.generatedAt,
        groundingSources: result.groundingSources || [],
        validation: result.validation,
        highlights: result.highlights,
      });
    } catch (error: any) {
      console.error("[Server Highlights Discover] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to discover popular highlights",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });

  // Persistent disk + in-memory cache for author bibliography lookups (avoids redundant AI calls)
  const AUTHOR_WORKS_CACHE_FILE = path.join(
    rootDir,
    "data",
    "author-bibliographies-cache.json",
  );
  const authorWorksCache = new Map<string, CachedAuthorEntry>();
  let authorWorksDiskLoaded = false;

  function loadAuthorWorksDiskCacheOnce(): void {
    if (authorWorksDiskLoaded) return;
    authorWorksDiskLoaded = true;
    try {
      if (!fs.existsSync(AUTHOR_WORKS_CACHE_FILE)) return;
      const raw = fs.readFileSync(AUTHOR_WORKS_CACHE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return;
      for (const [key, value] of Object.entries(parsed as Record<string, any>)) {
        if (
          !value ||
          typeof value !== "object" ||
          typeof value.canonicalAuthor !== "string" ||
          !Array.isArray(value.works)
        ) {
          continue;
        }
        const works: CachedAuthorWork[] = value.works
          .filter(
            (w: any) =>
              w && typeof w.title === "string" && w.title.trim().length > 0,
          )
          .slice(0, 40)
          .map((w: any) => {
            const rawScore = Number(w.greatestBooksScore);
            const score =
              Number.isFinite(rawScore) && rawScore >= 1 && rawScore <= 100
                ? Math.round(rawScore)
                : undefined;
            return {
              title: String(w.title).trim().slice(0, 220),
              year: typeof w.year === "string" ? w.year.trim().slice(0, 40) : "",
              genre:
                typeof w.genre === "string" ? w.genre.trim().slice(0, 80) : "",
              notes:
                typeof w.notes === "string" ? w.notes.trim().slice(0, 260) : "",
              ...(score !== undefined ? { greatestBooksScore: score } : {}),
            };
          });
        authorWorksCache.set(key, {
          canonicalAuthor: value.canonicalAuthor.trim().slice(0, 160),
          works,
          updatedAt:
            typeof value.updatedAt === "number" ? value.updatedAt : Date.now(),
          schemaVersion:
            typeof value.schemaVersion === "number" ? value.schemaVersion : 1,
        });
      }
    } catch (err) {
      console.warn("[Server Author Works Cache] Failed to load disk cache:", err);
    }
  }

  function saveAuthorWorksDiskCache(): void {
    try {
      const dir = path.dirname(AUTHOR_WORKS_CACHE_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const serialized: Record<string, CachedAuthorEntry> = {};
      for (const [k, v] of authorWorksCache.entries()) {
        serialized[k] = v;
      }
      const tmpPath = `${AUTHOR_WORKS_CACHE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(serialized), "utf8");
      fs.renameSync(tmpPath, AUTHOR_WORKS_CACHE_FILE);
    } catch (err) {
      console.warn("[Server Author Works Cache] Failed to save disk cache:", err);
    }
  }

  const inFlightAuthorWorksLookups = new Map<string, Promise<CachedAuthorEntry>>();

  // Look up an author's notable published works (with Greatest Books scores) for the Title Page bibliography or Import Queue browser
  app.post("/api/import-queue/author-works", async (req, res) => {
    try {
      loadAuthorWorksDiskCacheOnce();

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const author =
        typeof body.author === "string" ? body.author.trim().slice(0, 160) : "";
      const forceRefresh = body.forceRefresh === true;
      const sourceRaw = typeof body.source === "string" ? body.source.trim().toLowerCase() : "";
      const requestNovelId =
        typeof body.novelId === "string" && body.novelId.trim()
          ? body.novelId.trim().slice(0, 120)
          : undefined;
      const costModule =
        sourceRaw === "title-page"
          ? "Book Title Page"
          : sourceRaw === "import-queue"
            ? "Import Queue"
            : "Author Bibliography";
      const costPurpose =
        sourceRaw === "title-page"
          ? "Discover Author Bibliography"
          : "Discover Author Works";

      if (!author || author.length < 2) {
        return res.status(400).json({
          error: "Invalid request",
          message: "Please provide an author name.",
        });
      }

      const cacheKey = normalizeAuthorCacheKey(author);
      const authorS3Key = `reference-cache/author-works/${sanitizeCacheSlug(cacheKey, "author", 60)}-${sha256CacheHash(cacheKey, 12)}.json`;

      if (!forceRefresh) {
        const cached = authorWorksCache.get(cacheKey);
        if (cached && cached.schemaVersion >= AUTHOR_WORKS_SCHEMA_VERSION) {
          return res.json({
            success: true,
            canonicalAuthor: cached.canonicalAuthor,
            works: cached.works,
            updatedAt: cached.updatedAt,
            cached: true,
          });
        }

        // Fallback to persistent S3 cache across fresh server deploys/restarts
        const s3Cached = await readPersistentJsonCache<CachedAuthorEntry>({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: authorS3Key,
        });
        if (
          s3Cached &&
          typeof s3Cached.canonicalAuthor === "string" &&
          Array.isArray(s3Cached.works) &&
          Number(s3Cached.schemaVersion) >= AUTHOR_WORKS_SCHEMA_VERSION
        ) {
          const hydrated: CachedAuthorEntry = {
            canonicalAuthor: s3Cached.canonicalAuthor,
            works: s3Cached.works,
            updatedAt:
              typeof s3Cached.updatedAt === "number" ? s3Cached.updatedAt : Date.now(),
            schemaVersion: Number(s3Cached.schemaVersion),
          };
          authorWorksCache.set(cacheKey, hydrated);
          saveAuthorWorksDiskCache();
          return res.json({
            success: true,
            canonicalAuthor: hydrated.canonicalAuthor,
            works: hydrated.works,
            updatedAt: hydrated.updatedAt,
            cached: true,
          });
        }

        const existingFlight = inFlightAuthorWorksLookups.get(cacheKey);
        if (existingFlight) {
          const shared = await existingFlight;
          return res.json({
            success: true,
            canonicalAuthor: shared.canonicalAuthor,
            works: shared.works,
            updatedAt: shared.updatedAt,
            cached: true,
          });
        }
      }

      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized",
          message:
            "GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.",
        });
      }

      const systemInstruction = `You are a meticulous literary bibliographer and literary canon historian helping readers browse an author's body of work.
Rules:
- Return ONLY real, notable published standalone works (novels, novellas, plays, major philosophical/scientific treatises, landmark memoirs, or famous essay/story/poetry collections) written by the requested author.
- NEVER invent books, co-authors, or publication years.
- Use standard canonical English titles (e.g. "Crime and Punishment", "The Brothers Karamazov", "War and Peace").
- Return up to 35 of the author's most notable works ordered from highest literary/historical acclaim to lesser-known works.
- Choose each work's primary genre strictly from this exact list: ${ALLOWED_IMPORT_QUEUE_GENRES.join(", ")}.
- Keep each "notes" entry to one concise sentence (max 150 characters) summarizing the work.
- Provide an integer "greatestBooksScore" (1 to 100) estimating each work's standing on meta-rankings of the Greatest Books of All Time (The Greatest Books, Norwegian Book Club World Library, Modern Library, BBC, Harvard Classics), calibrated as:
  * 95-99: Universal apex masterpieces (e.g., Ulysses 99, Don Quixote 98, War and Peace 97, Crime and Punishment 96, Pride and Prejudice 95)
  * 88-94: Major world classics and foundational intellectual works (e.g., Jane Eyre 92, The Trial 92, Fathers and Sons 91, The Hobbit 90, Treasure Island 89)
  * 80-87: Widely celebrated literary works, acclaimed novels, or major secondary works by canonical authors
  * 70-79: Notable, well-regarded published works
  * 55-69: Minor, early, or niche standalone works`;

      const prompt = `List the notable published works by author: ${author}`;

      const fetchAndCache = async (): Promise<CachedAuthorEntry> => {
        const response = await withApiCostContext(
          {
            module: costModule,
            purpose: costPurpose,
            callType: "text",
            novelId: requestNovelId,
          },
          () =>
            withGeminiRetry(() =>
              gAI.models.generateContent({
                model: "gemini-helium",
                contents: prompt,
                config: {
                  systemInstruction,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: "application/json",
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      canonicalAuthor: {
                        type: Type.STRING,
                        description: "Canonical English full name of the author.",
                      },
                      works: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            title: {
                              type: Type.STRING,
                              description: "Canonical English title of the published work.",
                            },
                            year: {
                              type: Type.STRING,
                              description: "Original publication or composition year (e.g. '1866' or 'c. 380 BCE').",
                            },
                            genre: {
                              type: Type.STRING,
                              description: "Primary genre chosen strictly from the allowed genre list.",
                            },
                            notes: {
                              type: Type.STRING,
                              description: "Concise one-sentence summary of the work (max 150 characters).",
                            },
                            greatestBooksScore: {
                              type: Type.INTEGER,
                              description: "Estimated Greatest Books of All Time score from 1 to 100.",
                            },
                          },
                          required: ["title", "year", "genre", "notes", "greatestBooksScore"],
                        },
                      },
                    },
                    required: ["canonicalAuthor", "works"],
                  },
                },
              }),
            ),
        );

        const rawJson = (response.text || "{}").trim();
        const parsed = JSON.parse(rawJson);
        const canonicalAuthor =
          typeof parsed?.canonicalAuthor === "string" && parsed.canonicalAuthor.trim()
            ? parsed.canonicalAuthor.trim().slice(0, 160)
            : author;
        const rawWorks = Array.isArray(parsed?.works) ? parsed.works : [];

        const seenTitles = new Set<string>();
        const works: CachedAuthorWork[] = [];

        for (const item of rawWorks) {
          const title =
            typeof item?.title === "string" ? item.title.trim().slice(0, 220) : "";
          if (!title || title.length < 2) continue;

          const normTitle = title
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/^(?:the|a|an)\s+/i, "")
            .replace(/[^a-z0-9]+/g, " ")
            .trim();
          if (!normTitle || seenTitles.has(normTitle)) continue;
          seenTitles.add(normTitle);

          const year =
            typeof item?.year === "string" ? item.year.trim().slice(0, 40) : "";
          const rawGenre =
            typeof item?.genre === "string" ? item.genre.trim().slice(0, 80) : "";
          const genre = ALLOWED_IMPORT_QUEUE_GENRE_SET.has(rawGenre)
            ? rawGenre
            : "Literary Fiction";
          const notes =
            typeof item?.notes === "string" ? item.notes.trim().slice(0, 260) : "";
          const rawScore = Number(item?.greatestBooksScore);
          const greatestBooksScore =
            Number.isFinite(rawScore) && rawScore >= 1 && rawScore <= 100
              ? Math.round(rawScore)
              : undefined;

          works.push({
            title,
            year,
            genre,
            notes,
            ...(greatestBooksScore !== undefined ? { greatestBooksScore } : {}),
          });
          if (works.length >= 40) break;
        }

        const updatedAt = Date.now();
        const entry: CachedAuthorEntry = {
          canonicalAuthor,
          works,
          updatedAt,
          schemaVersion: AUTHOR_WORKS_SCHEMA_VERSION,
        };

        if (authorWorksCache.size >= AUTHOR_WORKS_CACHE_MAX_ENTRIES) {
          const oldestKey = authorWorksCache.keys().next().value;
          if (oldestKey) authorWorksCache.delete(oldestKey);
        }
        authorWorksCache.set(cacheKey, entry);
        const canonicalKey = normalizeAuthorCacheKey(canonicalAuthor);
        if (canonicalKey && canonicalKey !== cacheKey) {
          authorWorksCache.set(canonicalKey, entry);
        }
        saveAuthorWorksDiskCache();

        void writePersistentJsonCache({
          s3Client: getS3Client(),
          bucket: getS3Bucket(),
          key: authorS3Key,
          data: entry as unknown as Record<string, unknown>,
        }).catch((err) => {
          console.warn("[Server Author Works Cache] S3 write failed:", err);
        });
        if (canonicalKey && canonicalKey !== cacheKey) {
          const canonicalS3Key = `reference-cache/author-works/${sanitizeCacheSlug(canonicalKey, "author", 60)}-${sha256CacheHash(canonicalKey, 12)}.json`;
          void writePersistentJsonCache({
            s3Client: getS3Client(),
            bucket: getS3Bucket(),
            key: canonicalS3Key,
            data: entry as unknown as Record<string, unknown>,
          }).catch(() => {});
        }

        return entry;
      };

      let entry: CachedAuthorEntry;
      if (forceRefresh) {
        entry = await fetchAndCache();
      } else {
        const lookupPromise = fetchAndCache().finally(() => {
          if (inFlightAuthorWorksLookups.get(cacheKey) === lookupPromise) {
            inFlightAuthorWorksLookups.delete(cacheKey);
          }
        });
        inFlightAuthorWorksLookups.set(cacheKey, lookupPromise);
        entry = await lookupPromise;
      }

      res.json({
        success: true,
        canonicalAuthor: entry.canonicalAuthor,
        works: entry.works,
        updatedAt: entry.updatedAt,
        cached: false,
      });
    } catch (error: any) {
      console.error("[Server Author Works Lookup] Failed:", error);
      const formatted = formatGeminiRouteError(
        error,
        "Failed to look up works for this author",
      );
      res.status(formatted.statusCode).json({
        error: formatted.error,
        message: formatted.message,
      });
    }
  });
}
