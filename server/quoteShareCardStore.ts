import crypto from "crypto";
import fs from "fs";
import path from "path";
import type express from "express";
import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";

export interface StoredQuoteShareMetadata {
  id: string;
  text: string;
  bookTitle: string;
  author: string;
  chapterTitle?: string;
  characterName?: string;
  width: number;
  height: number;
  createdAt: number;
}

interface QuoteShareRouteDeps {
  getS3Client: () => S3Client | null;
  getS3Bucket: () => string | undefined;
}

const SAFE_SHARE_ID_RE = /^[A-Za-z0-9_-]{8,32}$/;
const PNG_MAGIC_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG_BYTES = 4 * 1024 * 1024; // 4 MB cap
const MAX_MEMORY_ENTRIES = 64;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX_UPLOADS = 30;

const memoryCardCache = new Map<
  string,
  { meta: StoredQuoteShareMetadata; png: Buffer }
>();
const uploadRateLimiter = new Map<string, number[]>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}

function clampDimension(value: unknown, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(300, Math.min(2400, Math.round(num)));
}

function getLocalShareBaseDir(): string {
  return path.resolve(process.cwd(), "s3_local", "shared-quotes");
}

function resolveConfinedShareFilePath(fileName: string): string | null {
  const baseDir = getLocalShareBaseDir();
  const resolved = path.resolve(baseDir, fileName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function setMemoryCard(id: string, entry: { meta: StoredQuoteShareMetadata; png: Buffer }) {
  if (memoryCardCache.has(id)) {
    memoryCardCache.delete(id);
  }
  memoryCardCache.set(id, entry);
  while (memoryCardCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCardCache.keys().next().value;
    if (oldestKey) memoryCardCache.delete(oldestKey);
    else break;
  }
}

function isRateLimited(clientKey: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (uploadRateLimiter.get(clientKey) || []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_UPLOADS) {
    uploadRateLimiter.set(clientKey, recent);
    return true;
  }
  recent.push(now);
  uploadRateLimiter.set(clientKey, recent);
  if (uploadRateLimiter.size > 1000) {
    for (const [key, timestamps] of uploadRateLimiter.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        uploadRateLimiter.delete(key);
      }
    }
  }
  return false;
}

const CANONICAL_PUBLIC_ORIGIN = "https://novelnavigator.app";

function isInternalOrRunAppHost(host: string): boolean {
  const lower = host.toLowerCase();
  return (
    lower.includes(".run.app") ||
    lower.startsWith("localhost") ||
    lower.startsWith("127.0.0.1") ||
    lower.startsWith("0.0.0.0")
  );
}

function resolvePublicOrigin(req: express.Request, preferCanonical = false): string {
  const explicitShareOrigin = (process.env.PUBLIC_SHARE_ORIGIN || "").trim();
  if (explicitShareOrigin) {
    try {
      const parsed = new URL(explicitShareOrigin);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed PUBLIC_SHARE_ORIGIN
    }
  }

  const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const proto = forwardedProto === "https" || req.secure ? "https" : "http";
  const rawHost = String(req.headers["x-forwarded-host"] || req.get("host") || "")
    .split(",")[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(rawHost)
    ? rawHost
    : "localhost:3000";

  // Always honor a clean custom domain on the incoming request (e.g. novelnavigator.app)
  if (!isInternalOrRunAppHost(safeHost)) {
    return `${proto}://${safeHost}`;
  }

  // When persisted to shared S3 storage, serve public Facebook share links from the clean
  // canonical domain so Facebook never displays an internal Cloud Run service hostname.
  if (preferCanonical) {
    return CANONICAL_PUBLIC_ORIGIN;
  }

  const envAppUrl = (process.env.APP_URL || "").trim();
  if (envAppUrl) {
    try {
      const parsed = new URL(envAppUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.origin;
      }
    } catch {
      // Fall back to request headers
    }
  }

  return `${proto}://${safeHost}`;
}

async function readStreamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (typeof (body as { transformToByteArray?: () => Promise<Uint8Array> }).transformToByteArray === "function") {
    const bytes = await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    return Buffer.from(bytes);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function persistQuoteCard(
  deps: QuoteShareRouteDeps,
  meta: StoredQuoteShareMetadata,
  png: Buffer,
): Promise<boolean> {
  setMemoryCard(meta.id, { meta, png });

  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  const jsonBytes = Buffer.from(JSON.stringify(meta), "utf-8");

  if (s3Client && bucket) {
    try {
      await Promise.all([
        s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: `shared-quotes/${meta.id}.png`,
            Body: png,
            ContentType: "image/png",
            CacheControl: "public, max-age=31536000, immutable",
          }),
        ),
        s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: `shared-quotes/${meta.id}.json`,
            Body: jsonBytes,
            ContentType: "application/json; charset=utf-8",
            CacheControl: "public, max-age=31536000, immutable",
          }),
        ),
      ]);
      return true;
    } catch (err) {
      console.warn("[QuoteShare] S3 persist failed, falling back to local disk:", err);
    }
  }

  const baseDir = getLocalShareBaseDir();
  const pngPath = resolveConfinedShareFilePath(`${meta.id}.png`);
  const jsonPath = resolveConfinedShareFilePath(`${meta.id}.json`);
  if (!pngPath || !jsonPath) return false;

  await fs.promises.mkdir(baseDir, { recursive: true });
  await Promise.all([
    fs.promises.writeFile(pngPath, png),
    fs.promises.writeFile(jsonPath, jsonBytes),
  ]);
  return false;
}

