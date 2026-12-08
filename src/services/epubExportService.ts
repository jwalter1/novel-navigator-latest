import JSZip from "jszip";
import { Chapter, Character, Novel, Scene } from "../types";

export type EpubDialogueFormat = "editorial" | "prose";

export interface EpubExportOptions {
  novel: Novel;
  edition: "abridged" | "unabridged";
  coverImageUrl?: string | null;
  includeCover?: boolean;
  includeTitlePage?: boolean;
  includeDramatisPersonae?: boolean;
  includeSceneImages?: boolean;
  includePageImages?: boolean;
  includeCharacterPortraits?: boolean;
  dialogueFormat?: EpubDialogueFormat;
  resolveSceneImageUrl?: (
    scene: Scene,
    chapterIndex: number,
    sceneIndex: number,
  ) => string | null;
  resolvePageImageUrl?: (
    scene: Scene,
    chapterIndex: number,
    sceneIndex: number,
    dialogueIndex: number,
  ) => string | null;
  resolveCharacterPortraitUrl?: (character: Character) => string | null;
  onProgress?: (progress: {
    phase: string;
    detail?: string;
    percent: number;
  }) => void;
  signal?: AbortSignal;
}

export interface EpubExportResult {
  blob: Blob;
  filename: string;
  sizeBytes: number;
  chaptersCount: number;
  scenesCount: number;
  passagesCount: number;
  embeddedImagesCount: number;
  skippedImagesCount: number;
}

interface EmbeddedImageRecord {
  id: string;
  zipPath: string; // relative to OEBPS/ e.g. "images/img-001.png"
  mediaType: string;
}

function escapeXml(value: string | number | undefined | null): string {
  if (value === undefined || value === null) return "";
  // Strip XML 1.0 invalid control characters
  const cleaned = String(value).replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,
    "",
  );
  return cleaned
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "book"
  );
}

function normalizeImageDedupeKey(url: string): string {
  if (!url) return "";
  if (url.startsWith("data:")) return url.slice(0, 128) + ":" + url.length;
  try {
    const parsed = new URL(url, window.location.origin);
    parsed.searchParams.delete("t");
    parsed.searchParams.delete("v");
    parsed.searchParams.delete("assetVersion");
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url
      .replace(/([?&])(t|v|assetVersion)=[^&]*(&?)/g, (_, p1, _k, p3) =>
        p1 === "?" && p3 ? "?" : p3 ? p1 : "",
      )
      .replace(/[?&]$/, "");
  }
}

function detectImageTypeFromBytes(
  bytes: Uint8Array,
  headerContentType?: string | null,
): { ext: string; mediaType: string } | null {
  if (bytes.length >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return { ext: "png", mediaType: "image/png" };
    }
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return { ext: "jpg", mediaType: "image/jpeg" };
    }
    // GIF: 47 49 46 38
    if (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    ) {
      return { ext: "gif", mediaType: "image/gif" };
    }
    // WEBP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return { ext: "webp", mediaType: "image/webp" };
    }
  }

  const ct = (headerContentType || "").toLowerCase().split(";")[0].trim();
  if (ct === "image/png") return { ext: "png", mediaType: "image/png" };
  if (ct === "image/jpeg" || ct === "image/jpg")
    return { ext: "jpg", mediaType: "image/jpeg" };
  if (ct === "image/webp") return { ext: "webp", mediaType: "image/webp" };
  if (ct === "image/gif") return { ext: "gif", mediaType: "image/gif" };
  if (ct === "image/svg+xml")
    return { ext: "svg", mediaType: "image/svg+xml" };

  return null;
}

async function fetchImageBytes(
  url: string,
  signal?: AbortSignal,
): Promise<{ data: Uint8Array; ext: string; mediaType: string } | null> {
  if (!url) return null;
  try {
    if (url.startsWith("data:")) {
      const match = url.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (!match) return null;
      const binaryStr = atob(match[2]);
      const data = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        data[i] = binaryStr.charCodeAt(i);
      }
      const detected = detectImageTypeFromBytes(data, match[1]);
      if (!detected) return null;
      return { data, ...detected };
    }

    const res = await fetch(url, { signal });
    if (!res.ok) return null;

    const contentType = res.headers.get("content-type");
    // Ignore HTML error pages or JSON responses
    if (
      contentType &&
      (contentType.includes("text/html") ||
        contentType.includes("application/json"))
    ) {
      return null;
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return null;
    const data = new Uint8Array(buf);
    const detected = detectImageTypeFromBytes(data, contentType);
    if (!detected) return null;
    return { data, ...detected };
  } catch (err) {
    if ((err as Error)?.name === "AbortError") throw err;
    return null;
  }
}

