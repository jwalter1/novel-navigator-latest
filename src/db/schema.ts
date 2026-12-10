import { relations, sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  customType,
  index,
  integer,
  pgTable,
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
  createdAt: timestamp('created_at').defaultNow(),
});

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
