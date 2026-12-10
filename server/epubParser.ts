import JSZip from "jszip";

export interface ParsedEpubMetadata {
  title?: string;
  author?: string;
  year?: string;
  description?: string;
  subjects: string[];
  language?: string;
  publisher?: string;
  isStandardEbooks: boolean;
}

export interface ParsedEpubChapter {
  index: number;
  title: string;
  rawHeading: string;
  text: string;
  wordCount: number;
  charCount: number;
  sourceHref: string;
  epubTypes: string[];
}

export interface ParsedEpubBook {
  metadata: ParsedEpubMetadata;
  chapters: ParsedEpubChapter[];
  /** True when chapters were deterministically extracted from EPUB spine/section semantic tags */
  usedSemanticChapters: boolean;
  /** Joined body text of all kept narrative chapters (or cleaned fallback text) */
  plainText: string;
  /** Unfiltered plain text across all spine entries (used if user disables front/back matter stripping) */
  fullRawText: string;
  skippedSections: Array<{ href: string; reason: string }>;
  stats: {
    totalSpineFiles: number;
    keptSpineFiles: number;
    skippedSpineFiles: number;
    extractedChapters: number;
  };
}

export interface ParseEpubOptions {
  stripFrontBackMatter?: boolean;
  cleanHeadingTitle?: (rawHeading: string, fallbackIndex: number) => string;
}

const SKIP_SEMANTIC_TOKENS = new Set([
  "titlepage",
  "title-page",
  "halftitlepage",
  "halftitle",
  "half-title",
  "imprint",
  "colophon",
  "uncopyright",
  "copyright-page",
  "copyright",
  "toc",
  "doc-toc",
  "loi",
  "lot",
  "cover",
  "coverpage",
  "frontispiece",
  "acknowledgments",
  "acknowledgements",
  "doc-acknowledgments",
  "endnotes",
  "doc-endnotes",
  "footnotes",
  "bibliography",
  "doc-bibliography",
  "index",
  "doc-index",
  "glossary",
  "doc-glossary",
  "advertisements",
  "nav",
  "landmarks",
  "page-list",
  "contributors",
  "about-the-author",
  "also-by",
  "credits",
  "dedication",
  "doc-dedication",
  "epigraph",
  "doc-epigraph",
  "foreword",
  "doc-foreword",
  "introduction",
  "doc-introduction",
  "preface",
  "doc-preface",
  "translators-note",
  "editors-note",
  "biographical-note",
  "appendix",
  "doc-appendix",
  "errata",
  "erratum",
  "list-of-illustrations",
  "illustrations",
]);

const NARRATIVE_KEEP_TOKENS = new Set([
  "chapter",
  "doc-chapter",
  "prologue",
  "doc-prologue",
  "epilogue",
  "doc-epilogue",
  "bodymatter",
  "z3998:fiction",
  "z3998:drama",
  "z3998:poem",
  "z3998:essay",
  "z3998:letter",
  "z3998:short-story",
  "letter",
  "act",
  "canto",
  "stave",
  "story",
  "short-story",
  "subchapter",
]);

const DIVIDER_CONTAINER_TOKENS = new Set([
  "part",
  "doc-part",
  "volume",
  "book",
  "division",
  "halftitlepage",
  "halftitle",
]);

const CHAPTER_SECTION_TOKENS = new Set([
  "chapter",
  "doc-chapter",
  "prologue",
  "doc-prologue",
  "epilogue",
  "doc-epilogue",
  "z3998:letter",
  "z3998:short-story",
  "z3998:poem",
  "z3998:essay",
  "letter",
  "act",
  "canto",
  "stave",
  "story",
  "subchapter",
]);

const SKIP_FILENAME_STEM_RE =
  /^(?:titlepage|title[-_]?page|halftitlepage|half[-_]?title|imprint|colophon|uncopyright|copyright|toc|nav|contents|loi|lot|cover|frontispiece|acknowledg(?:e)?ments?|endnotes?|footnotes?|notes|bibliography|index|glossary|dedication|epigraph|foreword|introduction|preface|translator[-_]?s?[-_]?note|editor[-_]?s?[-_]?note|appendix|about|credits|advertisements?|list[-_]?of[-_]?illustrations?)$/i;