async function downscaleBackgroundImageBytes(
  data: Uint8Array,
  ext: string,
  mediaType: string,
  maxWidth = 720,
  maxHeight = 480,
): Promise<{ data: Uint8Array; ext: string; mediaType: string }> {
  if (
    typeof document === "undefined" ||
    typeof createImageBitmap !== "function" ||
    mediaType === "image/svg+xml" ||
    mediaType === "image/gif"
  ) {
    return { data, ext, mediaType };
  }

  try {
    const blob = new Blob([data.slice()], { type: mediaType });
    const bitmap = await createImageBitmap(blob);
    try {
      const { width, height } = bitmap;
      if (!width || !height) {
        return { data, ext, mediaType };
      }
      const scale = Math.min(1, maxWidth / width, maxHeight / height);
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      if (scale >= 1 && data.byteLength <= 180 * 1024) {
        return { data, ext, mediaType };
      }

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return { data, ext, mediaType };
      }
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);

      const outType = mediaType === "image/webp" ? "image/webp" : "image/jpeg";
      const outExt = outType === "image/webp" ? "webp" : "jpg";
      const encodedBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, outType, 0.85),
      );
      if (!encodedBlob || encodedBlob.size === 0) {
        return { data, ext, mediaType };
      }
      const outBuf = new Uint8Array(await encodedBlob.arrayBuffer());
      if (scale < 1 || outBuf.byteLength < data.byteLength) {
        return { data: outBuf, ext: outExt, mediaType: outType };
      }
      return { data, ext, mediaType };
    } finally {
      bitmap.close();
    }
  } catch {
    return { data, ext, mediaType };
  }
}

