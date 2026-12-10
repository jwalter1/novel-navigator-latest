import { apiFetch } from "../lib/apiAuthFetch";
import type { Novel } from "../types";
import type {
  PopularHighlight,
  RawPopularQuoteCandidate,
} from "../lib/popularHighlightsMatcher";

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface PopularHighlightsDiscoveryResponse {
  success: boolean;
  mode: "web" | "generate";
  candidates: Array<
    RawPopularQuoteCandidate & {
      chapterIndex?: number;
      sceneIndex?: number;
      dialogueIndex?: number;
    }
  >;
  sources: GroundingSource[];
}

const CLIENT_CACHE_TTL_MS = 60_000;
const clientPopularHighlightsCache = new Map<
  string,
  { expiresAt: number; highlights: PopularHighlight[] }
>();

const POPULAR_HIGHLIGHTS_UPDATED_EVENT = "popular-highlights-updated";

export function invalidatePopularHighlightsCache(novelId?: string): void {
  if (novelId) {
    clientPopularHighlightsCache.delete(novelId);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(POPULAR_HIGHLIGHTS_UPDATED_EVENT, {
          detail: { novelId },
        }),
      );
    }
  } else {
    clientPopularHighlightsCache.clear();
  }
}

export function onPopularHighlightsUpdated(
  listener: (novelId: string) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (e: Event) => {
    const custom = e as CustomEvent<{ novelId?: string }>;
    if (custom.detail?.novelId) {
      listener(custom.detail.novelId);
    }
  };
  window.addEventListener(POPULAR_HIGHLIGHTS_UPDATED_EVENT, handler);
  return () =>
    window.removeEventListener(POPULAR_HIGHLIGHTS_UPDATED_EVENT, handler);
}

export async function fetchPopularHighlights(
  novelId: string,
  options?: { version?: "abridged" | "unabridged"; bypassCache?: boolean },
): Promise<PopularHighlight[]> {
  if (!novelId) return [];
  const cached = clientPopularHighlightsCache.get(novelId);
  if (!options?.bypassCache && cached && cached.expiresAt > Date.now()) {
    return options?.version
      ? cached.highlights.filter((h) => h.version === options.version)
      : cached.highlights;
  }

  const res = await fetch(
    `/api/novels/${encodeURIComponent(novelId)}/popular-highlights`,
  );
  if (!res.ok) {
    return [];
  }
  const data = await res.json();
  const list: PopularHighlight[] = Array.isArray(data?.highlights)
    ? data.highlights
    : [];

  clientPopularHighlightsCache.set(novelId, {
    expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
    highlights: list,
  });

  return options?.version
    ? list.filter((h) => h.version === options.version)
    : list;
}

/**
 * Builds an evenly-distributed passage digest across all chapters of a book
 * so Gemini can generate verbatim popular highlights covering the entire arc.
 */
export function buildBookPassageDigestForAI(
  novel: Novel,
  maxChars = 90_000,
): string {
  const chapters = novel.chapters || [];
  const characters = novel.characters || {};
  if (chapters.length === 0) return "";

  const totalEntries: Array<{
    cIdx: number;
    sIdx: number;
    dIdx: number;
    chapterTitle: string;
    speakerName: string;
    text: string;
  }> = [];

  for (let cIdx = 0; cIdx < chapters.length; cIdx++) {
    const ch = chapters[cIdx];
    const scenes = ch.scenes || [];
    for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
      const sc = scenes[sIdx];
      const dialogue = sc.dialogue || [];
      for (let dIdx = 0; dIdx < dialogue.length; dIdx++) {
        const line = dialogue[dIdx];
        const text = typeof line?.text === "string" ? line.text.trim() : "";
        if (text.length < 25) continue;
        const speakerName = line.characterId
          ? characters[line.characterId]?.name || line.characterId
          : "Narrator";
        totalEntries.push({
          cIdx,
          sIdx,
          dIdx,
          chapterTitle: ch.title || `Chapter ${cIdx + 1}`,
          speakerName,
          text,
        });
      }
    }
  }

  if (totalEntries.length === 0) return "";

  // Compute total size if included in full
  const formattedLines = totalEntries.map(
    (e) => `[${e.cIdx}:${e.sIdx}:${e.dIdx}] (${e.speakerName}) ${e.text}`,
  );
  const fullLength = formattedLines.reduce((sum, l) => sum + l.length + 1, 0);

  if (fullLength <= maxChars) {
    let out = "";
    let lastChapter = -1;
    for (let i = 0; i < totalEntries.length; i++) {
      if (totalEntries[i].cIdx !== lastChapter) {
        lastChapter = totalEntries[i].cIdx;
        out += `\n=== ${totalEntries[i].chapterTitle} ===\n`;
      }
      out += formattedLines[i] + "\n";
    }
    return out.slice(0, maxChars);
  }

  // Evenly sample passages across every chapter (favoring opening, midpoint, and resonant lines)
  const stride = Math.max(1, fullLength / maxChars);
  const selectedIndices: number[] = [];
  let charBudget = 0;
  let lastChapter = -1;

  for (let pos = 0; pos < totalEntries.length; pos += stride) {
    const idx = Math.min(totalEntries.length - 1, Math.floor(pos));
    if (
      selectedIndices.length > 0 &&
      selectedIndices[selectedIndices.length - 1] === idx
    ) {
      continue;
    }
    const line = formattedLines[idx];
    const header =
      totalEntries[idx].cIdx !== lastChapter
        ? `\n=== ${totalEntries[idx].chapterTitle} ===\n`
        : "";
    if (charBudget + header.length + line.length + 1 > maxChars) break;
    selectedIndices.push(idx);
    charBudget += header.length + line.length + 1;
    lastChapter = totalEntries[idx].cIdx;
  }

  let out = "";
  lastChapter = -1;
  for (const idx of selectedIndices) {
    if (totalEntries[idx].cIdx !== lastChapter) {
      lastChapter = totalEntries[idx].cIdx;
      out += `\n=== ${totalEntries[idx].chapterTitle} ===\n`;
    }
    out += formattedLines[idx] + "\n";
  }
  return out.slice(0, maxChars);
}

