import dns from "dns";
import net from "net";
import type { ImportBookMode } from "../src/lib/importCostEstimator.ts";

export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
export const MAX_COMBINED_SOURCE_BYTES = 25 * 1024 * 1024;
export const MAX_MULTI_VOLUME_URLS = 20;

export interface RawSplitChapter {
  index: number;
  title: string;
  text: string;
  wordCount: number;
  charCount: number;
}

export interface SafePublicFetchOptions {
  fetchImpl?: typeof fetch;
  lookup?: (hostname: string) => Promise<Array<{ address: string }>>;
}

// ============================================================================
// SSRF-Hardened External Book Fetcher
// ============================================================================

function isBlockedIpv4Octets(a: number, b: number, c: number, d: number): boolean {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    !Number.isInteger(c) ||
    !Number.isInteger(d) ||
    a < 0 ||
    a > 255 ||
    b < 0 ||
    b > 255 ||
    c < 0 ||
    c > 255 ||
    d < 0 ||
    d > 255
  ) {
    return true;
  }
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved (224.0.0.0/4+)
  return false;
}

function isBlockedIpv4String(ipv4: string): boolean {
  const parts = ipv4.split(".").map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  return isBlockedIpv4Octets(parts[0], parts[1], parts[2], parts[3]);
}

