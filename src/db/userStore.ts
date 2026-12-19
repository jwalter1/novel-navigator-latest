import {
  isSqlConfigured,
  queryWithRetry,
  withSinglePooledClient,
  withSqlConnectionRetry,
} from './index.ts';

export interface NeonUserProfileRow {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  role?: string;
  createdAt?: string;
  updatedAt: string;
  firestoreMigratedAt?: string | null;
}

export interface NeonBookmarkRecord {
  id: string;
  uid: string;
  novelId: string;
  version?: 'abridged' | 'unabridged';
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  previewText: string;
  note?: string;
  tags?: string[];
  timestamp: number;
  updatedAt?: number;
}

export interface NeonHighlightRecord {
  id: string;
  uid: string;
  novelId: string;
  version?: 'abridged' | 'unabridged';
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  text: string;
  source: string;
  color?: string;
  aiInsight?: string;
  note?: string;
  tags?: string[];
  timestamp: number;
  updatedAt?: number;
}

export interface NeonBookChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  contextLabel?: string;
}

export interface NeonBookChatRecord {
  id: string;
  uid: string;
  novelId: string;
  title: string;
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle: string;
  sceneTitle: string;
  contextExcerpt?: string;
  messages: NeonBookChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface NeonVocabularyRecord {
  id: string;
  uid: string;
  novelId: string;
  language?: string;
  word: string;
  status: 'unreviewed' | 'learning' | 'mastered';
  isSaved: boolean;
  isCustom?: boolean;
  partOfSpeech?: string;
  phonetic?: string;
  difficulty?: string;
  definition?: string;
  contextualNuance?: string;
  etymology?: string;
  exampleSentence?: string;
  synonyms?: string[];
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface NeonReadingStatsRecord {
  uid: string;
  goalType: 'dialogs' | 'pages' | 'minutes';
  dailyDialogTarget: number;
  dailyPageTarget: number;
  dailyWordTarget: number;
  dailyMinuteTarget: number;
  dailyActivity: Record<string, { dialogues: number; words: number; seconds: number }>;
  updatedAt: string;
  goalUpdatedAt?: string;
}

export interface NeonReadingSessionRecord {
  id: string;
  uid: string;
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: 'abridged' | 'unabridged';
  wordsRead: number;
  passagesRead: number;
  durationSeconds: number;
  startedAt: number;
  endedAt: number;
  chapterTitle?: string;
  sceneTitle?: string;
  chapterIndex?: number;
  sceneIndex?: number;
  dialogueIndex?: number;
}

export interface NeonReadingHistoryEntry {
  id: string;
  uid: string;
  novelId: string;
  novelTitle: string;
  novelAuthor?: string;
  version: 'abridged' | 'unabridged';
  chapterIndex: number;
  sceneIndex: number;
  dialogueIndex: number;
  chapterTitle?: string;
  sceneTitle?: string;
  characterId?: string;
  speakerName?: string;
  text: string;
  wordCount: number;
  readAt: number;
  dateKey: string;
}

export interface NeonUserMigrationPayload {
  profile?: {
    displayName?: string;
    photoURL?: string;
    createdAt?: string;
    updatedAt?: string;
  } | null;
  bookmarks?: Array<Record<string, unknown>>;
  highlights?: Array<Record<string, unknown>>;
  chats?: Array<Record<string, unknown>>;
  vocabulary?: Array<{ novelId: string; wordId: string; record: Record<string, unknown> }>;
  readingStats?: Record<string, unknown> | null;
  readingSessions?: Array<Record<string, unknown>>;
  readingHistoryEntries?: Array<Record<string, unknown>>;
}

export interface NeonReadingProgressSummary {
  readSegments: number;
  rawReadPages: number;
  totalSegments: number;
  percent: number;
  readWords?: number;
  totalWords?: number;
  readBookPages?: number;
  totalBookPages?: number;
  chapterTitle?: string;
  sceneTitle?: string;
  progressHash: string;
  structureHash: string;
}

export interface NeonReadingProgressRecord {
  uid: string;
  novelId: string;
  version: string; // 'abridged' | 'unabridged' | ''
  sceneProgress: Record<string, number>;
  lastPosition?: {
    chapterIndex: number;
    sceneIndex: number;
    dialogueIndex: number;
  };
  updatedAt: string;
  summary?: NeonReadingProgressSummary;
}

const USER_STORE_DDL_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    uid TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    display_name TEXT,
    photo_url TEXT,
    role TEXT,
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW(),
    firestore_migrated_at TIMESTAMP,
    s3_progress_migrated_at TIMESTAMP
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_url TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW()`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS firestore_migrated_at TIMESTAMP`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS s3_progress_migrated_at TIMESTAMP`,

  `CREATE TABLE IF NOT EXISTS user_bookmarks (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    id TEXT NOT NULL,
    novel_id TEXT NOT NULL,
    version TEXT,
    chapter_index INTEGER NOT NULL DEFAULT 0,
    scene_index INTEGER NOT NULL DEFAULT 0,
    dialogue_index INTEGER NOT NULL DEFAULT 0,
    chapter_title TEXT NOT NULL DEFAULT '',
    scene_title TEXT NOT NULL DEFAULT '',
    preview_text TEXT NOT NULL DEFAULT '',
    note TEXT,
    tags TEXT[],
    timestamp BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (uid, id)
  )`,
  `CREATE INDEX IF NOT EXISTS user_bookmarks_uid_novel_idx ON user_bookmarks (uid, novel_id)`,
  `CREATE INDEX IF NOT EXISTS user_bookmarks_uid_ts_idx ON user_bookmarks (uid, timestamp DESC)`,

  `CREATE TABLE IF NOT EXISTS user_highlights (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    id TEXT NOT NULL,
    novel_id TEXT NOT NULL,
    version TEXT,
    chapter_index INTEGER NOT NULL DEFAULT 0,
    scene_index INTEGER NOT NULL DEFAULT 0,
    dialogue_index INTEGER NOT NULL DEFAULT 0,
    chapter_title TEXT NOT NULL DEFAULT '',
    scene_title TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'original',
    color TEXT,
    ai_insight TEXT,
    note TEXT,
    tags TEXT[],
    timestamp BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (uid, id)
  )`,
  `CREATE INDEX IF NOT EXISTS user_highlights_uid_novel_idx ON user_highlights (uid, novel_id)`,
  `CREATE INDEX IF NOT EXISTS user_highlights_uid_ts_idx ON user_highlights (uid, timestamp DESC)`,

  `CREATE TABLE IF NOT EXISTS user_book_chats (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    id TEXT NOT NULL,
    novel_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    chapter_index INTEGER NOT NULL DEFAULT 0,
    scene_index INTEGER NOT NULL DEFAULT 0,
    dialogue_index INTEGER NOT NULL DEFAULT 0,
    chapter_title TEXT NOT NULL DEFAULT '',
    scene_title TEXT NOT NULL DEFAULT '',
    context_excerpt TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (uid, id)
  )`,
  `CREATE INDEX IF NOT EXISTS user_book_chats_uid_novel_idx ON user_book_chats (uid, novel_id)`,
  `CREATE INDEX IF NOT EXISTS user_book_chats_uid_updated_idx ON user_book_chats (uid, updated_at DESC)`,

  `CREATE TABLE IF NOT EXISTS user_book_chat_messages (
    uid TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    id TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    context_label TEXT,
    timestamp BIGINT NOT NULL,
    PRIMARY KEY (uid, chat_id, id),
    CONSTRAINT user_book_chat_messages_chat_fk FOREIGN KEY (uid, chat_id) REFERENCES user_book_chats (uid, id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS user_book_chat_messages_chat_pos_idx ON user_book_chat_messages (uid, chat_id, position ASC)`,

  `CREATE TABLE IF NOT EXISTS user_vocabulary (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    novel_id TEXT NOT NULL,
    word_id TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'en',
    word TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'unreviewed',
    is_saved BOOLEAN NOT NULL DEFAULT FALSE,
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    part_of_speech TEXT,
    phonetic TEXT,
    difficulty TEXT,
    definition TEXT,
    contextual_nuance TEXT,
    etymology TEXT,
    example_sentence TEXT,
    synonyms TEXT[],
    note TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (uid, novel_id, word_id)
  )`,
  `ALTER TABLE user_vocabulary ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en'`,
  `CREATE INDEX IF NOT EXISTS user_vocabulary_uid_novel_idx ON user_vocabulary (uid, novel_id)`,
  `CREATE INDEX IF NOT EXISTS user_vocabulary_uid_novel_lang_idx ON user_vocabulary (uid, novel_id, language)`,

  `CREATE TABLE IF NOT EXISTS user_reading_goals (
    uid TEXT PRIMARY KEY REFERENCES users(uid) ON DELETE CASCADE,
    goal_type TEXT NOT NULL DEFAULT 'pages',
    daily_dialog_target INTEGER NOT NULL DEFAULT 25,
    daily_page_target INTEGER NOT NULL DEFAULT 10,
    daily_word_target INTEGER NOT NULL DEFAULT 500,
    daily_minute_target INTEGER NOT NULL DEFAULT 15,
    goal_updated_at TEXT,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS user_daily_reading_activity (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    date_key TEXT NOT NULL,
    dialogues INTEGER NOT NULL DEFAULT 0,
    words INTEGER NOT NULL DEFAULT 0,
    seconds INTEGER NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (uid, date_key)
  )`,
  `CREATE INDEX IF NOT EXISTS user_daily_activity_uid_date_idx ON user_daily_reading_activity (uid, date_key DESC)`,

  `CREATE TABLE IF NOT EXISTS user_reading_sessions (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    id TEXT NOT NULL,
    novel_id TEXT NOT NULL,
    novel_title TEXT NOT NULL,
    novel_author TEXT,
    version TEXT NOT NULL DEFAULT 'abridged',
    words_read INTEGER NOT NULL DEFAULT 0,
    passages_read INTEGER NOT NULL DEFAULT 0,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    started_at BIGINT NOT NULL,
    ended_at BIGINT NOT NULL,
    chapter_title TEXT,
    scene_title TEXT,
    chapter_index INTEGER,
    scene_index INTEGER,
    dialogue_index INTEGER,
    PRIMARY KEY (uid, id)
  )`,
  `CREATE INDEX IF NOT EXISTS user_reading_sessions_uid_ended_idx ON user_reading_sessions (uid, ended_at DESC)`,
  `CREATE INDEX IF NOT EXISTS user_reading_sessions_uid_novel_idx ON user_reading_sessions (uid, novel_id)`,

  `CREATE TABLE IF NOT EXISTS user_reading_history_entries (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    id TEXT NOT NULL,
    date_key TEXT NOT NULL,
    novel_id TEXT NOT NULL,
    novel_title TEXT NOT NULL,
    novel_author TEXT,
    version TEXT NOT NULL DEFAULT 'abridged',
    chapter_index INTEGER NOT NULL DEFAULT 0,
    scene_index INTEGER NOT NULL DEFAULT 0,
    dialogue_index INTEGER NOT NULL DEFAULT 0,
    chapter_title TEXT,
    scene_title TEXT,
    character_id TEXT,
    speaker_name TEXT,
    text TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 1,
    read_at BIGINT NOT NULL,
    PRIMARY KEY (uid, id)
  )`,
  `CREATE INDEX IF NOT EXISTS user_reading_history_uid_read_idx ON user_reading_history_entries (uid, read_at DESC)`,
  `CREATE INDEX IF NOT EXISTS user_reading_history_uid_date_idx ON user_reading_history_entries (uid, date_key DESC)`,
  `CREATE INDEX IF NOT EXISTS user_reading_history_uid_novel_idx ON user_reading_history_entries (uid, novel_id)`,

  `CREATE TABLE IF NOT EXISTS user_reading_progress (
    uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    novel_id TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT 'abridged',
    scene_progress JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_chapter_index INTEGER,
    last_scene_index INTEGER,
    last_dialogue_index INTEGER,
    percent INTEGER,
    read_segments INTEGER,
    raw_read_pages INTEGER,
    total_segments INTEGER,
    read_words INTEGER,
    total_words INTEGER,
    read_book_pages INTEGER,
    total_book_pages INTEGER,
    chapter_title TEXT,
    scene_title TEXT,
    progress_hash TEXT,
    structure_hash TEXT,
    updated_at BIGINT NOT NULL,
    updated_at_iso TEXT NOT NULL,
    PRIMARY KEY (uid, novel_id, version)
  )`,
  `CREATE INDEX IF NOT EXISTS user_reading_progress_uid_updated_idx ON user_reading_progress (uid, updated_at DESC)`,

  // Idempotent migration for pre-existing tables created before foreign keys were added:
  // 1) Backfill any orphan UIDs from child tables into users so ADD CONSTRAINT succeeds.
  `INSERT INTO users (uid, email, created_at, updated_at)
   SELECT DISTINCT uid, '', NOW(), NOW()
   FROM (
     SELECT uid FROM user_bookmarks
     UNION SELECT uid FROM user_highlights
     UNION SELECT uid FROM user_book_chats
     UNION SELECT uid FROM user_vocabulary
     UNION SELECT uid FROM user_reading_goals
     UNION SELECT uid FROM user_daily_reading_activity
     UNION SELECT uid FROM user_reading_sessions
     UNION SELECT uid FROM user_reading_history_entries
     UNION SELECT uid FROM user_reading_progress
   ) AS child_uids
   WHERE uid IS NOT NULL AND uid <> ''
   ON CONFLICT (uid) DO NOTHING`,

  // 2) Ensure each user-owned table has a FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE.
  ...[
    'user_bookmarks',
    'user_highlights',
    'user_book_chats',
    'user_vocabulary',
    'user_reading_goals',
    'user_daily_reading_activity',
    'user_reading_sessions',
    'user_reading_history_entries',
    'user_reading_progress',
  ].map(
    (tableName) => `DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE contype = 'f'
          AND conrelid = '${tableName}'::regclass
          AND confrelid = 'users'::regclass
      ) THEN
        ALTER TABLE ${tableName}
          ADD CONSTRAINT ${tableName}_uid_fkey
          FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE;
      END IF;
    END $$`,
  ),

  // 3) Ensure composite FK on user_book_chat_messages -> user_book_chats exists.
  `DO $$
  BEGIN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE contype = 'f'
        AND conrelid = 'user_book_chat_messages'::regclass
        AND confrelid = 'user_book_chats'::regclass
    ) THEN
      DELETE FROM user_book_chat_messages m
      WHERE NOT EXISTS (
        SELECT 1 FROM user_book_chats c WHERE c.uid = m.uid AND c.id = m.chat_id
      );
      ALTER TABLE user_book_chat_messages
        ADD CONSTRAINT user_book_chat_messages_chat_fk
        FOREIGN KEY (uid, chat_id) REFERENCES user_book_chats (uid, id) ON DELETE CASCADE;
    END IF;
  END $$`,

  // 4) Ensure user_reading_sessions has optional ending location coordinates.
  `ALTER TABLE user_reading_sessions
     ADD COLUMN IF NOT EXISTS chapter_index INTEGER,
     ADD COLUMN IF NOT EXISTS scene_index INTEGER,
     ADD COLUMN IF NOT EXISTS dialogue_index INTEGER`,
];

let userSchemaReady = false;
let userSchemaInitPromise: Promise<boolean> | null = null;

const MAX_KNOWN_USER_UIDS = 5000;
const knownUserUids = new Set<string>();
const s3ProgressMigratedUids = new Set<string>();

function rememberUserUid(uid: string): void {
  if (!uid) return;
  if (knownUserUids.size >= MAX_KNOWN_USER_UIDS && !knownUserUids.has(uid)) {
    knownUserUids.clear();
  }
  knownUserUids.add(uid);
}

function rememberS3ProgressMigratedUid(uid: string): void {
  if (!uid) return;
  if (s3ProgressMigratedUids.size >= MAX_KNOWN_USER_UIDS && !s3ProgressMigratedUids.has(uid)) {
    s3ProgressMigratedUids.clear();
  }
  s3ProgressMigratedUids.add(uid);
}

async function ensureUserRowExists(
  uid: string,
  email = '',
  client?: { query: (sql: string, params?: any[]) => Promise<any> },
): Promise<void> {
  if (!uid || knownUserUids.has(uid)) return;
  const sqlText = `INSERT INTO users (uid, email, created_at, updated_at)
     VALUES ($1, $2, NOW(), NOW())
     ON CONFLICT (uid) DO NOTHING`;
  if (client) {
    await client.query(sqlText, [uid, email]);
  } else {
    await queryWithRetry(sqlText, [uid, email]);
  }
  rememberUserUid(uid);
}

const USER_STORE_REQUIRED_RELATIONS: string[] = Array.from(
  new Set(
    USER_STORE_DDL_STATEMENTS.map((sql) => {
      const m = sql.match(/CREATE\s+(?:TABLE|INDEX)\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)/i);
      return m ? m[1].toLowerCase() : '';
    }).filter(Boolean),
  ),
);

export async function ensureUserNeonSchema(): Promise<boolean> {
  if (!isSqlConfigured()) return false;
  if (userSchemaReady) return true;
  if (userSchemaInitPromise) return userSchemaInitPromise;

  userSchemaInitPromise = (async () => {
    try {
      await withSqlConnectionRetry(
        () =>
          withSinglePooledClient(async (client) => {
            const existingRes = await client.query<{ relname: string }>(
              `SELECT c.relname
               FROM pg_catalog.pg_class c
               JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'public'
                 AND c.relname = ANY($1::text[])`,
              [USER_STORE_REQUIRED_RELATIONS],
            );
            const existing = new Set(
              existingRes.rows.map((r) => String(r.relname || '').toLowerCase()),
            );
            const allRelationsExist = USER_STORE_REQUIRED_RELATIONS.every((rel) =>
              existing.has(rel),
            );
            if (allRelationsExist) {
              const colRes = await client.query<{ column_name: string }>(
                `SELECT column_name
                 FROM information_schema.columns
                 WHERE table_schema = 'public'
                   AND table_name = 'user_reading_sessions'
                   AND column_name IN ('chapter_index', 'scene_index', 'dialogue_index')`,
              );
              if (colRes.rows.length === 3) {
                return;
              }
            }
            for (const stmt of USER_STORE_DDL_STATEMENTS) {
              await client.query(stmt);
            }
          }, 2),
        3,
      );
      userSchemaReady = true;
      return true;
    } catch (err: any) {
      console.error('[NeonUserStore] Failed to ensure user schema:', err?.message || err);
      return false;
    } finally {
      if (!userSchemaReady) {
        userSchemaInitPromise = null;
      }
    }
  })();

  return userSchemaInitPromise;
}

function toIsoString(val: unknown): string | undefined {
  if (!val) return undefined;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? undefined : val.toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : val.trim();
  }
  return undefined;
}

function cleanStringArray(raw: unknown, maxItems = 20, maxLen = 60): string[] | null {
  if (!Array.isArray(raw)) return null;
  const cleaned = Array.from(
    new Set(
      raw
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim().slice(0, maxLen))
        .filter(Boolean),
    ),
  ).slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : null;
}

