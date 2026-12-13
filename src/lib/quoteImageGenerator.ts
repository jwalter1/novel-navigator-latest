export interface QuoteSharePayload {
  text: string;
  bookTitle: string;
  author: string;
  chapterTitle?: string;
  characterName?: string;
  coverImage?: string;
}

export type QuotePlatformId =
  | "instagram-post"
  | "instagram-story"
  | "x"
  | "facebook"
  | "pinterest";

export interface QuotePlatformPreset {
  id: QuotePlatformId;
  label: string;
  shortLabel: string;
  platformGroup: "instagram" | "x" | "facebook" | "pinterest";
  aspectLabel: string;
  width: number;
  height: number;
  filenameTag: string;
  hint: string;
}

export const QUOTE_PLATFORMS: QuotePlatformPreset[] = [
  {
    id: "instagram-post",
    label: "Instagram Post",
    shortLabel: "IG Post",
    platformGroup: "instagram",
    aspectLabel: "4:5",
    width: 1080,
    height: 1350,
    filenameTag: "instagram-post",
    hint: "Portrait feed format",
  },
  {
    id: "instagram-story",
    label: "Instagram Story",
    shortLabel: "IG Story",
    platformGroup: "instagram",
    aspectLabel: "9:16",
    width: 1080,
    height: 1920,
    filenameTag: "instagram-story",
    hint: "Full-screen vertical Story",
  },
  {
    id: "x",
    label: "X Post",
    shortLabel: "X",
    platformGroup: "x",
    aspectLabel: "16:9",
    width: 1600,
    height: 900,
    filenameTag: "x",
    hint: "Widescreen timeline card",
  },
  {
    id: "facebook",
    label: "Facebook Post",
    shortLabel: "Facebook",
    platformGroup: "facebook",
    aspectLabel: "1.91:1",
    width: 1200,
    height: 630,
    filenameTag: "facebook",
    hint: "Open Graph link card",
  },
  {
    id: "pinterest",
    label: "Pinterest Pin",
    shortLabel: "Pinterest",
    platformGroup: "pinterest",
    aspectLabel: "2:3",
    width: 1000,
    height: 1500,
    filenameTag: "pinterest",
    hint: "Classic vertical Pin",
  },
];

export type QuoteThemeId =
  | "archival-paper"
  | "obsidian-ink"
  | "gallery-white"
  | "sepia-parchment"
  | "midnight-library";

export interface QuoteTheme {
  id: QuoteThemeId;
  label: string;
  bgBase: string;
  bgTint: string;
  ink: string;
  muted: string;
  accent: string;
  rule: string;
  frame: string;
  quoteMark: string;
  watermark: string;
  grainAlpha: number;
  swatchBg: string;
  swatchAccent: string;
  isDark: boolean;
}

export const QUOTE_THEMES: QuoteTheme[] = [
  {
    id: "archival-paper",
    label: "Archival Linen",
    bgBase: "#F8F4EC",
    bgTint: "#EDE4D3",
    ink: "#1E1A16",
    muted: "#6B5E4F",
    accent: "#9A7443",
    rule: "rgba(130, 102, 66, 0.34)",
    frame: "rgba(130, 102, 66, 0.22)",
    quoteMark: "rgba(154, 116, 67, 0.22)",
    watermark: "rgba(72, 60, 48, 0.42)",
    grainAlpha: 0.036,
    swatchBg: "#F8F4EC",
    swatchAccent: "#9A7443",
    isDark: false,
  },
  {
    id: "obsidian-ink",
    label: "Obsidian Ink",
    bgBase: "#141210",
    bgTint: "#201B16",
    ink: "#F4EDE2",
    muted: "#B5A897",
    accent: "#CCA770",
    rule: "rgba(204, 167, 112, 0.32)",
    frame: "rgba(204, 167, 112, 0.2)",
    quoteMark: "rgba(204, 167, 112, 0.22)",
    watermark: "rgba(228, 217, 200, 0.38)",
    grainAlpha: 0.04,
    swatchBg: "#141210",
    swatchAccent: "#CCA770",
    isDark: true,
  },
  {
    id: "gallery-white",
    label: "Gallery Folio",
    bgBase: "#FFFFFF",
    bgTint: "#F5F4F0",
    ink: "#141414",
    muted: "#64615B",
    accent: "#2C2925",
    rule: "rgba(20, 20, 20, 0.18)",
    frame: "rgba(20, 20, 20, 0.12)",
    quoteMark: "rgba(20, 20, 20, 0.12)",
    watermark: "rgba(20, 20, 20, 0.36)",
    grainAlpha: 0.022,
    swatchBg: "#FFFFFF",
    swatchAccent: "#2C2925",
    isDark: false,
  },
  {
    id: "sepia-parchment",
    label: "Warm Parchment",
    bgBase: "#EFE6D4",
    bgTint: "#E2D2B8",
    ink: "#291E13",
    muted: "#6B563F",
    accent: "#8A5B27",
    rule: "rgba(122, 84, 42, 0.32)",
    frame: "rgba(122, 84, 42, 0.22)",
    quoteMark: "rgba(138, 91, 39, 0.22)",
    watermark: "rgba(70, 50, 28, 0.44)",
    grainAlpha: 0.044,
    swatchBg: "#EFE6D4",
    swatchAccent: "#8A5B27",
    isDark: false,
  },
  {
    id: "midnight-library",
    label: "Midnight Slate",
    bgBase: "#14201C",
    bgTint: "#1C2E28",
    ink: "#F2EFE8",
    muted: "#A7B8AF",
    accent: "#C8AC78",
    rule: "rgba(200, 172, 120, 0.3)",
    frame: "rgba(200, 172, 120, 0.2)",
    quoteMark: "rgba(200, 172, 120, 0.22)",
    watermark: "rgba(226, 222, 212, 0.38)",
    grainAlpha: 0.038,
    swatchBg: "#14201C",
    swatchAccent: "#C8AC78",
    isDark: true,
  },
];

