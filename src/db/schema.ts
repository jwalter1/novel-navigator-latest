import { relations, sql, type SQL } from 'drizzle-orm';
import {
  bigint,
  boolean,
  customType,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector';
  },
});

const halfvec768 = customType<{ data: string }>({
  dataType() {
    return 'halfvec(768)';
  },
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  displayName: text('display_name'),
  photoUrl: text('photo_url'),
  role: text('role'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
  firestoreMigratedAt: timestamp('firestore_migrated_at'),
  s3ProgressMigratedAt: timestamp('s3_progress_migrated_at'),
});

export const userBookmarks = pgTable(
  'user_bookmarks',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    novelId: text('novel_id').notNull(),
    version: text('version'),
    chapterIndex: integer('chapter_index').notNull().default(0),
    sceneIndex: integer('scene_index').notNull().default(0),
    dialogueIndex: integer('dialogue_index').notNull().default(0),
    chapterTitle: text('chapter_title').notNull().default(''),
    sceneTitle: text('scene_title').notNull().default(''),
    previewText: text('preview_text').notNull().default(''),
    note: text('note'),
    tags: text('tags').array(),
    timestamp: bigint('timestamp', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.id] }),
    index('user_bookmarks_uid_novel_idx').on(table.uid, table.novelId),
    index('user_bookmarks_uid_ts_idx').on(table.uid, table.timestamp),
  ],
);

export const userHighlights = pgTable(
  'user_highlights',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    novelId: text('novel_id').notNull(),
    version: text('version'),
    chapterIndex: integer('chapter_index').notNull().default(0),
    sceneIndex: integer('scene_index').notNull().default(0),
    dialogueIndex: integer('dialogue_index').notNull().default(0),
    chapterTitle: text('chapter_title').notNull().default(''),
    sceneTitle: text('scene_title').notNull().default(''),
    text: text('text').notNull().default(''),
    source: text('source').notNull().default('original'),
    color: text('color'),
    aiInsight: text('ai_insight'),
    note: text('note'),
    tags: text('tags').array(),
    timestamp: bigint('timestamp', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.id] }),
    index('user_highlights_uid_novel_idx').on(table.uid, table.novelId),
    index('user_highlights_uid_ts_idx').on(table.uid, table.timestamp),
  ],
);

export const userBookChats = pgTable(
  'user_book_chats',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    novelId: text('novel_id').notNull(),
    title: text('title').notNull().default(''),
    chapterIndex: integer('chapter_index').notNull().default(0),
    sceneIndex: integer('scene_index').notNull().default(0),
    dialogueIndex: integer('dialogue_index').notNull().default(0),
    chapterTitle: text('chapter_title').notNull().default(''),
    sceneTitle: text('scene_title').notNull().default(''),
    contextExcerpt: text('context_excerpt'),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.id] }),
    index('user_book_chats_uid_novel_idx').on(table.uid, table.novelId),
    index('user_book_chats_uid_updated_idx').on(table.uid, table.updatedAt),
  ],
);

export const userBookChatMessages = pgTable(
  'user_book_chat_messages',
  {
    uid: text('uid').notNull(),
    chatId: text('chat_id').notNull(),
    id: text('id').notNull(),
    position: integer('position').notNull().default(0),
    role: text('role').notNull(),
    text: text('text').notNull().default(''),
    contextLabel: text('context_label'),
    timestamp: bigint('timestamp', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.chatId, table.id] }),
    foreignKey({
      columns: [table.uid, table.chatId],
      foreignColumns: [userBookChats.uid, userBookChats.id],
      name: 'user_book_chat_messages_chat_fk',
    }).onDelete('cascade'),
    index('user_book_chat_messages_chat_pos_idx').on(table.uid, table.chatId, table.position),
  ],
);

export const userVocabulary = pgTable(
  'user_vocabulary',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    novelId: text('novel_id').notNull(),
    wordId: text('word_id').notNull(),
    language: text('language').notNull().default('en'),
    word: text('word').notNull(),
    status: text('status').notNull().default('unreviewed'),
    isSaved: boolean('is_saved').notNull().default(false),
    isCustom: boolean('is_custom').notNull().default(false),
    partOfSpeech: text('part_of_speech'),
    phonetic: text('phonetic'),
    difficulty: text('difficulty'),
    definition: text('definition'),
    contextualNuance: text('contextual_nuance'),
    etymology: text('etymology'),
    exampleSentence: text('example_sentence'),
    synonyms: text('synonyms').array(),
    note: text('note'),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.novelId, table.wordId] }),
    index('user_vocabulary_uid_novel_idx').on(table.uid, table.novelId),
  ],
);

