import { describe, expect, it } from 'vitest';
import {
  canUseCdnForFetch,
  isCdnEligibleS3Key,
  isCdnFetchCorsConfirmed,
  markCdnFetchCorsResult,
  resolveCdnAssetUrl,
} from '../src/lib/platform';

describe('CloudFront CDN routing and CORS fallback', () => {
  it('excludes on-demand .pcm TTS audio files from CloudFront CDN routing', () => {
    const pcmKey = 'novels/oblomov/audio/narrator_VzzQxirNxoUBjt9JX9x1_szs9h3.pcm';
    expect(isCdnEligibleS3Key(pcmKey)).toBe(false);
    expect(resolveCdnAssetUrl(`/api/s3/get?key=${encodeURIComponent(pcmKey)}`)).toBeNull();
  });

  it('continues routing covers, backgrounds, and static media to CloudFront', () => {
    expect(isCdnEligibleS3Key('covers/oblomov.jpg')).toBe(true);
    expect(isCdnEligibleS3Key('backgrounds/fallbacks/oblomov/scene.webp')).toBe(true);
    expect(resolveCdnAssetUrl('/api/s3/get?key=covers%2Foblomov.jpg')).toContain(
      'cloudfront.net/covers/oblomov.jpg',
    );
  });

  it('trips CDN CORS backoff immediately on first failure when CORS is unconfirmed', () => {
    expect(isCdnFetchCorsConfirmed()).toBe(false);
    expect(canUseCdnForFetch()).toBe(true);

    markCdnFetchCorsResult(false, 'TypeError: Failed to fetch');

    expect(canUseCdnForFetch()).toBe(false);
    expect(isCdnFetchCorsConfirmed()).toBe(false);
  });
});
