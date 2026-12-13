import React from 'react';
import { cn } from '@/lib/utils';
import { CachedAsset } from '../CachedAsset';
import { sanitizeS3Url } from '../../lib/resolutionUtils';
import { getCachedNovelAssetMetadata } from '../../lib/currentlyReadingPreloader';

export function resolveSearchCharacterSpriteUrl(novelId?: string, characterId?: string): string {
  const safeNovelId = (novelId || '').trim();
  const safeCharId = (characterId || '').trim();
  if (!safeNovelId || !safeCharId || safeCharId === 'narrator') return '';

  const cachedBundle = getCachedNovelAssetMetadata(safeNovelId);
  const bundleUrl =
    cachedBundle?.s3Sprites?.[safeCharId] ||
    cachedBundle?.assignmentSprites?.[safeCharId];
  if (typeof bundleUrl === 'string' && bundleUrl.trim()) {
    const sanitized = sanitizeS3Url(bundleUrl.trim());
    if (sanitized) return sanitized;
  }

  return `/api/s3/get?key=${encodeURIComponent(`novels/${safeNovelId}/sprites/${safeCharId}.jpg`)}`;
}

export interface CharacterSearchAvatarProps {
  novelId?: string;
  characterId?: string;
  name: string;
  color?: string;
  isDarkMode: boolean;
  size?: 'sm' | 'md';
}

export const CharacterSearchAvatar: React.FC<CharacterSearchAvatarProps> = ({
  novelId,
  characterId,
  name,
  color,
  isDarkMode,
  size = 'md',
}) => {
  const initial = (name.trim()[0] || '?').toUpperCase();
  const swatch = color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#b45309';
  const spriteUrl = resolveSearchCharacterSpriteUrl(novelId, characterId);
  const sizeClass = size === 'sm' ? 'w-8 h-10 text-xs' : 'w-9 h-12 text-xs mt-0.5';

  return (
    <div
      className={cn(
        'relative rounded-md shrink-0 overflow-hidden flex items-center justify-center font-serif font-semibold text-white shadow-inner border',
        sizeClass,
        isDarkMode ? 'border-white/10' : 'border-black/15',
      )}
      style={{ backgroundColor: swatch }}
      aria-hidden="true"
    >
      <span className="select-none">{initial}</span>
      {spriteUrl && (
        <CachedAsset
          src={spriteUrl}
          alt={name}
          store="sprites"
          hideSpinner
          smoothFade
          className="absolute inset-0 w-full h-full object-cover object-top"
        />
      )}
    </div>
  );
};