export const userReadingGoals = pgTable('user_reading_goals', {
  uid: text('uid')
    .primaryKey()
    .references(() => users.uid, { onDelete: 'cascade' }),
  goalType: text('goal_type').notNull().default('pages'),
  dailyDialogTarget: integer('daily_dialog_target').notNull().default(25),
  dailyPageTarget: integer('daily_page_target').notNull().default(10),
  dailyWordTarget: integer('daily_word_target').notNull().default(500),
  dailyMinuteTarget: integer('daily_minute_target').notNull().default(15),
  goalUpdatedAt: text('goal_updated_at'),
  updatedAt: text('updated_at').notNull(),
});

export const userDailyReadingActivity = pgTable(
  'user_daily_reading_activity',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    dialogues: integer('dialogues').notNull().default(0),
    words: integer('words').notNull().default(0),
    seconds: integer('seconds').notNull().default(0),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.dateKey] }),
    index('user_daily_activity_uid_date_idx').on(table.uid, table.dateKey),
  ],
);

export const userReadingSessions = pgTable(
  'user_reading_sessions',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    novelId: text('novel_id').notNull(),
    novelTitle: text('novel_title').notNull(),
    novelAuthor: text('novel_author'),
    version: text('version').notNull().default('abridged'),
    wordsRead: integer('words_read').notNull().default(0),
    passagesRead: integer('passages_read').notNull().default(0),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    startedAt: bigint('started_at', { mode: 'number' }).notNull(),
    endedAt: bigint('ended_at', { mode: 'number' }).notNull(),
    chapterTitle: text('chapter_title'),
    sceneTitle: text('scene_title'),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.id] }),
    index('user_reading_sessions_uid_ended_idx').on(table.uid, table.endedAt),
    index('user_reading_sessions_uid_novel_idx').on(table.uid, table.novelId),
  ],
);

export const userReadingHistoryEntries = pgTable(
  'user_reading_history_entries',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    dateKey: text('date_key').notNull(),
    novelId: text('novel_id').notNull(),
    novelTitle: text('novel_title').notNull(),
    novelAuthor: text('novel_author'),
    version: text('version').notNull().default('abridged'),
    chapterIndex: integer('chapter_index').notNull().default(0),
    sceneIndex: integer('scene_index').notNull().default(0),
    dialogueIndex: integer('dialogue_index').notNull().default(0),
    chapterTitle: text('chapter_title'),
    sceneTitle: text('scene_title'),
    characterId: text('character_id'),
    speakerName: text('speaker_name'),
    text: text('text').notNull(),
    wordCount: integer('word_count').notNull().default(1),
    readAt: bigint('read_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.id] }),
    index('user_reading_history_uid_read_idx').on(table.uid, table.readAt),
    index('user_reading_history_uid_date_idx').on(table.uid, table.dateKey),
    index('user_reading_history_uid_novel_idx').on(table.uid, table.novelId),
  ],
);

export const userReadingProgress = pgTable(
  'user_reading_progress',
  {
    uid: text('uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    novelId: text('novel_id').notNull(),
    version: text('version').notNull().default('abridged'),
    sceneProgress: jsonb('scene_progress').$type<Record<string, number>>().notNull().default({}),
    lastChapterIndex: integer('last_chapter_index'),
    lastSceneIndex: integer('last_scene_index'),
    lastDialogueIndex: integer('last_dialogue_index'),
    percent: integer('percent'),
    readSegments: integer('read_segments'),
    rawReadPages: integer('raw_read_pages'),
    totalSegments: integer('total_segments'),
    readWords: integer('read_words'),
    totalWords: integer('total_words'),
    readBookPages: integer('read_book_pages'),
    totalBookPages: integer('total_book_pages'),
    chapterTitle: text('chapter_title'),
    sceneTitle: text('scene_title'),
    progressHash: text('progress_hash'),
    structureHash: text('structure_hash'),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    updatedAtIso: text('updated_at_iso').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.uid, table.novelId, table.version] }),
    index('user_reading_progress_uid_updated_idx').on(table.uid, table.updatedAt),
  ],
);

