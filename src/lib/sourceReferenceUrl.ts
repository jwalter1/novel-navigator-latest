/**
 * Normalizes a book's original source reference URL for human browsing.
 * For Standard Ebooks download/EPUB URLs (e.g.
 * `https://standardebooks.org/ebooks/<author>/<title>[/<translator>]/downloads/<file>.epub?source=download`),
 * returns the book's Standard Ebooks landing page (`https://standardebooks.org/ebooks/<author>/<title>[/<translator>]`).
 */
export function resolveSourceReferenceUrl(url?: string | null): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    if (/(^|\.)standardebooks\.org$/i.test(parsed.hostname)) {
      const cleanedPath = parsed.pathname
        .replace(/\/downloads(?:\/.*)?$/i, "")
        .replace(/\/text(?:\/.*)?$/i, "")
        .replace(/\/+$/, "");
      if (/^\/ebooks\/[^/]+\/[^/]+/i.test(cleanedPath)) {
        return `https://standardebooks.org${cleanedPath}`;
      }
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}