export interface QuoteCardRenderOptions {
  platformId: QuotePlatformId;
  themeId: QuoteThemeId;
  italicQuote: boolean;
  align: "center" | "left";
  showChapter: boolean;
  showCharacter: boolean;
  useCoverBackdrop: boolean;
}

const SERIF_FONT = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
const SANS_FONT = '"Geist Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

let cachedGrainCanvas: HTMLCanvasElement | null = null;
const coverImageCache = new Map<string, HTMLImageElement | null>();

function getGrainPatternCanvas(): HTMLCanvasElement {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const size = 128;
  const grain = document.createElement("canvas");
  grain.width = size;
  grain.height = size;
  const gctx = grain.getContext("2d");
  if (gctx) {
    const imgData = gctx.createImageData(size, size);
    const data = imgData.data;
    // Deterministic subtle archival grain so renders are flicker-free
    let seed = 1337;
    for (let i = 0; i < data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = (seed & 0xff);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    gctx.putImageData(imgData, 0, 0);
  }
  cachedGrainCanvas = grain;
  return grain;
}

function loadSafeCoverImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  if (coverImageCache.has(src)) {
    return Promise.resolve(coverImageCache.get(src) ?? null);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;
    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      coverImageCache.set(src, result);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish(img);
      } else {
        finish(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    img.src = src;
  });
}

function sanitizeQuoteText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function wrapTextToLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split("\n");
  const lines: string[] = [];

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx].trim();
    if (!para) {
      if (lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
      continue;
    }

    const words = para.split(/\s+/);
    let currentLine = "";

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          // Word itself wider than maxWidth: break gracefully by characters
          let slice = "";
          for (const ch of word) {
            if (ctx.measureText(slice + ch).width > maxWidth && slice) {
              lines.push(slice);
              slice = ch;
            } else {
              slice += ch;
            }
          }
          currentLine = slice;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }

    if (pIdx < paragraphs.length - 1) {
      lines.push("");
    }
  }

  return lines;
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
  align: "center" | "left",
): void {
  if (!text) return;
  const chars = Array.from(text);
  let totalWidth = 0;
  const widths = chars.map((ch) => {
    const w = ctx.measureText(ch).width;
    totalWidth += w;
    return w;
  });
  totalWidth += Math.max(0, chars.length - 1) * letterSpacing;

  let cursorX = align === "center" ? x - totalWidth / 2 : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cursorX, y);
    cursorX += widths[i] + letterSpacing;
  }
  ctx.textAlign = prevAlign;
}

export function getQuotePlatform(platformId: QuotePlatformId): QuotePlatformPreset {
  return (
    QUOTE_PLATFORMS.find((p) => p.id === platformId) || QUOTE_PLATFORMS[0]
  );
}