export const indexedBooks = pgTable(
  'indexed_books',
  {
    novelId: text('novel_id').primaryKey(),
    version: text('version').notNull(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    year: text('year').notNull().default(''),
    passageCount: integer('passage_count').notNull().default(0),
    embeddedPassageCount: integer('embedded_passage_count').notNull().default(0),
    wordCount: integer('word_count').notNull().default(0),
    sourceKey: text('source_key').notNull().default(''),
    indexedAt: timestamp('indexed_at').defaultNow().notNull(),
    passageCentroid: halfvec768('passage_centroid'),
    profileEmbedding: halfvec768('profile_embedding'),
  },
  (table) => [index('indexed_books_author_idx').on(table.author)],
);

export const bookPassages = pgTable(
  'book_passages',
  {
    id: serial('id').primaryKey(),
    novelId: text('novel_id')
      .notNull()
      .references(() => indexedBooks.novelId, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    chapterIndex: integer('chapter_index').notNull(),
    chapterNumber: integer('chapter_number').notNull(),
    chapterTitle: text('chapter_title').notNull(),
    sceneIndex: integer('scene_index').notNull(),
    sceneTitle: text('scene_title').notNull(),
    dialogueIndex: integer('dialogue_index').notNull(),
    speakerId: text('speaker_id'),
    speakerName: text('speaker_name'),
    text: text('text').notNull(),
    modernText: text('modern_text'),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(speaker_name, '')), 'B') || setweight(to_tsvector('english', coalesce(text, '')), 'A') || setweight(to_tsvector('english', coalesce(modern_text, '')), 'B')`,
    ),
    embedding: halfvec768('embedding'),
  },
  (table) => [
    index('book_passages_search_idx').using('gin', table.searchVector),
    index('book_passages_novel_loc_idx').on(
      table.novelId,
      table.chapterIndex,
      table.sceneIndex,
      table.dialogueIndex,
    ),
    index('book_passages_embedding_hnsw_idx')
      .using('hnsw', table.embedding.op('halfvec_cosine_ops'))
      .with({ m: 16, ef_construction: 64 }),
  ],
);

export const bookSections = pgTable(
  'book_sections',
  {
    id: serial('id').primaryKey(),
    novelId: text('novel_id')
      .notNull()
      .references(() => indexedBooks.novelId, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    kind: text('kind').notNull(), // 'chapter' | 'scene'
    chapterIndex: integer('chapter_index').notNull(),
    chapterNumber: integer('chapter_number').notNull(),
    chapterTitle: text('chapter_title').notNull(),
    sceneIndex: integer('scene_index').notNull(),
    sceneTitle: text('scene_title').notNull().default(''),
    title: text('title').notNull(),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(title, '')), 'A') || setweight(to_tsvector('english', coalesce(chapter_title, '')), 'B')`,
    ),
  },
  (table) => [
    index('book_sections_search_idx').using('gin', table.searchVector),
    index('book_sections_title_trgm_idx').using('gin', table.title.op('gin_trgm_ops')),
    index('book_sections_novel_kind_idx').on(
      table.novelId,
      table.kind,
      table.chapterIndex,
      table.sceneIndex,
    ),
  ],
);

export const bookCharacters = pgTable(
  'book_characters',
  {
    id: serial('id').primaryKey(),
    novelId: text('novel_id')
      .notNull()
      .references(() => indexedBooks.novelId, { onDelete: 'cascade' }),
    characterId: text('character_id').notNull(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#d4a052'),
    description: text('description').notNull().default(''),
    personality: text('personality').notNull().default(''),
    relationships: text('relationships').notNull().default(''),
    significance: text('significance').notNull().default(''),
    isMain: boolean('is_main').notNull().default(false),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', coalesce(name, '')), 'A') || setweight(to_tsvector('english', coalesce(description, '')), 'B') || setweight(to_tsvector('english', coalesce(personality, '')), 'B') || setweight(to_tsvector('english', coalesce(relationships, '')), 'C') || setweight(to_tsvector('english', coalesce(significance, '')), 'C')`,
    ),
  },
  (table) => [
    index('book_characters_search_idx').using('gin', table.searchVector),
    index('book_characters_name_trgm_idx').using('gin', table.name.op('gin_trgm_ops')),
    index('book_characters_novel_idx').on(table.novelId, table.characterId),
  ],
);

export const searchVocabulary = pgTable(
  'search_vocabulary',
  {
    word: text('word').primaryKey(),
    docFreq: integer('doc_freq').notNull().default(1),
  },
  (table) => [
    index('search_vocabulary_trgm_idx').using('gin', table.word.op('gin_trgm_ops')),
  ],
);