function mapUserRow(row: any): NeonUserProfileRow {
  const createdAt = toIsoString(row.created_at);
  const updatedAt = toIsoString(row.updated_at) || createdAt || new Date().toISOString();
  const firestoreMigratedAt = toIsoString(row.firestore_migrated_at) ?? null;
  return {
    uid: String(row.uid),
    email: String(row.email || ''),
    ...(row.display_name ? { displayName: String(row.display_name) } : {}),
    ...(row.photo_url ? { photoURL: String(row.photo_url) } : {}),
    ...(row.role ? { role: String(row.role) } : {}),
    ...(createdAt ? { createdAt } : {}),
    updatedAt,
    firestoreMigratedAt,
  };
}

function mapBookmarkRow(row: any): NeonBookmarkRecord {
  const item: NeonBookmarkRecord = {
    id: String(row.id),
    uid: String(row.uid),
    novelId: String(row.novel_id),
    chapterIndex: Number(row.chapter_index || 0),
    sceneIndex: Number(row.scene_index || 0),
    dialogueIndex: Number(row.dialogue_index || 0),
    chapterTitle: String(row.chapter_title || ''),
    sceneTitle: String(row.scene_title || ''),
    previewText: String(row.preview_text || ''),
    timestamp: Number(row.timestamp || 0),
    updatedAt: Number(row.updated_at || row.timestamp || 0),
  };
  if (row.version === 'abridged' || row.version === 'unabridged') {
    item.version = row.version;
  }
  if (row.note) item.note = String(row.note);
  if (Array.isArray(row.tags) && row.tags.length > 0) {
    item.tags = row.tags.map(String);
  }
  return item;
}

function mapHighlightRow(row: any): NeonHighlightRecord {
  const item: NeonHighlightRecord = {
    id: String(row.id),
    uid: String(row.uid),
    novelId: String(row.novel_id),
    chapterIndex: Number(row.chapter_index || 0),
    sceneIndex: Number(row.scene_index || 0),
    dialogueIndex: Number(row.dialogue_index || 0),
    chapterTitle: String(row.chapter_title || ''),
    sceneTitle: String(row.scene_title || ''),
    text: String(row.text || ''),
    source: String(row.source || 'original'),
    timestamp: Number(row.timestamp || 0),
    updatedAt: Number(row.updated_at || row.timestamp || 0),
  };
  if (row.version === 'abridged' || row.version === 'unabridged') {
    item.version = row.version;
  }
  if (row.color) item.color = String(row.color);
  if (row.ai_insight) item.aiInsight = String(row.ai_insight);
  if (row.note) item.note = String(row.note);
  if (Array.isArray(row.tags) && row.tags.length > 0) {
    item.tags = row.tags.map(String);
  }
  return item;
}

