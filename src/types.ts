export interface LocalizedVoiceAssignment {
  voiceId: string;
  voiceName?: string;
  voiceProvider?: string;
  languageCode?: string;
}

export interface Character {
  id: string;
  name: string;
  color: string;
  image?: string;
  avatarUrl?: string;
  description?: string;
  visualDescription?: string;
  personality?: string;
  relationships?: string;
  significance?: string;
  gender?: 'male' | 'female';
  voiceId?: string;
  voiceName?: string;
  voiceProvider?: string;
  /** Additional language-specific voice castings keyed by ISO language code (e.g. "fr", "ru", "es", "he") */
  voicesByLanguage?: Record<string, LocalizedVoiceAssignment>;
  tone?: string;
  isMain?: boolean;
}

export interface DialogueLine {
  characterId?: string; // If missing, it's narrative text
  text: string;
  modernText?: string; // Parallel modern-style English rendering (e.g., for Shakespeare plays)
  originalLanguageText?: string; // Verbatim originally authored language text from an authoritative source
  style?: string;
  emotion?: string;
  audioTag?: string;
}

export interface Scene {
  id: string;
  title: string;
  background: string;
  backgroundDescription?: string;
  precedence?: string;
  mood?: string | string[];
  dialogue: DialogueLine[];
}

export interface Chapter {
  id: number;
  title: string;
  mood?: string | string[];
  scenes: Scene[];
}

export type BookVersion = 'abridged' | 'unabridged';

export interface NovelMetadata {
  id: string;
  title: string;
  author: string;
  translatedBy?: string;
  year: string;
  description: string;
  coverImage: string;
  coverPrompt?: string;
  accentColor: string;
  homepage?: string;
  wikipediaUrl?: string;
  wikidataId?: string;
  openLibraryWorkId?: string;
  goodreadsRating?: number;
  goodreadsUrl?: string;
  stylePrompt?: string;
  abridgedEstimate?: string;
  unabridgedEstimate?: string;
  originalPageLength?: number;
  genre?: string | string[];
  mood?: string | string[];
  allowedVersions?: BookVersion[];
  hideChapterNumbering?: boolean;
  hasModernEnglish?: boolean;
  originalLanguage?: string;
  originalLanguageCode?: string;
  originalLanguageSourceUrl?: string;
  originalLanguageSourceLabel?: string;
  hasOriginalLanguageText?: boolean;
  hasOriginalLanguageVoices?: boolean;
  sourceType?: 'public-domain' | 'adaptation';
  importedAt?: string;
  videoIntro?: string;
  available?: boolean;
}

export interface StaticNovelData {
  chapters: Chapter[];
  abridgedChapters: Chapter[];
  characters: Record<string, Character>;
}

export interface Novel {
  metadata: NovelMetadata;
  chapters: Chapter[];
  characters: Record<string, Character>;
  version?: BookVersion;
}