export const importQueueItems = pgTable(
  'import_queue_items',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    year: text('year'),
    genre: text('genre'),
    priority: text('priority').notNull().default('normal'),
    status: text('status').notNull().default('queued'),
    sourceUrl: text('source_url'),
    notes: text('notes'),
    createdByUid: text('created_by_uid').notNull(),
    importedNovelId: text('imported_novel_id'),
    wikidataId: text('wikidata_id'),
    openLibraryWorkId: text('open_library_work_id'),
    pinned: boolean('pinned').notNull().default(false),
    pinnedAt: bigint('pinned_at', { mode: 'number' }),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('import_queue_items_status_idx').on(table.status, table.updatedAt),
    index('import_queue_items_imported_novel_idx').on(table.importedNovelId),
  ],
);

export const importQueueDeletedIds = pgTable('import_queue_deleted_ids', {
  id: text('id').primaryKey(),
  deletedAt: bigint('deleted_at', { mode: 'number' }).notNull(),
});

export const importedNovels = pgTable(
  'imported_novels',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    storageMode: text('storage_mode').notNull().default('s3'),
    dataVersion: text('data_version'),
    greatestBooksScore: integer('greatest_books_score'),
    greatestAuthorScore: integer('greatest_author_score'),
    characterCount: integer('character_count'),
    chapterCount: integer('chapter_count'),
    abridgedChapterCount: integer('abridged_chapter_count'),
    wordCount: integer('word_count'),
    shortOverview: text('short_overview'),
    pageCounts: jsonb('page_counts'),
    metadata: jsonb('metadata').notNull(),
    importedByUid: text('imported_by_uid'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('imported_novels_updated_at_idx').on(table.updatedAt),
    index('imported_novels_author_idx').on(table.author),
  ],
);

export const archivedBooks = pgTable('archived_books', {
  novelId: text('novel_id').primaryKey(),
  archivedAt: text('archived_at').notNull(),
});

export const reimportQueueState = pgTable('reimport_queue_state', {
  id: text('id').primaryKey(),
  customItems: jsonb('custom_items').notNull().default([]),
  dismissedIds: jsonb('dismissed_ids').notNull().default([]),
  completedIds: jsonb('completed_ids').notNull().default({}),
  updatedAt: text('updated_at').notNull(),
});

export const importErrorQueue = pgTable(
  'import_error_queue',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id'),
    novelId: text('novel_id'),
    status: text('status').notNull().default('open'),
    kind: text('kind').notNull(),
    code: text('code').notNull(),
    message: text('message').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    index('import_error_queue_status_updated_idx').on(table.status, table.updatedAt),
    index('import_error_queue_job_idx').on(table.jobId),
  ],
);