function mapVocabRow(row: any): NeonVocabularyRecord {
  const item: NeonVocabularyRecord = {
    id: String(row.word_id),
    uid: String(row.uid),
    novelId: String(row.novel_id),
    word: String(row.word),
    status:
      row.status === 'learning' || row.status === 'mastered' ? row.status : 'unreviewed',
    isSaved: Boolean(row.is_saved),
    createdAt: Number(row.created_at || 0),
    updatedAt: Number(row.updated_at || 0),
  };
  if (row.is_custom) item.isCustom = true;
  if (row.part_of_speech) item.partOfSpeech = String(row.part_of_speech);
  if (row.phonetic) item.phonetic = String(row.phonetic);
  if (row.difficulty) item.difficulty = String(row.difficulty);
  if (row.definition) item.definition = String(row.definition);
  if (row.contextual_nuance) item.contextualNuance = String(row.contextual_nuance);
  if (row.etymology) item.etymology = String(row.etymology);
  if (row.example_sentence) item.exampleSentence = String(row.example_sentence);
  if (Array.isArray(row.synonyms) && row.synonyms.length > 0) {
    item.synonyms = row.synonyms.map(String);
  }
  if (row.note) item.note = String(row.note);
  item.language =
    typeof row.language === 'string' && row.language.trim()
      ? row.language.trim().toLowerCase()
      : 'en';
  return item;
}

function mapSessionRow(row: any): NeonReadingSessionRecord {
  const item: NeonReadingSessionRecord = {
    id: String(row.id),
    uid: String(row.uid),
    novelId: String(row.novel_id),
    novelTitle: String(row.novel_title),
    version: row.version === 'unabridged' ? 'unabridged' : 'abridged',
    wordsRead: Number(row.words_read || 0),
    passagesRead: Number(row.passages_read || 0),
    durationSeconds: Number(row.duration_seconds || 0),
    startedAt: Number(row.started_at || 0),
    endedAt: Number(row.ended_at || 0),
  };
  if (row.novel_author) item.novelAuthor = String(row.novel_author);
  if (row.chapter_title) item.chapterTitle = String(row.chapter_title);
  if (row.scene_title) item.sceneTitle = String(row.scene_title);
  if (row.chapter_index !== null && row.chapter_index !== undefined && Number.isFinite(Number(row.chapter_index))) {
    item.chapterIndex = Math.max(0, Math.floor(Number(row.chapter_index)));
  }
  if (row.scene_index !== null && row.scene_index !== undefined && Number.isFinite(Number(row.scene_index))) {
    item.sceneIndex = Math.max(0, Math.floor(Number(row.scene_index)));
  }
  if (row.dialogue_index !== null && row.dialogue_index !== undefined && Number.isFinite(Number(row.dialogue_index))) {
    item.dialogueIndex = Math.max(0, Math.floor(Number(row.dialogue_index)));
  }
  return item;
}

function mapHistoryRow(row: any): NeonReadingHistoryEntry {
  const item: NeonReadingHistoryEntry = {
    id: String(row.id),
    uid: String(row.uid),
    dateKey: String(row.date_key),
    novelId: String(row.novel_id),
    novelTitle: String(row.novel_title),
    version: row.version === 'unabridged' ? 'unabridged' : 'abridged',
    chapterIndex: Number(row.chapter_index || 0),
    sceneIndex: Number(row.scene_index || 0),
    dialogueIndex: Number(row.dialogue_index || 0),
    text: String(row.text || ''),
    wordCount: Number(row.word_count || 1),
    readAt: Number(row.read_at || 0),
  };
  if (row.novel_author) item.novelAuthor = String(row.novel_author);
  if (row.chapter_title) item.chapterTitle = String(row.chapter_title);
  if (row.scene_title) item.sceneTitle = String(row.scene_title);
  if (row.character_id) item.characterId = String(row.character_id);
  if (row.speaker_name) item.speakerName = String(row.speaker_name);
  return item;
}

// ============================================================================
// 1. USERS / PROFILES
// ============================================================================

export async function upsertUserProfileInNeon(params: {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  isAdmin?: boolean;
}): Promise<{ user: NeonUserProfileRow; firestoreMigrated: boolean }> {
  await ensureUserNeonSchema();
  const displayName = params.displayName?.trim().slice(0, 120) || null;
  const photoUrl = params.photoURL?.trim().slice(0, 1000) || null;
  const role = params.isAdmin ? 'admin' : null;

  const res = await queryWithRetry(
    `INSERT INTO users (uid, email, display_name, photo_url, role, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
     ON CONFLICT (uid) DO UPDATE SET
       email = CASE WHEN EXCLUDED.email <> '' THEN EXCLUDED.email ELSE users.email END,
       display_name = COALESCE(EXCLUDED.display_name, users.display_name),
       photo_url = COALESCE(EXCLUDED.photo_url, users.photo_url),
       role = COALESCE(EXCLUDED.role, users.role),
       updated_at = NOW()
     RETURNING uid, email, display_name, photo_url, role, created_at, updated_at, firestore_migrated_at`,
    [params.uid, params.email, displayName, photoUrl, role],
  );
  rememberUserUid(params.uid);
  const mapped = mapUserRow(res.rows[0]);
  return {
    user: mapped,
    firestoreMigrated: Boolean(mapped.firestoreMigratedAt),
  };
}

export async function listRegisteredUsersFromNeon(): Promise<NeonUserProfileRow[]> {
  await ensureUserNeonSchema();
  const res = await queryWithRetry(
    `SELECT uid, email, display_name, photo_url, role, created_at, updated_at, firestore_migrated_at
     FROM users
     WHERE email <> ''
     ORDER BY COALESCE(created_at, updated_at) DESC NULLS LAST, email ASC
     LIMIT 2000`,
  );
  return res.rows.map(mapUserRow);
}

export async function bulkUpsertLegacyUsersInNeon(
  legacyUsers: Array<{
    uid: string;
    email: string;
    displayName?: string;
    photoURL?: string;
    role?: string;
    createdAt?: string;
    updatedAt?: string;
  }>,
): Promise<number> {
  await ensureUserNeonSchema();
  let migrated = 0;
  for (const item of legacyUsers) {
    const uid = String(item.uid || '').trim().slice(0, 128);
    const email = String(item.email || '').trim().slice(0, 320);
    if (!uid || !email) continue;
    const displayName = item.displayName?.trim().slice(0, 120) || null;
    const photoUrl = item.photoURL?.trim().slice(0, 1000) || null;
    const role = item.role === 'admin' ? 'admin' : null;
    const createdIso = toIsoString(item.createdAt) || new Date().toISOString();
    const updatedIso = toIsoString(item.updatedAt) || createdIso;

    await queryWithRetry(
      `INSERT INTO users (uid, email, display_name, photo_url, role, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6::timestamp, $7::timestamp)
       ON CONFLICT (uid) DO UPDATE SET
         email = CASE WHEN users.email = '' THEN EXCLUDED.email ELSE users.email END,
         display_name = COALESCE(users.display_name, EXCLUDED.display_name),
         photo_url = COALESCE(users.photo_url, EXCLUDED.photo_url),
         role = COALESCE(users.role, EXCLUDED.role),
         created_at = LEAST(COALESCE(users.created_at, EXCLUDED.created_at), EXCLUDED.created_at)`,
      [uid, email, displayName, photoUrl, role, createdIso, updatedIso],
    );
    rememberUserUid(uid);
    migrated += 1;
  }
  return migrated;
}

// ============================================================================
// 2. BOOKMARKS (NORMALIZED)
// ============================================================================

export async function listBookmarksFromNeon(
  uid: string,
  novelId?: string,
): Promise<NeonBookmarkRecord[]> {
  await ensureUserNeonSchema();
  const res = novelId
    ? await queryWithRetry(
        `SELECT * FROM user_bookmarks WHERE uid = $1 AND novel_id = $2 ORDER BY timestamp DESC LIMIT 1000`,
        [uid, novelId],
      )
    : await queryWithRetry(
        `SELECT * FROM user_bookmarks WHERE uid = $1 ORDER BY timestamp DESC LIMIT 5000`,
        [uid],
      );
  return res.rows.map(mapBookmarkRow);
}

export async function upsertBookmarkInNeon(
  uid: string,
  bookmark: Record<string, unknown>,
  onlyIfNewer = false,
): Promise<void> {
  await ensureUserNeonSchema();
  await ensureUserRowExists(uid);
  const id = String(bookmark.id || '').trim().slice(0, 160);
  const novelId = String(bookmark.novelId || '').trim().slice(0, 128);
  const version =
    bookmark.version === 'abridged' || bookmark.version === 'unabridged'
      ? bookmark.version
      : null;
  const chapterIndex = Math.max(0, Math.floor(Number(bookmark.chapterIndex) || 0));
  const sceneIndex = Math.max(0, Math.floor(Number(bookmark.sceneIndex) || 0));
  const dialogueIndex = Math.max(0, Math.floor(Number(bookmark.dialogueIndex) || 0));
  const chapterTitle = String(bookmark.chapterTitle || '').slice(0, 200);
  const sceneTitle = String(bookmark.sceneTitle || '').slice(0, 200);
  const previewText = String(bookmark.previewText || '').slice(0, 500);
  const note =
    typeof bookmark.note === 'string' && bookmark.note.trim()
      ? bookmark.note.trim().slice(0, 4000)
      : null;
  const tags = cleanStringArray(bookmark.tags, 15, 48);
  const timestamp = Math.floor(Number(bookmark.timestamp || Date.now()) || Date.now());
  const updatedAt = Math.floor(
    Number(bookmark.updatedAt ?? bookmark.timestamp ?? Date.now()) || Date.now(),
  );

  const conflictClause = onlyIfNewer
    ? `ON CONFLICT (uid, id) DO UPDATE SET
         novel_id = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.novel_id ELSE user_bookmarks.novel_id END,
         version = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.version ELSE user_bookmarks.version END,
         chapter_index = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.chapter_index ELSE user_bookmarks.chapter_index END,
         scene_index = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.scene_index ELSE user_bookmarks.scene_index END,
         dialogue_index = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.dialogue_index ELSE user_bookmarks.dialogue_index END,
         chapter_title = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.chapter_title ELSE user_bookmarks.chapter_title END,
         scene_title = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.scene_title ELSE user_bookmarks.scene_title END,
         preview_text = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.preview_text ELSE user_bookmarks.preview_text END,
         note = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.note ELSE user_bookmarks.note END,
         tags = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.tags ELSE user_bookmarks.tags END,
         timestamp = CASE WHEN EXCLUDED.updated_at > user_bookmarks.updated_at THEN EXCLUDED.timestamp ELSE user_bookmarks.timestamp END,
         updated_at = GREATEST(user_bookmarks.updated_at, EXCLUDED.updated_at)`
    : `ON CONFLICT (uid, id) DO UPDATE SET
         novel_id = EXCLUDED.novel_id,
         version = EXCLUDED.version,
         chapter_index = EXCLUDED.chapter_index,
         scene_index = EXCLUDED.scene_index,
         dialogue_index = EXCLUDED.dialogue_index,
         chapter_title = EXCLUDED.chapter_title,
         scene_title = EXCLUDED.scene_title,
         preview_text = EXCLUDED.preview_text,
         note = EXCLUDED.note,
         tags = EXCLUDED.tags,
         timestamp = EXCLUDED.timestamp,
         updated_at = EXCLUDED.updated_at`;

  await queryWithRetry(
    `INSERT INTO user_bookmarks (
       uid, id, novel_id, version, chapter_index, scene_index, dialogue_index,
       chapter_title, scene_title, preview_text, note, tags, timestamp, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ${conflictClause}`,
    [
      uid,
      id,
      novelId,
      version,
      chapterIndex,
      sceneIndex,
      dialogueIndex,
      chapterTitle,
      sceneTitle,
      previewText,
      note,
      tags,
      timestamp,
      updatedAt,
    ],
  );
}

