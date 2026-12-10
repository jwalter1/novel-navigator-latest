import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { NOVELS_METADATA } from '../data/novels/metadata.ts';
import {
  getIndexedCharacterNovelIds,
  getSearchIndexStatus,
  indexBookCharactersIntoSearchDb,
  indexBookIntoSearchDb,
  type SearchIndexChapterInput,
  type SearchIndexCharacterInput,
} from './librarySearch.ts';

export interface CatalogBookMeta {
  id: string;
  title: string;
  author: string;
  year?: string;
  hideChapterNumbering?: boolean;
  allowedVersions?: Array<'unabridged' | 'abridged'>;
}

export interface ReindexProgressSnapshot {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  totalRequested: number;
  processed: number;
  indexed: number;
  skipped: number;
  failed: number;
  currentNovelId: string | null;
  recentErrors: Array<{ novelId: string; message: string }>;
}

let activeReindexJob: Promise<ReindexProgressSnapshot> | null = null;
let lastProgress: ReindexProgressSnapshot = {
  running: false,
  startedAt: null,
  finishedAt: null,
  totalRequested: 0,
  processed: 0,
  indexed: 0,
  skipped: 0,
  failed: 0,
  currentNovelId: null,
  recentErrors: [],
};

export function getReindexJobSnapshot(): ReindexProgressSnapshot {
  return { ...lastProgress, recentErrors: [...lastProgress.recentErrors] };
}

function createS3ClientFromEnv(): { client: S3Client; bucket: string } | null {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  const region = process.env.AWS_REGION?.trim() || 'us-east-1';
  const bucket = process.env.AWS_S3_BUCKET_NAME?.trim();
  if (!accessKeyId || !secretAccessKey || !bucket) {
    return null;
  }
  const client = new S3Client({
    region,
    credentials: { accessKeyId, secretAccessKey },
  });
  return { client, bucket };
}

