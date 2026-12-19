import { describe, expect, it } from "vitest";
import {
  hasNonLatinScript,
  normalizeTranslatedSearchQuery,
  shouldAttemptQueryTranslation,
} from "../server/searchQueryTranslation";
import { foldAccents, scoreBookMatch } from "../src/lib/librarySearchHelpers";
import type { NovelMetadata } from "../src/types";

describe("searchQueryTranslation helpers", () => {
  it("detects non-Latin scripts across supported languages", () => {
    expect(hasNonLatinScript("白鯨")).toBe(true);
    expect(hasNonLatinScript("בראשית")).toBe(true);
    expect(hasNonLatinScript("Война и мир")).toBe(true);
    expect(hasNonLatinScript("Ιλιάδα")).toBe(true);
    expect(hasNonLatinScript("الف ليلة")).toBe(true);
    expect(hasNonLatinScript("Pride and Prejudice")).toBe(false);
    expect(hasNonLatinScript("Orgullo y prejuicio")).toBe(false);
  });

  it("decides when to attempt query translation", () => {
    expect(shouldAttemptQueryTranslation("Orgullo y prejuicio", "es")).toBe(true);
    expect(shouldAttemptQueryTranslation("Guerre et Paix", "fr")).toBe(true);
    expect(shouldAttemptQueryTranslation("白鯨", "en")).toBe(true);
    expect(shouldAttemptQueryTranslation("בראשית", "")).toBe(true);
    expect(shouldAttemptQueryTranslation("Pride and Prejudice", "en")).toBe(false);
    expect(shouldAttemptQueryTranslation("1234", "es")).toBe(false);
    expect(shouldAttemptQueryTranslation("a", "es")).toBe(false);
  });

  it("normalizes translated search queries and skips no-op translations", () => {
    expect(
      normalizeTranslatedSearchQuery('  "Pride and Prejudice"  ', "Orgullo y prejuicio"),
    ).toBe("Pride and Prejudice");
    expect(
      normalizeTranslatedSearchQuery("Hamlet", "hamlet"),
    ).toBeNull();
    expect(normalizeTranslatedSearchQuery(" ", "白鯨")).toBeNull();
  });
});

describe("scoreBookMatch with surface translations", () => {
  const prideAndPrejudice: NovelMetadata = {
    id: "pride-prejudice",
    title: "Pride and Prejudice",
    author: "Jane Austen",
    year: "1813",
    description: "Elizabeth Bennet and Mr. Darcy in Regency England.",
    coverImage: "/images/covers/pride-prejudice.jpg",
    accentColor: "#8c5a2b",
  };

  it("matches translated titles passed via extraSearchableTexts", () => {
    const cleanEs = foldAccents("Orgullo y prejuicio").toLowerCase();
    const termsEs = cleanEs.split(/\s+/);
    expect(scoreBookMatch(prideAndPrejudice, cleanEs, termsEs)).toBe(0);
    expect(
      scoreBookMatch(prideAndPrejudice, cleanEs, termsEs, ["Orgullo y prejuicio"]),
    ).toBeGreaterThan(100);

    const cleanJa = "高慢と偏見";
    expect(
      scoreBookMatch(prideAndPrejudice, cleanJa, [cleanJa], ["高慢と偏見"]),
    ).toBeGreaterThan(100);
  });
});
