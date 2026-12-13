import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  GEMINI_PROMPT_REWRITE_MODEL,
  extractGeminiImageResult,
  generateGeminiImageWithFallback,
  resolveGeminiImageModel,
} from '../server/geminiImageHelper.ts';

describe('geminiImageHelper', () => {
  it('normalizes legacy and empty model aliases to the active default', () => {
    expect(resolveGeminiImageModel()).toBe(DEFAULT_GEMINI_IMAGE_MODEL);
    expect(resolveGeminiImageModel('')).toBe(DEFAULT_GEMINI_IMAGE_MODEL);
    expect(resolveGeminiImageModel('gemini-2.5-flash-image')).toBe(DEFAULT_GEMINI_IMAGE_MODEL);
    expect(resolveGeminiImageModel('custom-image-model')).toBe('custom-image-model');
  });

  it('skips thought parts and returns the first real inlineData image', () => {
    const extracted = extractGeminiImageResult({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              { thought: true, inlineData: { data: 'THOUGHT_IMG', mimeType: 'image/png' } },
              { inlineData: { data: 'REAL_IMG_DATA', mimeType: 'image/jpeg' } },
            ],
          },
        },
      ],
    });
    expect(extracted.base64).toBe('REAL_IMG_DATA');
    expect(extracted.mimeType).toBe('image/jpeg');
  });

  it('captures refusal text, finishReason, and blockReason when no image is returned', () => {
    const extracted = extractGeminiImageResult({
      promptFeedback: { blockReason: 'SAFETY' },
      candidates: [
        {
          finishReason: 'IMAGE_SAFETY',
          content: { parts: [{ text: 'Cannot generate trademarked character.' }] },
        },
      ],
    });
    expect(extracted.base64).toBeUndefined();
    expect(extracted.blockReason).toBe('SAFETY');
    expect(extracted.finishReason).toBe('IMAGE_SAFETY');
    expect(extracted.refusalText).toContain('Cannot generate');
  });

  it('returns primary image immediately when first attempt succeeds', async () => {
    const generateContent = vi.fn().mockResolvedValue({
      candidates: [
        { content: { parts: [{ inlineData: { data: 'PRIMARY_B64', mimeType: 'image/png' } }] } },
      ],
    });
    const onImageSuccess = vi.fn();

    const result = await generateGeminiImageWithFallback({
      gAI: { models: { generateContent } } as any,
      prompt: 'A quiet lantern-lit harbor at twilight',
      aspectRatio: '2:3',
      buildRewritePrompt: () => 'rewrite',
      buildFinalFallbackPrompt: () => 'fallback',
      onImageSuccess,
    });

    expect(result.attempt).toBe('primary');
    expect(result.base64).toBe('PRIMARY_B64');
    expect(result.mimeType).toBe('image/png');
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent.mock.calls[0][0].config.responseModalities).toEqual(['IMAGE']);
    expect(onImageSuccess).toHaveBeenCalledWith({ base64: 'PRIMARY_B64', mimeType: 'image/png' });
  });

  it('falls back to rewritten prompt via gemini-4-hydrogen when primary returns no image', async () => {
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({ candidates: [{ finishReason: 'NO_IMAGE', content: { parts: [] } }] })
      .mockResolvedValueOnce({
        text: 'An atmospheric oil painting of misty alpine cliffs at dawn with golden light.',
      })
      .mockResolvedValueOnce({
        candidates: [
          { content: { parts: [{ inlineData: { data: 'REWRITTEN_B64', mimeType: 'image/jpeg' } }] } },
        ],
      });

    const result = await generateGeminiImageWithFallback({
      gAI: { models: { generateContent } } as any,
      prompt: 'Frodo in Mordor',
      aspectRatio: '16:9',
      buildRewritePrompt: (p) => `Rewrite: ${p}`,
      buildFinalFallbackPrompt: () => 'Safe fallback landscape',
    });

    expect(result.attempt).toBe('rewritten');
    expect(result.base64).toBe('REWRITTEN_B64');
    expect(generateContent).toHaveBeenCalledTimes(3);
    expect(generateContent.mock.calls[1][0].model).toBe(GEMINI_PROMPT_REWRITE_MODEL);
  });

  it('falls back to generic safe prompt when both primary and rewrite fail, and throws diagnostics if all fail', async () => {
    const generateContentSuccessOnThird = vi
      .fn()
      .mockResolvedValueOnce({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] })
      .mockResolvedValueOnce({ text: 'A serene classical landscape of moonlit stone arches over calm water.' })
      .mockResolvedValueOnce({ candidates: [{ finishReason: 'NO_IMAGE', content: { parts: [] } }] })
      .mockResolvedValueOnce({
        candidates: [
          { content: { parts: [{ inlineData: { data: 'FALLBACK_B64', mimeType: 'image/jpeg' } }] } },
        ],
      });

    const thirdResult = await generateGeminiImageWithFallback({
      gAI: { models: { generateContent: generateContentSuccessOnThird } } as any,
      prompt: 'Test prompt',
      buildRewritePrompt: () => 'rewrite',
      buildFinalFallbackPrompt: () => 'Classic painterly library hall with warm candlelight',
    });
    expect(thirdResult.attempt).toBe('fallback');
    expect(thirdResult.base64).toBe('FALLBACK_B64');

    const generateContentAllFail = vi
      .fn()
      .mockResolvedValue({
        promptFeedback: { blockReason: 'PROHIBITED_CONTENT' },
        candidates: [{ finishReason: 'IMAGE_SAFETY', content: { parts: [{ text: 'Blocked' }] } }],
      });

    await expect(
      generateGeminiImageWithFallback({
        gAI: { models: { generateContent: generateContentAllFail } } as any,
        prompt: 'Test prompt',
        buildRewritePrompt: () => 'rewrite',
        buildFinalFallbackPrompt: () => 'Safe fallback',
      }),
    ).rejects.toThrow(/blockReason=PROHIBITED_CONTENT/);
  });
});