function expandIpv6ToHextets(rawIpv6: string): number[] | null {
  const lower = rawIpv6.toLowerCase();
  if (!net.isIPv6(lower)) return null;

  // Handle mixed IPv4 tail (e.g., ::ffff:127.0.0.1 or 64:ff9b::169.254.169.254)
  let working = lower;
  const lastColon = working.lastIndexOf(":");
  const tail = lastColon >= 0 ? working.slice(lastColon + 1) : "";
  if (tail.includes(".")) {
    if (!net.isIPv4(tail)) return null;
    const octets = tail.split(".").map((p) => Number.parseInt(p, 10));
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return null;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = working.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseGroups = (seg: string): number[] | null => {
    if (!seg) return [];
    const tokens = seg.split(":");
    const nums: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      nums.push(Number.parseInt(token, 16));
    }
    return nums;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseGroups(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseGroups(doubleColonParts[0]);
  const right = parseGroups(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isBlockedHextetIpv4Pair(hHi: number, hLo: number): boolean {
  return isBlockedIpv4Octets(
    (hHi >> 8) & 0xff,
    hHi & 0xff,
    (hLo >> 8) & 0xff,
    hLo & 0xff,
  );
}

export function isPrivateOrBlockedIp(ip: string): boolean {
  const unbracketed = ip
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");

  if (net.isIPv4(unbracketed)) {
    return isBlockedIpv4String(unbracketed);
  }

  if (net.isIPv6(unbracketed)) {
    const h = expandIpv6ToHextets(unbracketed);
    if (!h) return true;

    const allZeroPrefix6 =
      h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;
    const allZeroPrefix5 =
      h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;

    // Unspecified (::) and Loopback (::1)
    if (allZeroPrefix6 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) {
      return true;
    }

    // IPv4-mapped IPv6 (::ffff:0:0/96, including WHATWG hex form ::ffff:7f00:1)
    if (allZeroPrefix5 && h[5] === 0xffff) {
      return isBlockedHextetIpv4Pair(h[6], h[7]);
    }

    // Deprecated IPv4-compatible IPv6 (::/96)
    if (allZeroPrefix6) {
      return true;
    }

    // IPv4-translated / SIIT (::ffff:0:0:0/96)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0xffff && h[5] === 0) {
      return isBlockedHextetIpv4Pair(h[6], h[7]);
    }

    // NAT64 well-known prefix (64:ff9b::/96) & local-use NAT64 (64:ff9b:1::/48)
    if (h[0] === 0x0064 && h[1] === 0xff9b) {
      if (h[2] === 0x0001) return true;
      if (h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
        return isBlockedHextetIpv4Pair(h[6], h[7]);
      }
    }

    // 6to4 (2002::/16) — inspect embedded IPv4
    if (h[0] === 0x2002) {
      return isBlockedHextetIpv4Pair(h[1], h[2]);
    }

    // Teredo (2001:0000::/32) & Documentation (2001:db8::/32)
    if (h[0] === 0x2001 && (h[1] === 0x0000 || h[1] === 0x0db8)) {
      return true;
    }

    // Unique Local Addresses (fc00::/7)
    if ((h[0] & 0xfe00) === 0xfc00) return true;

    // Link-Local (fe80::/10) & Deprecated Site-Local (fec0::/10)
    if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) return true;

    // Multicast (ff00::/8)
    if ((h[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

export async function assertSafePublicUrl(
  rawUrl: string,
  options?: Pick<SafePublicFetchOptions, "lookup">,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are permitted.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs with embedded credentials are not permitted.");
  }

  const rawHost = parsed.hostname.toLowerCase();
  const hostname = rawHost.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === "metadata" ||
    hostname === "metadata.google.internal" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa")
  ) {
    throw new Error("Local or internal hostnames are not permitted.");
  }

  const ipCandidate = hostname.replace(/%.*$/, "");
  if (net.isIP(ipCandidate)) {
    if (isPrivateOrBlockedIp(ipCandidate)) {
      throw new Error("Private or link-local IP addresses are not permitted.");
    }
    return parsed;
  }

  let resolved: Array<{ address: string }>;
  try {
    resolved = options?.lookup
      ? await options.lookup(hostname)
      : await dns.promises.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve host "${hostname}".`);
  }
  if (!resolved || resolved.length === 0) {
    throw new Error(`Host "${hostname}" did not resolve to any address.`);
  }
  for (const addr of resolved) {
    if (isPrivateOrBlockedIp(addr.address)) {
      throw new Error("Destination resolves to a private or restricted network address.");
    }
  }
  return parsed;
}

export function resolveGutenbergMirrorFallbackUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!/(^|\.)gutenberg\.org$/i.test(parsed.hostname)) return null;
    const idMatch = parsed.pathname.match(/\/(?:cache\/epub|ebooks|files)\/(\d+)/i);
    if (!idMatch) return null;
    const pgId = idMatch[1];
    return `https://gutenberg.pglaf.org/cache/epub/${pgId}/pg${pgId}.txt`;
  } catch {
    return null;
  }
}

async function fetchSafePublicBookBufferOnce(
  rawUrl: string,
  maxRedirects = 3,
  options?: SafePublicFetchOptions,
): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  const fetchFn = options?.fetchImpl ?? fetch;
  let currentUrl = rawUrl.trim();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl, options);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    let response: globalThis.Response;
    try {
      response = await fetchFn(safeUrl.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "VisualLibraryBookImporter/1.0 (+public-domain-fetcher)",
          Accept: "text/plain, text/html, application/epub+zip, */*;q=0.8",
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error(`Redirect (${response.status}) missing Location header.`);
      }
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw new Error(`Source returned HTTP ${response.status} (${response.statusText || "Error"}).`);
    }

    const contentLength = Number(response.headers.get("content-length") || "0");
    if (contentLength > MAX_SOURCE_BYTES) {
      throw new Error(
        `Source file exceeds ${(MAX_SOURCE_BYTES / (1024 * 1024)).toFixed(0)} MB limit.`,
      );
    }

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength > MAX_SOURCE_BYTES) {
      throw new Error(
        `Source file exceeds ${(MAX_SOURCE_BYTES / (1024 * 1024)).toFixed(0)} MB limit.`,
      );
    }

    const buffer = Buffer.from(arrayBuf);
    const contentType = (response.headers.get("content-type") || "").toLowerCase();

    // Standard Ebooks (and similar archives) serve a lightweight HTML download interstitial with
    // <meta http-equiv="refresh" content="0; url=...?download-token=..." /> before handing off the .epub binary.
    const looksLikeHtmlInterstitialForEpub =
      hop < maxRedirects &&
      (contentType.includes("html") || contentType.includes("xhtml")) &&
      buffer.byteLength < 120_000 &&
      (/\.epub(?:$|\?)/i.test(safeUrl.toString()) ||
        /standardebooks\.org\/ebooks\/.+\/downloads\//i.test(safeUrl.toString()));

    if (looksLikeHtmlInterstitialForEpub) {
      const htmlSnippet = buffer.toString("utf8");
      const metaRefreshMatch = htmlSnippet.match(
        /<meta\b[^>]*http-equiv\s*=\s*["']refresh["'][^>]*content\s*=\s*["'][^"']*url\s*=\s*([^"';\s]+)["']/i,
      );
      if (metaRefreshMatch?.[1]) {
        const nextUrl = new URL(metaRefreshMatch[1], safeUrl).toString();
        if (nextUrl !== safeUrl.toString()) {
          currentUrl = nextUrl;
          continue;
        }
      }
    }

    return {
      buffer,
      contentType,
      finalUrl: safeUrl.toString(),
    };
  }
  throw new Error("Too many redirects while fetching source URL.");
}

export async function fetchSafePublicBookBuffer(
  rawUrl: string,
  maxRedirects = 3,
  options?: SafePublicFetchOptions,
): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  try {
    return await fetchSafePublicBookBufferOnce(rawUrl, maxRedirects, options);
  } catch (err: any) {
    const msg = String(err?.message || "");
    const mirrorUrl = resolveGutenbergMirrorFallbackUrl(rawUrl);
    const shouldRetryMirror =
      Boolean(mirrorUrl) &&
      (/HTTP 5\d\d/i.test(msg) || /abort|timeout|fetch failed|network|ECONN|ETIMEDOUT/i.test(msg));
    if (mirrorUrl && shouldRetryMirror) {
      return await fetchSafePublicBookBufferOnce(mirrorUrl, maxRedirects, options);
    }
    throw err;
  }
}

// ============================================================================
// Text Extraction (Plain Text, HTML, EPUB) & Gutenberg Cleaning
// ============================================================================

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

export function htmlToPlainText(html: string): string {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    // Strip Standard Ebooks / EPUB3 inline footnote reference links before tag removal
    .replace(
      /<a\b[^>]*(?:epub:type=["']noteref["']|role=["']doc-noteref["']|class=["'][^"']*noteref[^"']*["'])[^>]*>[\s\S]*?<\/a>/gi,
      "",
    )
    .replace(/<(?:h[1-6]|p|div|section|article|blockquote|li|tr|br)\b[^>]*>/gi, "\n\n")
    .replace(/<\/(?:h[1-6]|p|div|section|article|blockquote|li|tr)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return decodeHtmlEntities(withoutNoise)
    .replace(/\u200a/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function stripGutenbergBoilerplate(raw: string): string {
  let text = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const startMatch = text.match(/\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  if (startMatch && startMatch.index !== undefined) {
    text = text.slice(startMatch.index + startMatch[0].length);
  }
  const endMatch = text.match(/\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG EBOOK[^\n]*\*\*\*/i);
  if (endMatch && endMatch.index !== undefined) {
    text = text.slice(0, endMatch.index);
  }
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

export function extractGutenbergHeaderHints(raw: string): {
  title?: string;
  author?: string;
} {
  const header = raw.slice(0, 3500);
  const titleMatch = header.match(/^Title:\s*(.+)$/im);
  const authorMatch = header.match(/^Author:\s*(.+)$/im);
  return {
    title: titleMatch?.[1]?.trim(),
    author: authorMatch?.[1]?.trim(),
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function slugifyBookId(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || `book-${Date.now().toString(36)}`;
}

export function cleanNumeralFreeHeading(rawHeading: string, fallbackIndex: number): string {
  const cleaned = rawHeading
    .replace(/^(?:chapter|book|part|act|canto|section|letter|stave)\s+(?:[ivxlcdm]+|\d+|[a-z-]+)\s*[:.\-—–]?\s*/i, "")
    .replace(/\b(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)\b/g, "")
    .replace(/\d+/g, "")
    .replace(/^[:.\-—–\s]+|[:.\-—–\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length >= 3 && !/^[ivxlcdm.\s-]+$/i.test(cleaned)) {
    return cleaned.slice(0, 120);
  }
  const literaryMovements = [
    "Opening Threshold",
    "Gathering Currents",
    "Unspoken Reckoning",
    "Changing Winds",
    "Crossroads of Fate",
    "Shadows Lengthen",
    "Hidden Counsel",
    "Turning Point",
    "Deepening Storm",
    "Distant Horizon",
    "Quiet Resolve",
    "Final Reckoning",
  ];
  return literaryMovements[fallbackIndex % literaryMovements.length];
}

const STRICT_UPPERCASE_ROMAN_RE =
  /^(M{0,3})(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

export function parseStrictRomanNumeral(raw: string): number | null {
  const token = raw.trim().replace(/\.$/, "");
  if (!token || token.length > 10 || !STRICT_UPPERCASE_ROMAN_RE.test(token)) {
    return null;
  }
  const values: Record<string, number> = {
    I: 1,
    V: 5,
    X: 10,
    L: 50,
    C: 100,
    D: 500,
    M: 1000,
  };
  let total = 0;
  for (let i = 0; i < token.length; i++) {
    const cur = values[token[i]];
    const next = i + 1 < token.length ? values[token[i + 1]] : 0;
    total += cur < next ? -cur : cur;
  }
  return total >= 1 && total <= 200 ? total : null;
}

export function isPlausibleSequentialNumbering(numbers: number[]): boolean {
  if (numbers.length < 2) return false;
  if (numbers[0] > 2) return false;
  let progressiveSteps = 0;
  for (let i = 1; i < numbers.length; i++) {
    const prev = numbers[i - 1];
    const cur = numbers[i];
    if (cur === prev + 1 || cur === 1 || (cur > prev && cur <= prev + 2)) {
      progressiveSteps += 1;
    }
  }
  return progressiveSteps / (numbers.length - 1) >= 0.7;
}

function buildChaptersFromHeadings(
  lines: string[],
  realHeadings: Array<{ lineIdx: number; rawTitle: string }>,
): RawSplitChapter[] {
  const chapters: RawSplitChapter[] = [];
  for (let i = 0; i < realHeadings.length; i++) {
    const start = realHeadings[i].lineIdx;
    const end =
      i + 1 < realHeadings.length ? realHeadings[i + 1].lineIdx : lines.length;
    const chunkText = lines.slice(start, end).join("\n").trim();
    if (chunkText.length < 120) continue;
    chapters.push({
      index: chapters.length + 1,
      title: cleanNumeralFreeHeading(realHeadings[i].rawTitle, chapters.length),
      text: chunkText,
      wordCount: countWords(chunkText),
      charCount: chunkText.length,
    });
  }
  return chapters;
}

export function splitBookTextIntoChaptersWithMeta(cleanText: string): {
  chapters: RawSplitChapter[];
  usedSyntheticChunking: boolean;
} {
  const lines = cleanText.split("\n");
  const headingPattern =
    /^\s*(?:CHAPTER|Chapter|CHAP\.?|Chap\.?|BOOK|Book|PART|Part|ACT|Act|CANTO|Canto|LETTER|Letter|STAVE|Stave|SECTION|Section)\s+(?:[IVXLCDM]+|\d+|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Thirteen|Fourteen|Fifteen|Sixteen|Seventeen|Eighteen|Nineteen|Twenty|First|Second|Third|Fourth|Fifth)(?:\[\d+\])?\b[^\n]{0,90}$/;

  const headingIndices: Array<{ lineIdx: number; rawTitle: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.length > 110) continue;
    if (headingPattern.test(line)) {
      const nextLine = (lines[i + 1] || "").trim();
      const subtitle =
        nextLine &&
        nextLine.length <= 90 &&
        !headingPattern.test(nextLine) &&
        !/[.!?]$/.test(nextLine)
          ? nextLine
          : "";
      headingIndices.push({
        lineIdx: i,
        rawTitle: subtitle ? `${line}: ${subtitle}` : line,
      });
    }
  }

  const realHeadings: Array<{ lineIdx: number; rawTitle: string }> = [];
  for (let i = 0; i < headingIndices.length; i++) {
    const cur = headingIndices[i];
    const nextLineIdx =
      i + 1 < headingIndices.length ? headingIndices[i + 1].lineIdx : lines.length;
    const bodyText = lines
      .slice(cur.lineIdx + 1, nextLineIdx)
      .join("\n")
      .trim();
    if (bodyText.length >= 350) {
      realHeadings.push(cur);
    }
  }

  if (realHeadings.length >= 2) {
    const chapters = buildChaptersFromHeadings(lines, realHeadings);
    if (chapters.length >= 2) {
      return { chapters, usedSyntheticChunking: false };
    }
  }

  // Pass 2: Standalone uppercase Roman numeral headings (e.g., "I", "II", "III", ..., "IX", or "I. Title")
  // Common across Project Gutenberg novels such as The Great Gatsby, Heart of Darkness, The Sun Also Rises.
  const romanCandidates: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.length > 90) continue;
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
    if (!prevBlank) continue;

    // Bare uppercase Roman numeral on an isolated line ("I", "II", "III", "IV.", etc.)
    const bareNum = parseStrictRomanNumeral(trimmed);
    if (bareNum !== null && nextBlank) {
      romanCandidates.push({ lineIdx: i, rawTitle: trimmed, num: bareNum });
      continue;
    }

    // Uppercase Roman numeral + punctuation + short title ("I. The Arrival", "IV — East Egg")
    const titledMatch = trimmed.match(/^([IVXLCDM]{1,7})(?:\.|\s*[—–:-])\s+(.{2,75})$/);
    if (titledMatch) {
      const titledNum = parseStrictRomanNumeral(titledMatch[1]);
      const rest = titledMatch[2].trim();
      if (
        titledNum !== null &&
        nextBlank &&
        !/[.!?]["'”’]?$/.test(rest)
      ) {
        romanCandidates.push({ lineIdx: i, rawTitle: rest, num: titledNum });
      }
    }
  }

  const realRomanHeadings: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < romanCandidates.length; i++) {
    const cur = romanCandidates[i];
    const nextLineIdx =
      i + 1 < romanCandidates.length ? romanCandidates[i + 1].lineIdx : lines.length;
    const bodyText = lines
      .slice(cur.lineIdx + 1, nextLineIdx)
      .join("\n")
      .trim();
    if (bodyText.length >= 350) {
      realRomanHeadings.push(cur);
    }
  }

  if (
    realRomanHeadings.length >= 2 &&
    isPlausibleSequentialNumbering(realRomanHeadings.map((h) => h.num))
  ) {
    const chapters = buildChaptersFromHeadings(lines, realRomanHeadings);
    if (chapters.length >= 2) {
      return { chapters, usedSyntheticChunking: false };
    }
  }

  // Pass 3: Standalone sequential numbered headings ("1", "2", "3" or "1. Title") surrounded by blank lines
  const numericCandidates: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.length > 90) continue;
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextBlank = i === lines.length - 1 || !lines[i + 1].trim();
    if (!prevBlank || !nextBlank) continue;

    const bareMatch = trimmed.match(/^(\d{1,3})\.?$/);
    if (bareMatch) {
      const num = Number.parseInt(bareMatch[1], 10);
      if (num >= 1 && num <= 200) {
        numericCandidates.push({ lineIdx: i, rawTitle: trimmed, num });
        continue;
      }
    }

    const titledMatch = trimmed.match(/^(\d{1,3})(?:\.|\s*[—–:-])\s+(.{2,75})$/);
    if (titledMatch) {
      const num = Number.parseInt(titledMatch[1], 10);
      const rest = titledMatch[2].trim();
      if (num >= 1 && num <= 200 && !/[.!?]["'”’]?$/.test(rest)) {
        numericCandidates.push({ lineIdx: i, rawTitle: rest, num });
      }
    }
  }

  const realNumericHeadings: Array<{ lineIdx: number; rawTitle: string; num: number }> = [];
  for (let i = 0; i < numericCandidates.length; i++) {
    const cur = numericCandidates[i];
    const nextLineIdx =
      i + 1 < numericCandidates.length ? numericCandidates[i + 1].lineIdx : lines.length;
    const bodyText = lines
      .slice(cur.lineIdx + 1, nextLineIdx)
      .join("\n")
      .trim();
    if (bodyText.length >= 350) {
      realNumericHeadings.push(cur);
    }
  }

  if (
    realNumericHeadings.length >= 2 &&
    isPlausibleSequentialNumbering(realNumericHeadings.map((h) => h.num))
  ) {
    const chapters = buildChaptersFromHeadings(lines, realNumericHeadings);
    if (chapters.length >= 2) {
      return { chapters, usedSyntheticChunking: false };
    }
  }

  const paragraphs = cleanText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const targetChars = 24_000;
  const fallbackChapters: RawSplitChapter[] = [];
  let buffer: string[] = [];
  let currentChars = 0;

  const flush = () => {
    if (buffer.length === 0) return;
    const text = buffer.join("\n\n").trim();
    if (!text) return;
    fallbackChapters.push({
      index: fallbackChapters.length + 1,
      title: cleanNumeralFreeHeading("", fallbackChapters.length),
      text,
      wordCount: countWords(text),
      charCount: text.length,
    });
    buffer = [];
    currentChars = 0;
  };

  for (const para of paragraphs) {
    if (currentChars > 0 && currentChars + para.length > targetChars) {
      flush();
    }
    buffer.push(para);
    currentChars += para.length + 2;
  }
  flush();

  return { chapters: fallbackChapters, usedSyntheticChunking: true };
}

export function splitBookTextIntoChapters(cleanText: string): RawSplitChapter[] {
  return splitBookTextIntoChaptersWithMeta(cleanText).chapters;
}

export function formatReadingEstimate(words: number): string {
  const minutes = Math.max(5, Math.round(words / 225));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round((minutes / 60) * 2) / 2;
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

export function normalizeBookMode(
  raw: unknown,
  fallback: ImportBookMode = "public_domain_prose",
): ImportBookMode {
  if (
    raw === "public_domain_prose" ||
    raw === "early_modern_verse" ||
    raw === "editorial_adaptation"
  ) {
    return raw;
  }
  return fallback;
}

/**
 * Parses either a single `sourceUrl` (which may also contain newline-separated URLs)
 * or an explicit `sourceUrls` array into a deduplicated, ordered list of volume URLs.
 */
export function parseMultiVolumeUrls(
  sourceUrl?: unknown,
  sourceUrls?: unknown,
): string[] {
  const rawList: string[] = [];
  if (Array.isArray(sourceUrls)) {
    for (const entry of sourceUrls) {
      if (typeof entry === "string") {
        for (const line of entry.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (trimmed) rawList.push(trimmed);
        }
      }
    }
  }
  if (typeof sourceUrl === "string" && sourceUrl.trim()) {
    for (const line of sourceUrl.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) rawList.push(trimmed);
    }
  }
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const url of rawList) {
    if (seen.has(url)) continue;
    seen.add(url);
    deduped.push(url);
  }
  if (deduped.length > MAX_MULTI_VOLUME_URLS) {
    throw new Error(
      `Too many volume URLs (${deduped.length}). Maximum supported is ${MAX_MULTI_VOLUME_URLS} volumes per omnibus.`,
    );
  }
  return deduped;
}

export interface StitchedVolumeInput {
  volumeIndex: number;
  volumeTitle?: string;
  sourceUrl: string;
  chapters: RawSplitChapter[];
  cleanText: string;
}

export interface StitchedMultiVolumeResult {
  chapters: RawSplitChapter[];
  cleanText: string;
  volumeCount: number;
  resolvedUrls: string[];
  totalWords: number;
  totalChars: number;
}

/**
 * Stitches cleaned per-volume chapters and text into a single ordered omnibus book.
 * Renumbers chapters sequentially (1..N) and prefixes chapter headings with their volume
 * label when needed so duplicate headings (e.g. "Chapter I" in Vol. 1 & Vol. 2) stay distinct.
 */
export function stitchMultiVolumeChapters(
  volumes: StitchedVolumeInput[],
): StitchedMultiVolumeResult {
  const chapters: RawSplitChapter[] = [];
  const textParts: string[] = [];
  const resolvedUrls: string[] = [];
  let runningIndex = 1;

  for (const vol of volumes) {
    resolvedUrls.push(vol.sourceUrl);
    const cleanVolTitle = (vol.volumeTitle || "").replace(/\s+/g, " ").trim().slice(0, 90);
    const volPrefix = cleanVolTitle
      ? `Vol. ${vol.volumeIndex}: ${cleanVolTitle}`
      : `Volume ${vol.volumeIndex}`;

    if (vol.cleanText.trim()) {
      textParts.push(vol.cleanText.trim());
    }

    for (const ch of vol.chapters) {
      const rawTitle = (ch.title || "").replace(/\s+/g, " ").trim();
      const lowerTitle = rawTitle.toLowerCase();
      const lowerVolTitle = cleanVolTitle.toLowerCase();
      const alreadyHasVolumeLabel =
        /^vol(?:ume)?\.?\s*\d+\b/i.test(rawTitle) ||
        (lowerVolTitle.length >= 4 && lowerTitle.startsWith(lowerVolTitle));

      const finalTitle = alreadyHasVolumeLabel
        ? rawTitle
        : rawTitle
          ? `${volPrefix} — ${rawTitle}`
          : volPrefix;

      chapters.push({
        index: runningIndex++,
        title: finalTitle.slice(0, 180),
        text: ch.text,
        wordCount: ch.wordCount,
        charCount: ch.charCount,
      });
    }
  }

  const cleanText = textParts.join("\n\n");
  const totalWords = chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const totalChars = cleanText.length;

  return {
    chapters,
    cleanText,
    volumeCount: volumes.length,
    resolvedUrls,
    totalWords,
    totalChars,
  };
}
