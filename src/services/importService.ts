import { apiFetch as fetch } from "../lib/apiAuthFetch";
import { Chapter, Character, NovelMetadata } from "../types";
import { paginateChapters } from "./paginationService";

export interface BookSearchResult {
  id: string;
  title: string;
  author: string;
  languages: string[];
  textUrl: string;
}

export interface BookSearchResponse {
  books: BookSearchResult[];
  correctedQuery: string | null;
}

export async function searchBooksByTitle(
  query: string,
): Promise<BookSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) return { books: [], correctedQuery: null };
  const res = await fetch(
    `/api/import/search?q=${encodeURIComponent(trimmed)}`,
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to search books");
  }
  return {
    books: Array.isArray(data.books) ? data.books : [],
    correctedQuery:
      typeof data?.correctedQuery === "string" && data.correctedQuery.trim()
        ? data.correctedQuery.trim()
        : null,
  };
}

export async function fetchRawBookText(url: string): Promise<string> {
  const res = await fetch(`/api/import/fetch?url=${encodeURIComponent(url)}`);
  if (!res.ok) throw new Error("Failed to fetch book text from server");
  const data = await res.json();
  return data.text;
}

export async function extractNovelMetadata(text: string): Promise<Partial<NovelMetadata>> {
  const res = await fetch("/api/import/metadata", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error("Failed to extract metadata from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to extract metadata");
  }
  return data.metadata;
}

export async function extractCharacters(text: string): Promise<Record<string, Character>> {
  const res = await fetch("/api/import/characters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error("Failed to extract characters from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to extract characters");
  }

  const parsed = data.characters;
  const characters: Record<string, Character> = {};
  
  Object.entries(parsed).forEach(([id, char]: [string, any]) => {
    characters[id] = {
      ...char,
      id,
      color: `hsl(${Math.random() * 360}, 70%, 50%)`
    };
  });

  return characters;
}

export async function splitIntoChapters(text: string): Promise<{ title: string, text: string }[]> {
  const res = await fetch("/api/import/chapters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error("Failed to split chapters from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to split chapters");
  }

  const structure = data.chapters;
  const chapters: { title: string, text: string }[] = [];

  for (let i = 0; i < structure.length; i++) {
    const current = structure[i];
    const next = structure[i + 1];
    
    const startIndex = text.indexOf(current.startingSnippet);
    const endIndex = next ? text.indexOf(next.startingSnippet) : text.length;
    
    if (startIndex !== -1) {
      chapters.push({
        title: current.title,
        text: text.substring(startIndex, endIndex).trim()
      });
    }
  }

  return chapters;
}

export async function processChapter(
  chapterTitle: string, 
  chapterId: number, 
  text: string, 
  characters: Record<string, Character>
): Promise<Chapter> {
  const res = await fetch("/api/import/process-chapter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chapterTitle, chapterId, text, characters }),
  });
  if (!res.ok) throw new Error("Failed to process chapter from server");
  const data = await res.json();
  if (!data.success) {
    throw new Error(data.error || "Failed to process chapter");
  }

  const rawChapter: Chapter = {
    id: chapterId,
    title: chapterTitle,
    scenes: (data.sceneData.scenes || []).map((s: any, idx: number) => ({
      ...s,
      id: `ch${chapterId}-s${idx}`,
      background: "default" // Will be generated or selected later
    }))
  };

  // Run through pagination to strictly enforce the ~100-word limit per page
  return paginateChapters([rawChapter])[0];
}
