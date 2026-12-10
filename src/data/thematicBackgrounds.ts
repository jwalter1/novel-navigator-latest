/**
 * Hydrated dynamically on demand from S3 (`catalog-data/thematic-backgrounds.json.gz`)
 * via `/api/catalog/themes`.
 */
export const NOVEL_THEMES: Record<string, Record<string, string>> = {};
