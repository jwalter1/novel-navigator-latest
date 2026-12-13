import type { NovelMetadata } from '../types';

export type NovelSourceType = 'public-domain' | 'adaptation';

export type NovelSourceKey =
  | 'gutenberg'
  | 'standard-ebooks'
  | 'wikisource'
  | 'internet-archive'
  | 'other-public-domain'
  | 'adaptation';

export const PUBLIC_DOMAIN_SOURCE_KEYS: readonly NovelSourceKey[] = [
  'gutenberg',
  'standard-ebooks',
  'wikisource',
  'internet-archive',
  'other-public-domain',
] as const;

export const ALL_NOVEL_SOURCE_KEYS: readonly NovelSourceKey[] = [
  ...PUBLIC_DOMAIN_SOURCE_KEYS,
  'adaptation',
] as const;

export const VALID_NOVEL_SOURCE_KEYS = new Set<string>(ALL_NOVEL_SOURCE_KEYS);

export const NOVEL_SOURCE_LABELS: Record<NovelSourceKey, string> = {
  gutenberg: 'Project Gutenberg',
  'standard-ebooks': 'Standard Ebooks',
  wikisource: 'Wikisource',
  'internet-archive': 'Internet Archive',
  'other-public-domain': 'Curated Public Domain',
  adaptation: 'Generated Original Adaptation',
};

export const NOVEL_SOURCE_SHORT_LABELS: Record<NovelSourceKey, string> = {
  gutenberg: 'Project Gutenberg',
  'standard-ebooks': 'Standard Ebooks',
  wikisource: 'Wikisource',
  'internet-archive': 'Internet Archive',
  'other-public-domain': 'Curated PD',
  adaptation: 'Original Adaptation',
};

const ADAPTATION_DESCRIPTION_PATTERN =
  /visual-novel adaptation|adapted visual-novel|editorial adaptation|transformative[\s\w-]{0,24}adaptation|original dramatized|original transformative|visual-novel dramatization|original visual-novel|interactive dramatization|original literary dramatization/i;

const PUBLIC_DOMAIN_ARCHIVE_HOST_PATTERN =
  /gutenberg\.org|gutenberg\.pglaf\.org|gutenberg\.net\.au|standardebooks\.org|wikisource\.org|archive\.org|shakespeare\.mit\.edu|sacred-texts\.com|classics\.mit\.edu|perseus\.tufts\.edu|marxists\.org|earlymoderntexts\.com|ccel\.org|fadedpage\.com/i;

function parsePublicationYear(year?: string): number | null {
  const raw = String(year || '').trim();
  if (!raw) return null;
  if (/\bbce\b|\bbc\b/i.test(raw)) {
    const num = Number.parseInt(raw.replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(num) ? -Math.abs(num) : null;
  }
  const match = raw.match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getNovelSourceType(
  novel: Pick<NovelMetadata, 'sourceType' | 'description' | 'originalPageLength' | 'homepage' | 'year'>,
): NovelSourceType {
  if (novel.sourceType === 'adaptation' || novel.sourceType === 'public-domain') {
    return novel.sourceType;
  }

  if (ADAPTATION_DESCRIPTION_PATTERN.test(String(novel.description || ''))) {
    return 'adaptation';
  }

  if (
    typeof novel.originalPageLength === 'number' &&
    Number.isFinite(novel.originalPageLength) &&
    novel.originalPageLength > 0
  ) {
    return 'adaptation';
  }

  const homepage = String(novel.homepage || '');
  const isPdArchiveHost = homepage ? PUBLIC_DOMAIN_ARCHIVE_HOST_PATTERN.test(homepage) : false;
  const year = parsePublicationYear(novel.year);
  if (year !== null && year >= 1931 && !isPdArchiveHost) {
    return 'adaptation';
  }

  return 'public-domain';
}

export function getNovelSourceKey(
  novel: Pick<NovelMetadata, 'sourceType' | 'description' | 'originalPageLength' | 'homepage' | 'year'>,
): NovelSourceKey {
  if (getNovelSourceType(novel) === 'adaptation') {
    return 'adaptation';
  }

  const homepage = String(novel.homepage || '');
  if (/gutenberg\.org|gutenberg\.pglaf\.org|gutenberg\.net\.au/i.test(homepage)) {
    return 'gutenberg';
  }
  if (/standardebooks\.org/i.test(homepage)) {
    return 'standard-ebooks';
  }
  if (/wikisource\.org/i.test(homepage)) {
    return 'wikisource';
  }
  if (/archive\.org/i.test(homepage)) {
    return 'internet-archive';
  }
  return 'other-public-domain';
}
