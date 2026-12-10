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
 * Hydrated dynamically on demand from S3 (`catalog-data/auxiliary-catalog.json.gz`).
 */
export const REIMPORT_CANDIDATE_SEEDS: ReimportCandidateSeed[] = [];

export const REIMPORT_CANDIDATE_MAP: Record<string, ReimportCandidateSeed> = {};

export function hydrateReimportQueueSeedData(
  seeds: ReimportCandidateSeed[],
): void {
  REIMPORT_CANDIDATE_SEEDS.splice(0, REIMPORT_CANDIDATE_SEEDS.length, ...seeds);
  for (const key of Object.keys(REIMPORT_CANDIDATE_MAP)) {
    delete REIMPORT_CANDIDATE_MAP[key];
  }
  for (const entry of REIMPORT_CANDIDATE_SEEDS) {
    REIMPORT_CANDIDATE_MAP[entry.novelId] = entry;
  }
}
