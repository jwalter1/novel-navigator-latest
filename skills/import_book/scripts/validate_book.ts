import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { NOVELS_METADATA } from '../../../src/data/novels/metadata';
import { NOVEL_THEMES } from '../../../src/data/thematicBackgrounds';
import { NOVEL_PAGE_COUNTS } from '../../../src/data/novelPageCounts';
import { NOVEL_SHORT_OVERVIEWS } from '../../../src/data/novelShortOverviews';
import { getGreatestBooksScore } from '../../../src/data/greatestBooksScores';
import { getGreatestAuthorScore } from '../../../src/data/greatestAuthorsScores';
import {
  computeEditionStructureHashesFromChapters,
} from './update_structure_hashes';
import { Chapter, StaticNovelData } from '../../../src/types';

const LOCAL_APP_URL = (process.env.LOCAL_APP_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');

async function readNovelJson(bookId: string, novelDir: string, fileName: string): Promise<any> {
  const rawPath = path.join(novelDir, fileName);
  const gzPath = `${rawPath}.gz`;
  if (fs.existsSync(rawPath)) {
    return JSON.parse(fs.readFileSync(rawPath, 'utf-8'));
  }
  if (fs.existsSync(gzPath)) {
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf-8'));
  }
  // Fallback to S3-backed local server for already-offloaded books
  const url = `${LOCAL_APP_URL}/data/novels/${encodeURIComponent(bookId)}/${fileName}`;
  try {
    const res = await fetch(url);
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // fall through to clear error below
  }
  throw new Error(`Missing novel JSON file: ${rawPath} (or ${gzPath}), and S3 fallback ${url} failed`);
}

async function checkRemoteAssetExists(urlPath: string): Promise<boolean> {
  try {
    const res = await fetch(`${LOCAL_APP_URL}${urlPath}`, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

function resolveNovelDir(bookId: string): string {
  const dataDir = path.resolve(process.cwd(), `data/novels/${bookId}`);
  if (fs.existsSync(dataDir)) return dataDir;
  return path.resolve(process.cwd(), `public/data/novels/${bookId}`);
}

const ALLOWED_GENRES = new Set([
  'Literary Fiction',
  'Philosophical Fiction',
  'Drama',
  'Philosophy',
  'Satire',
  'Modernist',
  'Tragedy',
  'Romance',
  'Coming-of-Age',
  'Russian Literature',
  'Adventure',
  'Nonfiction',
  'Epic',
  'Psychological Fiction',
  'Religious',
  'Dystopian',
  'Mystery',
  'Fantasy',
  'Historical Fiction',
  'Science Fiction',
  'Expressionist',
  'Folklore',
  'Political Science',
  'Mythology',
  'Gothic Fiction',
]);

const NUMERAL_PATTERN =
  /\d|\b(Chapter\s+(One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve)|I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)\b/;

const FORBIDDEN_GENERIC_SCENE_TITLES = new Set([
  'Opening Passage',
  'Closing Passages',
  'Further Discourse on the Way',
  'The Adventure Deepens',
  'Parley & Rejoinder',
  'Fresh Misfortune & Jest',
  'Quiet Reflection',
  'Turning of the Tide',
  'Evening Counsel',
  'The Whole Adventure',
  'Continuation',
]);

function validateEdition(
  label: string,
  chapters: Chapter[],
  characters: StaticNovelData['characters'],
  backgrounds: Record<string, string>
): number {
  let rawDialogue = 0;
  const seenSceneIds = new Set<string>();

  chapters.forEach((chapter, index) => {
    if (chapter.id !== index + 1) {
      throw new Error(`${label}: Chapter "${chapter.title}" has id ${chapter.id}, expected ${index + 1}`);
    }
    if (NUMERAL_PATTERN.test(chapter.title)) {
      throw new Error(`${label}: Chapter title contains numerals: "${chapter.title}"`);
    }

    for (const scene of chapter.scenes) {
      if (seenSceneIds.has(scene.id)) {
        throw new Error(`${label}: Duplicate scene id "${scene.id}"`);
      }
      seenSceneIds.add(scene.id);
      if (NUMERAL_PATTERN.test(scene.title)) {
        throw new Error(`${label}: Scene title contains numerals: "${scene.title}"`);
      }
      if (FORBIDDEN_GENERIC_SCENE_TITLES.has(scene.title.trim()) || /^(Scene|Passage|Section|Part)\b/i.test(scene.title.trim())) {
        throw new Error(`${label}: Scene "${scene.id}" has non-thematic generic title "${scene.title}"`);
      }
      if (scene.dialogue.length === 0) {
        throw new Error(`${label}: Scene "${scene.id}" has 0 dialogue entries`);
      }
      if (scene.dialogue.length > 20) {
        throw new Error(
          `${label}: Scene "${scene.id}" has ${scene.dialogue.length} pages (exceeds max 20)`
        );
      }
      if (!backgrounds[scene.background]) {
        throw new Error(
          `${label}: Scene "${scene.id}" uses unmapped background "${scene.background}"`
        );
      }
      for (const line of scene.dialogue) {
        if (!line.text || !line.text.trim()) {
          throw new Error(`${label}: Scene "${scene.id}" contains an empty dialogue line`);
        }
        if (line.characterId && !characters[line.characterId]) {
          throw new Error(
            `${label}: Scene "${scene.id}" references unknown characterId "${line.characterId}"`
          );
        }
      }
      rawDialogue += scene.dialogue.length;
    }
  });

  return rawDialogue + chapters.length;
}

const SHAKESPEARE_IDS = new Set(['romeo-juliet', 'hamlet', 'king-lear', 'the-tempest', 'midsummer-nights-dream', 'othello', 'macbeth', 'shakespeares-sonnets', 'twelfth-night', 'julius-caesar', 'the-merchant-of-venice', 'much-ado-about-nothing', 'as-you-like-it', 'henry-iv-part-1', 'henry-v', 'the-winters-tale', 'measure-for-measure', 'the-taming-of-the-shrew', 'richard-ii', 'henry-iv-part-2', 'troilus-and-cressida', 'richard-iii', 'antony-and-cleopatra', 'coriolanus', 'cymbeline', 'the-comedy-of-errors', 'loves-labours-lost', 'titus-andronicus', 'timon-of-athens', 'pericles-prince-of-tyre', 'the-merry-wives-of-windsor', 'king-john', 'alls-well-that-ends-well', 'venus-and-adonis', 'the-rape-of-lucrece']);

async function validateBook(bookId: string) {
  const novelDir = resolveNovelDir(bookId);

  const novelData: StaticNovelData = {
    characters: await readNovelJson(bookId, novelDir, 'characters.json'),
    chapters: await readNovelJson(bookId, novelDir, 'unabridged.json'),
    abridgedChapters: await readNovelJson(bookId, novelDir, 'abridged.json'),
  };

  if (!novelData.characters || Array.isArray(novelData.characters) || typeof novelData.characters !== 'object') {
    throw new Error(`characters.json(.gz) for "${bookId}" must be a keyed Record<string, Character> object, not an array`);
  }
  if (!Array.isArray(novelData.chapters)) {
    throw new Error(`unabridged.json(.gz) for "${bookId}" must be a top-level Chapter[] array`);
  }
  if (!Array.isArray(novelData.abridgedChapters)) {
    throw new Error(`abridged.json(.gz) for "${bookId}" must be a top-level Chapter[] array`);
  }
  for (const baseName of ['characters.json', 'unabridged.json', 'abridged.json']) {
    const rawFile = path.join(novelDir, baseName);
    if (fs.existsSync(rawFile)) {
      throw new Error(
        `Uncompressed ${rawFile} exists — compress with "gzip -9 -f" so only .json.gz files remain in data/novels/${bookId}/`
      );
    }
  }

  const meta = NOVELS_METADATA.find((m) => m.id === bookId);
  if (!meta) {
    throw new Error(`Missing metadata entry in NOVELS_METADATA for "${bookId}"`);
  }
  if (!meta.hideChapterNumbering) {
    throw new Error(`Metadata for "${bookId}" must set hideChapterNumbering: true`);
  }

  if (!meta.coverImage || !meta.coverImage.trim()) {
    throw new Error(`Missing coverImage in metadata for "${bookId}"`);
  }
  if (!meta.coverImage.startsWith('/api/s3/get') && !meta.coverImage.startsWith('http')) {
    const staticCoverPath = path.resolve(process.cwd(), `static-media${meta.coverImage}`);
    const publicCoverPath = path.resolve(process.cwd(), `public${meta.coverImage}`);
    const hasLocalCover = fs.existsSync(staticCoverPath) || fs.existsSync(publicCoverPath);
    if (!hasLocalCover && !(await checkRemoteAssetExists(meta.coverImage))) {
      throw new Error(
        `Missing cover image at ${staticCoverPath} (or ${publicCoverPath}) and S3 fallback ${LOCAL_APP_URL}${meta.coverImage}`
      );
    }
    if (meta.coverImage.startsWith('/images/covers/')) {
      const thumbFilename = path.basename(meta.coverImage);
      const staticThumbPath = path.resolve(process.cwd(), `static-media/images/covers/thumbs/${thumbFilename}`);
      const thumbUrl = `/images/covers/thumbs/${thumbFilename}`;
      if (!fs.existsSync(staticThumbPath) && !(await checkRemoteAssetExists(thumbUrl))) {
        throw new Error(
          `Missing cover thumbnail at ${staticThumbPath} and S3 fallback ${LOCAL_APP_URL}${thumbUrl} (generate 200x300> JPEG q72 progressive)`
        );
      }
    }
  }

  const hasAnyModernText = [...novelData.chapters, ...novelData.abridgedChapters].some((ch) =>
    ch.scenes.some((sc) => sc.dialogue.some((line) => Boolean(line.modernText?.trim())))
  );
  const isShakespeare =
    SHAKESPEARE_IDS.has(bookId) || meta.author.toLowerCase().includes('shakespeare');

  if (isShakespeare || hasAnyModernText) {
    for (const [label, chs] of [
      ['unabridged', novelData.chapters],
      ['abridged', novelData.abridgedChapters],
    ] as const) {
      for (const ch of chs) {
        for (const sc of ch.scenes) {
          for (const line of sc.dialogue) {
            if (!line.modernText || !line.modernText.trim()) {
              throw new Error(
                `${label}: Scene "${sc.id}" is missing modernText on line "${line.text.slice(0, 40)}"`
              );
            }
          }
        }
      }
    }
  }

  const genres = Array.isArray(meta.genre) ? meta.genre : meta.genre ? [meta.genre] : [];
  if (genres.length === 0) {
    throw new Error(`Metadata for "${bookId}" has no genres`);
  }
  for (const g of genres) {
    if (!ALLOWED_GENRES.has(g)) {
      throw new Error(`Genre "${g}" is not in the audited genre taxonomy`);
    }
  }

  const genreCounts: Record<string, number> = {};
  for (const m of NOVELS_METADATA) {
    const list = Array.isArray(m.genre) ? m.genre : m.genre ? [m.genre] : [];
    for (const g of list) genreCounts[g] = (genreCounts[g] || 0) + 1;
  }
  const singletons = Object.entries(genreCounts).filter(([, c]) => c === 1);
  if (singletons.length > 0) {
    throw new Error(`Singleton genres detected in NOVELS_METADATA: ${JSON.stringify(singletons)}`);
  }

  const backgrounds = NOVEL_THEMES[bookId];
  if (!backgrounds || !backgrounds.default) {
    throw new Error(`Missing NOVEL_THEMES['${bookId}'] entry or default background`);
  }

  const VALID_ELEVENLABS_VOICE_ID = /^[A-Za-z0-9]{15,}$/;
  for (const [key, ch] of Object.entries(novelData.characters)) {
    if (ch.gender && ch.gender !== 'male' && ch.gender !== 'female') {
      throw new Error(`Character "${key}" has invalid gender "${ch.gender}"`);
    }
    if (!ch.voiceId || !VALID_ELEVENLABS_VOICE_ID.test(ch.voiceId)) {
      throw new Error(
        `Character "${key}" is missing a valid ElevenLabs voiceId (found "${ch.voiceId || ''}"). Run: npx tsx skills/import_book/scripts/assign_voices.ts ${bookId}`
      );
    }
    if (ch.voiceProvider && ch.voiceProvider !== 'ElevenLabs') {
      throw new Error(
        `Character "${key}" has unsupported voiceProvider "${ch.voiceProvider}" (expected "ElevenLabs")`
      );
    }
    if (!ch.voiceName || !ch.voiceName.trim()) {
      throw new Error(
        `Character "${key}" is missing voiceName (required so public Voice Library voices display human-readable names in the UI)`
      );
    }
  }

  const unabridgedTotal = validateEdition(
    'unabridged',
    novelData.chapters,
    novelData.characters,
    backgrounds
  );
  const abridgedTotal = validateEdition(
    'abridged',
    novelData.abridgedChapters,
    novelData.characters,
    backgrounds
  );

  // Editorial adaptation disclosure & distinct-abridged check
  const unabFirstLine = novelData.chapters[0]?.scenes?.[0]?.dialogue?.[0]?.text || '';
  const abrFirstLine = novelData.abridgedChapters[0]?.scenes?.[0]?.dialogue?.[0]?.text || '';
  const isEditorialAdaptation =
    /Editorial Note:/i.test(unabFirstLine) || /Editorial Note:/i.test(abrFirstLine);
  if (isEditorialAdaptation) {
    if (!/Editorial Note:/i.test(unabFirstLine)) {
      throw new Error(
        `Editorial adaptation "${bookId}" is missing "Editorial Note:" on unabridged Chapter 1, Scene 1, Line 1`
      );
    }
    if (!/Editorial Note:/i.test(abrFirstLine)) {
      throw new Error(
        `Editorial adaptation "${bookId}" is missing "Editorial Note:" on abridged Chapter 1, Scene 1, Line 1`
      );
    }
    if (novelData.chapters.length > 1 && abridgedTotal >= unabridgedTotal) {
      throw new Error(
        `Editorial adaptation "${bookId}" abridged edition (${abridgedTotal} dialogs) is not condensed relative to unabridged (${unabridgedTotal} dialogs)`
      );
    }
  }

  const recorded = NOVEL_PAGE_COUNTS[bookId];
  if (!recorded) {
    throw new Error(
      `Missing NOVEL_PAGE_COUNTS['${bookId}']. Expected { abridged: ${abridgedTotal}, unabridged: ${unabridgedTotal}, total: ${unabridgedTotal} }`
    );
  }
  if (recorded.abridged !== abridgedTotal || recorded.unabridged !== unabridgedTotal) {
    throw new Error(
      `Page count mismatch for "${bookId}": recorded=${JSON.stringify(recorded)}, computed={ abridged: ${abridgedTotal}, unabridged: ${unabridgedTotal} }`
    );
  }
  const expectedHashes = computeEditionStructureHashesFromChapters(
    bookId,
    novelData.chapters,
    novelData.abridgedChapters,
  );
  if (
    (expectedHashes.abridgedHash && recorded.abridgedHash !== expectedHashes.abridgedHash) ||
    (expectedHashes.unabridgedHash && recorded.unabridgedHash !== expectedHashes.unabridgedHash)
  ) {
    throw new Error(
      `Structure checksum mismatch for "${bookId}": recorded={ abridgedHash: ${recorded.abridgedHash}, unabridgedHash: ${recorded.unabridgedHash} }, computed=${JSON.stringify(expectedHashes)}. Run: npx tsx skills/import_book/scripts/update_structure_hashes.ts ${bookId}`
    );
  }

  const greatestBooksScore = getGreatestBooksScore(bookId);
  if (
    greatestBooksScore === null ||
    !Number.isInteger(greatestBooksScore) ||
    greatestBooksScore < 1 ||
    greatestBooksScore > 100
  ) {
    throw new Error(
      `Missing or invalid GREATEST_BOOKS_SCORES['${bookId}'] in src/data/greatestBooksScores.ts (expected integer 1–100, got ${String(greatestBooksScore)})`
    );
  }

  const shortOverview = NOVEL_SHORT_OVERVIEWS[bookId]?.trim();
  if (!shortOverview) {
    throw new Error(
      `Missing NOVEL_SHORT_OVERVIEWS['${bookId}'] in src/data/novelShortOverviews.ts (required: concise ~10–15 word premise without character/author names or edition boilerplate)`
    );
  }
  const overviewWords = shortOverview.split(/\s+/).length;
  if (overviewWords < 7 || overviewWords > 22) {
    throw new Error(
      `NOVEL_SHORT_OVERVIEWS['${bookId}'] has ${overviewWords} words (expected 7–22 words): "${shortOverview}"`
    );
  }
  if (/\b(pulitzer|nobel|hugo|nebula|adaptation|gutenberg|verbatim|unabridged)\b/i.test(shortOverview)) {
    throw new Error(
      `NOVEL_SHORT_OVERVIEWS['${bookId}'] contains award/edition boilerplate — write a pure high-concept premise: "${shortOverview}"`
    );
  }

  const authorScore = getGreatestAuthorScore(meta.author);
  const authorScoreLabel = authorScore !== null ? `${authorScore}/100` : 'unranked';

  console.log(
    `OK "${bookId}": unabridged=${unabridgedTotal} dialogs (${novelData.chapters.length} ch), abridged=${abridgedTotal} dialogs (${novelData.abridgedChapters.length} ch), characters=${Object.keys(novelData.characters).length}, bookScore=${greatestBooksScore}/100, authorScore=${authorScoreLabel}`
  );
}

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage: npx tsx skills/import_book/scripts/validate_book.ts <book-id|--all>');
    process.exit(1);
  }

  if (arg === '--all') {
    for (const meta of NOVELS_METADATA) {
      await validateBook(meta.id);
    }
    console.log(`ALL ${NOVELS_METADATA.length} BOOKS VALIDATED`);
  } else {
    await validateBook(arg);
  }
}

main().catch((err) => {
  console.error('Validation failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