export async function deleteBookmarkInNeon(uid: string, id: string): Promise<void> {
  await ensureUserNeonSchema();
  await queryWithRetry(`DELETE FROM user_bookmarks WHERE uid = $1 AND id = $2`, [uid, id]);
}

// ============================================================================
// 3. HIGHLIGHTS (NORMALIZED)
// ============================================================================

export async function listHighlightsFromNeon(
  uid: string,
  novelId?: string,
): Promise<NeonHighlightRecord[]> {
  await ensureUserNeonSchema();
  const res = novelId
    ? await queryWithRetry(
        `SELECT * FROM user_highlights WHERE uid = $1 AND novel_id = $2 ORDER BY timestamp DESC LIMIT 1000`,
        [uid, novelId],
      )
    : await queryWithRetry(
        `SELECT * FROM user_highlights WHERE uid = $1 ORDER BY timestamp DESC LIMIT 5000`,
        [uid],
      );
  return res.rows.map(mapHighlightRow);
}

export async function upsertHighlightInNeon(
  uid: string,
  highlight: Record<string, unknown>,
  onlyIfNewer = false,
): Promise<void> {
  await ensureUserNeonSchema();
  await ensureUserRowExists(uid);
  const id = String(highlight.id || '').trim().slice(0, 160);
  const novelId = String(highlight.novelId || '').trim().slice(0, 128);
  const version =
    highlight.version === 'abridged' || highlight.version === 'unabridged'
      ? highlight.version
      : null;
  const chapterIndex = Math.max(0, Math.floor(Number(highlight.chapterIndex) || 0));
  const sceneIndex = Math.max(0, Math.floor(Number(highlight.sceneIndex) || 0));
  const dialogueIndex = Math.max(0, Math.floor(Number(highlight.dialogueIndex) || 0));
  const chapterTitle = String(highlight.chapterTitle || '').slice(0, 200);
  const sceneTitle = String(highlight.sceneTitle || '').slice(0, 200);
  const text = String(highlight.text || '').slice(0, 5000);
  const source = String(highlight.source || 'original').slice(0, 40);
  const color =
    typeof highlight.color === 'string' && highlight.color.trim()
      ? highlight.color.trim().slice(0, 48)
      : null;
  const aiInsight =
    typeof highlight.aiInsight === 'string' && highlight.aiInsight.trim()
      ? highlight.aiInsight.trim().slice(0, 10000)
      : null;
  const note =
    typeof highlight.note === 'string' && highlight.note.trim()
      ? highlight.note.trim().slice(0, 4000)
      : null;
  const tags = cleanStringArray(highlight.tags, 15, 48);
  const timestamp = Math.floor(Number(highlight.timestamp || Date.now()) || Date.now());
  const updatedAt = Math.floor(
    Number(highlight.updatedAt ?? highlight.timestamp ?? Date.now()) || Date.now(),
  );

  const conflictClause = onlyIfNewer
    ? `ON CONFLICT (uid, id) DO UPDATE SET
         novel_id = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.novel_id ELSE user_highlights.novel_id END,
         version = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.version ELSE user_highlights.version END,
         chapter_index = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.chapter_index ELSE user_highlights.chapter_index END,
         scene_index = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.scene_index ELSE user_highlights.scene_index END,
         dialogue_index = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.dialogue_index ELSE user_highlights.dialogue_index END,
         chapter_title = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.chapter_title ELSE user_highlights.chapter_title END,
         scene_title = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.scene_title ELSE user_highlights.scene_title END,
         text = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.text ELSE user_highlights.text END,
         source = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.source ELSE user_highlights.source END,
         color = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.color ELSE user_highlights.color END,
         ai_insight = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.ai_insight ELSE user_highlights.ai_insight END,
         note = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.note ELSE user_highlights.note END,
         tags = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.tags ELSE user_highlights.tags END,
         timestamp = CASE WHEN EXCLUDED.updated_at > user_highlights.updated_at THEN EXCLUDED.timestamp ELSE user_highlights.timestamp END,
         updated_at = GREATEST(user_highlights.updated_at, EXCLUDED.updated_at)`
    : `ON CONFLICT (uid, id) DO UPDATE SET
         novel_id = EXCLUDED.novel_id,
         version = EXCLUDED.version,
         chapter_index = EXCLUDED.chapter_index,
         scene_index = EXCLUDED.scene_index,
         dialogue_index = EXCLUDED.dialogue_index,
         chapter_title = EXCLUDED.chapter_title,
         scene_title = EXCLUDED.scene_title,
         text = EXCLUDED.text,
         source = EXCLUDED.source,
         color = EXCLUDED.color,
         ai_insight = EXCLUDED.ai_insight,
         note = EXCLUDED.note,
         tags = EXCLUDED.tags,
         timestamp = EXCLUDED.timestamp,
         updated_at = EXCLUDED.updated_at`;

  await queryWithRetry(
    `INSERT INTO user_highlights (
       uid, id, novel_id, version, chapter_index, scene_index, dialogue_index,
       chapter_title, scene_title, text, source, color, ai_insight, note, tags, timestamp, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     ${conflictClause}`,
    [
      uid,
      id,
      novelId,
      version,
      chapterIndex,
      sceneIndex,
      dialogueIndex,
      chapterTitle,
      sceneTitle,
      text,
      source,
      color,
      aiInsight,
      note,
      tags,
      timestamp,
      updatedAt,
    ],
  );
}

export async function deleteHighlightInNeon(uid: string, id: string): Promise<void> {
  await ensureUserNeonSchema();
  await queryWithRetry(`DELETE FROM user_highlights WHERE uid = $1 AND id = $2`, [uid, id]);
}

// ============================================================================
// 4. BOOK CHATS + CHAT MESSAGES (NORMALIZED PARENT/CHILD)
// ============================================================================

export async function listBookChatsFromNeon(
  uid: string,
  novelId?: string,
): Promise<NeonBookChatRecord[]> {
  await ensureUserNeonSchema();
  const chatRes = novelId
    ? await queryWithRetry(
        `SELECT * FROM user_book_chats WHERE uid = $1 AND novel_id = $2 ORDER BY updated_at DESC LIMIT 300`,
        [uid, novelId],
      )
    : await queryWithRetry(
        `SELECT * FROM user_book_chats WHERE uid = $1 ORDER BY updated_at DESC LIMIT 1000`,
        [uid],
      );

  if (chatRes.rows.length === 0) return [];
  const chatIds = chatRes.rows.map((r: any) => String(r.id));

  const msgRes = await queryWithRetry(
    `SELECT chat_id, id, position, role, text, context_label, timestamp
     FROM user_book_chat_messages
     WHERE uid = $1 AND chat_id = ANY($2::text[])
     ORDER BY position ASC, timestamp ASC`,
    [uid, chatIds],
  );

  const messagesByChat = new Map<string, NeonBookChatMessage[]>();
  for (const row of msgRes.rows) {
    const cid = String(row.chat_id);
    const list = messagesByChat.get(cid) || [];
    const msg: NeonBookChatMessage = {
      id: String(row.id),
      role: row.role === 'model' ? 'model' : 'user',
      text: String(row.text || ''),
      timestamp: Number(row.timestamp || 0),
    };
    if (row.context_label) msg.contextLabel = String(row.context_label);
    list.push(msg);
    messagesByChat.set(cid, list);
  }

  return chatRes.rows.map((row: any) => {
    const chat: NeonBookChatRecord = {
      id: String(row.id),
      uid: String(row.uid),
      novelId: String(row.novel_id),
      title: String(row.title || ''),
      chapterIndex: Number(row.chapter_index || 0),
      sceneIndex: Number(row.scene_index || 0),
      dialogueIndex: Number(row.dialogue_index || 0),
      chapterTitle: String(row.chapter_title || ''),
      sceneTitle: String(row.scene_title || ''),
      messages: messagesByChat.get(String(row.id)) || [],
      createdAt: Number(row.created_at || 0),
      updatedAt: Number(row.updated_at || 0),
    };
    if (row.context_excerpt) chat.contextExcerpt = String(row.context_excerpt);
    return chat;
  });
}

export async function upsertBookChatInNeon(
  uid: string,
  chat: Record<string, unknown>,
  onlyIfNewer = false,
): Promise<void> {
  await ensureUserNeonSchema();
  const id = String(chat.id || '').trim().slice(0, 160);
  const novelId = String(chat.novelId || '').trim().slice(0, 128);
  const title = String(chat.title || '').slice(0, 240);
  const chapterIndex = Math.max(0, Math.floor(Number(chat.chapterIndex) || 0));
  const sceneIndex = Math.max(0, Math.floor(Number(chat.sceneIndex) || 0));
  const dialogueIndex = Math.max(0, Math.floor(Number(chat.dialogueIndex) || 0));
  const chapterTitle = String(chat.chapterTitle || '').slice(0, 240);
  const sceneTitle = String(chat.sceneTitle || '').slice(0, 240);
  const contextExcerpt =
    typeof chat.contextExcerpt === 'string' && chat.contextExcerpt.trim()
      ? chat.contextExcerpt.trim().slice(0, 2000)
      : null;
  const createdAt = Math.floor(Number(chat.createdAt || Date.now()) || Date.now());
  const updatedAt = Math.floor(Number(chat.updatedAt || createdAt) || createdAt);

  const rawMessages = Array.isArray(chat.messages) ? chat.messages.slice(-100) : [];

  await withSinglePooledClient(async (client) => {
    await ensureUserRowExists(uid, '', client);
    if (onlyIfNewer) {
      const existing = await client.query(
        `SELECT updated_at FROM user_book_chats WHERE uid = $1 AND id = $2`,
        [uid, id],
      );
      if (existing.rows.length > 0 && Number(existing.rows[0].updated_at || 0) >= updatedAt) {
        return;
      }
    }

    await client.query(
      `INSERT INTO user_book_chats (
         uid, id, novel_id, title, chapter_index, scene_index, dialogue_index,
         chapter_title, scene_title, context_excerpt, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (uid, id) DO UPDATE SET
         novel_id = EXCLUDED.novel_id,
         title = EXCLUDED.title,
         chapter_index = EXCLUDED.chapter_index,
         scene_index = EXCLUDED.scene_index,
         dialogue_index = EXCLUDED.dialogue_index,
         chapter_title = EXCLUDED.chapter_title,
         scene_title = EXCLUDED.scene_title,
         context_excerpt = EXCLUDED.context_excerpt,
         updated_at = EXCLUDED.updated_at`,
      [
        uid,
        id,
        novelId,
        title,
        chapterIndex,
        sceneIndex,
        dialogueIndex,
        chapterTitle,
        sceneTitle,
        contextExcerpt,
        createdAt,
        updatedAt,
      ],
    );

    // Upsert normalized messages in order (and prune messages removed if any)
    const keptMsgIds: string[] = [];
    for (let idx = 0; idx < rawMessages.length; idx++) {
      const m = rawMessages[idx] as Record<string, unknown>;
      if (!m || typeof m !== 'object') continue;
      const msgId = String(m.id || `msg_${idx}`).trim().slice(0, 160);
      const role = m.role === 'model' ? 'model' : 'user';
      const text = String(m.text || '').slice(0, 20000);
      const contextLabel =
        typeof m.contextLabel === 'string' && m.contextLabel.trim()
          ? m.contextLabel.trim().slice(0, 240)
          : null;
      const timestamp = Math.floor(Number(m.timestamp || updatedAt) || updatedAt);
      keptMsgIds.push(msgId);

      await client.query(
        `INSERT INTO user_book_chat_messages (
           uid, chat_id, id, position, role, text, context_label, timestamp
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (uid, chat_id, id) DO UPDATE SET
           position = EXCLUDED.position,
           role = EXCLUDED.role,
           text = EXCLUDED.text,
           context_label = EXCLUDED.context_label,
           timestamp = EXCLUDED.timestamp`,
        [uid, id, msgId, idx, role, text, contextLabel, timestamp],
      );
    }

    if (keptMsgIds.length > 0) {
      await client.query(
        `DELETE FROM user_book_chat_messages
         WHERE uid = $1 AND chat_id = $2 AND NOT (id = ANY($3::text[]))`,
        [uid, id, keptMsgIds],
      );
    } else {
      await client.query(
        `DELETE FROM user_book_chat_messages WHERE uid = $1 AND chat_id = $2`,
        [uid, id],
      );
    }
  });
}

