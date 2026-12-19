import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Express, Request, Response } from 'express';

const mockReadPersistentJsonCache = vi.fn();
const mockWritePersistentJsonCache = vi.fn();

vi.mock('../server/s3AssetCache.ts', () => ({
  readPersistentJsonCache: (...args: unknown[]) => mockReadPersistentJsonCache(...args),
  writePersistentJsonCache: (...args: unknown[]) => mockWritePersistentJsonCache(...args),
}));

import {
  SUPPORTED_LANGUAGES,
  TRANSLATIONS,
  translateKey,
} from '../src/i18n/translations';
import { PHASE1_EN } from '../src/i18n/phase1Translations';
import { stripSearchHighlightMarkup } from '../src/lib/librarySearchHelpers';
import { getLocalizedShelfName } from '../src/services/shelfService';
import {
  getLocalizedSoundscapeLabel,
  getLocalizedStageTextureLabel,
} from '../src/lib/localizedSoundscapes';
import { SOUNDSCAPE_OPTIONS } from '../src/services/soundscapeService';
import { STAGE_TEXTURE_OPTIONS } from '../src/components/StageTextureOverlay';
import { registerTranslationRoutes } from '../server/translationRoutes';

describe('Phase 1 i18n dictionary parity', () => {
  const enKeys = Object.keys(TRANSLATIONS.en);

  it('has 100% key parity and non-empty strings across all 16 supported languages', () => {
    expect(SUPPORTED_LANGUAGES).toHaveLength(16);
    for (const meta of SUPPORTED_LANGUAGES) {
      const dict = TRANSLATIONS[meta.code];
      expect(dict, `Missing dictionary for ${meta.code}`).toBeDefined();
      const missing = enKeys.filter((k) => !(k in dict));
      expect(missing, `Missing keys for ${meta.code}: ${missing.join(', ')}`).toEqual([]);
      const empty = enKeys.filter((k) => {
        const val = dict[k as keyof typeof dict];
        return typeof val !== 'string' || val.trim().length === 0;
      });
      expect(empty, `Empty values for ${meta.code}: ${empty.join(', ')}`).toEqual([]);
    }
  });

  it('translates representative Phase 1 keys into Spanish', () => {
    const keys: Array<keyof typeof PHASE1_EN> = [
      'addToShelfPromptTitle',
      'shelfWantToRead',
      'soundscapeRainyStreet',
      'shelfReminderExitTitle',
      'searchPlaceholderAll',
      'noReadingLoggedToday',
    ];
    for (const key of keys) {
      expect(TRANSLATIONS.es[key]).not.toBe(TRANSLATIONS.en[key]);
      expect(TRANSLATIONS.es[key].trim().length).toBeGreaterThan(0);
    }
  });
});

describe('stripSearchHighlightMarkup', () => {
  it('strips [[H]], [[/H]], <mark>, and </mark> case-insensitively without altering normal text', () => {
    expect(stripSearchHighlightMarkup('Call me [[H]]Ishmael[[/H]].')).toBe('Call me Ishmael.');
    expect(stripSearchHighlightMarkup('The <mark>white</mark> <MARK>whale</MARK>')).toBe(
      'The white whale',
    );
    expect(stripSearchHighlightMarkup('Mix [[h]]one[[/h]] and <Mark>two</Mark>')).toBe(
      'Mix one and two',
    );
    expect(stripSearchHighlightMarkup('Plain passage with [brackets].')).toBe(
      'Plain passage with [brackets].',
    );
  });
});

describe('getLocalizedShelfName', () => {
  it('returns localized built-in shelf names in en and es and preserves custom names verbatim', () => {
    const enT = (key: any) => translateKey('en', key);
    const esT = (key: any) => translateKey('es', key);

    expect(getLocalizedShelfName({ id: 'currently-reading', name: 'Currently Reading' }, enT)).toBe(
      'Currently Reading',
    );
    expect(getLocalizedShelfName({ id: 'want-to-read', name: 'Want to Read' }, esT)).toBe(
      'Quiero leer',
    );
    expect(getLocalizedShelfName({ id: 'done-reading', name: 'Done Reading' }, esT)).toBe(
      'Terminado',
    );
    expect(getLocalizedShelfName({ id: 'did-not-finish', name: 'Did not Finish' }, esT)).toBe(
      'No terminado',
    );
    expect(getLocalizedShelfName({ id: 'custom-123', name: 'Summer Classics' }, esT)).toBe(
      'Summer Classics',
    );
  });
});

