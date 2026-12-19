import type { TranslationKey } from '../i18n/translations';
import type { SoundscapeType } from '../services/soundscapeService';
import type { StageTextureType } from '../components/StageTextureOverlay';

type TranslateFn = (key: TranslationKey, vars?: Record<string, string | number>) => string;

export function getLocalizedSoundscapeLabel(
  id: SoundscapeType | string,
  t: TranslateFn,
  fallback?: string,
): string {
  switch (id) {
    case 'none':
      return t('off');
    case 'ambient-auto':
      return t('ambientAutoLabel');
    case 'rainy-street':
    case 'rain':
      return t('soundscapeRainyStreet');
    case 'crowded-marketplace':
    case 'market':
      return t('soundscapeMarketplace');
    case 'distant-thunder':
    case 'storm':
    case 'thunder':
      return t('soundscapeThunder');
    case 'hearth-study':
      return t('soundscapeHearth');
    case 'coastal-harbor':
      return t('soundscapeHarbor');
    case 'night-woods':
      return t('soundscapeWoods');
    case 'cafe':
      return t('soundscapeCafe');
    case 'library':
      return t('soundscapeLibrary');
    case 'music-auto':
      return t('soundscapeMusicAuto');
    case 'music-piano':
      return t('soundscapePiano');
    case 'music-harp':
      return t('soundscapeHarp');
    case 'music-nocturne':
      return t('soundscapeNocturne');
    case 'music-lute':
      return t('soundscapeLute');
    default:
      return fallback ?? String(id);
  }
}

export function getLocalizedSoundscapeShortLabel(
  id: SoundscapeType | string,
  t: TranslateFn,
  fallback?: string,
): string {
  switch (id) {
    case 'none':
      return t('off');
    case 'ambient-auto':
      return t('ambientAutoShort');
    case 'rainy-street':
    case 'rain':
      return t('soundscapeRainyStreetShort');
    case 'crowded-marketplace':
    case 'market':
      return t('soundscapeMarketplaceShort');
    case 'distant-thunder':
    case 'storm':
    case 'thunder':
      return t('soundscapeThunderShort');
    case 'hearth-study':
      return t('soundscapeHearthShort');
    case 'coastal-harbor':
      return t('soundscapeHarborShort');
    case 'night-woods':
      return t('soundscapeWoodsShort');
    case 'cafe':
      return t('soundscapeCafeShort');
    case 'library':
      return t('soundscapeLibraryShort');
    case 'music-auto':
      return t('soundscapeMusicAutoShort');
    case 'music-piano':
      return t('soundscapePianoShort');
    case 'music-harp':
      return t('soundscapeHarpShort');
    case 'music-nocturne':
      return t('soundscapeNocturneShort');
    case 'music-lute':
      return t('soundscapeLuteShort');
    default:
      return fallback ?? String(id);
  }
}

export function getLocalizedStageTextureLabel(
  id: StageTextureType,
  t: TranslateFn,
): string {
  switch (id) {
    case 'none':
      return t('stageTextureNone');
    case 'paper':
      return t('stageTexturePaper');
    case 'canvas':
      return t('stageTextureCanvas');
    case 'parchment':
      return t('stageTextureParchment');
  }
}
