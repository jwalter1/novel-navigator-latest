import type { NovelMetadata } from '../types';
import type { BookChatSession, Bookmark, Highlight } from '../services/cacheService';

export interface PersonalSavedMatch {
  id: string;
  kind: 'highlight' | 'bookmark';
  novelId: string;
  bookTitle: string;
  bookAuthor: string;
  chapterTitle: string;
  sceneTitle: string;
  timestamp: number;
  snippet: string;
  noteSnippet: string | null;
  aiInsightSnippet: string | null;
  tags: string[];
  source?: 'reading' | 'companion';
  matchedField: 'text' | 'note' | 'tag' | 'aiInsight' | 'location';
  score: number;
  highlight?: Highlight;
  bookmark?: Bookmark;
}

export interface PersonalChatMatch {
  id: string;
  novelId: string;
  bookTitle: string;
  bookAuthor: string;
  chapterTitle: string;
  sceneTitle: string;
  updatedAt: number;
  title: string;
  matchedRole: 'title' | 'context' | 'user' | 'model';
  snippet: string;
  messageCount: number;
  score: number;
  session: BookChatSession;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'but',
  'is', 'are', 'was', 'were', 'be', 'by', 'as', 'it', 'its', 'that', 'this',
  'from', 'with', 'about', 'into',
]);

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function stripMarkdownForSnippet(value: string): string {
  return value
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractQueryParts(rawQuery: string): {
  exactPhrases: string[];
  tokens: string[];
  meaningfulTokens: string[];
  cleanFull: string;
} {
  const exactPhrases: string[] = [];
  const withoutQuotes = rawQuery.replace(/"([^"]+)"/g, (_, inner: string) => {
    const cleaned = normalizeText(inner).trim();
    if (cleaned.length >= 2) exactPhrases.push(cleaned);
    return ' ';
  });

  const tokens = normalizeText(withoutQuotes)
    .split(/[^a-z0-9#]+/)
    .map((t) => t.replace(/^#+/, ''))
    .filter((t) => t.length >= 2);

  const meaningfulTokens = tokens.filter((t) => !STOPWORDS.has(t));
  const cleanFull = normalizeText(rawQuery.replace(/"/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

  return {
    exactPhrases,
    tokens,
    meaningfulTokens: meaningfulTokens.length > 0 ? meaningfulTokens : tokens,
    cleanFull,
  };
}

function extractContextWindow(rawText: string, queryParts: ReturnType<typeof extractQueryParts>, maxLen = 220): string {
  const clean = stripMarkdownForSnippet(rawText);
  if (clean.length <= maxLen) return clean;

  const folded = normalizeText(clean);
  let bestIdx = -1;

  for (const phrase of queryParts.exactPhrases) {
    const idx = folded.indexOf(phrase);
    if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) bestIdx = idx;
  }
  if (bestIdx === -1 && queryParts.cleanFull.length >= 3) {
    bestIdx = folded.indexOf(queryParts.cleanFull);
  }
  if (bestIdx === -1) {
    for (const token of queryParts.meaningfulTokens) {
      const idx = folded.indexOf(token);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) bestIdx = idx;
    }
  }

  if (bestIdx === -1) {
    return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
  }

  const lead = Math.floor(maxLen * 0.32);
  let start = Math.max(0, bestIdx - lead);
  if (start > 0) {
    const nextSpace = clean.indexOf(' ', start);
    if (nextSpace !== -1 && nextSpace < bestIdx) {
      start = nextSpace + 1;
    }
  }
  let end = Math.min(clean.length, start + maxLen);
  if (end < clean.length) {
    const lastSpace = clean.lastIndexOf(' ', end);
    if (lastSpace > start + 60) {
      end = lastSpace;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

function scoreField(
  fieldText: string,
  queryParts: ReturnType<typeof extractQueryParts>,
  weight: number,
): number {
  if (!fieldText) return 0;
  const folded = normalizeText(fieldText);
  let score = 0;

  for (const phrase of queryParts.exactPhrases) {
    if (folded.includes(phrase)) {
      score += 45 * weight;
    }
  }

  if (queryParts.cleanFull.length >= 3 && folded.includes(queryParts.cleanFull)) {
    score += 32 * weight;
  }

  let matchedCount = 0;
  for (const token of queryParts.meaningfulTokens) {
    if (folded.includes(token)) {
      matchedCount += 1;
      score += 10 * weight;
    }
  }

  if (queryParts.meaningfulTokens.length > 1 && matchedCount === queryParts.meaningfulTokens.length) {
    score += 16 * weight;
  }

  return score;
}

function passesQueryRequirement(
  combinedFolded: string,
  queryParts: ReturnType<typeof extractQueryParts>,
): boolean {
  for (const phrase of queryParts.exactPhrases) {
    if (!combinedFolded.includes(phrase)) return false;
  }

  if (queryParts.meaningfulTokens.length === 0) {
    return queryParts.exactPhrases.length > 0;
  }

  let hits = 0;
  for (const token of queryParts.meaningfulTokens) {
    if (combinedFolded.includes(token)) hits += 1;
  }

  if (queryParts.meaningfulTokens.length <= 2) {
    return hits === queryParts.meaningfulTokens.length;
  }

  return hits >= Math.ceil(queryParts.meaningfulTokens.length * 0.65);
}

export function searchPersonalSavedItems(params: {
  query: string;
  highlights: Highlight[];
  bookmarks: Bookmark[];
  novelsById: Map<string, NovelMetadata>;
  novelIdFilter?: string;
  authorFilter?: string;
}): PersonalSavedMatch[] {
  const trimmed = params.query.trim();
  if (trimmed.length < 2) return [];

  const queryParts = extractQueryParts(trimmed);
  if (queryParts.exactPhrases.length === 0 && queryParts.meaningfulTokens.length === 0) {
    return [];
  }

  const results: PersonalSavedMatch[] = [];

  for (const h of params.highlights) {
    const meta = params.novelsById.get(h.novelId);
    const bookTitle = meta?.title || h.novelId;
    const bookAuthor = meta?.author || '';

    if (params.novelIdFilter && h.novelId !== params.novelIdFilter) continue;
    if (params.authorFilter && bookAuthor !== params.authorFilter) continue;

    const tags = Array.isArray(h.tags) ? h.tags : [];
    const tagsJoined = tags.join(' ');
    const combinedFolded = normalizeText(
      [
        bookTitle,
        bookAuthor,
        h.chapterTitle || '',
        h.sceneTitle || '',
        h.text || '',
        h.note || '',
        h.aiInsight || '',
        tagsJoined,
      ].join(' '),
    );

    if (!passesQueryRequirement(combinedFolded, queryParts)) continue;

    const textScore = scoreField(h.text || '', queryParts, 1.35);
    const noteScore = scoreField(h.note || '', queryParts, 1.45);
    const tagScore = scoreField(tagsJoined, queryParts, 1.6);
    const aiScore = scoreField(h.aiInsight || '', queryParts, 1.1);
    const locScore = scoreField(
      `${bookTitle} ${bookAuthor} ${h.chapterTitle || ''} ${h.sceneTitle || ''}`,
      queryParts,
      0.7,
    );

    const totalScore = textScore + noteScore + tagScore + aiScore + locScore;
    if (totalScore <= 0) continue;

    let matchedField: PersonalSavedMatch['matchedField'] = 'text';
    const maxFieldScore = Math.max(textScore, noteScore, tagScore, aiScore, locScore);
    if (maxFieldScore === tagScore && tagScore > 0) matchedField = 'tag';
    else if (maxFieldScore === noteScore && noteScore > 0) matchedField = 'note';
    else if (maxFieldScore === aiScore && aiScore > 0) matchedField = 'aiInsight';
    else if (maxFieldScore === locScore && locScore > 0 && textScore === 0) matchedField = 'location';

    results.push({
      id: `highlight:${h.id}`,
      kind: 'highlight',
      novelId: h.novelId,
      bookTitle,
      bookAuthor,
      chapterTitle: h.chapterTitle || '',
      sceneTitle: h.sceneTitle || '',
      timestamp: h.updatedAt || h.timestamp || 0,
      snippet: extractContextWindow(h.text || '', queryParts, 210),
      noteSnippet: h.note ? extractContextWindow(h.note, queryParts, 150) : null,
      aiInsightSnippet:
        h.aiInsight && aiScore > 0
          ? extractContextWindow(h.aiInsight, queryParts, 180)
          : h.aiInsight
            ? extractContextWindow(h.aiInsight, queryParts, 120)
            : null,
      tags,
      source: h.source,
      matchedField,
      score: totalScore + (h.source === 'companion' ? 2 : 0),
      highlight: h,
    });
  }

  for (const b of params.bookmarks) {
    const meta = params.novelsById.get(b.novelId);
    const bookTitle = meta?.title || b.novelId;
    const bookAuthor = meta?.author || '';

    if (params.novelIdFilter && b.novelId !== params.novelIdFilter) continue;
    if (params.authorFilter && bookAuthor !== params.authorFilter) continue;

    const tags = Array.isArray(b.tags) ? b.tags : [];
    const tagsJoined = tags.join(' ');
    const combinedFolded = normalizeText(
      [
        bookTitle,
        bookAuthor,
        b.chapterTitle || '',
        b.sceneTitle || '',
        b.previewText || '',
        b.note || '',
        tagsJoined,
      ].join(' '),
    );

    if (!passesQueryRequirement(combinedFolded, queryParts)) continue;

    const textScore = scoreField(b.previewText || '', queryParts, 1.25);
    const noteScore = scoreField(b.note || '', queryParts, 1.45);
    const tagScore = scoreField(tagsJoined, queryParts, 1.6);
    const locScore = scoreField(
      `${bookTitle} ${bookAuthor} ${b.chapterTitle || ''} ${b.sceneTitle || ''}`,
      queryParts,
      0.8,
    );

    const totalScore = textScore + noteScore + tagScore + locScore;
    if (totalScore <= 0) continue;

    let matchedField: PersonalSavedMatch['matchedField'] = 'text';
    const maxFieldScore = Math.max(textScore, noteScore, tagScore, locScore);
    if (maxFieldScore === tagScore && tagScore > 0) matchedField = 'tag';
    else if (maxFieldScore === noteScore && noteScore > 0) matchedField = 'note';
    else if (maxFieldScore === locScore && locScore > 0 && textScore === 0) matchedField = 'location';

    results.push({
      id: `bookmark:${b.id}`,
      kind: 'bookmark',
      novelId: b.novelId,
      bookTitle,
      bookAuthor,
      chapterTitle: b.chapterTitle || '',
      sceneTitle: b.sceneTitle || '',
      timestamp: b.updatedAt || b.timestamp || 0,
      snippet: extractContextWindow(b.previewText || '', queryParts, 210),
      noteSnippet: b.note ? extractContextWindow(b.note, queryParts, 150) : null,
      aiInsightSnippet: null,
      tags,
      matchedField,
      score: totalScore,
      bookmark: b,
    });
  }

  results.sort((a, b) => b.score - a.score || b.timestamp - a.timestamp);
  return results;
}

export function searchCompanionChats(params: {
  query: string;
  chats: BookChatSession[];
  novelsById: Map<string, NovelMetadata>;
  novelIdFilter?: string;
  authorFilter?: string;
}): PersonalChatMatch[] {
  const trimmed = params.query.trim();
  if (trimmed.length < 2) return [];

  const queryParts = extractQueryParts(trimmed);
  if (queryParts.exactPhrases.length === 0 && queryParts.meaningfulTokens.length === 0) {
    return [];
  }

  const results: PersonalChatMatch[] = [];

  for (const session of params.chats) {
    const meta = params.novelsById.get(session.novelId);
    const bookTitle = meta?.title || session.novelId;
    const bookAuthor = meta?.author || '';

    if (params.novelIdFilter && session.novelId !== params.novelIdFilter) continue;
    if (params.authorFilter && bookAuthor !== params.authorFilter) continue;

    const messages = Array.isArray(session.messages) ? session.messages : [];
    const combinedFolded = normalizeText(
      [
        bookTitle,
        bookAuthor,
        session.title || '',
        session.chapterTitle || '',
        session.sceneTitle || '',
        session.contextExcerpt || '',
        ...messages.map((m) => m.text || ''),
      ].join(' '),
    );

    if (!passesQueryRequirement(combinedFolded, queryParts)) continue;

    const titleScore = scoreField(session.title || '', queryParts, 1.6);
    const contextScore = scoreField(session.contextExcerpt || '', queryParts, 1.0);
    const metaScore = scoreField(
      `${bookTitle} ${bookAuthor} ${session.chapterTitle || ''} ${session.sceneTitle || ''}`,
      queryParts,
      0.65,
    );

    let bestMsgScore = 0;
    let bestMsgRole: 'user' | 'model' = 'model';
    let bestMsgText = '';

    for (const msg of messages) {
      const msgText = msg?.text || '';
      if (!msgText) continue;
      // Slightly prioritize AI companion answers when scores tie, since users search for explanations
      const weight = msg.role === 'model' ? 1.25 : 1.15;
      const s = scoreField(msgText, queryParts, weight);
      if (s > bestMsgScore) {
        bestMsgScore = s;
        bestMsgRole = msg.role === 'user' ? 'user' : 'model';
        bestMsgText = msgText;
      }
    }

    const totalScore = titleScore + contextScore + metaScore + bestMsgScore;
    if (totalScore <= 0) continue;

    let matchedRole: PersonalChatMatch['matchedRole'] = 'title';
    let snippetSource = '';

    if (bestMsgScore >= titleScore && bestMsgScore >= contextScore && bestMsgText) {
      matchedRole = bestMsgRole;
      snippetSource = bestMsgText;
    } else if (contextScore > titleScore && session.contextExcerpt) {
      matchedRole = 'context';
      snippetSource = session.contextExcerpt;
    } else {
      matchedRole = 'title';
      const firstModel = messages.find((m) => m.role === 'model' && m.text)?.text;
      snippetSource = firstModel || session.contextExcerpt || messages[0]?.text || '';
    }

    results.push({
      id: `chat:${session.novelId}:${session.id}`,
      novelId: session.novelId,
      bookTitle,
      bookAuthor,
      chapterTitle: session.chapterTitle || '',
      sceneTitle: session.sceneTitle || '',
      updatedAt: session.updatedAt || session.createdAt || 0,
      title: session.title || 'Companion Conversation',
      matchedRole,
      snippet: extractContextWindow(snippetSource, queryParts, 220),
      messageCount: messages.length,
      score: totalScore,
      session,
    });
  }

  results.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);
  return results;
}