describe('localized soundscapes and stage textures', () => {
  it('returns localized Spanish labels for all 15 soundscape options and 4 stage textures', () => {
    const esT = (key: any) => translateKey('es', key);
    expect(SOUNDSCAPE_OPTIONS).toHaveLength(15);
    for (const opt of SOUNDSCAPE_OPTIONS) {
      const label = getLocalizedSoundscapeLabel(opt.id, esT, opt.label);
      expect(label.trim().length).toBeGreaterThan(0);
    }
    expect(getLocalizedSoundscapeLabel('rainy-street', esT)).toBe('Calle lluviosa');
    expect(getLocalizedSoundscapeLabel('music-piano', esT)).toBe('Piano de salón');

    expect(STAGE_TEXTURE_OPTIONS).toHaveLength(4);
    for (const tex of STAGE_TEXTURE_OPTIONS) {
      const label = getLocalizedStageTextureLabel(tex.id, esT);
      expect(label.trim().length).toBeGreaterThan(0);
    }
    expect(getLocalizedStageTextureLabel('parchment', esT)).toBe('Pergamino antiguo');
  });
});

describe('POST /api/translate quota-after-cache gating', () => {
  let handler: ((req: Request, res: Response) => Promise<unknown>) | null = null;

  beforeEach(() => {
    handler = null;
    mockReadPersistentJsonCache.mockReset();
    mockWritePersistentJsonCache.mockReset();
  });

  function createMockResponse() {
    let statusCode = 200;
    let payload: unknown = null;
    const res = {
      status(code: number) {
        statusCode = code;
        return res;
      },
      json(body: unknown) {
        payload = body;
        return res;
      },
    } as unknown as Response;
    return { res, getStatus: () => statusCode, getPayload: () => payload };
  }

  function setupRoute(deps: {
    checkQuota: (req: Request, res: Response) => Promise<boolean>;
    getGenAI: () => unknown;
  }) {
    const app = {
      post(path: string, fn: (req: Request, res: Response) => Promise<unknown>) {
        if (path === '/api/translate') handler = fn;
      },
    } as unknown as Express;

    registerTranslationRoutes(app, {
      checkQuota: deps.checkQuota,
      getGenAI: deps.getGenAI as any,
      getS3Client: () => ({} as any),
      getS3Bucket: () => 'test-bucket',
      withGeminiRetry: async (fn) => fn(),
      formatGeminiRouteError: (error, fallback) => ({
        statusCode: 500,
        error: fallback,
        message: String(error),
      }),
    });
  }

  it('skips checkQuota and getGenAI on L2 S3 cache hit', async () => {
    const uniqueText = `Cached passage ${Date.now()}-${Math.random()}`;
    mockReadPersistentJsonCache.mockResolvedValue({ translated: 'Pasaje en caché' });

    const checkQuota = vi.fn().mockResolvedValue(true);
    const getGenAI = vi.fn().mockReturnValue(null);
    setupRoute({ checkQuota, getGenAI });

    const { res, getStatus, getPayload } = createMockResponse();
    await handler!(
      { body: { targetLanguage: 'es', passages: [uniqueText] } } as Request,
      res,
    );

    expect(getStatus()).toBe(200);
    expect(checkQuota).toHaveBeenCalledTimes(0);
    expect(getGenAI).toHaveBeenCalledTimes(0);
    expect(getPayload()).toMatchObject({ translations: ['Pasaje en caché'] });
  });

  it('calls checkQuota once on cache miss and aborts with 429 without calling getGenAI when rejected', async () => {
    const uniqueText = `Uncached passage ${Date.now()}-${Math.random()}`;
    mockReadPersistentJsonCache.mockResolvedValue(null);

    const checkQuota = vi.fn(async (_req: Request, res: Response) => {
      res.status(429).json({ error: 'Quota exceeded' });
      return false;
    });
    const getGenAI = vi.fn().mockReturnValue({});
    setupRoute({ checkQuota, getGenAI });

    const { res, getStatus, getPayload } = createMockResponse();
    await handler!(
      { body: { targetLanguage: 'es', passages: [uniqueText] } } as Request,
      res,
    );

    expect(checkQuota).toHaveBeenCalledTimes(1);
    expect(getGenAI).toHaveBeenCalledTimes(0);
    expect(getStatus()).toBe(429);
    expect(getPayload()).toEqual({ error: 'Quota exceeded' });
  });
});