export async function deleteBookChatInNeon(uid: string, id: string): Promise<void> {
  await ensureUserNeonSchema();
  await queryWithRetry(`DELETE FROM user_book_chats WHERE uid = $1 AND id = $2`, [uid, id]);
}

export async function getAllAnnotationsFromNeon(uid: string): Promise<{
  bookmarks: NeonBookmarkRecord[];
  highlights: NeonHighlightRecord[];
  chats: NeonBookChatRecord[];
}> {
  await ensureUserNeonSchema();
  const [bookmarks, highlights, chats] = await Promise.all([
    listBookmarksFromNeon(uid),
    listHighlightsFromNeon(uid),
    listBookChatsFromNeon(uid),
  ]);
  return { bookmarks, highlights, chats };
}

// ============================================================================
// 5. VOCABULARY (NORMALIZED)
// ============================================================================

export async function listVocabularyFromNeon(
  uid: string,
  novelId: string,
  language?: string,
): Promise<NeonVocabularyRecord[]> {
  await ensureUserNeonSchema();
  const safeLang =
    typeof language === 'string' && language.trim()
      ? language.trim().toLowerCase().slice(0, 12)
      : '';
  const res = safeLang
    ? await queryWithRetry(
        `SELECT * FROM user_vocabulary WHERE uid = $1 AND novel_id = $2 AND language = $3 ORDER BY updated_at DESC LIMIT 1000`,
        [uid, novelId, safeLang],
      )
    : await queryWithRetry(
        `SELECT * FROM user_vocabulary WHERE uid = $1 AND novel_id = $2 ORDER BY updated_at DESC LIMIT 1000`,
        [uid, novelId],
      );
  return res.rows.map(mapVocabRow);
}

export async function upsertVocabularyInNeon(
  uid: string,
  novelId: string,
  wordId: string,
  record: Record<string, unknown>,
  onlyIfNewer = false,
): Promise<void> {
  await ensureUserNeonSchema();
  await ensureUserRowExists(uid);
  const safeWordId = wordId.trim().slice(0, 120);
  const safeNovelId = novelId.trim().slice(0, 128);
  const language =
    typeof record.language === 'string' && record.language.trim()
      ? record.language.trim().toLowerCase().slice(0, 12)
      : 'en';
  const word = String(record.word || safeWordId).trim().slice(0, 120);
  const status =
    record.status === 'learning' || record.status === 'mastered'
      ? record.status
      : 'unreviewed';
  const isSaved = Boolean(record.isSaved);
  const isCustom = Boolean(record.isCustom);
  const partOfSpeech =
    typeof record.partOfSpeech === 'string' && record.partOfSpeech.trim()
      ? record.partOfSpeech.trim().slice(0, 60)
      : null;
  const phonetic =
    typeof record.phonetic === 'string' && record.phonetic.trim()
      ? record.phonetic.trim().slice(0, 80)
      : null;
  const difficulty =
    typeof record.difficulty === 'string' && record.difficulty.trim()
      ? record.difficulty.trim().slice(0, 40)
      : null;
  const definition =
    typeof record.definition === 'string' && record.definition.trim()
      ? record.definition.trim().slice(0, 1200)
      : null;
  const contextualNuance =
    typeof record.contextualNuance === 'string' && record.contextualNuance.trim()
      ? record.contextualNuance.trim().slice(0, 1600)
      : null;
  const etymology =
    typeof record.etymology === 'string' && record.etymology.trim()
      ? record.etymology.trim().slice(0, 800)
      : null;
  const exampleSentence =
    typeof record.exampleSentence === 'string' && record.exampleSentence.trim()
      ? record.exampleSentence.trim().slice(0, 1000)
      : null;
  const synonyms = cleanStringArray(record.synonyms, 12, 60);
  const note =
    typeof record.note === 'string' && record.note.trim()
      ? record.note.trim().slice(0, 2000)
      : null;
  const createdAt = Math.floor(Number(record.createdAt || Date.now()) || Date.now());
  const updatedAt = Math.floor(Number(record.updatedAt || createdAt) || createdAt);

  if (onlyIfNewer) {
    const existing = await queryWithRetry(
      `SELECT updated_at FROM user_vocabulary WHERE uid = $1 AND novel_id = $2 AND word_id = $3`,
      [uid, safeNovelId, safeWordId],
    );
    if (existing.rows.length > 0 && Number(existing.rows[0].updated_at || 0) >= updatedAt) {
      return;
    }
  }

  await queryWithRetry(
    `INSERT INTO user_vocabulary (
       uid, novel_id, word_id, language, word, status, is_saved, is_custom,
       part_of_speech, phonetic, difficulty, definition, contextual_nuance,
       etymology, example_sentence, synonyms, note, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
     ON CONFLICT (uid, novel_id, word_id) DO UPDATE SET
       language = EXCLUDED.language,
       word = EXCLUDED.word,
       status = EXCLUDED.status,
       is_saved = EXCLUDED.is_saved,
       is_custom = EXCLUDED.is_custom,
       part_of_speech = EXCLUDED.part_of_speech,
       phonetic = EXCLUDED.phonetic,
       difficulty = EXCLUDED.difficulty,
       definition = EXCLUDED.definition,
       contextual_nuance = EXCLUDED.contextual_nuance,
       etymology = EXCLUDED.etymology,
       example_sentence = EXCLUDED.example_sentence,
       synonyms = EXCLUDED.synonyms,
       note = EXCLUDED.note,
       updated_at = EXCLUDED.updated_at`,
    [
      uid,
      safeNovelId,
      safeWordId,
      language,
      word,
      status,
      isSaved,
      isCustom,
      partOfSpeech,
      phonetic,
      difficulty,
      definition,
      contextualNuance,
      etymology,
      exampleSentence,
      synonyms,
      note,
      createdAt,
      updatedAt,
    ],
  );
}

export async function deleteVocabularyInNeon(
  uid: string,
  novelId: string,
  wordId: string,
): Promise<void> {
  await ensureUserNeonSchema();
  await queryWithRetry(
    `DELETE FROM user_vocabulary WHERE uid = $1 AND novel_id = $2 AND word_id = $3`,
    [uid, novelId, wordId],
  );
}

// ============================================================================
// 6. READING GOALS + DAILY READING ACTIVITY (NORMALIZED PER-DAY ROWS)
// ============================================================================

export async function getReadingStatsFromNeon(
  uid: string,
): Promise<NeonReadingStatsRecord | null> {
  await ensureUserNeonSchema();
  const [goalRes, activityRes] = await Promise.all([
    queryWithRetry(`SELECT * FROM user_reading_goals WHERE uid = $1`, [uid]),
    queryWithRetry(
      `SELECT date_key, dialogues, words, seconds
       FROM user_daily_reading_activity
       WHERE uid = $1
       ORDER BY date_key DESC
       LIMIT 120`,
      [uid],
    ),
  ]);

  if (goalRes.rows.length === 0 && activityRes.rows.length === 0) {
    return null;
  }

  const g = goalRes.rows[0];
  const dailyActivity: Record<string, { dialogues: number; words: number; seconds: number }> = {};
  for (const row of activityRes.rows) {
    dailyActivity[String(row.date_key)] = {
      dialogues: Number(row.dialogues || 0),
      words: Number(row.words || 0),
      seconds: Number(row.seconds || 0),
    };
  }

  return {
    uid,
    goalType:
      g?.goal_type === 'minutes' || g?.goal_type === 'dialogs' ? g.goal_type : 'pages',
    dailyDialogTarget: Number(g?.daily_dialog_target ?? 25),
    dailyPageTarget: Number(g?.daily_page_target ?? 10),
    dailyWordTarget: Number(g?.daily_word_target ?? 500),
    dailyMinuteTarget: Number(g?.daily_minute_target ?? 15),
    dailyActivity,
    updatedAt: String(g?.updated_at || new Date().toISOString()),
    ...(g?.goal_updated_at ? { goalUpdatedAt: String(g.goal_updated_at) } : {}),
  };
}