function buildStylesCss(): string {
  return `
@charset "UTF-8";

body {
  font-family: Georgia, "Times New Roman", serif;
  line-height: 1.65;
  margin: 1.2em 1.4em;
  color: #1f1b16;
}

h1, h2, h3, h4 {
  font-family: Georgia, "Times New Roman", serif;
  font-weight: bold;
  line-height: 1.25;
  page-break-after: avoid;
  break-after: avoid;
}

.cover-page {
  margin: 0;
  padding: 0;
  text-align: center;
}

.cover-page img {
  max-width: 100%;
  max-height: 96vh;
  height: auto;
  width: auto;
  display: inline-block;
}

.title-page {
  text-align: center;
  margin-top: 2.5em;
  margin-bottom: 2em;
}

.title-page .edition-tag {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 0.72em;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #7a654a;
  margin-bottom: 1.2em;
}

.title-page h1 {
  font-size: 2.1em;
  margin: 0.2em 0 0.35em 0;
}

.title-page .author {
  font-size: 1.2em;
  font-style: italic;
  color: #4a3f34;
  margin: 0.3em 0 0.8em 0;
}

.title-page .meta-line {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 0.8em;
  color: #6b5d4e;
  margin-bottom: 1.8em;
}

.title-page .synopsis {
  text-align: left;
  max-width: 34em;
  margin: 1.5em auto 0 auto;
  padding-top: 1.2em;
  border-top: 1px solid #d8cebe;
  font-size: 0.96em;
  color: #362f28;
}

.chapter-header {
  margin-top: 1.5em;
  margin-bottom: 1.4em;
  padding-bottom: 0.8em;
  border-bottom: 1px solid #d4c5b0;
  text-align: center;
  page-break-after: avoid;
  break-after: avoid;
}

.chapter-kicker {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 0.72em;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: #8b7355;
  margin: 0 0 0.45em 0;
}

.chapter-title {
  font-size: 1.7em;
  margin: 0;
}

.scene-block {
  margin-top: 1.6em;
  margin-bottom: 2em;
}

.scene-header {
  margin-bottom: 0.9em;
  page-break-after: avoid;
  break-after: avoid;
}

.scene-kicker {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 0.68em;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #8b7355;
  margin: 0 0 0.2em 0;
}

.scene-title {
  font-size: 1.18em;
  margin: 0;
}

.scene-figure,
.passage-figure {
  margin: 0.75em auto 0.45em auto;
  text-align: center;
  page-break-inside: avoid;
  break-inside: avoid;
  page-break-after: avoid;
  break-after: avoid;
}

.scene-figure img,
.passage-figure img {
  width: auto;
  max-width: 62%;
  max-height: 15em;
  max-height: 26vh;
  height: auto;
  display: block;
  margin: 0 auto;
  border: 1px solid #d8cebe;
}

.illustrated-passage {
  margin: 0.75em auto 1em auto;
}

.illustrated-passage-keep {
  page-break-inside: avoid;
  break-inside: avoid;
}

.illustrated-passage .scene-figure,
.illustrated-passage .passage-figure {
  margin-top: 0;
  margin-bottom: 0.45em;
}

.illustrated-passage .dialogue-entry,
.illustrated-passage .narration-text,
.illustrated-passage .prose-paragraph,
.illustrated-passage .prose-paragraph-first {
  margin-bottom: 0;
}

.dialogue-entry {
  margin: 0 0 0.85em 0;
}

.dialogue-speaker {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 0.76em;
  font-weight: bold;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: #6d5538;
  margin: 0 0 0.15em 0;
  page-break-after: avoid;
  break-after: avoid;
}

.dialogue-text {
  margin: 0;
  text-indent: 0;
}

.narration-text {
  margin: 0 0 0.85em 0;
  font-style: italic;
  color: #362f28;
}

body.format-editorial .scene-block,
body.format-editorial .scene-header,
body.format-editorial .scene-kicker,
body.format-editorial .scene-title,
body.format-editorial .illustrated-passage,
body.format-editorial .scene-figure,
body.format-editorial .passage-figure,
body.format-editorial .dialogue-entry,
body.format-editorial .dialogue-speaker,
body.format-editorial .dialogue-text,
body.format-editorial .narration-text {
  text-align: center;
}

body.format-editorial .illustrated-passage,
body.format-editorial .dialogue-entry,
body.format-editorial .dialogue-text,
body.format-editorial .narration-text {
  max-width: 36em;
  margin-left: auto;
  margin-right: auto;
}

.prose-paragraph {
  margin: 0 0 0.8em 0;
  text-indent: 1.2em;
}

.prose-paragraph-first {
  margin: 0 0 0.8em 0;
  text-indent: 0;
}

.prose-speaker-prefix {
  font-weight: bold;
  font-style: normal;
}

.scene-divider {
  text-align: center;
  margin: 1.5em 0;
  letter-spacing: 0.4em;
  color: #8b7355;
  font-size: 0.9em;
}

.cast-item {
  margin-bottom: 1.15em;
  padding-bottom: 0.95em;
  border-bottom: 1px solid #e8dfd0;
  page-break-inside: avoid;
  break-inside: avoid;
}

.cast-header {
  margin-bottom: 0.35em;
}

.cast-portrait {
  float: left;
  width: 4.5em;
  height: auto;
  margin: 0 0.9em 0.4em 0;
  border: 1px solid #d4c5b0;
}

.cast-name {
  font-size: 1.08em;
  font-weight: bold;
  margin: 0 0 0.2em 0;
}

.cast-desc {
  font-size: 0.92em;
  margin: 0 0 0.25em 0;
}

.cast-meta {
  font-size: 0.84em;
  font-style: italic;
  color: #5c4e3e;
  margin: 0.15em 0 0 0;
}

.clearfix::after {
  content: "";
  display: table;
  clear: both;
}

nav#toc ol {
  list-style-type: none;
  padding-left: 0;
}

nav#toc li {
  margin: 0.45em 0;
}

nav#toc a {
  text-decoration: none;
  color: #2c241a;
}
`.trim();
}