export async function discoverPopularHighlightsFromWeb(params: {
  novelId: string;
  title: string;
  author?: string;
  translatedBy?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  count?: number;
  focus?: string;
  regenerate?: boolean;
}): Promise<PopularHighlightsDiscoveryResponse & { cached?: boolean; generatedAt?: string }> {
  const res = await apiFetch(
    `/api/admin/novels/${encodeURIComponent(params.novelId)}/popular-highlights/discover`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: params.title,
        author: params.author || "",
        translatedBy: params.translatedBy || "",
        wikidataId: params.wikidataId || "",
        openLibraryWorkId: params.openLibraryWorkId || "",
        count: params.count ?? 20,
        focus: params.focus || "",
        regenerate: Boolean(params.regenerate),
      }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || "Web discovery failed");
  }
  return data;
}

export async function generatePopularHighlightsFromBook(params: {
  novelId: string;
  title: string;
  author?: string;
  version: "abridged" | "unabridged";
  novel: Novel;
  count?: number;
  focus?: string;
}): Promise<PopularHighlightsDiscoveryResponse> {
  const passageDigest = buildBookPassageDigestForAI(params.novel);
  if (!passageDigest.trim()) {
    throw new Error("This edition has no dialogue text loaded yet.");
  }

  const res = await apiFetch(
    `/api/admin/novels/${encodeURIComponent(params.novelId)}/popular-highlights/generate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: params.title,
        author: params.author || "",
        version: params.version,
        count: params.count ?? 20,
        focus: params.focus || "",
        passageDigest,
      }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || "Highlight generation failed");
  }
  return data;
}

export async function saveImportedPopularHighlights(params: {
  novelId: string;
  version: "abridged" | "unabridged";
  mode: "merge" | "replace";
  highlights: Array<Omit<PopularHighlight, "id" | "importedAt"> & { id?: string }>;
}): Promise<{
  importedCount: number;
  totalCount: number;
  highlights: PopularHighlight[];
}> {
  const res = await apiFetch(
    `/api/admin/novels/${encodeURIComponent(params.novelId)}/popular-highlights`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version: params.version,
        mode: params.mode,
        highlights: params.highlights,
      }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || "Failed to import highlights");
  }
  invalidatePopularHighlightsCache(params.novelId);
  return data;
}

export async function updatePopularHighlight(
  novelId: string,
  highlightId: string,
  updates: { note?: string; highlightCount?: number | null; source?: string; text?: string },
): Promise<PopularHighlight[]> {
  const res = await apiFetch(
    `/api/admin/novels/${encodeURIComponent(novelId)}/popular-highlights/${encodeURIComponent(highlightId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || "Failed to update highlight");
  }
  invalidatePopularHighlightsCache(novelId);
  return Array.isArray(data?.highlights) ? data.highlights : [];
}

export async function deletePopularHighlight(
  novelId: string,
  highlightId: string,
): Promise<PopularHighlight[]> {
  const res = await apiFetch(
    `/api/admin/novels/${encodeURIComponent(novelId)}/popular-highlights/${encodeURIComponent(highlightId)}`,
    {
      method: "DELETE",
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || "Failed to delete highlight");
  }
  invalidatePopularHighlightsCache(novelId);
  return Array.isArray(data?.highlights) ? data.highlights : [];
}

export async function clearPopularHighlights(
  novelId: string,
  version?: "abridged" | "unabridged",
): Promise<PopularHighlight[]> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : "";
  const res = await apiFetch(
    `/api/admin/novels/${encodeURIComponent(novelId)}/popular-highlights${qs}`,
    {
      method: "DELETE",
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.error || "Failed to clear highlights");
  }
  invalidatePopularHighlightsCache(novelId);
  return Array.isArray(data?.highlights) ? data.highlights : [];
}