export function getQuoteTheme(themeId: QuoteThemeId): QuoteTheme {
  return QUOTE_THEMES.find((t) => t.id === themeId) || QUOTE_THEMES[0];
}

export async function renderQuoteCardToCanvas(
  canvas: HTMLCanvasElement,
  payload: QuoteSharePayload,
  options: QuoteCardRenderOptions,
): Promise<{ usedCoverBackdrop: boolean }> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts if browser rejects
    }
  }

  const preset = getQuotePlatform(options.platformId);
  const theme = getQuoteTheme(options.themeId);
  const { width, height } = preset;

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return { usedCoverBackdrop: false };

  const minDim = Math.min(width, height);
  const isWide = width > height;
  const isTallStory = height / width >= 1.65;

  // 1. Background surface (solid museum paper OR cover-art wash)
  let usedCoverBackdrop = false;
  let coverImg: HTMLImageElement | null = null;
  if (options.useCoverBackdrop && payload.coverImage) {
    coverImg = await loadSafeCoverImage(payload.coverImage);
  }

  const drawEditorialBase = () => {
    ctx.fillStyle = theme.bgBase;
    ctx.fillRect(0, 0, width, height);

    // Soft radial warmth / studio tone vignette
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.42,
      minDim * 0.08,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.78,
    );
    grad.addColorStop(0, theme.bgBase);
    grad.addColorStop(1, theme.bgTint);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  };

  if (coverImg) {
    try {
      ctx.save();
      const scale = Math.max(width / coverImg.naturalWidth, height / coverImg.naturalHeight) * 1.04;
      const drawW = coverImg.naturalWidth * scale;
      const drawH = coverImg.naturalHeight * scale;
      const dx = (width - drawW) / 2;
      const dy = (height - drawH) / 2;
      ctx.filter = "blur(6px) saturate(0.95)";
      ctx.drawImage(coverImg, dx, dy, drawW, drawH);
      ctx.restore();

      // Rich museum scrim for AAA text contrast while keeping cover artwork recognizable
      const scrim = ctx.createLinearGradient(0, 0, 0, height);
      scrim.addColorStop(0, "rgba(14, 12, 10, 0.68)");
      scrim.addColorStop(0.5, "rgba(14, 12, 10, 0.58)");
      scrim.addColorStop(1, "rgba(12, 10, 8, 0.78)");
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, width, height);

      // Verify canvas isn't tainted before committing cover backdrop
      ctx.getImageData(0, 0, 1, 1);
      usedCoverBackdrop = true;
    } catch {
      // Cross-origin cover image tainted canvas: cleanly reset and fallback
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.filter = "none";
      drawEditorialBase();
      usedCoverBackdrop = false;
    }
  } else {
    drawEditorialBase();
  }

  // Active palette switches to luminous alabaster over dark scrim when cover backdrop is active
  const palette = usedCoverBackdrop
    ? {
        ink: "#F7F2E8",
        muted: "rgba(235, 224, 208, 0.78)",
        accent: "#D4B37E",
        rule: "rgba(212, 179, 126, 0.42)",
        frame: "rgba(247, 242, 232, 0.22)",
        quoteMark: "rgba(212, 179, 126, 0.28)",
        watermark: "rgba(247, 242, 232, 0.48)",
        grainAlpha: 0.03,
      }
    : theme;

  // 2. Subtle archival grain texture
  try {
    const grainPattern = ctx.createPattern(getGrainPatternCanvas(), "repeat");
    if (grainPattern) {
      ctx.save();
      ctx.globalAlpha = palette.grainAlpha;
      ctx.fillStyle = grainPattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  } catch {
    // Ignore pattern failure on constrained environments
  }

  // 3. Delicate hairline archival inset border
  const frameInset = Math.round(minDim * 0.052);
  ctx.save();
  ctx.strokeStyle = palette.frame;
  ctx.lineWidth = Math.max(1, Math.round(minDim * 0.0014));
  ctx.strokeRect(
    frameInset + 0.5,
    frameInset + 0.5,
    width - frameInset * 2 - 1,
    height - frameInset * 2 - 1,
  );
  ctx.restore();

  // 4. Layout geometry
  const horizontalPad = Math.round(width * (isWide ? 0.115 : 0.125));
  const contentWidth = width - horizontalPad * 2;
  const contentX = options.align === "center" ? width / 2 : horizontalPad;

  const topSafeZone = frameInset + Math.round(height * (isTallStory ? 0.095 : isWide ? 0.08 : 0.075));
  const watermarkBandHeight = Math.round(height * (isWide ? 0.115 : 0.092));
  const bottomWatermarkY = height - frameInset - Math.round(watermarkBandHeight * 0.46);

  // Speaker & chapter metadata preparation
  const cleanText = sanitizeQuoteText(payload.text) || "“Words remain when the page turns.”";
  const hasSpeaker =
    options.showCharacter &&
    Boolean(payload.characterName?.trim()) &&
    payload.characterName!.trim().toLowerCase() !== "narrator";
  const hasChapter = options.showChapter && Boolean(payload.chapterTitle?.trim());

  const titleFontSize = Math.round(minDim * (isWide ? 0.036 : 0.033));
  const authorFontSize = Math.round(minDim * (isWide ? 0.02 : 0.0185));
  const metaFontSize = Math.round(minDim * (isWide ? 0.0185 : 0.017));

  // Measure attribution block height dynamically
  const ruleTopGap = Math.round(minDim * 0.048);
  const ruleBottomGap = Math.round(minDim * 0.038);

  ctx.font = `italic 500 ${titleFontSize}px ${SERIF_FONT}`;
  const titleLines = wrapTextToLines(ctx, payload.bookTitle.trim() || "Untitled Work", contentWidth * 0.92);
  const titleLineHeight = Math.round(titleFontSize * 1.24);

  const authorText = payload.author.trim().toUpperCase();
  const speakerLineText = hasSpeaker ? `— ${payload.characterName!.trim()}` : "";
  const chapterLineText = hasChapter ? payload.chapterTitle!.trim() : "";

  const attributionHeight =
    ruleTopGap +
    ruleBottomGap +
    (hasSpeaker ? Math.round(metaFontSize * 1.9) : 0) +
    titleLines.length * titleLineHeight +
    (authorText ? Math.round(authorFontSize * 2.15) : 0) +
    (hasChapter ? Math.round(metaFontSize * 1.85) : 0);

  // Opening quotation ornament height
  const quoteMarkSize = Math.round(minDim * (isWide ? 0.115 : 0.12));
  const quoteMarkBlockHeight = Math.round(quoteMarkSize * 0.56);

  // Available vertical space for quote body
  const availableBodyHeight =
    bottomWatermarkY -
    Math.round(watermarkBandHeight * 0.62) -
    topSafeZone -
    quoteMarkBlockHeight -
    attributionHeight;

  // 5. Dynamically fit quote font size so both short epigrams & longer excerpts look balanced
  const maxQuoteFont = Math.round(
    minDim * (isWide ? 0.068 : isTallStory ? 0.068 : 0.066),
  );
  const minQuoteFont = Math.round(minDim * 0.026);
  const fontStylePrefix = options.italicQuote ? "italic 500" : "500";

  let chosenFontSize = maxQuoteFont;
  let wrappedQuoteLines: string[] = [];
  let lineHeight = Math.round(chosenFontSize * 1.36);

  for (let size = maxQuoteFont; size >= minQuoteFont; size -= 2) {
    ctx.font = `${fontStylePrefix} ${size}px ${SERIF_FONT}`;
    const lines = wrapTextToLines(ctx, cleanText, contentWidth);
    const lh = Math.round(size * 1.36);
    const totalH = lines.length * lh;

    // Prevent very short quotes from stretching over too many huge lines or overflowing height
    if (totalH <= availableBodyHeight) {
      chosenFontSize = size;
      wrappedQuoteLines = lines;
      lineHeight = lh;
      break;
    }

    if (size === minQuoteFont) {
      chosenFontSize = size;
      lineHeight = lh;
      const maxVisibleLines = Math.max(3, Math.floor(availableBodyHeight / lh));
      if (lines.length > maxVisibleLines) {
        wrappedQuoteLines = lines.slice(0, maxVisibleLines);
        const lastIdx = wrappedQuoteLines.length - 1;
        wrappedQuoteLines[lastIdx] = `${wrappedQuoteLines[lastIdx].replace(/[.,;:\s]+$/, "")}…`;
      } else {
        wrappedQuoteLines = lines;
      }
    }
  }

  // Compute vertically balanced starting Y for the entire editorial composition
  const quoteTextHeight = wrappedQuoteLines.length * lineHeight;
  const totalCompositionHeight =
    quoteMarkBlockHeight + quoteTextHeight + attributionHeight;

  const usableTop = topSafeZone;
  const usableBottom = bottomWatermarkY - Math.round(watermarkBandHeight * 0.56);
  const compositionStartY = Math.max(
    usableTop,
    Math.round(usableTop + (usableBottom - usableTop - totalCompositionHeight) * 0.46),
  );

  // 6. Draw delicate opening quotation glyph
  ctx.save();
  ctx.font = `400 ${quoteMarkSize}px ${SERIF_FONT}`;
  ctx.fillStyle = palette.quoteMark;
  ctx.textAlign = options.align;
  ctx.textBaseline = "alphabetic";
  const quoteMarkY = compositionStartY + Math.round(quoteMarkSize * 0.52);
  ctx.fillText("“", contentX, quoteMarkY);
  ctx.restore();

  // 7. Draw main literary quote
  ctx.save();
  ctx.font = `${fontStylePrefix} ${chosenFontSize}px ${SERIF_FONT}`;
  ctx.fillStyle = palette.ink;
  ctx.textAlign = options.align;
  ctx.textBaseline = "top";

  let cursorY = compositionStartY + quoteMarkBlockHeight;
  for (const line of wrappedQuoteLines) {
    if (line !== "") {
      ctx.fillText(line, contentX, cursorY);
    }
    cursorY += lineHeight;
  }
  ctx.restore();

  // 8. Hairline divider rule between quote and attribution
  cursorY += ruleTopGap;
  const ruleWidth = Math.round(minDim * 0.085);
  ctx.save();
  ctx.strokeStyle = palette.rule;
  ctx.lineWidth = Math.max(1.2, Math.round(minDim * 0.0016));
  ctx.beginPath();
  if (options.align === "center") {
    ctx.moveTo(width / 2 - ruleWidth / 2, cursorY);
    ctx.lineTo(width / 2 + ruleWidth / 2, cursorY);
  } else {
    ctx.moveTo(horizontalPad, cursorY);
    ctx.lineTo(horizontalPad + ruleWidth, cursorY);
  }
  ctx.stroke();
  ctx.restore();

  cursorY += ruleBottomGap;

  // 9. Attribution block (optional speaker, italic book title, tracked author, optional chapter)
  ctx.save();
  ctx.textBaseline = "top";

  if (hasSpeaker) {
    ctx.font = `500 ${metaFontSize}px ${SANS_FONT}`;
    ctx.fillStyle = palette.accent;
    drawTrackedText(
      ctx,
      speakerLineText.toUpperCase(),
      contentX,
      cursorY,
      Math.max(1.4, metaFontSize * 0.14),
      options.align,
    );
    cursorY += Math.round(metaFontSize * 1.9);
  }

  ctx.font = `italic 500 ${titleFontSize}px ${SERIF_FONT}`;
  ctx.fillStyle = palette.ink;
  ctx.textAlign = options.align;
  for (const tLine of titleLines) {
    ctx.fillText(tLine, contentX, cursorY);
    cursorY += titleLineHeight;
  }

  if (authorText) {
    cursorY += Math.round(authorFontSize * 0.42);
    ctx.font = `500 ${authorFontSize}px ${SANS_FONT}`;
    ctx.fillStyle = palette.muted;
    drawTrackedText(
      ctx,
      authorText,
      contentX,
      cursorY,
      Math.max(1.8, authorFontSize * 0.18),
      options.align,
    );
    cursorY += Math.round(authorFontSize * 1.7);
  }

  if (hasChapter) {
    cursorY += Math.round(metaFontSize * 0.15);
    ctx.font = `400 ${metaFontSize}px ${SANS_FONT}`;
    ctx.fillStyle = palette.muted;
    ctx.textAlign = options.align;
    ctx.globalAlpha = 0.82;
    ctx.fillText(chapterLineText, contentX, cursorY);
  }
  ctx.restore();

  // 10. Subtle bottom app watermark
  ctx.save();
  const wmFontSize = Math.max(14, Math.round(minDim * (isWide ? 0.0155 : 0.0145)));
  const wmTracking = Math.max(2.4, wmFontSize * 0.22);
  const wmText = "NOVEL NAVIGATOR  ·  NOVELNAVIGATOR.APP";

  // Whisper hairline tick above the watermark
  const wmTickWidth = Math.round(minDim * 0.032);
  ctx.strokeStyle = palette.watermark;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(width / 2 - wmTickWidth / 2, bottomWatermarkY - Math.round(wmFontSize * 1.15));
  ctx.lineTo(width / 2 + wmTickWidth / 2, bottomWatermarkY - Math.round(wmFontSize * 1.15));
  ctx.stroke();

  ctx.globalAlpha = 1;
  ctx.font = `500 ${wmFontSize}px ${SANS_FONT}`;
  ctx.fillStyle = palette.watermark;
  ctx.textBaseline = "middle";
  drawTrackedText(ctx, wmText, width / 2, bottomWatermarkY, wmTracking, "center");
  ctx.restore();

  return { usedCoverBackdrop };
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Could not encode PNG image."));
        }
      },
      "image/png",
      1,
    );
  });
}