function wrapXhtml(title: string, bodyHtml: string, bodyClass?: string): string {
  const bodyAttr = bodyClass ? ` class="${escapeXml(bodyClass)}"` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="styles.css" />
</head>
<body${bodyAttr}>
${bodyHtml}
</body>
</html>
`;
}

function formatChapterHeading(chapter: Chapter, index: number, hideNumbering?: boolean): {
  kicker: string;
  title: string;
  tocLabel: string;
} {
  const num = chapter.id || index + 1;
  const rawTitle = (chapter.title || "").trim() || `Chapter ${num}`;
  const alreadyHasPrefix = /^chapter\b/i.test(rawTitle);
  const kicker = hideNumbering ? "Section" : `Chapter ${num}`;
  const tocLabel =
    hideNumbering || alreadyHasPrefix ? rawTitle : `Chapter ${num}: ${rawTitle}`;
  return {
    kicker,
    title: rawTitle,
    tocLabel,
  };
}

export function isRedundantIntroScene(
  scene: Scene | undefined | null,
  sceneIndex: number,
  chapter?: Pick<Chapter, "id" | "title">,
): boolean {
  if (!scene || sceneIndex !== 0) return false;
  if (scene.id?.endsWith("-intro")) return true;

  const lines = scene.dialogue || [];
  if (lines.length === 1 && !lines[0]?.characterId && chapter?.title) {
    const normalizedLine = lines[0].text.replace(/\s+/g, " ").trim().toLowerCase();
    const normalizedTitle = chapter.title.replace(/\s+/g, " ").trim().toLowerCase();
    if (
      normalizedTitle &&
      (normalizedLine === normalizedTitle || normalizedLine.endsWith(normalizedTitle))
    ) {
      return true;
    }
  }

  return false;
}

export async function exportNovelAsEpub(
  options: EpubExportOptions,
): Promise<EpubExportResult> {
  const {
    novel,
    edition,
    coverImageUrl,
    includeCover = true,
    includeTitlePage = true,
    includeDramatisPersonae = true,
    includeSceneImages = true,
    includePageImages = false,
    includeCharacterPortraits = true,
    dialogueFormat = "editorial",
    resolveSceneImageUrl,
    resolvePageImageUrl,
    resolveCharacterPortraitUrl,
    onProgress,
    signal,
  } = options;

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new DOMException("EPUB export cancelled", "AbortError");
    }
  };

  checkAborted();

  const chapters = novel.chapters || [];
  const characters = novel.characters || {};
  const meta = novel.metadata;
  const editionLabel =
    edition === "unabridged" ? "Unabridged Edition" : "Abridged Edition";

  const zip = new JSZip();
  // MUST be stored uncompressed as the very first entry per EPUB spec
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });

  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
  );

  const oebps = zip.folder("OEBPS")!;
  oebps.file("styles.css", buildStylesCss());

  // Track embedded images with deduplication by normalized URL
  const imageCache = new Map<string, EmbeddedImageRecord>();
  const embeddedImagesList: EmbeddedImageRecord[] = [];
  let imageCounter = 0;
  let skippedImagesCount = 0;

  const embedImage = async (
    rawUrl: string | null | undefined,
    preferredId?: string,
    isBackground = false,
  ): Promise<EmbeddedImageRecord | null> => {
    checkAborted();
    if (!rawUrl) return null;
    const dedupeKey = normalizeImageDedupeKey(rawUrl);
    if (!dedupeKey) return null;

    const existing = imageCache.get(dedupeKey);
    if (existing) return existing;

    const fetchedRaw = await fetchImageBytes(rawUrl, signal);
    if (!fetchedRaw) {
      skippedImagesCount += 1;
      return null;
    }

    const fetched = isBackground
      ? await downscaleBackgroundImageBytes(
          fetchedRaw.data,
          fetchedRaw.ext,
          fetchedRaw.mediaType,
        )
      : fetchedRaw;

    imageCounter += 1;
    const id = preferredId || `img-${String(imageCounter).padStart(4, "0")}`;
    const filename = preferredId
      ? `${preferredId}.${fetched.ext}`
      : `img-${String(imageCounter).padStart(4, "0")}.${fetched.ext}`;
    const zipPath = `images/${filename}`;

    oebps.file(zipPath, fetched.data);
    const record: EmbeddedImageRecord = {
      id,
      zipPath,
      mediaType: fetched.mediaType,
    };
    imageCache.set(dedupeKey, record);
    embeddedImagesList.push(record);
    return record;
  };

  // 1. Cover image
  onProgress?.({
    phase: "Preparing cover & metadata",
    detail: meta.title,
    percent: 4,
  });

  let coverRecord: EmbeddedImageRecord | null = null;
  if (includeCover && coverImageUrl) {
    coverRecord = await embedImage(coverImageUrl, "cover-image");
  }

  // 2. Collect unique image requests across chapters/scenes/characters
  interface ImageTask {
    url: string;
    targetKey: string;
    isBackground: boolean;
  }
  const imageTasks: ImageTask[] = [];
  const sceneImageTargetMap = new Map<string, string>(); // "c-s" -> dedupeKey
  const pageImageTargetMap = new Map<string, string>(); // "c-s-d" -> dedupeKey
  const charPortraitTargetMap = new Map<string, string>(); // charId -> dedupeKey

  const seenUrlsToPrefetch = new Set<string>();

  if (includeSceneImages && resolveSceneImageUrl) {
    chapters.forEach((ch, cIdx) => {
      (ch.scenes || []).forEach((sc, sIdx) => {
        const url = resolveSceneImageUrl(sc, cIdx, sIdx);
        if (url) {
          const dedupe = normalizeImageDedupeKey(url);
          sceneImageTargetMap.set(`${cIdx}-${sIdx}`, dedupe);
          if (!seenUrlsToPrefetch.has(dedupe)) {
            seenUrlsToPrefetch.add(dedupe);
            imageTasks.push({ url, targetKey: dedupe, isBackground: true });
          }

          const skipFirstIntro = isRedundantIntroScene(sc, sIdx, ch);
          if (!skipFirstIntro && includePageImages && resolvePageImageUrl) {
            (sc.dialogue || []).forEach((_line, dIdx) => {
              const pageUrl = resolvePageImageUrl(sc, cIdx, sIdx, dIdx);
              if (pageUrl) {
                const pageDedupe = normalizeImageDedupeKey(pageUrl);
                if (pageDedupe) {
                  pageImageTargetMap.set(`${cIdx}-${sIdx}-${dIdx}`, pageDedupe);
                  if (!seenUrlsToPrefetch.has(pageDedupe)) {
                    seenUrlsToPrefetch.add(pageDedupe);
                    imageTasks.push({ url: pageUrl, targetKey: pageDedupe, isBackground: true });
                  }
                }
              }
            });
          }
        }
      });
    });
  }

  const characterList = Object.values(characters);
  if (
    includeDramatisPersonae &&
    includeCharacterPortraits &&
    resolveCharacterPortraitUrl
  ) {
    for (const char of characterList) {
      const pUrl = resolveCharacterPortraitUrl(char);
      if (pUrl) {
        const dedupe = normalizeImageDedupeKey(pUrl);
        charPortraitTargetMap.set(char.id, dedupe);
        if (!seenUrlsToPrefetch.has(dedupe)) {
          seenUrlsToPrefetch.add(dedupe);
          imageTasks.push({ url: pUrl, targetKey: dedupe, isBackground: false });
        }
      }
    }
  }

  // Fetch images with bounded concurrency so browser stays responsive
  const totalTasks = imageTasks.length;
  let completedTasks = 0;
  const CONCURRENCY = 5;

  for (let i = 0; i < totalTasks; i += CONCURRENCY) {
    checkAborted();
    const batch = imageTasks.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (task) => {
        await embedImage(task.url, undefined, task.isBackground);
        completedTasks += 1;
        const pct =
          totalTasks > 0
            ? Math.round(8 + (completedTasks / totalTasks) * 70)
            : 78;
        onProgress?.({
          phase: "Embedding artwork & portraits",
          detail: `${completedTasks} of ${totalTasks} unique images`,
          percent: pct,
        });
      }),
    );
  }

  onProgress?.({
    phase: "Formatting chapters & navigation",
    detail: `${chapters.length} chapters`,
    percent: 82,
  });

  // 3. Build front matter & chapter XHTML files
  const spineItems: Array<{
    id: string;
    href: string;
    linear?: "yes" | "no";
    tocTitle?: string;
  }> = [];
  const navEntries: Array<{ href: string; label: string }> = [];

  if (coverRecord) {
    const coverHtml = wrapXhtml(
      `${meta.title} - Cover`,
      `<div class="cover-page">
  <img src="${escapeXml(coverRecord.zipPath)}" alt="${escapeXml(meta.title)} Cover" />
</div>`,
    );
    oebps.file("cover.xhtml", coverHtml);
    spineItems.push({ id: "cover-page", href: "cover.xhtml", linear: "yes" });
  }

  if (includeTitlePage) {
    const genreText = Array.isArray(meta.genre)
      ? meta.genre.join(" · ")
      : meta.genre || "";
    const metaDetails = [meta.year, genreText].filter(Boolean).join(" · ");
    const titleBody = `<div class="title-page">
  <div class="edition-tag">${escapeXml(editionLabel)}</div>
  <h1>${escapeXml(meta.title)}</h1>
  <p class="author">by ${escapeXml(meta.author)}</p>
  ${metaDetails ? `<p class="meta-line">${escapeXml(metaDetails)}</p>` : ""}
  ${
    meta.description
      ? `<div class="synopsis"><p>${escapeXml(meta.description)}</p></div>`
      : ""
  }
</div>`;
    oebps.file("titlepage.xhtml", wrapXhtml(meta.title, titleBody));
    spineItems.push({ id: "title-page", href: "titlepage.xhtml" });
    navEntries.push({ href: "titlepage.xhtml", label: "Title Page" });
  }

  if (includeDramatisPersonae && characterList.length > 0) {
    const sortedChars = [...characterList].sort((a, b) => {
      if (Boolean(a.isMain) !== Boolean(b.isMain)) {
        return a.isMain ? -1 : 1;
      }
      return (a.name || "").localeCompare(b.name || "");
    });

    const castHtml = sortedChars
      .map((char) => {
        const dedupeKey = charPortraitTargetMap.get(char.id);
        const portraitRec = dedupeKey ? imageCache.get(dedupeKey) : undefined;
        return `<div class="cast-item clearfix">
  ${
    portraitRec
      ? `<img class="cast-portrait" src="${escapeXml(portraitRec.zipPath)}" alt="${escapeXml(char.name)}" />`
      : ""
  }
  <div class="cast-header">
    <p class="cast-name">${escapeXml(char.name)}</p>
  </div>
  ${
    char.description
      ? `<p class="cast-desc">${escapeXml(char.description)}</p>`
      : ""
  }
  ${
    char.relationships
      ? `<p class="cast-meta"><strong>Relationships:</strong> ${escapeXml(char.relationships)}</p>`
      : ""
  }
  ${
    char.significance
      ? `<p class="cast-meta"><strong>Role:</strong> ${escapeXml(char.significance)}</p>`
      : ""
  }
</div>`;
      })
      .join("\n");

    const dramatisBody = `<div class="chapter-header">
  <p class="chapter-kicker">Cast of Characters</p>
  <h1 class="chapter-title">Dramatis Personae</h1>
</div>
${castHtml}`;
    oebps.file(
      "dramatis-personae.xhtml",
      wrapXhtml(`Dramatis Personae - ${meta.title}`, dramatisBody),
    );
    spineItems.push({
      id: "dramatis-personae",
      href: "dramatis-personae.xhtml",
    });
    navEntries.push({
      href: "dramatis-personae.xhtml",
      label: "Dramatis Personae",
    });
  }

  let totalScenesCount = 0;
  let totalPassagesCount = 0;

  chapters.forEach((chapter, cIdx) => {
    checkAborted();
    const heading = formatChapterHeading(
      chapter,
      cIdx,
      meta.hideChapterNumbering,
    );
    const fileHref = `chapter-${String(cIdx + 1).padStart(3, "0")}.xhtml`;
    const fileId = `chap-${String(cIdx + 1).padStart(3, "0")}`;

    let lastEmbeddedSceneUrlInChapter = "";

    const rawScenes = chapter.scenes || [];
    const skipFirstScene =
      rawScenes.length > 0 && isRedundantIntroScene(rawScenes[0], 0, chapter);

    const scenesToExport = rawScenes
      .map((scene, sIdx) => ({ scene, sIdx }))
      .filter(({ sIdx }) => !(skipFirstScene && sIdx === 0));

    let introBgHtml = "";
    let deferredIntroImgRec: EmbeddedImageRecord | undefined;
    if (skipFirstScene) {
      const introDedupeKey = sceneImageTargetMap.get(`${cIdx}-0`);
      const introImgRec = introDedupeKey
        ? imageCache.get(introDedupeKey)
        : undefined;
      if (introImgRec) {
        const firstSceneDedupeKey =
          scenesToExport.length > 0
            ? sceneImageTargetMap.get(`${cIdx}-${scenesToExport[0].sIdx}`)
            : undefined;
        const firstSceneImgRec = firstSceneDedupeKey
          ? imageCache.get(firstSceneDedupeKey)
          : undefined;

        // If Scene 1 shares the same image (or has no separate image), place it
        // inside Scene 1 directly above its opening book text so the text captions it.
        if (
          scenesToExport.length > 0 &&
          (!firstSceneImgRec || firstSceneImgRec.zipPath === introImgRec.zipPath)
        ) {
          deferredIntroImgRec = introImgRec;
        } else {
          lastEmbeddedSceneUrlInChapter = introImgRec.zipPath;
          introBgHtml = `<figure class="scene-figure">
  <img src="${escapeXml(introImgRec.zipPath)}" alt="${escapeXml(heading.title)}" />
</figure>`;
        }
      }
    }

    const scenesHtml = scenesToExport
      .map(({ scene, sIdx }, exportIdx) => {
        totalScenesCount += 1;
        const sceneNum = exportIdx + 1;
        const sceneTitle = (scene.title || "").trim() || `Scene ${sceneNum}`;
        const sceneDedupeKey = sceneImageTargetMap.get(`${cIdx}-${sIdx}`);
        const rawSceneImgRec = sceneDedupeKey
          ? imageCache.get(sceneDedupeKey)
          : undefined;
        const sceneImgRec =
          rawSceneImgRec ||
          (exportIdx === 0 ? deferredIntroImgRec : undefined);

        const shouldRenderSceneImg =
          Boolean(sceneImgRec) &&
          sceneImgRec!.zipPath !== lastEmbeddedSceneUrlInChapter;

        const dialogueLines = scene.dialogue || [];
        let sceneOpeningFigurePending = shouldRenderSceneImg ? sceneImgRec : undefined;

        const dialogueRowsHtml = dialogueLines
          .map((line, dIdx) => {
            totalPassagesCount += 1;
            const speaker = line.characterId
              ? characters[line.characterId]?.name || line.characterId
              : null;

            const pageDedupe = pageImageTargetMap.get(`${cIdx}-${sIdx}-${dIdx}`);
            const pageImgRec = pageDedupe ? imageCache.get(pageDedupe) : undefined;

            let leadingFigureHtml = "";
            if (dIdx === 0) {
              // If the first passage has its own distinct illustration, prefer it over stacking two images back-to-back
              if (
                pageImgRec &&
                pageImgRec.zipPath !== lastEmbeddedSceneUrlInChapter &&
                (!sceneOpeningFigurePending ||
                  pageImgRec.zipPath !== sceneOpeningFigurePending.zipPath)
              ) {
                leadingFigureHtml = `<figure class="passage-figure">
  <img src="${escapeXml(pageImgRec.zipPath)}" alt="${escapeXml(sceneTitle)} illustration" />
</figure>`;
                lastEmbeddedSceneUrlInChapter = pageImgRec.zipPath;
                sceneOpeningFigurePending = undefined;
              } else if (sceneOpeningFigurePending) {
                leadingFigureHtml = `<figure class="scene-figure">
  <img src="${escapeXml(sceneOpeningFigurePending.zipPath)}" alt="${escapeXml(sceneTitle)}" />
</figure>`;
                lastEmbeddedSceneUrlInChapter = sceneOpeningFigurePending.zipPath;
                sceneOpeningFigurePending = undefined;
              }
            } else if (
              pageImgRec &&
              pageImgRec.zipPath !== lastEmbeddedSceneUrlInChapter
            ) {
              leadingFigureHtml = `<figure class="passage-figure">
  <img src="${escapeXml(pageImgRec.zipPath)}" alt="${escapeXml(sceneTitle)} illustration" />
</figure>`;
              lastEmbeddedSceneUrlInChapter = pageImgRec.zipPath;
            }

            let textBlockHtml = "";
            if (dialogueFormat === "prose") {
              const pClass =
                dIdx === 0 || leadingFigureHtml
                  ? "prose-paragraph-first"
                  : "prose-paragraph";
              if (speaker) {
                textBlockHtml = `<p class="${pClass}"><span class="prose-speaker-prefix">${escapeXml(speaker)}:</span> ${escapeXml(line.text)}</p>`;
              } else {
                textBlockHtml = `<p class="${pClass}">${escapeXml(line.text)}</p>`;
              }
            } else if (speaker) {
              textBlockHtml = `<div class="dialogue-entry">
  <p class="dialogue-speaker">${escapeXml(speaker)}</p>
  <p class="dialogue-text">${escapeXml(line.text)}</p>
</div>`;
            } else {
              textBlockHtml = `<p class="narration-text">${escapeXml(line.text)}</p>`;
            }

            if (leadingFigureHtml) {
              const keepClass =
                (line.text || "").length <= 420
                  ? " illustrated-passage-keep"
                  : "";
              return `<div class="illustrated-passage${keepClass}">
  ${leadingFigureHtml}
  ${textBlockHtml}
</div>`;
            }

            return textBlockHtml;
          })
          .join("\n");

        const fallbackEmptySceneFigure =
          dialogueLines.length === 0 && sceneOpeningFigurePending
            ? (() => {
                lastEmbeddedSceneUrlInChapter =
                  sceneOpeningFigurePending!.zipPath;
                return `<figure class="scene-figure">
    <img src="${escapeXml(sceneOpeningFigurePending!.zipPath)}" alt="${escapeXml(sceneTitle)}" />
  </figure>`;
              })()
            : "";

        return `<section class="scene-block" id="scene-${cIdx + 1}-${sceneNum}">
  ${exportIdx > 0 ? `<div class="scene-divider">* * *</div>` : ""}
  <div class="scene-header">
    <p class="scene-kicker">Scene ${sceneNum}</p>
    <h2 class="scene-title">${escapeXml(sceneTitle)}</h2>
  </div>
  ${fallbackEmptySceneFigure}
  ${dialogueRowsHtml}
</section>`;
      })
      .join("\n");

    const chapterBody = `<div class="chapter-header">
  <p class="chapter-kicker">${escapeXml(heading.kicker)}</p>
  <h1 class="chapter-title">${escapeXml(heading.title)}</h1>
</div>
${introBgHtml ? `${introBgHtml}\n` : ""}${scenesHtml}`;

    oebps.file(
      fileHref,
      wrapXhtml(heading.tocLabel, chapterBody, `format-${dialogueFormat}`),
    );
    spineItems.push({ id: fileId, href: fileHref, tocTitle: heading.tocLabel });
    navEntries.push({ href: fileHref, label: heading.tocLabel });
  });

  // 4. nav.xhtml (EPUB 3 Navigation Document)
  const navListItems = navEntries
    .map(
      (entry) =>
        `      <li><a href="${escapeXml(entry.href)}">${escapeXml(entry.label)}</a></li>`,
    )
    .join("\n");

  const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css" />
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Contents</h1>
    <ol>
${navListItems}
    </ol>
  </nav>
</body>
</html>
`;
  oebps.file("nav.xhtml", navXhtml);

  // 5. toc.ncx (EPUB 2 compatibility)
  const bookUid = `urn:book:${meta.id}:${edition}`;
  const navPoints = navEntries
    .map(
      (entry, idx) => `    <navPoint id="navPoint-${idx + 1}" playOrder="${idx + 1}">
      <navLabel><text>${escapeXml(entry.label)}</text></navLabel>
      <content src="${escapeXml(entry.href)}"/>
    </navPoint>`,
    )
    .join("\n");

  const tocNcx = `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(bookUid)}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(meta.title)}</text></docTitle>
  <navMap>
${navPoints}
  </navMap>
</ncx>
`;
  oebps.file("toc.ncx", tocNcx);

  // 6. content.opf
  const modifiedIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const genres = Array.isArray(meta.genre)
    ? meta.genre
    : meta.genre
      ? [meta.genre]
      : [];

  const manifestItems = [
    `    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`,
    `    <item id="css" href="styles.css" media-type="text/css"/>`,
    ...spineItems.map(
      (s) =>
        `    <item id="${escapeXml(s.id)}" href="${escapeXml(s.href)}" media-type="application/xhtml+xml"/>`,
    ),
    ...embeddedImagesList.map((img) => {
      const coverProp =
        coverRecord && img.id === coverRecord.id
          ? ' properties="cover-image"'
          : "";
      return `    <item id="${escapeXml(img.id)}" href="${escapeXml(img.zipPath)}" media-type="${escapeXml(img.mediaType)}"${coverProp}/>`;
    }),
  ].join("\n");

  const spineRefs = spineItems
    .map((s) => `    <itemref idref="${escapeXml(s.id)}"/>`)
    .join("\n");

  const yearMatch = String(meta.year || "").match(/\d{4}/);
  const dcDate = yearMatch ? yearMatch[0] : "";

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:identifier id="bookid">${escapeXml(bookUid)}</dc:identifier>
    <dc:title>${escapeXml(meta.title)} (${escapeXml(editionLabel)})</dc:title>
    <dc:creator>${escapeXml(meta.author)}</dc:creator>
    <dc:language>en</dc:language>
    ${dcDate ? `<dc:date>${escapeXml(dcDate)}</dc:date>` : ""}
    ${meta.description ? `<dc:description>${escapeXml(meta.description)}</dc:description>` : ""}
    ${genres.map((g) => `<dc:subject>${escapeXml(g)}</dc:subject>`).join("\n    ")}
    <meta property="dcterms:modified">${escapeXml(modifiedIso)}</meta>
    ${coverRecord ? `<meta name="cover" content="${escapeXml(coverRecord.id)}"/>` : ""}
  </metadata>
  <manifest>
${manifestItems}
  </manifest>
  <spine toc="ncx">
${spineRefs}
  </spine>
</package>
`;
  oebps.file("content.opf", contentOpf);

  onProgress?.({
    phase: "Packaging EPUB archive",
    detail: "Writing compressed container",
    percent: 92,
  });

  const blob = await zip.generateAsync({
    type: "blob",
    mimeType: "application/epub+zip",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  onProgress?.({
    phase: "Export ready",
    detail: `${(blob.size / (1024 * 1024)).toFixed(2)} MB`,
    percent: 100,
  });

  const filename = `${slugifyFilename(meta.title)}-${edition}.epub`;

  return {
    blob,
    filename,
    sizeBytes: blob.size,
    chaptersCount: chapters.length,
    scenesCount: totalScenesCount,
    passagesCount: totalPassagesCount,
    embeddedImagesCount: embeddedImagesList.length,
    skippedImagesCount,
  };
}
