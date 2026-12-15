import React from 'react';
import {
  LANGUAGE_META_BY_CODE,
  SUPPORTED_LANGUAGES,
  isSupportedLanguage,
  translateKey,
  type LanguageMetadata,
  type SupportedLanguage,
  type TranslationKey,
} from '../i18n/translations';

const LANGUAGE_STORAGE_KEY = 'novelNavigator.language';
const TRANSLATE_BOOK_TEXT_STORAGE_KEY = 'novelNavigator.translateBookText';
const BILINGUAL_TRANSLATION_STORAGE_KEY = 'novelNavigator.bilingualTranslation';

let activeLanguageSnapshot: SupportedLanguage = 'en';

function detectInitialLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isSupportedLanguage(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }

  try {
    const candidates = navigator.languages?.length
      ? navigator.languages
      : [navigator.language];
    for (const candidate of candidates) {
      if (!candidate) continue;
      const rawPrefix = candidate.toLowerCase().split(/[-_]/)[0];
      const prefix = rawPrefix === 'iw' ? 'he' : rawPrefix;
      if (isSupportedLanguage(prefix)) {
        return prefix;
      }
    }
  } catch {
    // Ignore navigator errors
  }
  return 'en';
}

function readBooleanPreference(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage read errors
  }
  return fallback;
}

export function getCurrentLanguage(): SupportedLanguage {
  return activeLanguageSnapshot;
}

export interface LanguageContextValue {
  language: SupportedLanguage;
  languageMeta: LanguageMetadata;
  isNonEnglish: boolean;
  supportedLanguages: readonly LanguageMetadata[];
  setLanguage: (next: SupportedLanguage) => void;
  translateBookText: boolean;
  setTranslateBookText: (enabled: boolean) => void;
  bilingualTranslation: boolean;
  setBilingualTranslation: (enabled: boolean) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  formatNumber: (value: number) => string;
  formatDate: (date: Date, options?: Intl.DateTimeFormatOptions) => string;
}

const LanguageContext = React.createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [language, setLanguageState] = React.useState<SupportedLanguage>(() => {
    const detected = detectInitialLanguage();
    activeLanguageSnapshot = detected;
    return detected;
  });

  const [translateBookText, setTranslateBookTextState] = React.useState<boolean>(() =>
    readBooleanPreference(TRANSLATE_BOOK_TEXT_STORAGE_KEY, true),
  );

  const [bilingualTranslation, setBilingualTranslationState] = React.useState<boolean>(() =>
    readBooleanPreference(BILINGUAL_TRANSLATION_STORAGE_KEY, true),
  );

  const languageMeta = LANGUAGE_META_BY_CODE[language];

  React.useEffect(() => {
    activeLanguageSnapshot = language;
    if (typeof document !== 'undefined') {
      document.documentElement.lang = languageMeta.bcp47;
      document.documentElement.dir = languageMeta.dir;
    }
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Ignore storage quota errors
    }
  }, [language, languageMeta]);

  const setLanguage = React.useCallback((next: SupportedLanguage) => {
    if (!isSupportedLanguage(next)) return;
    activeLanguageSnapshot = next;
    setLanguageState(next);
  }, []);

  const setTranslateBookText = React.useCallback((enabled: boolean) => {
    setTranslateBookTextState(enabled);
    try {
      localStorage.setItem(TRANSLATE_BOOK_TEXT_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setBilingualTranslation = React.useCallback((enabled: boolean) => {
    setBilingualTranslationState(enabled);
    try {
      localStorage.setItem(BILINGUAL_TRANSLATION_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const t = React.useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      translateKey(language, key, vars),
    [language],
  );

  const formatNumber = React.useCallback(
    (value: number) => {
      try {
        return new Intl.NumberFormat(languageMeta.bcp47).format(value);
      } catch {
        return value.toLocaleString();
      }
    },
    [languageMeta.bcp47],
  );

  const formatDate = React.useCallback(
    (date: Date, options?: Intl.DateTimeFormatOptions) => {
      try {
        return new Intl.DateTimeFormat(languageMeta.bcp47, options).format(date);
      } catch {
        return date.toLocaleDateString('en-US', options);
      }
    },
    [languageMeta.bcp47],
  );

  const value = React.useMemo<LanguageContextValue>(
    () => ({
      language,
      languageMeta,
      isNonEnglish: language !== 'en',
      supportedLanguages: SUPPORTED_LANGUAGES,
      setLanguage,
      translateBookText,
      setTranslateBookText,
      bilingualTranslation,
      setBilingualTranslation,
      t,
      formatNumber,
      formatDate,
    }),
    [
      language,
      languageMeta,
      setLanguage,
      translateBookText,
      setTranslateBookText,
      bilingualTranslation,
      setBilingualTranslation,
      t,
      formatNumber,
      formatDate,
    ],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  const ctx = React.useContext(LanguageContext);
  if (ctx) return ctx;
  // Safe fallback for standalone views rendered outside LanguageProvider
  const fallbackMeta = LANGUAGE_META_BY_CODE.en;
  return {
    language: 'en',
    languageMeta: fallbackMeta,
    isNonEnglish: false,
    supportedLanguages: SUPPORTED_LANGUAGES,
    setLanguage: () => {},
    translateBookText: false,
    setTranslateBookText: () => {},
    bilingualTranslation: false,
    setBilingualTranslation: () => {},
    t: (key, vars) => translateKey('en', key, vars),
    formatNumber: (v) => v.toLocaleString(),
    formatDate: (d, opts) => d.toLocaleDateString('en-US', opts),
  };
}
