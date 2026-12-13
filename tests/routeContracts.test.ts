import http from 'http';
import express from 'express';
import { describe, expect, it, vi } from 'vitest';
import { registerImageGenerationRoutes } from '../server/imageGenerationRoutes.ts';
import { registerCoverAnimationRoutes } from '../server/coverAnimationRoutes.ts';
import { registerSearchAndCostRoutes } from '../server/searchAndCostRoutes.ts';
import { registerS3StorageRoutes } from '../server/s3StorageRoutes.ts';
import { registerImportStepRoutes } from '../server/importStepRoutes.ts';
import { registerReaderAiRoutes } from '../server/readerAiRoutes.ts';
import { guardS3AccessMiddleware } from '../server/authAndQuota.ts';

async function withServer<T>(
  app: express.Express,
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Express route contract tests (in-memory, zero external APIs)', () => {
  it('validates /api/generate-image input and executes Gemini fallback cleanly', async () => {
    const app = express();
    app.use(express.json());

    const generateContent = vi.fn().mockResolvedValue({
      candidates: [
        { content: { parts: [{ inlineData: { data: 'MOCK_IMG_B64', mimeType: 'image/jpeg' } }] } },
      ],
    });

    registerImageGenerationRoutes(app, {
      getGenAI: () => ({ models: { generateContent } }) as any,
      getS3Client: () => null,
      getS3Bucket: () => undefined,
      staticMediaDir: '/tmp/nonexistent-static-media',
      withGeminiRetry: (op) => op(),
      formatGeminiRouteError: (_err, fallback) => ({
        statusCode: 500,
        error: fallback,
        message: fallback,
      }),
      hydrateCoreCatalogTables: vi.fn(),
      invalidateS3CoverCache: vi.fn(),
      invalidateServerCatalogManifestCache: vi.fn(),
    });

    await withServer(app, async (baseUrl) => {
      const badRes = await fetch(`${baseUrl}/api/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(badRes.status).toBe(400);

      const okRes = await fetch(`${baseUrl}/api/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Moonlit harbor', aspectRatio: '16:9' }),
      });
      expect(okRes.status).toBe(200);
      const body = await okRes.json();
      expect(body.success).toBe(true);
      expect(body.base64).toBe('MOCK_IMG_B64');
    });
  });

  it('validates /api/cover-video/:novelId and returns clean fallback when S3 is unconfigured', async () => {
    const app = express();
    app.use(express.json());

    registerCoverAnimationRoutes(app, {
      getGenAIV1Beta: () => null,
      getS3Client: () => null,
      getS3Bucket: () => undefined,
      staticMediaDir: '/tmp/nonexistent-static-media',
      formatGeminiRouteError: (_err, fallback) => ({
        statusCode: 500,
        error: fallback,
        message: fallback,
      }),
    });

    await withServer(app, async (baseUrl) => {
      const badRes = await fetch(`${baseUrl}/api/cover-video/bad..id`);
      expect(badRes.status).toBe(400);

      const missingRes = await fetch(`${baseUrl}/api/cover-video/hamlet`);
      expect(missingRes.status).toBe(200);
      expect(await missingRes.json()).toEqual({ exists: false, url: null });

      const unavailRes = await fetch(`${baseUrl}/api/animate-cover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ novelId: 'hamlet' }),
      });
      expect(unavailRes.status).toBe(503);
    });
  });

  it('enforces query validation on /api/library-search and /api/related-novels/:novelId', async () => {
    const app = express();
    app.use(express.json());

    registerSearchAndCostRoutes(app, {
      getGenAI: () => null,
      getS3Client: () => null,
      getS3Bucket: () => undefined,
      staticCatalogDeps: {
        getS3Client: () => null,
        getS3Bucket: () => undefined,
        onCoreCatalogLoaded: vi.fn(),
        onThematicCatalogLoaded: vi.fn(),
      },
    });

    await withServer(app, async (baseUrl) => {
      const badRelated = await fetch(`${baseUrl}/api/related-novels/invalid_slug!`);
      expect(badRelated.status).toBe(400);

      const searchRes = await fetch(`${baseUrl}/api/library-search?q=a`);
      // Either 503 (if SQL unconfigured in test env) or 400 (query < 2 chars)
      expect([400, 503]).toContain(searchRes.status);
    });
  });

  it('blocks path traversal on /api/save-image and enforces S3 namespace isolation via guardS3AccessMiddleware', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/s3', guardS3AccessMiddleware);

    registerS3StorageRoutes(app, {
      getS3Client: () => null,
      getS3Bucket: () => undefined,
      requireAdminMiddleware: (_req, res) => {
        res.status(401).json({ error: 'AUTHENTICATION_REQUIRED' });
      },
      invalidateNovelAssetsBundleCache: vi.fn(),
      invalidateS3CoverCache: vi.fn(),
      getS3ObjectCacheControl: () => 'no-store',
      isValidS3Key: (k) => Boolean(k && !k.includes('..')),
      isCacheableS3CoverKey: () => false,
      getCachedS3Cover: () => null,
      setCachedS3Cover: vi.fn() as any,
      withS3GetSlot: (op) => op(),
      sendS3WithRetry: (op) => op(),
      isTransientS3NetworkError: () => false,
      hydrateThematicBackgroundsTable: vi.fn(),
    });

    await withServer(app, async (baseUrl) => {
      const traversalSave = await fetch(`${baseUrl}/api/save-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: '../evil', base64Data: 'QUJD' }),
      });
      expect(traversalSave.status).toBe(400);

      const traversalS3 = await fetch(`${baseUrl}/api/s3/get?key=novels/../../etc/passwd`);
      expect(traversalS3.status).toBe(400);

      const unauthUserRead = await fetch(`${baseUrl}/api/s3/get?key=users/alice/progress.json`);
      expect(unauthUserRead.status).toBe(401);

      const unauthUserWrite = await fetch(`${baseUrl}/api/s3/put-object-post`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'users/alice/progress.json', data: {} }),
      });
      expect(unauthUserWrite.status).toBe(401);

      const unauthRootList = await fetch(`${baseUrl}/api/s3/list`);
      expect(unauthRootList.status).toBe(403);
    });
  });

  it('validates inputs and mocks Gemini extraction in registerImportStepRoutes', async () => {
    const app = express();
    app.use(express.json());

    const generateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        title: 'The Idiot',
        author: 'Fyodor Dostoevsky',
        year: '1869',
        description: 'A classic novel.',
      }),
    });

    registerImportStepRoutes(app, {
      getGenAI: () => ({ models: { generateContent } }) as any,
    });

    await withServer(app, async (baseUrl) => {
      const missingUrl = await fetch(`${baseUrl}/api/import/fetch`);
      expect(missingUrl.status).toBe(400);

      const missingText = await fetch(`${baseUrl}/api/import/metadata`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(missingText.status).toBe(400);

      const okMeta = await fetch(`${baseUrl}/api/import/metadata`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'The Idiot by Fyodor Dostoevsky...' }),
      });
      expect(okMeta.status).toBe(200);
      const body = await okMeta.json();
      expect(body.success).toBe(true);
      expect(body.metadata.title).toBe('The Idiot');

      const badChapter = await fetch(`${baseUrl}/api/import/process-chapter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chapterTitle: 'Ch 1' }),
      });
      expect(badChapter.status).toBe(400);
    });
  });

  it('enforces validation and executes mocked Gemini companion calls in registerReaderAiRoutes', async () => {
    const app = express();
    app.use(express.json());

    const generateContent = vi.fn().mockResolvedValue({
      text: 'This passage reflects themes of innocence and compassion.',
    });

    registerReaderAiRoutes(app, {
      getGenAI: () => ({ models: { generateContent } }) as any,
      getS3Client: () => null,
      getS3Bucket: () => undefined,
      rootDir: process.cwd(),
      staticCatalogDeps: {
        getS3Client: () => null,
        getS3Bucket: () => undefined,
        onCoreCatalogLoaded: vi.fn(),
        onThematicCatalogLoaded: vi.fn(),
      },
      relatedBooksDeps: {
        getGenAI: () => null,
        getS3Client: () => null,
        getS3Bucket: () => undefined,
      } as any,
      getCachedS3NovelData: () => null,
      setCachedS3NovelData: vi.fn(),
      withS3GetSlot: (op) => op(),
      sendS3WithRetry: (op) => op(),
    });

    await withServer(app, async (baseUrl) => {
      const emptyPrompt = await fetch(`${baseUrl}/api/companion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: '   ' }),
      });
      expect(emptyPrompt.status).toBe(400);

      const okCompanion = await fetch(`${baseUrl}/api/companion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Explain this theme.', novelId: 'the-idiot' }),
      });
      expect(okCompanion.status).toBe(200);
      const companionBody = await okCompanion.json();
      expect(companionBody.text).toContain('innocence');

      const badChat = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(badChat.status).toBe(400);

      const badVocab = await fetch(`${baseUrl}/api/vocabulary/curate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ novelId: 'the-idiot', candidates: [] }),
      });
      expect(badVocab.status).toBe(400);

      const badAuthor = await fetch(`${baseUrl}/api/import-queue/author-works`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author: 'A' }),
      });
      expect(badAuthor.status).toBe(400);
    });
  });
});