export async function saveReadingStatsInNeon(
  uid: string,
  stats: Record<string, unknown>,
  options?: { onlyMergeHigherActivity?: boolean },
): Promise<void> {
  await ensureUserNeonSchema();
  const goalType =
    stats.goalType === 'minutes' || stats.goalType === 'dialogs' ? stats.goalType : 'pages';
  const dailyDialogTarget = Math.max(1, Math.min(5000, Math.round(Number(stats.dailyDialogTarget) || 25)));
  const dailyPageTarget = Math.max(1, Math.min(500, Math.round(Number(stats.dailyPageTarget) || 10)));
  const dailyWordTarget = Math.max(50, Math.min(50000, Math.round(Number(stats.dailyWordTarget) || 500)));
  const dailyMinuteTarget = Math.max(1, Math.min(600, Math.round(Number(stats.dailyMinuteTarget) || 15)));
  const updatedAt =
    typeof stats.updatedAt === 'string' && stats.updatedAt.trim()
      ? stats.updatedAt.trim()
      : new Date().toISOString();
  const goalUpdatedAt =
    typeof stats.goalUpdatedAt === 'string' && stats.goalUpdatedAt.trim()
      ? stats.goalUpdatedAt.trim()
      : null;

  await withSinglePooledClient(async (client) => {
    await ensureUserRowExists(uid, '', client);
    if (options?.onlyMergeHigherActivity) {
      await client.query(
        `INSERT INTO user_reading_goals (
           uid, goal_type, daily_dialog_target, daily_page_target, daily_word_target,
           daily_minute_target, goal_updated_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (uid) DO NOTHING`,
        [
          uid,
          goalType,
          dailyDialogTarget,
          dailyPageTarget,
          dailyWordTarget,
          dailyMinuteTarget,
          goalUpdatedAt,
          updatedAt,
        ],
      );
    } else {
      await client.query(
        `INSERT INTO user_reading_goals (
           uid, goal_type, daily_dialog_target, daily_page_target, daily_word_target,
           daily_minute_target, goal_updated_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (uid) DO UPDATE SET
           goal_type = EXCLUDED.goal_type,
           daily_dialog_target = EXCLUDED.daily_dialog_target,
           daily_page_target = EXCLUDED.daily_page_target,
           daily_word_target = EXCLUDED.daily_word_target,
           daily_minute_target = EXCLUDED.daily_minute_target,
           goal_updated_at = COALESCE(EXCLUDED.goal_updated_at, user_reading_goals.goal_updated_at),
           updated_at = EXCLUDED.updated_at`,
        [
          uid,
          goalType,
          dailyDialogTarget,
          dailyPageTarget,
          dailyWordTarget,
          dailyMinuteTarget,
          goalUpdatedAt,
          updatedAt,
        ],
      );
    }

    const dailyActivity =
      stats.dailyActivity && typeof stats.dailyActivity === 'object'
        ? (stats.dailyActivity as Record<string, any>)
        : {};
    const now = Date.now();
    for (const [dateKey, rec] of Object.entries(dailyActivity)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !rec || typeof rec !== 'object') continue;
      const dialogues = Math.max(0, Math.floor(Number(rec.dialogues) || 0));
      const words = Math.max(0, Math.floor(Number(rec.words) || 0));
      const seconds = Math.max(0, Math.floor(Number(rec.seconds) || 0));
      if (dialogues === 0 && words === 0 && seconds === 0) continue;

      await client.query(
        `INSERT INTO user_daily_reading_activity (uid, date_key, dialogues, words, seconds, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (uid, date_key) DO UPDATE SET
           dialogues = GREATEST(user_daily_reading_activity.dialogues, EXCLUDED.dialogues),
           words = GREATEST(user_daily_reading_activity.words, EXCLUDED.words),
           seconds = GREATEST(user_daily_reading_activity.seconds, EXCLUDED.seconds),
           updated_at = EXCLUDED.updated_at`,
        [uid, dateKey, dialogues, words, seconds, now],
      );
    }
  });
}

export async function upsertSingleDayActivityInNeon(
  uid: string,
  dateKey: string,
  rec: { dialogues: number; words: number; seconds: number },
): Promise<void> {
  await ensureUserNeonSchema();
  await ensureUserRowExists(uid);
  const dialogues = Math.max(0, Math.floor(Number(rec.dialogues) || 0));
  const words = Math.max(0, Math.floor(Number(rec.words) || 0));
  const seconds = Math.max(0, Math.floor(Number(rec.seconds) || 0));
  await queryWithRetry(
    `INSERT INTO user_daily_reading_activity (uid, date_key, dialogues, words, seconds, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (uid, date_key) DO UPDATE SET
       dialogues = GREATEST(user_daily_reading_activity.dialogues, EXCLUDED.dialogues),
       words = GREATEST(user_daily_reading_activity.words, EXCLUDED.words),
       seconds = GREATEST(user_daily_reading_activity.seconds, EXCLUDED.seconds),
       updated_at = EXCLUDED.updated_at`,
    [uid, dateKey, dialogues, words, seconds, Date.now()],
  );
}

// ============================================================================
// 7. READING SESSIONS (NORMALIZED)
// ============================================================================

export async function listReadingSessionsFromNeon(
  uid: string,
): Promise<NeonReadingSessionRecord[]> {
  await ensureUserNeonSchema();
  const res = await queryWithRetry(
    `SELECT * FROM user_reading_sessions WHERE uid = $1 ORDER BY ended_at DESC LIMIT 1000`,
    [uid],
  );
  return res.rows.map(mapSessionRow);
}

export async function upsertReadingSessionInNeon(
  uid: string,
  session: Record<string, unknown>,
  ignoreConflict = false,
): Promise<void> {
  await ensureUserNeonSchema();
  await ensureUserRowExists(uid);
  const id = String(session.id || '').trim().slice(0, 128);
  const novelId = String(session.novelId || '').trim().slice(0, 128);
  const novelTitle = String(session.novelTitle || '').trim().slice(0, 250);
  const novelAuthor =
    typeof session.novelAuthor === 'string' && session.novelAuthor.trim()
      ? session.novelAuthor.trim().slice(0, 200)
      : null;
  const version = session.version === 'unabridged' ? 'unabridged' : 'abridged';
  const wordsRead = Math.max(0, Math.min(1_000_000, Math.floor(Number(session.wordsRead) || 0)));
  const passagesRead = Math.max(0, Math.min(100_000, Math.floor(Number(session.passagesRead) || 0)));
  const durationSeconds = Math.max(0, Math.min(86_400, Math.floor(Number(session.durationSeconds) || 0)));
  const endedAt = Math.floor(Number(session.endedAt || Date.now()) || Date.now());
  const startedAt = Math.min(
    endedAt,
    Math.max(1, Math.floor(Number(session.startedAt || endedAt - durationSeconds * 1000) || 1)),
  );
  const chapterTitle =
    typeof session.chapterTitle === 'string' && session.chapterTitle.trim()
      ? session.chapterTitle.trim().slice(0, 250)
      : null;
  const sceneTitle =
    typeof session.sceneTitle === 'string' && session.sceneTitle.trim()
      ? session.sceneTitle.trim().slice(0, 250)
      : null;
  const parseOptionalIndex = (val: unknown): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0) return null;
    return Math.min(1_000_000, Math.floor(num));
  };
  const chapterIndex = parseOptionalIndex(session.chapterIndex);
  const sceneIndex = parseOptionalIndex(session.sceneIndex);
  const dialogueIndex = parseOptionalIndex(session.dialogueIndex);

  const conflictClause = ignoreConflict
    ? `ON CONFLICT (uid, id) DO NOTHING`
    : `ON CONFLICT (uid, id) DO UPDATE SET
         novel_id = EXCLUDED.novel_id,
         novel_title = EXCLUDED.novel_title,
         novel_author = EXCLUDED.novel_author,
         version = EXCLUDED.version,
         words_read = EXCLUDED.words_read,
         passages_read = EXCLUDED.passages_read,
         duration_seconds = EXCLUDED.duration_seconds,
         started_at = EXCLUDED.started_at,
         ended_at = EXCLUDED.ended_at,
         chapter_title = EXCLUDED.chapter_title,
         scene_title = EXCLUDED.scene_title,
         chapter_index = COALESCE(EXCLUDED.chapter_index, user_reading_sessions.chapter_index),
         scene_index = COALESCE(EXCLUDED.scene_index, user_reading_sessions.scene_index),
         dialogue_index = COALESCE(EXCLUDED.dialogue_index, user_reading_sessions.dialogue_index)`;

  await queryWithRetry(
    `INSERT INTO user_reading_sessions (
       uid, id, novel_id, novel_title, novel_author, version,
       words_read, passages_read, duration_seconds, started_at, ended_at,
       chapter_title, scene_title, chapter_index, scene_index, dialogue_index
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     ${conflictClause}`,
    [
      uid,
      id,
      novelId,
      novelTitle,
      novelAuthor,
      version,
      wordsRead,
      passagesRead,
      durationSeconds,
      startedAt,
      endedAt,
      chapterTitle,
      sceneTitle,
      chapterIndex,
      sceneIndex,
      dialogueIndex,
    ],
  );
}

export async function deleteReadingSessionInNeon(uid: string, id: string): Promise<void> {
  await ensureUserNeonSchema();
  await queryWithRetry(`DELETE FROM user_reading_sessions WHERE uid = $1 AND id = $2`, [
    uid,
    id,
  ]);
}

export async function deleteReadingSessionsBatchInNeon(
  uid: string,
  ids: string[],
): Promise<number> {
  await ensureUserNeonSchema();
  if (ids.length === 0) return 0;
  const res = await queryWithRetry(
    `DELETE FROM user_reading_sessions WHERE uid = $1 AND id = ANY($2::text[])`,
    [uid, ids],
  );
  return res.rowCount ?? 0;
}

export async function deleteAllReadingSessionsInNeon(uid: string): Promise<number> {
  await ensureUserNeonSchema();
  const res = await queryWithRetry(`DELETE FROM user_reading_sessions WHERE uid = $1`, [uid]);
  return res.rowCount ?? 0;
}

// ============================================================================
// 8. READING HISTORY ENTRIES (NORMALIZED 1-ROW-PER-ENTRY)
// ============================================================================

export async function listReadingHistoryEntriesFromNeon(
  uid: string,
  limitRows = 10000,
): Promise<NeonReadingHistoryEntry[]> {
  await ensureUserNeonSchema();
  const safeLimit = Math.max(1, Math.min(10000, Math.floor(limitRows)));
  const res = await queryWithRetry(
    `SELECT * FROM user_reading_history_entries
     WHERE uid = $1
     ORDER BY read_at DESC
     LIMIT $2`,
    [uid, safeLimit],
  );
  return res.rows.map(mapHistoryRow);
}

export async function upsertReadingHistoryEntriesInNeon(
  uid: string,
  entries: Array<Record<string, unknown>>,
): Promise<number> {
  await ensureUserNeonSchema();
  if (entries.length === 0) return 0;

  let saved = 0;
  await withSinglePooledClient(async (client) => {
    await ensureUserRowExists(uid, '', client);
    for (const raw of entries) {
      if (!raw || typeof raw !== 'object') continue;
      const id = String(raw.id || '').trim().slice(0, 128);
      const dateKey = String(raw.dateKey || '').trim();
      const novelId = String(raw.novelId || '').trim().slice(0, 128);
      const novelTitle = String(raw.novelTitle || '').trim().slice(0, 250);
      const text = String(raw.text || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
      if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !novelId || !novelTitle || !text) {
        continue;
      }

      const novelAuthor =
        typeof raw.novelAuthor === 'string' && raw.novelAuthor.trim()
          ? raw.novelAuthor.trim().slice(0, 200)
          : null;
      const version = raw.version === 'unabridged' ? 'unabridged' : 'abridged';
      const chapterIndex = Math.max(0, Math.floor(Number(raw.chapterIndex) || 0));
      const sceneIndex = Math.max(0, Math.floor(Number(raw.sceneIndex) || 0));
      const dialogueIndex = Math.max(0, Math.floor(Number(raw.dialogueIndex) || 0));
      const chapterTitle =
        typeof raw.chapterTitle === 'string' && raw.chapterTitle.trim()
          ? raw.chapterTitle.trim().slice(0, 250)
          : null;
      const sceneTitle =
        typeof raw.sceneTitle === 'string' && raw.sceneTitle.trim()
          ? raw.sceneTitle.trim().slice(0, 250)
          : null;
      const characterId =
        typeof raw.characterId === 'string' && raw.characterId.trim()
          ? raw.characterId.trim().slice(0, 120)
          : null;
      const speakerName =
        typeof raw.speakerName === 'string' && raw.speakerName.trim()
          ? raw.speakerName.trim().slice(0, 160)
          : null;
      const wordCount = Math.max(1, Math.min(10000, Math.floor(Number(raw.wordCount) || 1)));
      const readAt = Math.floor(Number(raw.readAt || Date.now()) || Date.now());

      await client.query(
        `INSERT INTO user_reading_history_entries (
           uid, id, date_key, novel_id, novel_title, novel_author, version,
           chapter_index, scene_index, dialogue_index, chapter_title, scene_title,
           character_id, speaker_name, text, word_count, read_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         ON CONFLICT (uid, id) DO UPDATE SET
           read_at = GREATEST(user_reading_history_entries.read_at, EXCLUDED.read_at),
           chapter_title = COALESCE(EXCLUDED.chapter_title, user_reading_history_entries.chapter_title),
           scene_title = COALESCE(EXCLUDED.scene_title, user_reading_history_entries.scene_title),
           speaker_name = COALESCE(EXCLUDED.speaker_name, user_reading_history_entries.speaker_name)`,
        [
          uid,
          id,
          dateKey,
          novelId,
          novelTitle,
          novelAuthor,
          version,
          chapterIndex,
          sceneIndex,
          dialogueIndex,
          chapterTitle,
          sceneTitle,
          characterId,
          speakerName,
          text,
          wordCount,
          readAt,
        ],
      );
      saved += 1;
    }
  });
  return saved;
}