export async function exportQuoteCardPngBlob(
  payload: QuoteSharePayload,
  options: QuoteCardRenderOptions,
): Promise<Blob> {
  const offscreen = document.createElement("canvas");
  await renderQuoteCardToCanvas(offscreen, payload, options);
  return canvasToPngBlob(offscreen);
}

export function buildQuoteFilename(
  bookTitle: string,
  platformId: QuotePlatformId,
): string {
  const preset = getQuotePlatform(platformId);
  const slug =
    bookTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 42) || "quote";
  return `${slug}-${preset.filenameTag}-quote.png`;
}

export async function downloadQuoteCardPng(
  payload: QuoteSharePayload,
  options: QuoteCardRenderOptions,
): Promise<{ filename: string; blob: Blob }> {
  const blob = await exportQuoteCardPngBlob(payload, options);
  const filename = buildQuoteFilename(payload.bookTitle, options.platformId);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { filename, blob };
}

export async function copyQuoteCardImageToClipboard(
  payload: QuoteSharePayload,
  options: QuoteCardRenderOptions,
  prestartedBlobPromise?: Promise<Blob>,
): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    return false;
  }
  const blobPromise =
    prestartedBlobPromise ?? exportQuoteCardPngBlob(payload, options);
  try {
    // Pass Promise<Blob> directly so Safari preserves user-gesture activation
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": blobPromise }),
    ]);
    return true;
  } catch {
    try {
      const blob = await blobPromise;
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ]);
      return true;
    } catch {
      return false;
    }
  }
}

