import { describe, expect, it } from 'vitest';
import {
  canUseCdnForFetch,
  isCdnEligibleS3Key,
  isCdnFetchCorsConfirmed,
  resolveCdnAssetUrl,
  resolveDirectMediaUrl,
} from '../src/lib/platform';

describe('CloudFront CDN routing and CORS fallback', () => {
  it('excludes on-demand .pcm TTS audio files from CloudFront CDN routing', () => {
    const pcmKey = 'novels/oblomov/audio/narrator_VzzQxirNxoUBjt9JX9x1_szs9h3.pcm';
    expect(isCdnEligibleS3Key(pcmKey)).toBe(false);
    expect(resolveCdnAssetUrl(`/api/s3/get?key=${encodeURIComponent(pcmKey)}`)).toBeNull();
  });

  it('continues routing covers, backgrounds, and static media to CloudFront for direct media elements', () => {
    expect(isCdnEligibleS3Key('covers/oblomov.jpg')).toBe(true);
    expect(isCdnEligibleS3Key('backgrounds/fallbacks/oblomov/scene.webp')).toBe(true);
    expect(resolveCdnAssetUrl('/api/s3/get?key=covers%2Foblomov.jpg')).toContain(
      'cloudfront.net/covers/oblomov.jpg',
    );
    expect(resolveDirectMediaUrl('/images/covers/oblomov.jpg')).toContain(
      'cloudfront.net/covers/oblomov.jpg',
    );
  });

  it('routes settled ?v= covers through CloudFront while bypassing CDN only for fresh (<24h) or ?cb= cache-busts', () => {
    const oldTs = Date.now() - 48 * 60 * 60 * 1000;
    const recentTs = Date.now() - 60 * 1000;
    expect(
      resolveCdnAssetUrl(`/images/covers/thumbs/demian.jpg?v=${oldTs}`),
    ).toContain('cloudfront.net/covers/thumbs/demian.jpg');
    expect(
      resolveCdnAssetUrl(`/images/covers/thumbs/demian.jpg?v=${recentTs}`),
    ).toBeNull();
    expect(
      resolveCdnAssetUrl('/images/covers/thumbs/demian.jpg?cb=12345'),
    ).toBeNull();
  });

  it('disables cross-origin JS fetch() CDN routing by default unless VITE_CDN_FETCH_CORS=true', () => {
    expect(canUseCdnForFetch()).toBe(false);
    expect(isCdnFetchCorsConfirmed()).toBe(false);
  });
});
