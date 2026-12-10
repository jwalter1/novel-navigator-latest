import type { ImportBookMode } from "../lib/importCostEstimator.ts";

export type ReimportSeverity = "critical" | "high" | "standard";

export interface ReimportCandidateSeed {
  novelId: string;
  severity: ReimportSeverity;
  category:
    | "Broken Structure"
    | "Truncated Text"
    | "Missing Speakers"
    | "Unchunked Scenes"
    | "Legacy Format"
    | "Missing Modern Verse"
    | "Identical Abridged";
  reason: string;
  recommendedBookMode?: ImportBookMode;
}

/**
 * Curated list of existing library books identified by the full 505-book
 * architectural audit as needing a clean reimport under the latest pipeline.
 */
export const REIMPORT_CANDIDATE_SEEDS: ReimportCandidateSeed[] = [
  // ── 1. Critical: Broken structure or truncated/summary-only unabridged text (14) ──
  {
    novelId: "wind-in-the-willows",
    severity: "critical",
    category: "Broken Structure",
    reason: "Chapters 1–11 have 0 scenes; all 57 scenes are collapsed into Chapter 12.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "crime-punishment",
    severity: "critical",
    category: "Truncated Text",
    reason: "Only 8.1k words (summary-length vs. ~211k full text); abridged is identical to unabridged.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "the-sun-also-rises",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (4.1k words vs. ~68k full text) and missing narrator profile.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "candide",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (3.3k words vs. ~30k full text).",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "bhagavad-gita",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (2.3k words) and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "gilgamesh",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (2.6k words) and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "the-republic",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (6.9k words vs. ~118k full text) and missing narrator profile.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "nicomachean-ethics",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (6.9k words vs. ~100k full text) with numeral chapter titles.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "huckleberry-finn",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (8.5k words vs. ~110k full text) with numeral chapter titles.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "great-expectations",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (13.7k words vs. ~185k full text) and missing scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "great-gatsby",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (14.3k words vs. ~47k full text) and missing scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "das-kapital",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (14.3k words), numeral titles, and missing scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "the-odyssey",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated unabridged edition (15.4k words vs. ~120k full text) and missing scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "war-and-peace",
    severity: "critical",
    category: "Truncated Text",
    reason: "Truncated (112k words vs. ~560k full text), duplicate scene ID, and numeral titles.",
    recommendedBookMode: "public_domain_prose",
  },

  // ── 2. High: Full-text fiction missing speaker attribution (100% narrator — 7) ──
  {
    novelId: "jane-eyre",
    severity: "high",
    category: "Missing Speakers",
    reason: "100% attributed to narrator despite 1,658 quoted lines; numeral titles & missing scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "grimms-fairy-tales",
    severity: "high",
    category: "Missing Speakers",
    reason: "100% attributed to narrator despite 1,828 quoted lines across 157 characters; numeral titles.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "the-castle",
    severity: "high",
    category: "Missing Speakers",
    reason: "100% attributed to narrator (1,080 quoted lines) and all 32 scenes exceed the 20-dialog cap.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "thus-spoke-zarathustra",
    severity: "high",
    category: "Missing Speakers",
    reason: "100% attributed to narrator (1,008 quoted lines), scenes up to 234 dialogs, and missing scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "the-trial",
    severity: "high",
    category: "Missing Speakers",
    reason: "100% attributed to narrator despite 699 quoted lines; missing narrator profile & scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "gullivers-travels",
    severity: "high",
    category: "Missing Speakers",
    reason: "100% attributed to narrator despite 529 quoted lines; missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "genesis",
    severity: "high",
    category: "Missing Speakers",
    reason: "100% attributed to narrator despite 208 quoted lines across 56 defined characters.",
    recommendedBookMode: "public_domain_prose",
  },

  // ── 3. Standard: Unchunked scenes, legacy format, missing Modern English, identical abridged (19) ──
  {
    novelId: "the-idiot",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "All 104 scenes exceed the 20-dialog cap (up to 101 dialogs/scene).",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "mansfield-park",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "185/242 scenes exceed 20 dialogs (up to 60/scene) and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "sense-and-sensibility",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "108/129 scenes exceed 20 dialogs (up to 65/scene) and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "a-tale-of-two-cities",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "78/90 scenes exceed 20 dialogs (up to 71/scene) and numeral scene titles.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "lost-time",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "71/93 scenes exceed 20 dialogs (up to 87/scene).",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "origin-of-species",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "63/77 scenes exceed 20 dialogs and missing narrator profile.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "persuasion",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "63/122 scenes exceed 20 dialogs, numeral chapter titles, and missing scene descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "pride-prejudice",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "26/124 scenes exceed 20 dialogs (up to 74/scene) and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "hadji-murad",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "23/47 scenes exceed 20 dialogs (up to 78/scene), numeral titles, and missing narrator profile.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "animal-farm",
    severity: "standard",
    category: "Unchunked Scenes",
    reason: "9/37 scenes exceed 20 dialogs and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "alice-wonderland",
    severity: "standard",
    category: "Legacy Format",
    reason: "Abridged scenes exceed 20 dialogs and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "wuthering-heights",
    severity: "standard",
    category: "Legacy Format",
    reason: "Unchunked scene (>20 dialogs) and missing scene visual descriptions.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "emma",
    severity: "standard",
    category: "Legacy Format",
    reason: "Missing scene visual descriptions and missing narrator profile.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "the-dead",
    severity: "standard",
    category: "Legacy Format",
    reason: "Unchunked scene, numeral chapter titles, and missing narrator profile.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "the-magic-mountain",
    severity: "standard",
    category: "Legacy Format",
    reason: "Numeral chapter & scene titles and missing narrator profile.",
    recommendedBookMode: "public_domain_prose",
  },
  {
    novelId: "paradise-lost",
    severity: "standard",
    category: "Missing Modern Verse",
    reason: "Early Modern verse without parallel Modern English translations.",
    recommendedBookMode: "early_modern_verse",
  },
  {
    novelId: "canterbury-tales",
    severity: "standard",
    category: "Missing Modern Verse",
    reason: "Middle English verse without parallel Modern English translations or scene descriptions.",
    recommendedBookMode: "early_modern_verse",
  },
  {
    novelId: "gravity-rainbow",
    severity: "standard",
    category: "Identical Abridged",
    reason: "Abridged edition is identical to unabridged; numeral chapter & scene titles.",
    recommendedBookMode: "editorial_adaptation",
  },
  {
    novelId: "atlas-shrugged",
    severity: "standard",
    category: "Identical Abridged",
    reason: "Abridged edition is identical to unabridged.",
    recommendedBookMode: "editorial_adaptation",
  },
];

export const REIMPORT_CANDIDATE_MAP: Record<string, ReimportCandidateSeed> = Object.fromEntries(
  REIMPORT_CANDIDATE_SEEDS.map((entry) => [entry.novelId, entry]),
);