export function buildShareCaption(
  payload: QuoteSharePayload,
  includeCharacter = true,
): string {
  const clean = sanitizeQuoteText(payload.text);
  const parts: string[] = [`“${clean}”`];
  const attributionPieces: string[] = [];
  if (
    includeCharacter &&
    payload.characterName?.trim() &&
    payload.characterName.trim().toLowerCase() !== "narrator"
  ) {
    attributionPieces.push(payload.characterName.trim());
  }
  if (payload.bookTitle.trim()) {
    attributionPieces.push(payload.bookTitle.trim());
  }
  if (payload.author.trim()) {
    attributionPieces.push(payload.author.trim());
  }
  if (attributionPieces.length > 0) {
    parts.push(`— ${attributionPieces.join(", ")}`);
  }
  return parts.join("\n");
}

export function buildXShareUrl(payload: QuoteSharePayload): string {
  const attribution = `— ${payload.bookTitle.trim()}${payload.author.trim() ? `, ${payload.author.trim()}` : ""}`;
  const maxQuoteLen = Math.max(60, 260 - attribution.length - 6);
  const clean = sanitizeQuoteText(payload.text).replace(/\n+/g, " ");
  const trimmed =
    clean.length > maxQuoteLen
      ? `${clean.slice(0, maxQuoteLen - 1).trimEnd()}…`
      : clean;
  const text = `“${trimmed}”\n${attribution}`;
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

export function buildPinterestPinUrl(): string {
  return "https://www.pinterest.com/pin-creation-tool/";
}

export function buildInstagramUrl(): string {
  return "https://www.instagram.com/";
}

export function canNativeShareImageFiles(): boolean {
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function" ||
    typeof File === "undefined"
  ) {
    return false;
  }
  try {
    const probe = new File([new Uint8Array([0])], "quote.png", {
      type: "image/png",
    });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export async function nativeShareQuoteImage(
  payload: QuoteSharePayload,
  options: QuoteCardRenderOptions,
): Promise<"shared" | "aborted" | "unsupported"> {
  if (!canNativeShareImageFiles()) return "unsupported";
  try {
    const blob = await exportQuoteCardPngBlob(payload, options);
    const filename = buildQuoteFilename(payload.bookTitle, options.platformId);
    const file = new File([blob], filename, { type: "image/png" });
    if (!navigator.canShare({ files: [file] })) {
      return "unsupported";
    }
    await navigator.share({
      title: payload.bookTitle,
      text: buildShareCaption(payload, options.showCharacter),
      files: [file],
    });
    return "shared";
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return "aborted";
    }
    return "unsupported";
  }
}

export interface PublishedQuoteCardLink {
  id: string;
  shareUrl: string;
  imageUrl: string;
  facebookShareUrl: string;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not encode PNG image."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read PNG blob."));
    reader.readAsDataURL(blob);
  });
}