async function readNovelJsonFile<T>(
  novelId: string,
  fileName: string,
  s3: { client: S3Client; bucket: string } | null,
): Promise<{ data: T; sourceKey: string } | null> {
  const baseDir = path.join(process.cwd(), 'data', 'novels', novelId);
  const rawPath = path.join(baseDir, fileName);
  const gzPath = `${rawPath}.gz`;

  if (fs.existsSync(rawPath)) {
    const raw = await fs.promises.readFile(rawPath, 'utf8');
    return { data: JSON.parse(raw) as T, sourceKey: `local:${novelId}/${fileName}` };
  }

  if (fs.existsSync(gzPath)) {
    const gzBuf = await fs.promises.readFile(gzPath);
    const plain = zlib.gunzipSync(gzBuf).toString('utf8');
    return { data: JSON.parse(plain) as T, sourceKey: `local:${novelId}/${fileName}.gz` };
  }

  if (s3) {
    const s3Key = `novel-data/${novelId}/${fileName}.gz`;
    try {
      const response = await s3.client.send(
        new GetObjectCommand({ Bucket: s3.bucket, Key: s3Key }),
      );
      if (response.Body) {
        const chunks: Buffer[] = [];
        for await (const chunk of response.Body as AsyncIterable<Uint8Array | string>) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
        }
        const gzBuf = Buffer.concat(chunks);
        const plain = zlib.gunzipSync(gzBuf).toString('utf8');
        return { data: JSON.parse(plain) as T, sourceKey: `s3:${s3Key}` };
      }
    } catch (err: unknown) {
      const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e?.name !== 'NoSuchKey' && e?.$metadata?.httpStatusCode !== 404) {
        throw err;
      }
    }
  } else {
    const baseUrl = (process.env.INDEXER_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
    const url = `${baseUrl}/data/novels/${encodeURIComponent(novelId)}/${encodeURIComponent(fileName)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as T;
      return { data, sourceKey: `http:${novelId}/${fileName}` };
    }
    if (res.status !== 404) {
      throw new Error(`HTTP ${res.status} fetching ${novelId}/${fileName}`);
    }
  }

  return null;
}

export async function indexCatalogBook(
  book: CatalogBookMeta,
  s3: { client: S3Client; bucket: string } | null,
): Promise<{ novelId: string; passageCount: number; wordCount: number; version: 'unabridged' | 'abridged' } | null> {
  const preferredOrder: Array<'unabridged' | 'abridged'> =
    book.allowedVersions && book.allowedVersions.length > 0
      ? book.allowedVersions.includes('unabridged')
        ? ['unabridged', 'abridged']
        : ['abridged']
      : ['unabridged', 'abridged'];

  const charactersRes = await readNovelJsonFile<Record<string, SearchIndexCharacterInput>>(
    book.id,
    'characters.json',
    s3,
  );

  let chosenVersion: 'unabridged' | 'abridged' = preferredOrder[0];
  let chaptersRes: { data: SearchIndexChapterInput[]; sourceKey: string } | null = null;

  for (const version of preferredOrder) {
    const candidate = await readNovelJsonFile<SearchIndexChapterInput[]>(
      book.id,
      `${version}.json`,
      s3,
    );
    if (candidate && Array.isArray(candidate.data) && candidate.data.length > 0) {
      chosenVersion = version;
      chaptersRes = candidate;
      break;
    }
  }

  if (!chaptersRes) {
    return null;
  }

  const result = await indexBookIntoSearchDb({
    novelId: book.id,
    version: chosenVersion,
    title: book.title,
    author: book.author,
    year: book.year || '',
    hideChapterNumbering: Boolean(book.hideChapterNumbering),
    sourceKey: chaptersRes.sourceKey,
    chapters: chaptersRes.data,
    characters: charactersRes?.data || {},
  });

  return {
    ...result,
    version: chosenVersion,
  };
}

export async function runCatalogReindex(options?: {
  novelIds?: string[];
  force?: boolean;
  concurrency?: number;
  onProgress?: (snapshot: ReindexProgressSnapshot) => void;
}): Promise<ReindexProgressSnapshot> {
  if (activeReindexJob) {
    return activeReindexJob;
  }

  const job = (async () => {
    const force = Boolean(options?.force);
    const concurrency = Math.min(Math.max(Number(options?.concurrency) || 3, 1), 6);
    const s3 = createS3ClientFromEnv();

    let targets: CatalogBookMeta[] = NOVELS_METADATA.map((m) => ({
      id: m.id,
      title: m.title,
      author: m.author,
      year: m.year,
      hideChapterNumbering: m.hideChapterNumbering,
      allowedVersions: m.allowedVersions,
    }));

    if (options?.novelIds && options.novelIds.length > 0) {
      const requestedSet = new Set(options.novelIds);
      targets = targets.filter((b) => requestedSet.has(b.id));
    }

    const status = await getSearchIndexStatus();
    const alreadyIndexed = new Set(status.indexedNovelIds);

    lastProgress = {
      running: true,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      totalRequested: targets.length,
      processed: 0,
      indexed: 0,
      skipped: 0,
      failed: 0,
      currentNovelId: null,
      recentErrors: [],
    };
    options?.onProgress?.(getReindexJobSnapshot());

    const queue = [...targets];
    const worker = async () => {
      while (queue.length > 0) {
        const book = queue.shift();
        if (!book) break;

        if (!force && alreadyIndexed.has(book.id)) {
          lastProgress.skipped += 1;
          lastProgress.processed += 1;
          options?.onProgress?.(getReindexJobSnapshot());
          continue;
        }

        lastProgress.currentNovelId = book.id;
        try {
          const res = await indexCatalogBook(book, s3);
          if (res) {
            lastProgress.indexed += 1;
          } else {
            lastProgress.skipped += 1;
          }
        } catch (err) {
          lastProgress.failed += 1;
          const message = err instanceof Error ? err.message : String(err);
          lastProgress.recentErrors = [
            ...lastProgress.recentErrors.slice(-19),
            { novelId: book.id, message },
          ];
        } finally {
          lastProgress.processed += 1;
          options?.onProgress?.(getReindexJobSnapshot());
        }
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, Math.max(targets.length, 1)) }, () =>
      worker(),
    );
    await Promise.all(workers);

    lastProgress.running = false;
    lastProgress.currentNovelId = null;
    lastProgress.finishedAt = new Date().toISOString();
    const finalSnapshot = getReindexJobSnapshot();
    options?.onProgress?.(finalSnapshot);
    return finalSnapshot;
  })();

  activeReindexJob = job;
  try {
    return await job;
  } finally {
    activeReindexJob = null;
  }
}

export async function runCharacterIndexBackfill(options?: {
  force?: boolean;
  concurrency?: number;
}): Promise<{
  totalBooks: number;
  indexedBooks: number;
  skippedBooks: number;
  failedBooks: number;
  totalCharacters: number;
}> {
  const force = Boolean(options?.force);
  const concurrency = Math.min(Math.max(Number(options?.concurrency) || 8, 1), 12);
  const s3 = createS3ClientFromEnv();
  const [status, alreadyCharacterIndexed] = await Promise.all([
    getSearchIndexStatus(),
    getIndexedCharacterNovelIds(),
  ]);
  const indexedBookSet = new Set(status.indexedNovelIds);

  const targets = NOVELS_METADATA.filter((m) => indexedBookSet.has(m.id));
  const queue = [...targets];
  let indexedBooks = 0;
  let skippedBooks = 0;
  let failedBooks = 0;
  let totalCharacters = 0;

  const worker = async () => {
    while (queue.length > 0) {
      const book = queue.shift();
      if (!book) break;
      if (!force && alreadyCharacterIndexed.has(book.id)) {
        skippedBooks += 1;
        continue;
      }
      try {
        const charactersRes = await readNovelJsonFile<Record<string, SearchIndexCharacterInput>>(
          book.id,
          'characters.json',
          s3,
        );
        if (!charactersRes?.data) {
          skippedBooks += 1;
          continue;
        }
        const res = await indexBookCharactersIntoSearchDb(book.id, charactersRes.data);
        indexedBooks += 1;
        totalCharacters += res.characterCount;
      } catch {
        failedBooks += 1;
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(targets.length, 1)) }, () => worker()),
  );

  return {
    totalBooks: targets.length,
    indexedBooks,
    skippedBooks,
    failedBooks,
    totalCharacters,
  };
}