export const importJobs = pgTable(
  'import_jobs',
  {
    jobId: text('job_id').primaryKey(),
    novelId: text('novel_id').notNull().default(''),
    title: text('title').notNull().default(''),
    author: text('author').notNull().default(''),
    status: text('status').notNull().default('queued'),
    stage: text('stage').notNull().default('queued'),
    isReimport: boolean('is_reimport').notNull().default(false),
    progressPercent: integer('progress_percent').notNull().default(0),
    completedChapters: integer('completed_chapters').notNull().default(0),
    totalChapters: integer('total_chapters').notNull().default(0),
    actualCostUsd: doublePrecision('actual_cost_usd').notNull().default(0),
    hasScratchCheckpoint: boolean('has_scratch_checkpoint').notNull().default(true),
    invalidatedAt: bigint('invalidated_at', { mode: 'number' }),
    startedAt: bigint('started_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    planJson: jsonb('plan_json'),
    statusJson: jsonb('status_json'),
  },
  (table) => [
    index('import_jobs_active_updated_idx').on(table.invalidatedAt, table.updatedAt),
    index('import_jobs_status_updated_idx').on(table.status, table.updatedAt),
    index('import_jobs_novel_idx').on(table.novelId),
  ],
);

export const headlessBatchState = pgTable('headless_batch_state', {
  id: text('id').primaryKey(),
  batchId: text('batch_id'),
  mode: text('mode').notNull().default('import'),
  status: text('status').notNull().default('idle'),
  ownerInstanceId: text('owner_instance_id'),
  ownerHeartbeatAt: bigint('owner_heartbeat_at', { mode: 'number' }),
  stateJson: jsonb('state_json').notNull(),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const headlessBatchControl = pgTable('headless_batch_control', {
  id: text('id').primaryKey(),
  batchId: text('batch_id'),
  pauseRequestedAt: bigint('pause_requested_at', { mode: 'number' }),
  resumeRequestedAt: bigint('resume_requested_at', { mode: 'number' }),
  pauseAllSingleJobsAt: bigint('pause_all_single_jobs_at', { mode: 'number' }),
  disallowReimportAt: bigint('disallow_reimport_at', { mode: 'number' }),
  prunedItemIds: jsonb('pruned_item_ids').notNull().default([]),
  updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
});

export const headlessBatchHistory = pgTable(
  'headless_batch_history',
  {
    batchId: text('batch_id').primaryKey(),
    mode: text('mode').notNull().default('import'),
    status: text('status').notNull().default('completed'),
    startedAt: bigint('started_at', { mode: 'number' }).notNull(),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    finishedAt: bigint('finished_at', { mode: 'number' }),
    totalItems: integer('total_items').notNull().default(0),
    completedCount: integer('completed_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    totalCostUsd: doublePrecision('total_cost_usd').notNull().default(0),
    entryJson: jsonb('entry_json').notNull(),
  },
  (table) => [
    index('headless_batch_history_started_idx').on(table.startedAt),
  ],
);

export const indexedBooksRelations = relations(indexedBooks, ({ many }) => ({
  passages: many(bookPassages),
  sections: many(bookSections),
  characters: many(bookCharacters),
}));

export const bookPassagesRelations = relations(bookPassages, ({ one }) => ({
  book: one(indexedBooks, {
    fields: [bookPassages.novelId],
    references: [indexedBooks.novelId],
  }),
}));

export const bookSectionsRelations = relations(bookSections, ({ one }) => ({
  book: one(indexedBooks, {
    fields: [bookSections.novelId],
    references: [indexedBooks.novelId],
  }),
}));

export const bookCharactersRelations = relations(bookCharacters, ({ one }) => ({
  book: one(indexedBooks, {
    fields: [bookCharacters.novelId],
    references: [indexedBooks.novelId],
  }),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  bookmarks: many(userBookmarks),
  highlights: many(userHighlights),
  bookChats: many(userBookChats),
  vocabulary: many(userVocabulary),
  readingGoals: one(userReadingGoals, {
    fields: [users.uid],
    references: [userReadingGoals.uid],
  }),
  dailyReadingActivity: many(userDailyReadingActivity),
  readingSessions: many(userReadingSessions),
  readingHistoryEntries: many(userReadingHistoryEntries),
  readingProgress: many(userReadingProgress),
}));

export const userBookmarksRelations = relations(userBookmarks, ({ one }) => ({
  user: one(users, {
    fields: [userBookmarks.uid],
    references: [users.uid],
  }),
}));

export const userHighlightsRelations = relations(userHighlights, ({ one }) => ({
  user: one(users, {
    fields: [userHighlights.uid],
    references: [users.uid],
  }),
}));

export const userBookChatsRelations = relations(userBookChats, ({ one, many }) => ({
  user: one(users, {
    fields: [userBookChats.uid],
    references: [users.uid],
  }),
  messages: many(userBookChatMessages),
}));

export const userBookChatMessagesRelations = relations(userBookChatMessages, ({ one }) => ({
  chat: one(userBookChats, {
    fields: [userBookChatMessages.uid, userBookChatMessages.chatId],
    references: [userBookChats.uid, userBookChats.id],
  }),
}));

export const userVocabularyRelations = relations(userVocabulary, ({ one }) => ({
  user: one(users, {
    fields: [userVocabulary.uid],
    references: [users.uid],
  }),
}));

export const userReadingGoalsRelations = relations(userReadingGoals, ({ one }) => ({
  user: one(users, {
    fields: [userReadingGoals.uid],
    references: [users.uid],
  }),
}));

export const userDailyReadingActivityRelations = relations(
  userDailyReadingActivity,
  ({ one }) => ({
    user: one(users, {
      fields: [userDailyReadingActivity.uid],
      references: [users.uid],
    }),
  }),
);

export const userReadingSessionsRelations = relations(userReadingSessions, ({ one }) => ({
  user: one(users, {
    fields: [userReadingSessions.uid],
    references: [users.uid],
  }),
}));

export const userReadingHistoryEntriesRelations = relations(
  userReadingHistoryEntries,
  ({ one }) => ({
    user: one(users, {
      fields: [userReadingHistoryEntries.uid],
      references: [users.uid],
    }),
  }),
);

export const userReadingProgressRelations = relations(userReadingProgress, ({ one }) => ({
  user: one(users, {
    fields: [userReadingProgress.uid],
    references: [users.uid],
  }),
}));