export function openExternalUrlInNewTab(url: string): void {
  if (typeof document === "undefined") return;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return;
    const anchor = document.createElement("a");
    anchor.href = parsed.toString();
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } catch {
    // Ignore malformed URLs
  }
}

export function isAppleDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod|Macintosh/i.test(ua)) return true;
  const platform = navigator.platform || "";
  if (platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1) return true;
  return false;
}

export function isIPhoneDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPod/i.test(ua)) return true;
  const platform = navigator.platform || "";
  if (
    (/Macintosh/i.test(ua) || platform === "MacIntel") &&
    (navigator.maxTouchPoints ?? 0) > 1 &&
    typeof window !== "undefined" &&
    Math.min(window.screen.width, window.screen.height) < 600
  ) {
    return true;
  }
  return false;
}

export function buildIMessageShareUrl(body: string): string {
  const trimmed =
    body.length > 1800 ? `${body.slice(0, 1799).trimEnd()}…` : body;
  const separator = isAppleDevice() ? "&" : "?";
  return `sms:${separator}body=${encodeURIComponent(trimmed)}`;
}

export function openSmsShareUrl(smsUrl: string): void {
  if (typeof document === "undefined") return;
  if (!smsUrl.startsWith("sms:")) return;
  const anchor = document.createElement("a");
  anchor.href = smsUrl;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export async function publishQuoteCardShareLink(
  payload: QuoteSharePayload,
  options: QuoteCardRenderOptions,
  prestartedBlobPromise?: Promise<Blob>,
): Promise<PublishedQuoteCardLink> {
  const preset = getQuotePlatform(options.platformId);
  const blob = await (prestartedBlobPromise ?? exportQuoteCardPngBlob(payload, options));
  const imageDataUrl = await blobToDataUrl(blob);

  const response = await fetch("/api/share-quote-card", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageDataUrl,
      text: sanitizeQuoteText(payload.text),
      bookTitle: payload.bookTitle,
      author: payload.author,
      chapterTitle: payload.chapterTitle,
      characterName: payload.characterName,
      width: preset.width,
      height: preset.height,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<PublishedQuoteCardLink> & {
    error?: string;
  };
  if (!response.ok || !data.facebookShareUrl || !data.shareUrl || !data.imageUrl || !data.id) {
    throw new Error(data.error || "Failed to publish highlight card link.");
  }

  return {
    id: data.id,
    shareUrl: data.shareUrl,
    imageUrl: data.imageUrl,
    facebookShareUrl: data.facebookShareUrl,
  };
}

export async function shareHighlightCardToFacebook(
  payload: QuoteSharePayload,
  options?: Partial<QuoteCardRenderOptions> & { isDarkMode?: boolean },
): Promise<PublishedQuoteCardLink> {
  const renderOpts: QuoteCardRenderOptions = {
    platformId: options?.platformId ?? "facebook",
    themeId:
      options?.themeId ??
      (options?.isDarkMode === false ? "archival-paper" : "obsidian-ink"),
    italicQuote: options?.italicQuote ?? true,
    align: options?.align ?? "center",
    showChapter: options?.showChapter ?? Boolean(payload.chapterTitle?.trim()),
    showCharacter:
      options?.showCharacter ??
      Boolean(
        payload.characterName?.trim() &&
          payload.characterName.trim().toLowerCase() !== "narrator",
      ),
    useCoverBackdrop: options?.useCoverBackdrop ?? Boolean(payload.coverImage),
  };

  const published = await publishQuoteCardShareLink(payload, renderOpts);
  openExternalUrlInNewTab(published.facebookShareUrl);
  return published;
}

