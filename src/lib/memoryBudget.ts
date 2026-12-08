export type DeviceMemoryTier = "low" | "medium" | "high";

export interface AdaptiveMemoryBudget {
  tier: DeviceMemoryTier;
  /** Maximum decoded TTS audio blob entries kept hot in RAM. */
  maxMemoryAudioEntries: number;
  /** Maximum CachedAsset image/sprite/background blobs kept hot in RAM. */
  maxMemoryAssetBlobs: number;
  /** Maximum pre-decoded stage background entries retained in App.tsx. */
  maxStageBgUrls: number;
  /** Maximum tokenized passages cached for immersive word highlighting. */
  maxImmersiveTokenEntries: number;
  /** Maximum Shakespeare original-to-modern alignment maps cached in RAM. */
  maxModernAlignmentEntries: number;
  /** Maximum per-book vocabulary interval caches kept in RAM. */
  maxVocabIntervalEntries: number;
  /** How many top Currently Reading books to preload in the background. */
  maxPreloadCurrentlyReadingBooks: number;
  /** Whether to keep the Landing Page DOM mounted (hidden) while reading for instant return. */
  keepLandingMounted: boolean;
}

function detectDeviceMemoryTier(): DeviceMemoryTier {
  if (typeof navigator === "undefined") {
    return "medium";
  }

  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };

  if (nav.connection?.saveData) {
    return "low";
  }

  if (typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory)) {
    if (nav.deviceMemory >= 8) return "high";
    if (nav.deviceMemory >= 4) return "medium";
    return "low";
  }

  const isCoarsePointer =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(pointer: coarse)").matches;
  const cores = typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : 4;

  if (!isCoarsePointer && cores >= 8) return "high";
  if (isCoarsePointer && cores <= 4) return "low";
  return "medium";
}

function buildMemoryBudget(tier: DeviceMemoryTier): AdaptiveMemoryBudget {
  if (tier === "high") {
    return {
      tier,
      maxMemoryAudioEntries: 220,
      maxMemoryAssetBlobs: 560,
      maxStageBgUrls: 96,
      maxImmersiveTokenEntries: 2000,
      maxModernAlignmentEntries: 1000,
      maxVocabIntervalEntries: 2000,
      maxPreloadCurrentlyReadingBooks: 3,
      keepLandingMounted: true,
    };
  }

  if (tier === "medium") {
    return {
      tier,
      maxMemoryAudioEntries: 140,
      maxMemoryAssetBlobs: 380,
      maxStageBgUrls: 64,
      maxImmersiveTokenEntries: 1200,
      maxModernAlignmentEntries: 600,
      maxVocabIntervalEntries: 1200,
      maxPreloadCurrentlyReadingBooks: 2,
      keepLandingMounted: true,
    };
  }

  return {
    tier,
    maxMemoryAudioEntries: 56,
    maxMemoryAssetBlobs: 220,
    maxStageBgUrls: 32,
    maxImmersiveTokenEntries: 512,
    maxModernAlignmentEntries: 256,
    maxVocabIntervalEntries: 600,
    maxPreloadCurrentlyReadingBooks: 1,
    keepLandingMounted: false,
  };
}

export const MEMORY_BUDGET: AdaptiveMemoryBudget = buildMemoryBudget(
  detectDeviceMemoryTier(),
);
