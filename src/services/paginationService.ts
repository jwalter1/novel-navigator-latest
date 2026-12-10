import type { DialogueLine, Chapter } from '../types.ts';

/**
 * Splits a text into smaller segments that are around maxWords count or less.
 * Preserves sentence boundaries (periods, exclamations, question marks) to maintain natural flow.
 */
export function splitTextIntoWordChunks(text: string, maxWords: number = 100): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const totalWords = trimmed.split(/\s+/).filter(Boolean).length;
  if (totalWords <= maxWords) {
    return [trimmed];
  }

  // Split into sentences using punctuation boundaries
  // Use a regex that splits after punctuation [.!?], preserving it, followed by whitespace
  const sentences = trimmed.split(/(?<=[.!?])\s+/);
  
  const chunks: string[] = [];
  let currentChunk: string[] = [];
  let currentWordCount = 0;

  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    const sentenceWords = sentence.trim().split(/\s+/).filter(Boolean).length;

    if (sentenceWords > maxWords) {
      // If a single sentence exceeds maxWords, we have to split that sentence by word blocks
      if (currentChunk.length > 0) {
        chunks.push(currentChunk.join(" "));
        currentChunk = [];
        currentWordCount = 0;
      }

      const wordsInSentence = sentence.trim().split(/\s+/).filter(Boolean);
      let subWordBlock: string[] = [];
      for (const w of wordsInSentence) {
        subWordBlock.push(w);
        if (subWordBlock.length >= maxWords) {
          chunks.push(subWordBlock.join(" "));
          subWordBlock = [];
        }
      }
      if (subWordBlock.length > 0) {
        currentChunk = subWordBlock;
        currentWordCount = subWordBlock.length;
      }
    } else {
      // If adding this sentence would exceed the limit, finish the current chunk
      if (currentWordCount + sentenceWords > maxWords && currentChunk.length > 0) {
        chunks.push(currentChunk.join(" "));
        currentChunk = [];
        currentWordCount = 0;
      }
      currentChunk.push(sentence);
      currentWordCount += sentenceWords;
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk.join(" "));
  }

  return chunks;
}

/**
 * Iterates through all dialogue entries within all scenes of all chapters
 * and splits any dialogue line that exceeds maxWords into multiple consecutive dialogue lines.
 */
export function paginateChapters(chapters: Chapter[], maxWords: number = 100): Chapter[] {
  if (!chapters || !Array.isArray(chapters)) return [];

  return chapters.map(chapter => {
    if (!chapter.scenes || !Array.isArray(chapter.scenes)) return chapter;

    const paginatedScenes = chapter.scenes.map(scene => {
      if (!scene.dialogue || !Array.isArray(scene.dialogue)) return scene;

      const paginatedDialogue: DialogueLine[] = [];

      for (const line of scene.dialogue) {
        if (!line.text) continue;
        
        const chunks = splitTextIntoWordChunks(line.text, maxWords);
        if (chunks.length <= 1) {
          paginatedDialogue.push(line);
        } else {
          chunks.forEach(chunk => {
            paginatedDialogue.push({
              ...line,
              text: chunk
            });
          });
        }
      }

      return {
        ...scene,
        dialogue: paginatedDialogue
      };
    });

    return {
      ...chapter,
      scenes: paginatedScenes
    };
  });
}