export async function deleteReadingHistoryEntriesInNeon(
  uid: string,
  ids: string[],
): Promise<number> {
  await ensureUserNeonSchema();
  if (ids.length === 0) return 0;
  const res = await queryWithRetry(
    `DELETE FROM user_reading_history_entries WHERE uid = $1 AND id = ANY($2::text[])`,
    [uid, ids],
  );
  return res.rowCount ?? 0;
}

export async function deleteReadingHistoryDayInNeon(
  uid: string,
  dateKey: string,
): Promise<number> {
  await ensureUserNeonSchema();
  const res = await queryWithRetry(
    `DELETE FROM user_reading_history_entries WHERE uid = $1 AND date_key = $2`,
    [uid, dateKey],
  );
  return res.rowCount ?? 0;
}

export async function deleteAllReadingHistoryInNeon(uid: string): Promise<number> {
  await ensureUserNeonSchema();
  const res = await queryWithRetry(
    `DELETE FROM user_reading_history_entries WHERE uid = $1`,
    [uid],
  );
  return res.rowCount ?? 0;
}

// ============================================================================
// 9. ONE-TIME IDEMPOTENT MIGRATION FROM FIRESTORE -> NORMALIZED NEON TABLES
// ============================================================================

export async function bulkMigrateUserFirestoreDataToNeon(
  uid: string,
  email: string,
  payload: NeonUserMigrationPayload,
): Promise<{ migratedCounts: Record<string, number> }> {
  await ensureUserNeonSchema();
  const counts: Record<string, number> = {
    bookmarks: 0,
    highlights: 0,
    chats: 0,
    vocabulary: 0,
    readingStats: 0,
    readingSessions: 0,
    readingHistoryEntries: 0,
  };

  if (payload.profile) {
    const createdIso = toIsoString(payload.profile.createdAt) || new Date().toISOString();
    const displayName = payload.profile.displayName?.trim().slice(0, 120) || null;
    const photoUrl = payload.profile.photoURL?.trim().slice(0, 1000) || null;
    await queryWithRetry(
      `INSERT INTO users (uid, email, display_name, photo_url, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::timestamp, NOW())
       ON CONFLICT (uid) DO UPDATE SET
         email = CASE WHEN users.email = '' THEN EXCLUDED.email ELSE users.email END,
         display_name = COALESCE(users.display_name, EXCLUDED.display_name),
         photo_url = COALESCE(users.photo_url, EXCLUDED.photo_url),
         created_at = LEAST(COALESCE(users.created_at, EXCLUDED.created_at), EXCLUDED.created_at)`,
      [uid, email, displayName, photoUrl, createdIso],
    );
    rememberUserUid(uid);
  } else {
    await ensureUserRowExists(uid, email);
  }

  if (Array.isArray(payload.bookmarks)) {
    for (const bm of payload.bookmarks) {
      if (!bm?.id || !bm?.novelId) continue;
      await upsertBookmarkInNeon(uid, bm, true);
      counts.bookmarks += 1;
    }
  }

  if (Array.isArray(payload.highlights)) {
    for (const hl of payload.highlights) {
      if (!hl?.id || !hl?.novelId) continue;
      await upsertHighlightInNeon(uid, hl, true);
      counts.highlights += 1;
    }
  }

  if (Array.isArray(payload.chats)) {
    for (const ch of payload.chats) {
      if (!ch?.id || !ch?.novelId) continue;
      await upsertBookChatInNeon(uid, ch, true);
      counts.chats += 1;
    }
  }

  if (Array.isArray(payload.vocabulary)) {
    for (const item of payload.vocabulary) {
      if (!item?.novelId || !item?.wordId || !item?.record) continue;
      await upsertVocabularyInNeon(uid, item.novelId, item.wordId, item.record, true);
      counts.vocabulary += 1;
    }
  }

  if (payload.readingStats && typeof payload.readingStats === 'object') {
    await saveReadingStatsInNeon(uid, payload.readingStats, {
      onlyMergeHigherActivity: true,
    });
    counts.readingStats = 1;
  }

  if (Array.isArray(payload.readingSessions)) {
    for (const sess of payload.readingSessions) {
      if (!sess?.id || !sess?.novelId) continue;
      await upsertReadingSessionInNeon(uid, sess, true);
      counts.readingSessions += 1;
    }
  }

  if (Array.isArray(payload.readingHistoryEntries) && payload.readingHistoryEntries.length > 0) {
    counts.readingHistoryEntries = await upsertReadingHistoryEntriesInNeon(
      uid,
      payload.readingHistoryEntries,
    );
  }

  await queryWithRetry(
    `UPDATE users SET firestore_migrated_at = NOW(), updated_at = NOW() WHERE uid = $1`,
    [uid],
  );

  return { migratedCounts: counts };
}

// ============================================================================
// 10. READING PROGRESS (NORMALIZED PER-BOOK ROWS + S3 BACKFILL FLAG)
// ============================================================================

function sanitizeSceneProgressMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned: Record<string, number> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 5000) break;
    if (!/^\d{1,5}:\d{1,5}$/.test(k)) continue;
    const num = Math.floor(Number(v));
    if (!Number.isFinite(num) || num < 0) continue;
    cleaned[k] = num;
    count += 1;
  }
  return cleaned;
}

function normalizeProgressVersion(version: unknown): string {
  if (version === 'abridged' || version === 'unabridged') return version;
  return '';
}

function mapReadingProgressRow(row: any): NeonReadingProgressRecord {
  const sceneProgress = sanitizeSceneProgressMap(row.scene_progress);
  const updatedAtIso =
    (typeof row.updated_at_iso === 'string' && row.updated_at_iso.trim()) ||
    new Date(Number(row.updated_at || Date.now())).toISOString();

  const item: NeonReadingProgressRecord = {
    uid: String(row.uid),
    novelId: String(row.novel_id),
    version: String(row.version ?? ''),
    sceneProgress,
    updatedAt: updatedAtIso,
  };

  if (
    row.last_chapter_index !== null &&
    row.last_chapter_index !== undefined &&
    row.last_scene_index !== null &&
    row.last_scene_index !== undefined &&
    row.last_dialogue_index !== null &&
    row.last_dialogue_index !== undefined
  ) {
    item.lastPosition = {
      chapterIndex: Number(row.last_chapter_index),
      sceneIndex: Number(row.last_scene_index),
      dialogueIndex: Number(row.last_dialogue_index),
    };
  }

  if (
    row.read_segments !== null &&
    row.read_segments !== undefined &&
    row.total_segments !== null &&
    row.total_segments !== undefined &&
    row.percent !== null &&
    row.percent !== undefined &&
    typeof row.progress_hash === 'string' &&
    row.progress_hash &&
    typeof row.structure_hash === 'string' &&
    row.structure_hash
  ) {
    const summary: NeonReadingProgressSummary = {
      readSegments: Number(row.read_segments),
      rawReadPages: Number(row.raw_read_pages ?? row.read_segments),
      totalSegments: Number(row.total_segments),
      percent: Number(row.percent),
      progressHash: String(row.progress_hash),
      structureHash: String(row.structure_hash),
    };
    if (row.read_words !== null && row.read_words !== undefined) {
      summary.readWords = Number(row.read_words);
    }
    if (row.total_words !== null && row.total_words !== undefined) {
      summary.totalWords = Number(row.total_words);
    }
    if (row.read_book_pages !== null && row.read_book_pages !== undefined) {
      summary.readBookPages = Number(row.read_book_pages);
    }
    if (row.total_book_pages !== null && row.total_book_pages !== undefined) {
      summary.totalBookPages = Number(row.total_book_pages);
    }
    if (typeof row.chapter_title === 'string' && row.chapter_title) {
      summary.chapterTitle = row.chapter_title;
    }
    if (typeof row.scene_title === 'string' && row.scene_title) {
      summary.sceneTitle = row.scene_title;
    }
    item.summary = summary;
  }

  return item;
}

