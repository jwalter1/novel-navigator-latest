import type { Express } from "express";
import { Type, type GoogleGenAI } from "@google/genai";
import { fetchSafePublicBookBuffer } from "./bookImportPipeline.ts";

export interface ImportStepRoutesDeps {
  getGenAI: () => GoogleGenAI | null;
}

/**
 * Registers the legacy/interactive step-by-step book import proxy and Gemini
 * adaptation endpoints (`/api/import/fetch`, `/api/import/metadata`,
 * `/api/import/characters`, `/api/import/chapters`, `/api/import/process-chapter`).
 *
 * IMPORTANT: Must be registered AFTER `app.use("/api/import", requireAdminMiddleware)`
 * in `server.ts`.
 */
export function registerImportStepRoutes(
  app: Express,
  deps: ImportStepRoutesDeps,
): void {
  const { getGenAI } = deps;

  // Book Import Proxy (SSRF-validated)
  app.get("/api/import/fetch", async (req, res) => {
    const { url } = req.query;
    if (!url || typeof url !== "string") {
      return res.status(400).json({ error: "Missing url parameter" });
    }

    try {
      const fetched = await fetchSafePublicBookBuffer(url);
      const text = fetched.buffer.toString("utf8");
      res.json({ success: true, text });
    } catch (error: any) {
      console.error("Book fetch failed:", error);
      res.status(400).json({ error: "Failed to fetch book content", message: error.message });
    }
  });

  // Extract Novel Metadata
  app.post("/api/import/metadata", async (req, res) => {
    const { text } = req.body || {};
    if (!text) {
      return res.status(400).json({ error: "Missing text parameter" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      console.log("[Server Import] Extracting novel metadata via Gemini...");
      const sample = String(text).substring(0, 5000);
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Extract book info from this book text summary. Return as JSON.
        Text: ${sample}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              author: { type: Type.STRING },
              year: { type: Type.STRING },
              description: { type: Type.STRING },
            },
            required: ["title", "author"],
          },
        },
      });

      const data = JSON.parse(response.text || "{}");
      res.json({ success: true, metadata: data });
    } catch (error: any) {
      console.error("Metadata extraction failed:", error);
      res.status(500).json({ error: "Failed to extract novel metadata", message: error.message });
    }
  });

  // Extract Characters
  app.post("/api/import/characters", async (req, res) => {
    const { text } = req.body || {};
    if (!text) {
      return res.status(400).json({ error: "Missing text parameter" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      console.log("[Server Import] Extracting characters via Gemini...");
      const sample = String(text).substring(0, 25000);
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Identify the main and recurring speaking characters in this book text and construct a complete Dramatis Personae entry for each.
        For every character provide:
        - id: slugified lowercase identifier (e.g. "prince_myshkin" or "alice")
        - name: full canonical display name
        - gender: "male" or "female"
        - description: concise 1-2 sentence literary introduction stating who they are and their role
        - personality: 1-2 sentences analyzing their temperament, inner conflicts, and voice
        - relationships: 1-2 sentences explicitly naming their ties to other characters in the book
        - significance: 1-2 sentences explaining their thematic or dramatic importance to the work

        Text snippet: ${sample}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING, description: "Slugified lowercase ID" },
                name: { type: Type.STRING, description: "Canonical character name" },
                gender: { type: Type.STRING, enum: ["male", "female"] },
                description: { type: Type.STRING, description: "Concise literary introduction and role" },
                personality: { type: Type.STRING, description: "Temperament, psychology, and moral traits" },
                relationships: { type: Type.STRING, description: "Explicit connections to other characters" },
                significance: { type: Type.STRING, description: "Thematic and dramatic importance in the work" },
              },
              required: [
                "id",
                "name",
                "gender",
                "description",
                "personality",
                "relationships",
                "significance",
              ],
            },
          },
        },
      });

      const parsedList = JSON.parse(response.text || "[]");
      const charactersMap: Record<string, any> = {};
      if (Array.isArray(parsedList)) {
        for (const item of parsedList) {
          if (item && item.id) {
            charactersMap[item.id] = item;
          }
        }
      }
      res.json({ success: true, characters: charactersMap });
    } catch (error: any) {
      console.error("Character extraction failed:", error);
      res.status(500).json({ error: "Failed to extract characters", message: error.message });
    }
  });

  // Split Into Chapters
  app.post("/api/import/chapters", async (req, res) => {
    const { text } = req.body || {};
    if (!text) {
      return res.status(400).json({ error: "Missing text parameter" });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      console.log("[Server Import] Splitting chapters via Gemini...");
      const strText = String(text);
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Look at this book text (start and end snippets) and determine the chapter structure.
        Provide a list of chapter titles and their starting 10 words.
        
        Start: ${strText.substring(0, 10000)}
        End: ${strText.substring(strText.length - 5000)}`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                startingSnippet: { type: Type.STRING },
              },
              required: ["title", "startingSnippet"],
            },
          },
        },
      });

      const structure = JSON.parse(response.text || "[]");
      res.json({ success: true, chapters: structure });
    } catch (error: any) {
      console.error("Chapter separation failed:", error);
      res.status(500).json({ error: "Failed to split into chapters", message: error.message });
    }
  });

  // Process Chapter
  app.post("/api/import/process-chapter", async (req, res) => {
    const { chapterTitle, chapterId, text, characters } = req.body || {};
    if (!chapterTitle || chapterId === undefined || !text || !characters) {
      return res.status(400).json({
        error: "Missing parameters chapterTitle, chapterId, text, or characters",
      });
    }

    try {
      const gAI = getGenAI();
      if (!gAI) {
        return res.status(500).json({
          error: "Gemini client not initialized. GEMINI_API_KEY may be missing.",
        });
      }

      console.log(`[Server Import] Processing chapter "${chapterTitle}" via Gemini...`);
      const charContext = Object.values(characters)
        .map((c: any) => `${c.id}: ${c.name}`)
        .join(", ");
      const response = await gAI.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Turn this book chapter into a visual novel script.
        You must convert the ENTIRE text of the chapter sequentially, without omitting or summarizing any parts.
        
        For each scene:
        1. Identify scenes (break by location or time jump). Give each a title and background description.
        2. Divide the scene's text into chronological dialogue lines or narrative blocks. Each block MUST contain around ONE HUNDRED words or less for readability on a single screen.
        3. Any spoken dialogue must be extracted and assigned to the appropriate character ID.
        4. ALL other text (descriptions, actions, details, thoughts, setting description, and third-person narration) must be assigned to "narrator" as the characterId. The original literature prose MUST be left fully intact in the narrator text without summarization or omission. If any narration or speech exceeds 100 words, split it into multiple sequential entries.
        
        Characters available: ${charContext}
        
        Chapter Title: ${chapterTitle}
        Text: ${String(text).substring(0, 30000)} // Chunk if too large
        `,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    backgroundDescription: { type: Type.STRING },
                    dialogue: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          characterId: { type: Type.STRING },
                          text: { type: Type.STRING },
                        },
                        required: ["text"],
                      },
                    },
                  },
                  required: ["title", "backgroundDescription", "dialogue"],
                },
              },
            },
            required: ["scenes"],
          },
        },
      });

      const data = JSON.parse(response.text || "{}");
      res.json({ success: true, sceneData: data });
    } catch (error: any) {
      console.error("Chapter processing failed:", error);
      res.status(500).json({ error: "Failed to process chapter", message: error.message });
    }
  });
}
