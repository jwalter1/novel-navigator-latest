import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  extractUniqueGenresFromMetadata,
  filterVisibleLibraryMetadata,
  mergeHydratedBaseMetadata,
  resolveActiveTitleMetadata,
} from "../src/lib/catalogMergeHelpers.ts";
import type { Novel, NovelMetadata } from "../src/types.ts";

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function makeNovelMeta(id: string, overrides?: Partial<NovelMetadata>): NovelMetadata {
  return {
    id,
    title: `Title ${id}`,
    author: "Author",
    year: "1900",
    description: "Desc",
    coverImage: `/images/covers/${id}.jpg`,
    accentColor: "#5c4d3c",
    ...overrides,
  };
}

describe("catalogMergeHelpers pure catalog state helpers", () => {
  it("mergeHydratedBaseMetadata preserves extra dynamic novels appended to prev", () => {
    const base = [makeNovelMeta("book-a"), makeNovelMeta("book-b")];
    const prev = [makeNovelMeta("book-a"), makeNovelMeta("dynamic-c")];
    const merged = mergeHydratedBaseMetadata(prev, base);
    expect(merged.map((m) => m.id)).toEqual(["book-a", "book-b", "dynamic-c"]);
  });

  it("filterVisibleLibraryMetadata hides archived novel IDs cleanly", () => {
    const all = [makeNovelMeta("a"), makeNovelMeta("b"), makeNovelMeta("c")];
    const visible = filterVisibleLibraryMetadata(all, new Set(["b"]));
    expect(visible.map((m) => m.id)).toEqual(["a", "c"]);
    expect(filterVisibleLibraryMetadata(all, new Set())).toBe(all);
  });

  it("resolveActiveTitleMetadata prefers catalog metadata overlay when loaded novel matches", () => {
    const catalogEntry = makeNovelMeta("moby-dick", {
      title: "Moby-Dick (Updated)",
      coverImage: "/images/covers/moby-dick.jpg?v=2",
    });
    const novel: Novel = {
      metadata: makeNovelMeta("moby-dick", { title: "Moby-Dick" }),
      chapters: [],
      characters: {},
      version: "unabridged",
    };
    const resolved = resolveActiveTitleMetadata(
      "moby-dick",
      novel,
      [catalogEntry],
      [],
    );
    expect(resolved?.title).toBe("Moby-Dick (Updated)");
    expect(resolved?.coverImage).toBe("/images/covers/moby-dick.jpg?v=2");
  });

  it("extractUniqueGenresFromMetadata splits delimiters and deduplicates case-insensitively", () => {
    expect(
      extractUniqueGenresFromMetadata([
        "Literary Fiction, Drama · Satire",
        "drama | Philosophy / Gothic",
      ]),
    ).toEqual(["Literary Fiction", "Drama", "Satire", "Philosophy", "Gothic"]);
    expect(extractUniqueGenresFromMetadata(undefined)).toEqual([]);
  });
});

describe("Dual-theme & standing UI/UX invariants", () => {
  it("preserves both dark mode and warm parchment light styling across core landing/reader UI modules", () => {
    const dualThemeFiles = [
      "src/components/CatalogNovelCards.tsx",
      "src/components/NovelLanding.tsx",
      "src/components/ReaderBottomControls.tsx",
      "src/components/SettingsModal.tsx",
      "src/components/StackedDialogueRow.tsx",
    ];

    for (const rel of dualThemeFiles) {
      const content = readSrc(rel);
      expect(content, `${rel} must include dark: or isDarkMode dual-theme classes`).toMatch(
        /\bdark:|isDarkMode\b/,
      );
    }

    const landingSrc = readSrc("src/components/NovelLanding.tsx");
    expect(landingSrc).toMatch(/light-vellum|#(faf7f2|f4efe6|2d241c|5c4d3c|f6ebd5)/i);
  });

  it("preserves StackedDialogueRow borderless ellipsis toggle and mobile close button contract", () => {
    const rowSrc = readSrc("src/components/StackedDialogueRow.tsx");
    expect(rowSrc).toContain('aria-label="Passage options"');
    expect(rowSrc).toContain("sm:hidden");
    expect(rowSrc).toContain("hidden sm:flex");
  });

  it("verifies App.tsx delegates catalog management to src/hooks/useCatalogState.ts", () => {
    const appSrc = readSrc("src/App.tsx");
    expect(appSrc).toContain('from "./hooks/useCatalogState"');
    expect(appSrc).toContain("useCatalogState({");
  });
});