function extractProgressRowParams(
  uid: string,
  novelId: string,
  version: string,
  progress: Record<string, unknown>,
) {
  const safeNovelId = String(novelId || '').trim().slice(0, 128);
  const safeVersion = normalizeProgressVersion(version);
  const sceneProgress = sanitizeSceneProgressMap(progress.sceneProgress);

  const rawPos =
    progress.lastPosition && typeof progress.lastPosition === 'object'
      ? (progress.lastPosition as Record<string, unknown>)
      : null;
  const lastChapterIndex =
    rawPos && Number.isFinite(Number(rawPos.chapterIndex))
      ? Math.max(0, Math.floor(Number(rawPos.chapterIndex)))
      : null;
  const lastSceneIndex =
    rawPos && Number.isFinite(Number(rawPos.sceneIndex))
      ? Math.max(0, Math.floor(Number(rawPos.sceneIndex)))
      : null;
  const lastDialogueIndex =
    rawPos && Number.isFinite(Number(rawPos.dialogueIndex))
      ? Math.max(0, Math.floor(Number(rawPos.dialogueIndex)))
      : null;

  const rawSummary =
    progress.summary && typeof progress.summary === 'object'
      ? (progress.summary as Record<string, unknown>)
      : null;
  const toNullableInt = (val: unknown, min = 0, max = 100_000_000): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Math.floor(Number(val));
    if (!Number.isFinite(n)) return null;
    return Math.max(min, Math.min(max, n));
  };

  const percent = rawSummary ? toNullableInt(rawSummary.percent, 0, 100) : null;
  const readSegments = rawSummary ? toNullableInt(rawSummary.readSegments) : null;
  const rawReadPages = rawSummary ? toNullableInt(rawSummary.rawReadPages) : null;
  const totalSegments = rawSummary ? toNullableInt(rawSummary.totalSegments) : null;
  const readWords = rawSummary ? toNullableInt(rawSummary.readWords) : null;
  const totalWords = rawSummary ? toNullableInt(rawSummary.totalWords) : null;
  const readBookPages = rawSummary ? toNullableInt(rawSummary.readBookPages) : null;
  const totalBookPages = rawSummary ? toNullableInt(rawSummary.totalBookPages) : null;
  const chapterTitle =
    rawSummary && typeof rawSummary.chapterTitle === 'string' && rawSummary.chapterTitle.trim()
      ? rawSummary.chapterTitle.trim().slice(0, 240)
      : null;
  const sceneTitle =
    rawSummary && typeof rawSummary.sceneTitle === 'string' && rawSummary.sceneTitle.trim()
      ? rawSummary.sceneTitle.trim().slice(0, 240)
      : null;
  const progressHash =
    rawSummary && typeof rawSummary.progressHash === 'string' && rawSummary.progressHash.trim()
      ? rawSummary.progressHash.trim().slice(0, 128)
      : null;
  const structureHash =
    rawSummary && typeof rawSummary.structureHash === 'string' && rawSummary.structureHash.trim()
      ? rawSummary.structureHash.trim().slice(0, 128)
      : null;

  const parsedUpdatedMs =
    typeof progress.updatedAt === 'string' && progress.updatedAt.trim()
      ? Date.parse(progress.updatedAt)
      : typeof progress.updatedAt === 'number'
        ? progress.updatedAt
        : NaN;
  const updatedAt = Number.isFinite(parsedUpdatedMs) && parsedUpdatedMs > 0
    ? Math.floor(parsedUpdatedMs)
    : Date.now();
  const updatedAtIso = new Date(updatedAt).toISOString();

  return {
    safeNovelId,
    safeVersion,
    sceneProgress,
    params: [
      uid,
      safeNovelId,
      safeVersion,
      JSON.stringify(sceneProgress),
      lastChapterIndex,
      lastSceneIndex,
      lastDialogueIndex,
      percent,
      readSegments,
      rawReadPages,
      totalSegments,
      readWords,
      totalWords,
      readBookPages,
      totalBookPages,
      chapterTitle,
      sceneTitle,
      progressHash,
      structureHash,
      updatedAt,
      updatedAtIso,
    ],
  };
}

const READING_PROGRESS_UPSERT_SQL_OVERWRITE = `INSERT INTO user_reading_progress (
    uid, novel_id, version, scene_progress,
    last_chapter_index, last_scene_index, last_dialogue_index,
    percent, read_segments, raw_read_pages, total_segments,
    read_words, total_words, read_book_pages, total_book_pages,
    chapter_title, scene_title, progress_hash, structure_hash,
    updated_at, updated_at_iso
  ) VALUES (
    $1, $2, $3, $4::jsonb,
    $5, $6, $7,
    $8, $9, $10, $11,
    $12, $13, $14, $15,
    $16, $17, $18, $19,
    $20, $21
  )
  ON CONFLICT (uid, novel_id, version) DO UPDATE SET
    scene_progress = EXCLUDED.scene_progress,
    last_chapter_index = EXCLUDED.last_chapter_index,
    last_scene_index = EXCLUDED.last_scene_index,
    last_dialogue_index = EXCLUDED.last_dialogue_index,
    percent = EXCLUDED.percent,
    read_segments = EXCLUDED.read_segments,
    raw_read_pages = EXCLUDED.raw_read_pages,
    total_segments = EXCLUDED.total_segments,
    read_words = EXCLUDED.read_words,
    total_words = EXCLUDED.total_words,
    read_book_pages = EXCLUDED.read_book_pages,
    total_book_pages = EXCLUDED.total_book_pages,
    chapter_title = EXCLUDED.chapter_title,
    scene_title = EXCLUDED.scene_title,
    progress_hash = EXCLUDED.progress_hash,
    structure_hash = EXCLUDED.structure_hash,
    updated_at = EXCLUDED.updated_at,
    updated_at_iso = EXCLUDED.updated_at_iso`;

const READING_PROGRESS_UPSERT_SQL_IF_NEWER = `INSERT INTO user_reading_progress (
    uid, novel_id, version, scene_progress,
    last_chapter_index, last_scene_index, last_dialogue_index,
    percent, read_segments, raw_read_pages, total_segments,
    read_words, total_words, read_book_pages, total_book_pages,
    chapter_title, scene_title, progress_hash, structure_hash,
    updated_at, updated_at_iso
  ) VALUES (
    $1, $2, $3, $4::jsonb,
    $5, $6, $7,
    $8, $9, $10, $11,
    $12, $13, $14, $15,
    $16, $17, $18, $19,
    $20, $21
  )
  ON CONFLICT (uid, novel_id, version) DO UPDATE SET
    scene_progress = EXCLUDED.scene_progress,
    last_chapter_index = EXCLUDED.last_chapter_index,
    last_scene_index = EXCLUDED.last_scene_index,
    last_dialogue_index = EXCLUDED.last_dialogue_index,
    percent = EXCLUDED.percent,
    read_segments = EXCLUDED.read_segments,
    raw_read_pages = EXCLUDED.raw_read_pages,
    total_segments = EXCLUDED.total_segments,
    read_words = EXCLUDED.read_words,
    total_words = EXCLUDED.total_words,
    read_book_pages = EXCLUDED.read_book_pages,
    total_book_pages = EXCLUDED.total_book_pages,
    chapter_title = EXCLUDED.chapter_title,
    scene_title = EXCLUDED.scene_title,
    progress_hash = EXCLUDED.progress_hash,
    structure_hash = EXCLUDED.structure_hash,
    updated_at = EXCLUDED.updated_at,
    updated_at_iso = EXCLUDED.updated_at_iso
  WHERE EXCLUDED.updated_at > user_reading_progress.updated_at`;

export async function isUserS3ProgressMigratedInNeon(uid: string): Promise<boolean> {
  if (!uid) return true;
  if (s3ProgressMigratedUids.has(uid)) return true;
  await ensureUserNeonSchema();
  const res = await queryWithRetry(
    `SELECT s3_progress_migrated_at FROM users WHERE uid = $1`,
    [uid],
  );
  if (res.rows.length > 0 && res.rows[0].s3_progress_migrated_at) {
    rememberUserUid(uid);
    rememberS3ProgressMigratedUid(uid);
    return true;
  }
  return false;
}

export async function markUserS3ProgressMigratedInNeon(uid: string): Promise<void> {
  if (!uid) return;
  await ensureUserNeonSchema();
  await ensureUserRowExists(uid);
  await queryWithRetry(
    `UPDATE users SET s3_progress_migrated_at = COALESCE(s3_progress_migrated_at, NOW()), updated_at = NOW() WHERE uid = $1`,
    [uid],
  );
  rememberS3ProgressMigratedUid(uid);
}

export async function listReadingProgressFromNeon(
  uid: string,
): Promise<NeonReadingProgressRecord[]> {
  await ensureUserNeonSchema();
  const res = await queryWithRetry(
    `SELECT * FROM user_reading_progress
     WHERE uid = $1
     ORDER BY updated_at DESC
     LIMIT 2000`,
    [uid],
  );
  return res.rows.map(mapReadingProgressRow);
}

export async function getReadingProgressFromNeon(
  uid: string,
  novelId: string,
  version: string,
): Promise<NeonReadingProgressRecord | null> {
  await ensureUserNeonSchema();
  const safeVersion = normalizeProgressVersion(version);
  const res = await queryWithRetry(
    `SELECT * FROM user_reading_progress
     WHERE uid = $1 AND novel_id = $2 AND version = $3`,
    [uid, novelId, safeVersion],
  );
  if (res.rows.length === 0) return null;
  return mapReadingProgressRow(res.rows[0]);
}

export async function upsertReadingProgressInNeon(
  uid: string,
  novelId: string,
  version: string,
  progress: Record<string, unknown>,
  onlyIfNewer = false,
): Promise<NeonReadingProgressRecord | null> {
  await ensureUserNeonSchema();
  await ensureUserRowExists(uid);
  const extracted = extractProgressRowParams(uid, novelId, version, progress);
  if (!extracted.safeNovelId) return null;
  const sql = onlyIfNewer
    ? READING_PROGRESS_UPSERT_SQL_IF_NEWER
    : READING_PROGRESS_UPSERT_SQL_OVERWRITE;
  await queryWithRetry(sql, extracted.params);
  return getReadingProgressFromNeon(uid, extracted.safeNovelId, extracted.safeVersion);
}

export async function bulkUpsertReadingProgressInNeon(
  uid: string,
  items: Array<{ novelId: string; version: string; progress: Record<string, unknown> }>,
  onlyIfNewer = true,
): Promise<number> {
  await ensureUserNeonSchema();
  if (items.length === 0) return 0;
  const sql = onlyIfNewer
    ? READING_PROGRESS_UPSERT_SQL_IF_NEWER
    : READING_PROGRESS_UPSERT_SQL_OVERWRITE;
  let saved = 0;

  await withSinglePooledClient(async (client) => {
    await ensureUserRowExists(uid, '', client);
    for (const item of items) {
      const extracted = extractProgressRowParams(uid, item.novelId, item.version, item.progress);
      if (!extracted.safeNovelId || Object.keys(extracted.sceneProgress).length === 0) continue;
      await client.query(sql, extracted.params);
      saved += 1;
    }
  });

  return saved;
}

export async function deleteReadingProgressInNeon(
  uid: string,
  novelId: string,
  version: string,
): Promise<void> {
  await ensureUserNeonSchema();
  const safeVersion = normalizeProgressVersion(version);
  await queryWithRetry(
    `DELETE FROM user_reading_progress WHERE uid = $1 AND novel_id = $2 AND version = $3`,
    [uid, novelId, safeVersion],
  );
}

export async function deleteAllReadingProgressInNeon(uid: string): Promise<number> {
  await ensureUserNeonSchema();
  const res = await queryWithRetry(
    `DELETE FROM user_reading_progress WHERE uid = $1`,
    [uid],
  );
  return res.rowCount ?? 0;
}

// ============================================================================
// 11. COMPLETE USER ACCOUNT PURGE (GDPR / APPLE / META DATA DELETION)
// ============================================================================

export async function purgeAllNeonUserData(uid: string): Promise<number> {
  if (!isSqlConfigured()) return 0;
  await ensureUserNeonSchema();
  knownUserUids.delete(uid);
  s3ProgressMigratedUids.delete(uid);
  let totalDeleted = 0;

  await withSinglePooledClient(async (client) => {
    await client.query('BEGIN');
    try {
      const tables = [
        'user_book_chat_messages',
        'user_book_chats',
        'user_bookmarks',
        'user_highlights',
        'user_vocabulary',
        'user_daily_reading_activity',
        'user_reading_goals',
        'user_reading_sessions',
        'user_reading_history_entries',
        'user_reading_progress',
        'users',
      ];
      for (const table of tables) {
        const res = await client.query(`DELETE FROM ${table} WHERE uid = $1`, [uid]);
        totalDeleted += res.rowCount ?? 0;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    }
  });

  return totalDeleted;
}
