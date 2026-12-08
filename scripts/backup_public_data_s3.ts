import fs from "fs";
import path from "path";
import crypto from "crypto";

const SOURCE_DIR = path.join(process.cwd(), "public", "data");
const RAW_PREFIX = process.argv[2] || "public-data-backup";
const S3_PREFIX = RAW_PREFIX.replace(/^\/+|\/+$/g, "");
const BASE_URL = (process.env.S3_PROXY_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
const CONCURRENCY = 8;

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".txt") return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

async function putObject(
  key: string,
  data: string,
  contentType: string,
  retries = 3,
): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${BASE_URL}/api/s3/put-object-post`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, data, contentType }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}: ${text}`);
      }
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
      }
    }
  }
  throw lastErr;
}

async function main() {
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  const health = (await healthRes.json()) as { s3Configured?: boolean };
  if (!health.s3Configured) {
    console.error("S3 is not configured on the running server.");
    process.exit(1);
  }

  if (!fs.existsSync(SOURCE_DIR)) {
    console.error(`Source directory not found: ${SOURCE_DIR}`);
    process.exit(1);
  }

  const files = walkFiles(SOURCE_DIR);
  let uploaded = 0;
  let totalBytes = 0;
  const manifestEntries: Array<{
    key: string;
    relativePath: string;
    bytes: number;
    sha256: string;
  }> = [];

  let cursor = 0;
  async function worker() {
    while (cursor < files.length) {
      const idx = cursor++;
      const filePath = files[idx];
      const rel = path.relative(SOURCE_DIR, filePath).split(path.sep).join("/");
      const key = `${S3_PREFIX}/${rel}`;
      const rawBuffer = fs.readFileSync(filePath);
      const rawText = rawBuffer.toString("utf-8");
      const sha256 = crypto.createHash("sha256").update(rawBuffer).digest("hex");

      await putObject(key, rawText, getContentType(filePath));

      totalBytes += rawBuffer.length;
      uploaded++;
      manifestEntries.push({
        key,
        relativePath: rel,
        bytes: rawBuffer.length,
        sha256,
      });

      if (uploaded % 50 === 0 || uploaded === files.length) {
        console.log(`Uploaded ${uploaded}/${files.length} files...`);
      }
    }
  }

  console.log(
    `Backing up ${files.length} files from public/data/ to S3 folder "${S3_PREFIX}/" via ${BASE_URL}...`,
  );
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  manifestEntries.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  const manifest = {
    createdAt: new Date().toISOString(),
    source: "public/data",
    prefix: `${S3_PREFIX}/`,
    fileCount: manifestEntries.length,
    totalBytes,
    files: manifestEntries,
  };

  await putObject(
    `${S3_PREFIX}/manifest.json`,
    JSON.stringify(manifest, null, 2),
    "application/json; charset=utf-8",
  );

  const listRes = await fetch(
    `${BASE_URL}/api/s3/list?prefix=${encodeURIComponent(`${S3_PREFIX}/`)}`,
  );
  const listJson = (await listRes.json()) as { items?: Array<{ key: string }> };
  const verifiedCount = listJson.items?.length ?? 0;

  console.log(
    `Backup complete: uploaded ${uploaded} data files + manifest.json (${(totalBytes / (1024 * 1024)).toFixed(2)} MB). Verified ${verifiedCount} objects under "${S3_PREFIX}/".`,
  );
}

main().catch((err) => {
  console.error("Backup failed:", err);
  process.exit(1);
});