const NARRATIVE_FILENAME_STEM_RE =
  /^(?:chapter|chap|ch|prologue|epilogue|letter|act|canto|stave|story|book|part|section|scene)[-_.\d]*/i;

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function decodeEpubHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&thinsp;|&ensp;|&emsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–")
    .replace(/&hellip;/gi, "…")
    .replace(/&ldquo;/gi, "“")
    .replace(/&rdquo;/gi, "”")
    .replace(/&lsquo;/gi, "‘")
    .replace(/&rsquo;/gi, "’")
    .replace(/&laquo;/gi, "«")
    .replace(/&raquo;/gi, "»")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    });
}

export function epubHtmlToPlainText(html: string): string {
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head\b[\s\S]*?<\/head>/gi, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, " ")
    // Strip embedded figures / illustrations and their captions
    .replace(/<figure\b[\s\S]*?<\/figure>/gi, "\n")
    // Strip Standard Ebooks / EPUB3 inline footnote reference links (superscripts like [1])
    .replace(
      /<a\b[^>]*(?:epub:type\s*=\s*["'][^"']*noteref[^"']*["']|role\s*=\s*["']doc-noteref["']|class\s*=\s*["'][^"']*noteref[^"']*["'])[^>]*>[\s\S]*?<\/a>/gi,
      "",
    )
    // Strip EPUB3 semantic pagebreak markers so print page numbers never leak into text
    .replace(
      /<(?:span|a|div)\b[^>]*(?:epub:type\s*=\s*["'][^"']*pagebreak[^"']*["']|role\s*=\s*["']doc-pagebreak["'])[^>]*>[\s\S]*?<\/(?:span|a|div)>/gi,
      "",
    )
    .replace(
      /<(?:span|a|div)\b[^>]*(?:epub:type\s*=\s*["'][^"']*pagebreak[^"']*["']|role\s*=\s*["']doc-pagebreak["'])[^>]*\/>/gi,
      "",
    )
    // Preserve poetry / drama line breaks cleanly
    .replace(/<br\b[^>]*\/?>/gi, "\n")
    // Block boundaries become paragraph breaks
    .replace(
      /<\/?(?:h[1-6]|p|div|section|article|blockquote|header|hgroup|li|tr|hr|dd|dt|pre)\b[^>]*>/gi,
      "\n\n",
    )
    // Replace remaining inline tags without gluing adjacent words across block-like spans
    .replace(/<[^>]+>/g, "");

  return decodeEpubHtmlEntities(cleaned)
    .replace(/\u200a|\u2009|\u00a0/g, " ")
    .replace(/\uFEFF/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripInlineTagsToSingleLine(htmlFragment: string): string {
  const withoutRefs = htmlFragment
    .replace(
      /<a\b[^>]*(?:epub:type\s*=\s*["'][^"']*noteref[^"']*["']|role\s*=\s*["']doc-noteref["'])[^>]*>[\s\S]*?<\/a>/gi,
      "",
    )
    .replace(/<br\b[^>]*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeEpubHtmlEntities(withoutRefs)
    .replace(/\u200a|\u2009|\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveRelativeZipPath(baseDir: string, relHref: string): string {
  const cleanHref = decodeURIComponent(relHref.split("#")[0].split("?")[0]).trim();
  const combined = baseDir ? `${baseDir}${cleanHref}` : cleanHref;
  const parts = combined.split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join("/");
}

function getTagAttribute(tagText: string, attrName: string): string {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const match = tagText.match(re);
  return (match?.[1] ?? match?.[2] ?? "").trim();
}

function tokenizeAttrValues(...values: string[]): string[] {
  const tokens: string[] = [];
  for (const val of values) {
    for (const tok of val.toLowerCase().split(/\s+/)) {
      const clean = tok.trim();
      if (clean) tokens.push(clean);
    }
  }
  return tokens;
}

function extractBodyContent(xhtml: string): {
  bodyTag: string;
  bodyInner: string;
  headTitle: string;
} {
  const headTitleMatch = xhtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const headTitle = headTitleMatch ? stripInlineTagsToSingleLine(headTitleMatch[1]) : "";

  const bodyMatch = xhtml.match(/<body\b([^>]*)>([\s\S]*?)<\/body>/i);
  if (bodyMatch) {
    return {
      bodyTag: `<body${bodyMatch[1]}>`,
      bodyInner: bodyMatch[2],
      headTitle,
    };
  }
  return {
    bodyTag: "<body>",
    bodyInner: xhtml,
    headTitle,
  };
}

interface TopLevelSectionBlock {
  openTag: string;
  innerHtml: string;
  epubTypes: string[];
  role: string;
  id: string;
}

/**
 * Finds direct top-level `<section ...>...</section>` (or `<article>`) blocks inside a body
 * using balanced tag depth counting so nested subsections never corrupt chapter splits.
 */
function extractTopLevelSections(bodyInner: string): TopLevelSectionBlock[] {
  const blocks: TopLevelSectionBlock[] = [];
  const tagRe = /<\/?section\b[^>]*>/gi;
  let depth = 0;
  let startOpenTag = "";
  let contentStart = -1;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(bodyInner)) !== null) {
    const token = match[0];
    const isClosing = token.startsWith("</");
    const isSelfClosing = /\/>$/.test(token);

    if (!isClosing && !isSelfClosing) {
      if (depth === 0) {
        startOpenTag = token;
        contentStart = match.index + token.length;
      }
      depth += 1;
    } else if (isClosing) {
      depth -= 1;
      if (depth === 0 && contentStart >= 0) {
        const innerHtml = bodyInner.slice(contentStart, match.index);
        blocks.push({
          openTag: startOpenTag,
          innerHtml,
          epubTypes: tokenizeAttrValues(getTagAttribute(startOpenTag, "epub:type")),
          role: getTagAttribute(startOpenTag, "role").toLowerCase(),
          id: getTagAttribute(startOpenTag, "id"),
        });
        contentStart = -1;
        startOpenTag = "";
      } else if (depth < 0) {
        depth = 0;
      }
    }
  }

  return blocks;
}

/**
 * Extracts the best authorial chapter heading from a chapter's XHTML fragment,
 * prioritizing Standard Ebooks / EPUB3 semantic title tags (`epub:type="title"`, `<hgroup>`, `<h1..h3>`).
 */
function extractChapterHeadingFromHtml(
  htmlFragment: string,
  tocLabel?: string,
  headTitle?: string,
): string {
  // Inspect only the opening header zone (first 1,800 chars) so mid-chapter subheadings aren't grabbed
  const headerSlice = htmlFragment.slice(0, 1800);

  // 1. Explicit semantic title inside heading/header/hgroup: e.g. <p epub:type="title">Down the Rabbit-Hole</p>
  const semanticTitleMatch = headerSlice.match(
    /<(?:p|span|h[1-3])\b[^>]*epub:type\s*=\s*["'][^"']*\btitle\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|span|h[1-3])>/i,
  );
  const semanticSubtitleMatch = headerSlice.match(
    /<(?:p|span|h[2-4])\b[^>]*epub:type\s*=\s*["'][^"']*\bsubtitle\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|span|h[2-4])>/i,
  );

  if (semanticTitleMatch) {
    const titleText = stripInlineTagsToSingleLine(semanticTitleMatch[1]);
    const subtitleText = semanticSubtitleMatch
      ? stripInlineTagsToSingleLine(semanticSubtitleMatch[1])
      : "";
    if (titleText) {
      if (subtitleText && titleText.length + subtitleText.length <= 105) {
        return `${titleText}: ${subtitleText}`;
      }
      return titleText;
    }
  }

  // 2. <hgroup> containing ordinal + title paragraph
  const hgroupMatch = headerSlice.match(/<hgroup\b[^>]*>([\s\S]*?)<\/hgroup>/i);
  if (hgroupMatch) {
    const groupHtml = hgroupMatch[1];
    // Prefer a <p> inside <hgroup> (Standard Ebooks puts chapter title in <p>, ordinal in <h2>)
    const pInsideGroup = groupHtml.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
    if (pInsideGroup) {
      const pText = stripInlineTagsToSingleLine(pInsideGroup[1]);
      if (pText.length >= 2) return pText;
    }
    const groupText = stripInlineTagsToSingleLine(groupHtml);
    if (groupText.length >= 1) return groupText;
  }

  // 3. First <h1>, <h2>, or <h3> inside opening zone
  const headingMatch = headerSlice.match(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/i);
  if (headingMatch) {
    const hText = stripInlineTagsToSingleLine(headingMatch[2]);
    if (hText) return hText;
  }

  // 4. TOC navigation label (from toc.xhtml or toc.ncx)
  if (tocLabel && tocLabel.trim()) {
    return tocLabel.trim();
  }

  // 5. XHTML <head><title>
  if (headTitle && headTitle.trim()) {
    return headTitle.trim();
  }

  return "";
}

function defaultCleanHeadingTitle(rawHeading: string, fallbackIndex: number): string {
  const cleaned = rawHeading
    .replace(
      /^(?:chapter|chap\.?|book|part|act|canto|section|letter|stave)\s+(?:[ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s*[:.\-—–]?\s*/i,
      "",
    )
    .replace(/^\s*(?:[IVXLCDM]{1,7}|\d{1,3})\s*[:.\-—–]\s*/, "")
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

function parseOpfMetadata(opfXml: string): ParsedEpubMetadata {
  const metaMatch = opfXml.match(/<metadata\b[^>]*>([\s\S]*?)<\/metadata>/i);
  const metaXml = metaMatch ? metaMatch[1] : opfXml;

  // Map OPF3 <meta refines="#id" property="...">value</meta> refinements
  const refinements = new Map<string, Record<string, string>>();
  const refineRe = /<meta\b([^>]*)>([\s\S]*?)<\/meta>/gi;
  let refineMatch: RegExpExecArray | null;
  while ((refineMatch = refineRe.exec(metaXml)) !== null) {
    const attrs = refineMatch[1];
    const refines = getTagAttribute(`<meta ${attrs}>`, "refines").replace(/^#/, "");
    const prop = getTagAttribute(`<meta ${attrs}>`, "property").toLowerCase();
    if (refines && prop) {
      const existing = refinements.get(refines) || {};
      existing[prop] = stripInlineTagsToSingleLine(refineMatch[2]).toLowerCase();
      refinements.set(refines, existing);
    }
  }

  // Extract titles (prefer id="title" or title-type="main", skipping subtitles)
  const titleEntries: Array<{ id: string; text: string; type?: string }> = [];
  const titleRe = /<dc:title\b([^>]*)>([\s\S]*?)<\/dc:title>/gi;
  let m: RegExpExecArray | null;
  while ((m = titleRe.exec(metaXml)) !== null) {
    const id = getTagAttribute(`<t ${m[1]}>`, "id");
    const text = stripInlineTagsToSingleLine(m[2]);
    if (!text) continue;
    const type = id ? refinements.get(id)?.["title-type"] : undefined;
    titleEntries.push({ id, text, type });
  }
  const title =
    titleEntries.find((t) => t.id === "title")?.text ||
    titleEntries.find((t) => t.type === "main")?.text ||
    titleEntries.find((t) => t.id !== "subtitle" && t.type !== "subtitle")?.text ||
    titleEntries[0]?.text;

  // Extract primary author (prefer id="author" or MARC role="aut", skipping translators/illustrators)
  const creatorEntries: Array<{ id: string; text: string; role?: string }> = [];
  const creatorRe = /<dc:creator\b([^>]*)>([\s\S]*?)<\/dc:creator>/gi;
  while ((m = creatorRe.exec(metaXml)) !== null) {
    const tag = `<c ${m[1]}>`;
    const id = getTagAttribute(tag, "id");
    const opfRole = getTagAttribute(tag, "opf:role").toLowerCase();
    const text = stripInlineTagsToSingleLine(m[2]);
    if (!text) continue;
    const role = opfRole || (id ? refinements.get(id)?.["role"] : undefined);
    creatorEntries.push({ id, text, role });
  }
  const author =
    creatorEntries.find((c) => c.id === "author")?.text ||
    creatorEntries.find((c) => c.role === "aut")?.text ||
    creatorEntries.find((c) => !c.role || !/^(?:trl|ill|edt|art|ctb|pbl|bkd|tyd)$/.test(c.role))
      ?.text ||
    creatorEntries[0]?.text;

  // Extract description (dc:description or se:long-description)
  const descMatch = metaXml.match(/<dc:description\b[^>]*>([\s\S]*?)<\/dc:description>/i);
  const longDescMatch = metaXml.match(
    /<meta\b[^>]*property\s*=\s*["']se:long-description["'][^>]*>([\s\S]*?)<\/meta>/i,
  );
  const descriptionRaw = descMatch?.[1] || longDescMatch?.[1] || "";
  const description = descriptionRaw ? stripInlineTagsToSingleLine(descriptionRaw) : undefined;

  // Extract subjects
  const subjectSet = new Set<string>();
  const subjectRe = /<dc:subject\b[^>]*>([\s\S]*?)<\/dc:subject>/gi;
  while ((m = subjectRe.exec(metaXml)) !== null) {
    const val = stripInlineTagsToSingleLine(m[1]);
    if (val) subjectSet.add(val);
  }

  const langMatch = metaXml.match(/<dc:language\b[^>]*>([\s\S]*?)<\/dc:language>/i);
  const language = langMatch ? stripInlineTagsToSingleLine(langMatch[1]) : undefined;

  const pubMatch = metaXml.match(/<dc:publisher\b[^>]*>([\s\S]*?)<\/dc:publisher>/i);
  const publisher = pubMatch ? stripInlineTagsToSingleLine(pubMatch[1]) : undefined;

  const isStandardEbooks =
    /standard\s*ebooks/i.test(publisher || "") ||
    /standardebooks\.org/i.test(metaXml);

  // Only treat dc:date as original publication year if it's clearly historical (not an EPUB build timestamp)
  let year: string | undefined;
  const dateMatch = metaXml.match(/<dc:date\b[^>]*>([\s\S]*?)<\/dc:date>/i);
  if (dateMatch && !isStandardEbooks) {
    const yrMatch = dateMatch[1].match(/\b(1[0-9]{3})\b/);
    if (yrMatch) {
      const numericYear = Number.parseInt(yrMatch[1], 10);
      if (numericYear >= 1000 && numericYear <= 1995) {
        year = yrMatch[1];
      }
    }
  }

  return {
    title,
    author,
    year,
    description,
    subjects: Array.from(subjectSet),
    language,
    publisher,
    isStandardEbooks,
  };
}

async function parseTocLabels(
  zip: JSZip,
  opfDir: string,
  navHref?: string,
  ncxHref?: string,
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();

  // 1. EPUB 3 Navigation Document (toc.xhtml)
  if (navHref) {
    const navPath = resolveRelativeZipPath(opfDir, navHref);
    const navFile = zip.files[navPath];
    if (navFile) {
      const navDir = navPath.includes("/") ? navPath.slice(0, navPath.lastIndexOf("/") + 1) : "";
      const navXml = await navFile.async("string");
      const tocNavMatch = navXml.match(
        /<nav\b[^>]*(?:epub:type\s*=\s*["'][^"']*\btoc\b[^"']*["']|role\s*=\s*["']doc-toc["'])[^>]*>([\s\S]*?)<\/nav>/i,
      );
      const navBody = tocNavMatch ? tocNavMatch[1] : navXml;
      const linkRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let match: RegExpExecArray | null;
      while ((match = linkRe.exec(navBody)) !== null) {
        const rawHref = match[1];
        const label = stripInlineTagsToSingleLine(match[2]);
        if (!label) continue;
        const [hrefFile, fragment] = rawHref.split("#");
        const resolvedPath = resolveRelativeZipPath(navDir, hrefFile);
        if (fragment) {
          labels.set(`${resolvedPath}#${fragment}`, label);
        }
        if (!labels.has(resolvedPath)) {
          labels.set(resolvedPath, label);
        }
      }
    }
  }

  // 2. EPUB 2 NCX fallback (toc.ncx)
  if (labels.size === 0 && ncxHref) {
    const ncxPath = resolveRelativeZipPath(opfDir, ncxHref);
    const ncxFile = zip.files[ncxPath];
    if (ncxFile) {
      const ncxDir = ncxPath.includes("/") ? ncxPath.slice(0, ncxPath.lastIndexOf("/") + 1) : "";
      const ncxXml = await ncxFile.async("string");
      const pointRe =
        /<navPoint\b[^>]*>[\s\S]*?<navLabel>\s*<text>([\s\S]*?)<\/text>\s*<\/navLabel>[\s\S]*?<content\b[^>]*src\s*=\s*["']([^"']+)["'][^>]*\/?>/gi;
      let match: RegExpExecArray | null;
      while ((match = pointRe.exec(ncxXml)) !== null) {
        const label = stripInlineTagsToSingleLine(match[1]);
        const rawSrc = match[2];
        if (!label || !rawSrc) continue;
        const [srcFile, fragment] = rawSrc.split("#");
        const resolvedPath = resolveRelativeZipPath(ncxDir, srcFile);
        if (fragment) {
          labels.set(`${resolvedPath}#${fragment}`, label);
        }
        if (!labels.has(resolvedPath)) {
          labels.set(resolvedPath, label);
        }
      }
    }
  }

  return labels;
}

function classifySpineDocument(params: {
  href: string;
  bodyTokens: string[];
  sectionTokens: string[];
  plainWordCount: number;
}): { keep: boolean; reason: string; isDivider: boolean } {
  const { href, bodyTokens, sectionTokens, plainWordCount } = params;
  const fileName = href.split("/").pop() || href;
  const stem = fileName.replace(/\.(?:xhtml|html|htm)$/i, "").toLowerCase();

  const allTokens = new Set([...bodyTokens, ...sectionTokens]);
  const hasExplicitNarrative =
    Array.from(allTokens).some((t) => NARRATIVE_KEEP_TOKENS.has(t)) ||
    NARRATIVE_FILENAME_STEM_RE.test(stem);

  // 1. Always skip explicit boilerplate types (colophon, imprint, titlepage, toc, endnotes, etc.)
  for (const tok of sectionTokens) {
    if (SKIP_SEMANTIC_TOKENS.has(tok) && !NARRATIVE_KEEP_TOKENS.has(tok)) {
      return { keep: false, reason: `semantic:${tok}`, isDivider: false };
    }
  }
  if (SKIP_FILENAME_STEM_RE.test(stem)) {
    return { keep: false, reason: `filename:${stem}`, isDivider: false };
  }

  // 2. Frontmatter / Backmatter body classification (Standard Ebooks marks every non-story file here)
  const isFrontOrBackMatter =
    (bodyTokens.includes("frontmatter") || bodyTokens.includes("backmatter")) &&
    !bodyTokens.includes("bodymatter");
  if (isFrontOrBackMatter) {
    // Preserve genuine story prologues/epilogues even if wrapped in frontmatter/backmatter
    const isStoryFrame =
      allTokens.has("prologue") ||
      allTokens.has("doc-prologue") ||
      allTokens.has("epilogue") ||
      allTokens.has("doc-epilogue") ||
      /^prologue|^epilogue/i.test(stem);
    if (!isStoryFrame) {
      return {
        keep: false,
        reason: bodyTokens.includes("frontmatter") ? "frontmatter" : "backmatter",
        isDivider: false,
      };
    }
  }

  // 3. Skip empty or stub part/volume/book divider pages (e.g., "Part I\nThe Beginning")
  const isDividerTag = Array.from(allTokens).some((t) => DIVIDER_CONTAINER_TOKENS.has(t));
  if (isDividerTag && plainWordCount < 45) {
    return { keep: false, reason: "part-divider", isDivider: true };
  }

  // 4. Skip nearly empty utility pages (e.g., illustration-only plates or blank spacers)
  if (plainWordCount < 15 && !hasExplicitNarrative) {
    return { keep: false, reason: "too-short", isDivider: false };
  }

  return { keep: true, reason: "narrative", isDivider: false };
}

/**
 * Semantic EPUB 2 & EPUB 3 parser.
 * Reads container.xml, OPF metadata, TOC navigation, and spine XHTML files, preserving
 * exact chapter boundaries and filtering out front/back-matter boilerplate via `epub:type` / `role` tags.
 */
export async function parseEpubBuffer(
  buffer: Buffer,
  options: ParseEpubOptions = {},
): Promise<ParsedEpubBook> {
  const stripFrontBackMatter = options.stripFrontBackMatter !== false;
  const cleanHeading = options.cleanHeadingTitle || defaultCleanHeadingTitle;

  const zip = await JSZip.loadAsync(buffer);
  const allEntries = Object.keys(zip.files).filter((name) => !zip.files[name].dir);

  // 1. Locate OPF package document via META-INF/container.xml (EPUB spec), fallback to *.opf
  let opfPath: string | undefined;
  const containerFile = zip.files["META-INF/container.xml"];
  if (containerFile) {
    const containerXml = await containerFile.async("string");
    const rootfileMatch = containerXml.match(/<rootfile\b[^>]*full-path\s*=\s*["']([^"']+)["']/i);
    if (rootfileMatch?.[1] && zip.files[rootfileMatch[1]]) {
      opfPath = rootfileMatch[1];
    }
  }
  if (!opfPath) {
    opfPath = allEntries.find((name) => /\.opf$/i.test(name));
  }

  let metadata: ParsedEpubMetadata = {
    subjects: [],
    isStandardEbooks: false,
  };
  let orderedSpinePaths: string[] = [];
  let tocLabels = new Map<string, string>();

  if (opfPath && zip.files[opfPath]) {
    const opfXml = await zip.files[opfPath].async("string");
    const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
    metadata = parseOpfMetadata(opfXml);

    const manifestMap = new Map<
      string,
      { href: string; mediaType: string; properties: string }
    >();
    let navHref: string | undefined;
    let ncxHref: string | undefined;

    const itemRegex = /<item\b[^>]*>/gi;
    let itemMatch: RegExpExecArray | null;
    while ((itemMatch = itemRegex.exec(opfXml)) !== null) {
      const tag = itemMatch[0];
      const id = getTagAttribute(tag, "id");
      const href = getTagAttribute(tag, "href");
      const mediaType = getTagAttribute(tag, "media-type").toLowerCase();
      const properties = getTagAttribute(tag, "properties").toLowerCase();
      if (!id || !href) continue;
      manifestMap.set(id, { href, mediaType, properties });
      if (/\bnav\b/.test(properties)) {
        navHref = href;
      }
      if (mediaType === "application/x-dtbncx+xml" || /\.ncx$/i.test(href)) {
        ncxHref = href;
      }
    }

    tocLabels = await parseTocLabels(zip, opfDir, navHref, ncxHref);

    const spineMatch = opfXml.match(/<spine\b[^>]*>([\s\S]*?)<\/spine>/i);
    const spineXml = spineMatch ? spineMatch[1] : opfXml;
    const spineRegex = /<itemref\b[^>]*>/gi;
    let spineItemMatch: RegExpExecArray | null;
    while ((spineItemMatch = spineRegex.exec(spineXml)) !== null) {
      const tag = spineItemMatch[0];
      const idref = getTagAttribute(tag, "idref");
      const linear = getTagAttribute(tag, "linear").toLowerCase();
      if (!idref || linear === "no") continue;
      const manifestItem = manifestMap.get(idref);
      if (!manifestItem) continue;
      const fullPath = resolveRelativeZipPath(opfDir, manifestItem.href);
      if (zip.files[fullPath] && /\.(?:xhtml|html|htm)$/i.test(fullPath)) {
        orderedSpinePaths.push(fullPath);
      }
    }
  }

  if (orderedSpinePaths.length === 0) {
    orderedSpinePaths = allEntries
      .filter((name) => /\.(?:xhtml|html|htm)$/i.test(name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  const chapters: ParsedEpubChapter[] = [];
  const rawAllSections: string[] = [];
  const skippedSections: Array<{ href: string; reason: string }> = [];
  let keptSpineFiles = 0;

  for (const entryPath of orderedSpinePaths) {
    const rawHtml = await zip.files[entryPath].async("string");
    const { bodyTag, bodyInner, headTitle } = extractBodyContent(rawHtml);
    const fullDocPlain = epubHtmlToPlainText(rawHtml);

    if (fullDocPlain.length >= 40) {
      rawAllSections.push(fullDocPlain);
    }

    const bodyTokens = tokenizeAttrValues(
      getTagAttribute(bodyTag, "epub:type"),
      getTagAttribute(bodyTag, "role"),
    );
    const topSections = extractTopLevelSections(bodyInner);
    const firstSectionTokens =
      topSections.length === 1
        ? tokenizeAttrValues(topSections[0].epubTypes.join(" "), topSections[0].role)
        : [];

    const docWordCount = countWords(fullDocPlain);

    if (stripFrontBackMatter) {
      const decision = classifySpineDocument({
        href: entryPath,
        bodyTokens,
        sectionTokens: firstSectionTokens,
        plainWordCount: docWordCount,
      });
      if (!decision.keep) {
        skippedSections.push({ href: entryPath, reason: decision.reason });
        continue;
      }
    }

    // Check if this single XHTML file contains multiple semantic chapter <section> blocks
    const chapterSections = topSections.filter((sec) => {
      const secTokens = new Set([...sec.epubTypes, sec.role].filter(Boolean));
      const isChapterTagged = Array.from(secTokens).some((t) => CHAPTER_SECTION_TOKENS.has(t));
      const isSkippedTagged = Array.from(secTokens).some(
        (t) => SKIP_SEMANTIC_TOKENS.has(t) && !NARRATIVE_KEEP_TOKENS.has(t),
      );
      return isChapterTagged && !isSkippedTagged;
    });

    if (chapterSections.length >= 2) {
      let extractedFromMulti = 0;
      for (const sec of chapterSections) {
        const secPlain = epubHtmlToPlainText(sec.innerHtml);
        const secWords = countWords(secPlain);
        if (secWords < 25) continue;
        const tocLabel =
          (sec.id ? tocLabels.get(`${entryPath}#${sec.id}`) : undefined) ||
          tocLabels.get(entryPath);
        const rawHeading = extractChapterHeadingFromHtml(sec.innerHtml, tocLabel, headTitle);
        const idx = chapters.length;
        chapters.push({
          index: idx + 1,
          title: cleanHeading(rawHeading, idx),
          rawHeading,
          text: secPlain,
          wordCount: secWords,
          charCount: secPlain.length,
          sourceHref: sec.id ? `${entryPath}#${sec.id}` : entryPath,
          epubTypes: sec.epubTypes,
        });
        extractedFromMulti += 1;
      }
      if (extractedFromMulti > 0) {
        keptSpineFiles += 1;
        continue;
      }
    }

    // Standard case: one narrative spine XHTML document = one chapter/letter/act/prologue/epilogue
    if (docWordCount < 25) {
      skippedSections.push({ href: entryPath, reason: "empty-body" });
      continue;
    }

    const tocLabel = tocLabels.get(entryPath);
    const rawHeading = extractChapterHeadingFromHtml(bodyInner, tocLabel, headTitle);
    const idx = chapters.length;
    chapters.push({
      index: idx + 1,
      title: cleanHeading(rawHeading, idx),
      rawHeading,
      text: fullDocPlain,
      wordCount: docWordCount,
      charCount: fullDocPlain.length,
      sourceHref: entryPath,
      epubTypes: Array.from(new Set([...bodyTokens, ...firstSectionTokens])),
    });
    keptSpineFiles += 1;
  }

  const totalChapterWords = chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const maxChapterWords = chapters.reduce((max, ch) => Math.max(max, ch.wordCount), 0);
  const maxChapterShare = totalChapterWords > 0 ? maxChapterWords / totalChapterWords : 1;

  // Use semantic chapters directly when they form a genuine multi-chapter book (or valid single-chapter short work)
  // and didn't collapse a long novel into a single giant spine HTML file.
  const usedSemanticChapters =
    chapters.length >= 2
      ? !(totalChapterWords >= 15_000 && maxChapterShare > 0.72)
      : chapters.length === 1 && totalChapterWords >= 100 && totalChapterWords < 12_000;

  const plainText =
    chapters.length > 0
      ? chapters.map((ch) => ch.text).join("\n\n")
      : rawAllSections.join("\n\n");

  return {
    metadata,
    chapters,
    usedSemanticChapters,
    plainText,
    fullRawText: rawAllSections.join("\n\n"),
    skippedSections,
    stats: {
      totalSpineFiles: orderedSpinePaths.length,
      keptSpineFiles,
      skippedSpineFiles: skippedSections.length,
      extractedChapters: chapters.length,
    },
  };
}
