import {
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";

export interface AsyncWriteLock {
  withLock<T>(fn: () => Promise<T>): Promise<T>;
  resetForTests(): void;
}

export interface KeyedAsyncWriteLock<K = string> {
  withLock<T>(key: K, fn: () => Promise<T>): Promise<T>;
  resetForTests(): void;
}

export function createAsyncWriteLock(): AsyncWriteLock {
  let chain: Promise<unknown> = Promise.resolve();
  return {
    withLock<T>(fn: () => Promise<T>): Promise<T> {
      const next = chain.catch(() => {}).then(fn);
      chain = next.catch(() => {});
      return next;
    },
    resetForTests(): void {
      chain = Promise.resolve();
    },
  };
}

export function createKeyedAsyncWriteLock<K = string>(): KeyedAsyncWriteLock<K> {
  const chains = new Map<K, Promise<unknown>>();
  return {
    withLock<T>(key: K, fn: () => Promise<T>): Promise<T> {
      const prev = chains.get(key) || Promise.resolve();
      const next = prev.catch(() => {}).then(fn);
      chains.set(
        key,
        next.catch(() => {}),
      );
      return next;
    },
    resetForTests(): void {
      chains.clear();
    },
  };
}

export function isS3NotFoundError(err: unknown): boolean {
  const candidate = err as
    | { name?: string; $metadata?: { httpStatusCode?: number } }
    | null
    | undefined;
  return (
    candidate?.name === "NoSuchKey" ||
    candidate?.$metadata?.httpStatusCode === 404
  );
}

export async function readS3BodyBuffer(body: unknown): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function readS3BufferObject(
  client: S3Client,
  bucket: string,
  key: string,
): Promise<Buffer | null> {
  try {
    const resp = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!resp.Body) return null;
    return await readS3BodyBuffer(resp.Body);
  } catch (err: unknown) {
    if (isS3NotFoundError(err)) {
      return null;
    }
    throw err;
  }
}

export async function readS3JsonObject<T>(
  client: S3Client,
  bucket: string,
  key: string,
): Promise<T | null> {
  const buf = await readS3BufferObject(client, bucket, key);
  if (!buf) return null;
  return JSON.parse(buf.toString("utf8")) as T;
}

export async function writeS3JsonObject(
  client: S3Client,
  bucket: string,
  key: string,
  data: unknown,
  options?: { cacheControl?: string },
): Promise<number> {
  const body = Buffer.from(JSON.stringify(data), "utf8");
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: "application/json; charset=utf-8",
      CacheControl: options?.cacheControl ?? "no-cache",
    }),
  );
  return body.length;
}