async function loadQuoteCardMetadata(
  deps: QuoteShareRouteDeps,
  id: string,
): Promise<StoredQuoteShareMetadata | null> {
  const cached = memoryCardCache.get(id);
  if (cached) return cached.meta;

  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3Client && bucket) {
    try {
      const resp = await s3Client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: `shared-quotes/${id}.json`,
        }),
      );
      const buf = await readStreamToBuffer(resp.Body);
      if (buf.length > 0) {
        return JSON.parse(buf.toString("utf-8")) as StoredQuoteShareMetadata;
      }
    } catch {
      // Fall through to local disk
    }
  }

  const jsonPath = resolveConfinedShareFilePath(`${id}.json`);
  if (jsonPath && fs.existsSync(jsonPath)) {
    try {
      const raw = await fs.promises.readFile(jsonPath, "utf-8");
      return JSON.parse(raw) as StoredQuoteShareMetadata;
    } catch {
      return null;
    }
  }
  return null;
}

async function loadQuoteCardPng(
  deps: QuoteShareRouteDeps,
  id: string,
): Promise<Buffer | null> {
  const cached = memoryCardCache.get(id);
  if (cached) return cached.png;

  const s3Client = deps.getS3Client();
  const bucket = deps.getS3Bucket();
  if (s3Client && bucket) {
    try {
      const resp = await s3Client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: `shared-quotes/${id}.png`,
        }),
      );
      const buf = await readStreamToBuffer(resp.Body);
      if (buf.length >= PNG_MAGIC_BYTES.length && buf.subarray(0, 8).equals(PNG_MAGIC_BYTES)) {
        return buf;
      }
    } catch {
      // Fall through to local disk
    }
  }

  const pngPath = resolveConfinedShareFilePath(`${id}.png`);
  if (pngPath && fs.existsSync(pngPath)) {
    try {
      const buf = await fs.promises.readFile(pngPath);
      if (buf.length >= PNG_MAGIC_BYTES.length && buf.subarray(0, 8).equals(PNG_MAGIC_BYTES)) {
        return buf;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function renderSharedQuoteHtml(
  meta: StoredQuoteShareMetadata,
  origin: string,
): string {
  const shareUrl = `${origin}/share/quote/${encodeURIComponent(meta.id)}`;
  const imageUrl = `${origin}/share/quote/${encodeURIComponent(meta.id)}/image.png`;
  const attribution = [
    meta.characterName && meta.characterName.toLowerCase() !== "narrator"
      ? meta.characterName
      : "",
    meta.bookTitle,
    meta.author,
  ]
    .filter(Boolean)
    .join(" · ");

  const ogTitle = meta.author
    ? `${meta.bookTitle} by ${meta.author} — Novel Navigator`
    : `${meta.bookTitle} — Novel Navigator`;
  const trimmedQuote =
    meta.text.length > 220 ? `${meta.text.slice(0, 219).trimEnd()}…` : meta.text;
  const ogDescription = `“${trimmedQuote}”${attribution ? ` — ${attribution}` : ""}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(ogTitle)}</title>
  <meta name="description" content="${escapeHtml(ogDescription)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Novel Navigator" />
  <meta property="og:url" content="${escapeHtml(shareUrl)}" />
  <meta property="og:title" content="${escapeHtml(ogTitle)}" />
  <meta property="og:description" content="${escapeHtml(ogDescription)}" />
  <meta property="og:image" content="${escapeHtml(imageUrl)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:width" content="${meta.width}" />
  <meta property="og:image:height" content="${meta.height}" />
  <meta property="og:image:alt" content="${escapeHtml(ogDescription)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(ogTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(ogDescription)}" />
  <meta name="twitter:image" content="${escapeHtml(imageUrl)}" />
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: Georgia, "Times New Roman", serif;
      background: #14110e;
      color: #f3ece1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 28px 18px;
    }
    main {
      width: 100%;
      max-width: 760px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 22px;
    }
    .card-frame {
      width: 100%;
      background: #1c1713;
      border: 1px solid #352c23;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .card-frame img {
      display: block;
      width: 100%;
      height: auto;
    }
    .meta {
      text-align: center;
      max-width: 620px;
    }
    .quote {
      margin: 0 0 10px;
      font-size: 18px;
      line-height: 1.55;
      font-style: italic;
      color: #f3ece1;
    }
    .attrib {
      margin: 0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      color: #b7aa97;
    }
    .cta {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 10px 20px;
      border-radius: 8px;
      background: #d4b078;
      color: #17130e;
      text-decoration: none;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    .cta:hover { background: #e2c18c; }
  </style>
</head>
<body>
  <main>
    <div class="card-frame">
      <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(ogDescription)}" width="${meta.width}" height="${meta.height}" />
    </div>
    <div class="meta">
      <p class="quote">&ldquo;${escapeHtml(meta.text)}&rdquo;</p>
      <p class="attrib">&mdash; ${escapeHtml(attribution || meta.bookTitle)}${meta.chapterTitle ? ` (${escapeHtml(meta.chapterTitle)})` : ""}</p>
    </div>
    <a class="cta" href="${escapeHtml(origin)}/">Read in Novel Navigator</a>
  </main>
</body>
</html>`;
}

export function registerQuoteShareRoutes(
  app: express.Express,
  deps: QuoteShareRouteDeps,
): void {
  app.post("/api/share-quote-card", async (req, res) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || "unknown";
      if (isRateLimited(clientIp)) {
        return res
          .status(429)
          .json({ error: "Too many quote cards created recently. Please wait a moment." });
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const rawImageDataUrl = typeof body.imageDataUrl === "string" ? body.imageDataUrl.trim() : "";
      if (!rawImageDataUrl) {
        return res.status(400).json({ error: "Missing quote card image data." });
      }

      const prefixMatch = rawImageDataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/);
      if (!prefixMatch) {
        return res.status(400).json({ error: "Quote card must be a base64-encoded PNG image." });
      }

      const base64Payload = prefixMatch[1].replace(/\s+/g, "");
      if (base64Payload.length > Math.ceil((MAX_PNG_BYTES * 4) / 3) + 16) {
        return res.status(413).json({ error: "Quote card PNG exceeds maximum size limit." });
      }

      const pngBuffer = Buffer.from(base64Payload, "base64");
      if (
        pngBuffer.length < PNG_MAGIC_BYTES.length ||
        pngBuffer.length > MAX_PNG_BYTES ||
        !pngBuffer.subarray(0, 8).equals(PNG_MAGIC_BYTES)
      ) {
        return res.status(400).json({ error: "Invalid PNG image payload." });
      }

      const text = clampString(body.text, 1500);
      const bookTitle = clampString(body.bookTitle, 200) || "Novel Navigator";
      const author = clampString(body.author, 150);
      const chapterTitle = clampString(body.chapterTitle, 200) || undefined;
      const characterName = clampString(body.characterName, 120) || undefined;
      if (!text) {
        return res.status(400).json({ error: "Missing quote text." });
      }

      const width = clampDimension(body.width, 1200);
      const height = clampDimension(body.height, 630);

      // Content-addressed 96-bit URL-safe ID deduplicates identical shares while remaining unguessable
      const hash = crypto.createHash("sha256");
      hash.update(pngBuffer);
      hash.update("\0");
      hash.update(text);
      hash.update("\0");
      hash.update(bookTitle);
      hash.update("\0");
      hash.update(author);
      const id = hash.digest().subarray(0, 12).toString("base64url");

      const meta: StoredQuoteShareMetadata = {
        id,
        text,
        bookTitle,
        author,
        ...(chapterTitle ? { chapterTitle } : {}),
        ...(characterName ? { characterName } : {}),
        width,
        height,
        createdAt: Date.now(),
      };

      const persistedToS3 = await persistQuoteCard(deps, meta, pngBuffer);

      const origin = resolvePublicOrigin(req, persistedToS3);
      const shareUrl = `${origin}/share/quote/${encodeURIComponent(id)}`;
      const imageUrl = `${origin}/share/quote/${encodeURIComponent(id)}/image.png`;
      const attribution = author ? `${bookTitle} by ${author}` : bookTitle;
      const quoteParam = `“${text.length > 260 ? `${text.slice(0, 259).trimEnd()}…` : text}” — ${attribution}`;
      const facebookShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(quoteParam)}`;

      return res.status(200).json({
        id,
        shareUrl,
        imageUrl,
        facebookShareUrl,
      });
    } catch (error) {
      console.error("[QuoteShare] Failed to publish quote card:", error);
      return res.status(500).json({ error: "Failed to publish quote card." });
    }
  });

  app.get("/share/quote/:id/image.png", async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!SAFE_SHARE_ID_RE.test(id)) {
      return res.status(404).end();
    }

    const png = await loadQuoteCardPng(deps, id);
    if (!png) {
      return res.status(404).end();
    }

    res.removeHeader("Pragma");
    res.removeHeader("Expires");
    res.removeHeader("Surrogate-Control");
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Content-Length", String(png.length));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    return res.status(200).send(png);
  });

  app.get("/share/quote/:id", async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!SAFE_SHARE_ID_RE.test(id)) {
      return res.status(404).type("text/plain").send("Quote card not found.");
    }

    const meta = await loadQuoteCardMetadata(deps, id);
    if (!meta) {
      return res.status(404).type("text/plain").send("Quote card not found.");
    }

    const hasS3 = Boolean(deps.getS3Client() && deps.getS3Bucket());
    const origin = resolvePublicOrigin(req, hasS3);
    const html = renderSharedQuoteHtml(meta, origin);

    res.removeHeader("Pragma");
    res.removeHeader("Expires");
    res.removeHeader("Surrogate-Control");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(html);
  });
}
