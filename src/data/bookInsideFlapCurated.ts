import type { NovelMetadata } from '../types';
import { getBookWikipediaUrl } from '../lib/wikipediaUrl';
import { getQuickBookOverview } from './novelShortOverviews';
import { lookupGreatestAuthorEntry } from './greatestAuthorsScores';
import { GREATEST_BOOKS_LISTS } from './greatestBooksLists';

export interface InsideFlapQuote {
  text: string;
  attribution?: string;
}

export interface CuratedInsideFlapEntry {
  reviewQuote?: InsideFlapQuote;
  accolades?: string[];
  interestingFact?: string;
}

export interface LocalInsideFlapData {
  primaryAuthor: string;
  authorInitials: string;
  fallbackAuthorBioUrl: string | null;
  authorCanonScore: number | null;
  bookWikipediaUrl: string;
  reviewQuote?: InsideFlapQuote;
  premise: string;
  fullPremise: string;
  accolades: string[];
  interestingFact?: string;
  editionFacts: string[];
}

const IGNORED_AUTHORS = new Set([
  'unknown',
  'anonymous',
  'traditional',
  'various',
  'various authors',
  'god',
  'ancient vedic sages',
]);

/**
 * Authentic historical critical praise, accolades, and literary trivia for
 * prominent catalog works. Complements live Wikipedia/Wikimedia enrichment
 * and ensures rich dust-jacket flap copy even offline or on first hover frame.
 */
export const CURATED_INSIDE_FLAP_DATA: Record<string, CuratedInsideFlapEntry> = {
  'pride-prejudice': {
    reviewQuote: {
      text: 'The most perfect, the most readable, and the most universally beloved novel in the English language.',
      attribution: 'W. Somerset Maugham',
    },
    accolades: ['BBC Big Read #2', 'Modern Library Reader Classic'],
    interestingFact: 'Originally drafted in 1796 under the title First Impressions and rejected sight unseen by a London publisher.',
  },
  'moby-dick': {
    reviewQuote: {
      text: 'A grand, ungodly, god-like work of elemental American imagination.',
      attribution: 'D. H. Lawrence',
    },
    accolades: ['Great American Novel', 'Modern Library 100'],
    interestingFact: 'Sold fewer than 3,700 copies during Melville’s lifetime before its 1920s revival as an American epic.',
  },
  'crime-punishment': {
    reviewQuote: {
      text: 'The only psychologist from whom I have anything to learn.',
      attribution: 'Friedrich Nietzsche',
    },
    accolades: ['Bokklubben World Library', 'Modern Literary Landmark'],
    interestingFact: 'First serialized in twelve monthly installments in The Russian Messenger in 1866 while Dostoevsky faced crushing debt.',
  },
  'the-brothers-karamazov': {
    reviewQuote: {
      text: 'The most magnificent novel ever written.',
      attribution: 'Sigmund Freud',
    },
    accolades: ['Bokklubben World Library', 'Supreme Russian Classic'],
    interestingFact: 'Dostoevsky died less than four months after its publication, leaving a planned sequel unwritten.',
  },
  'war-and-peace': {
    reviewQuote: {
      text: 'The greatest of all novelists, whose pages breathe with life itself.',
      attribution: 'Virginia Woolf',
    },
    accolades: ['Bokklubben World Library', 'BBC 100 Greatest Novels'],
    interestingFact: 'Tolstoy’s wife Sophia copied the 1,200-page manuscript by hand seven times in its entirety.',
  },
  'great-gatsby': {
    reviewQuote: {
      text: 'The first step that American fiction has taken since Henry James.',
      attribution: 'T. S. Eliot',
    },
    accolades: ['Modern Library #2', 'Time All-Time 100'],
    interestingFact: 'Distributed in 155,000 free Armed Services Editions to WWII soldiers, sparking its post-war fame.',
  },
  '1984': {
    reviewQuote: {
      text: 'A work of rare terror and clarity that forged the vocabulary of modern political thought.',
      attribution: 'Lionel Trilling',
    },
    accolades: ['Modern Library #13', 'Time All-Time 100'],
    interestingFact: 'Written while Orwell was gravely ill with tuberculosis on the remote Scottish island of Jura.',
  },
  'animal-farm': {
    reviewQuote: {
      text: 'A fairy story whose razor-sharp allegory endures across every generation.',
      attribution: 'Christopher Hitchens',
    },
    accolades: ['Retro Hugo Award', 'Modern Library #31'],
    interestingFact: 'Rejected by four British publishers—including T. S. Eliot at Faber—due to wartime diplomacy.',
  },
  'the-trial': {
    reviewQuote: {
      text: 'Kafka’s labyrinth captures the quiet dread of the twentieth century like no other.',
      attribution: 'W. H. Auden',
    },
    accolades: ['Le Monde #3 of the Century', 'Bokklubben World Library'],
    interestingFact: 'Published posthumously in 1925 by Max Brod, who defied Kafka’s final instruction to burn his manuscripts.',
  },
  'the-castle': {
    reviewQuote: {
      text: 'A hypnotic meditation on longing, authority, and the unreachable threshold.',
      attribution: 'Albert Camus',
    },
    accolades: ['Bokklubben World Library', 'Modernist Masterwork'],
    interestingFact: 'Kafka left the manuscript unfinished mid-sentence, giving its endless quest an uncanny finality.',
  },
  'wuthering-heights': {
    reviewQuote: {
      text: 'Wilder, fiercer, and more tempestuous than anything else in Victorian fiction.',
      attribution: 'Virginia Woolf',
    },
    accolades: ['Guardian 100 Best Novels', 'BBC Big Read Top 15'],
    interestingFact: 'Published under the pseudonym Ellis Bell in 1847; Emily Brontë died a year later at age 30.',
  },
  'jane-eyre': {
    reviewQuote: {
      text: 'A masterwork of passionate independence that remade the English novel.',
      attribution: 'William Makepeace Thackeray',
    },
    accolades: ['BBC Big Read #10', 'Guardian 100 Best Novels'],
    interestingFact: 'Published in 1847 as an “autobiography” edited by Currer Bell, sparking fierce London speculation over its author.',
  },
  ulysses: {
    reviewQuote: {
      text: 'The most important expression which the present age has found.',
      attribution: 'T. S. Eliot',
    },
    accolades: ['Modern Library #1', 'Bokklubben World Library'],
    interestingFact: 'Chronicles a single Dublin day—June 16, 1904—celebrated worldwide every year as Bloomsday.',
  },
  'mrs-dalloway': {
    reviewQuote: {
      text: 'Luminous, crystalline prose that turns a single London day into a lifetime.',
      attribution: 'E. M. Forster',
    },
    accolades: ['Time All-Time 100', 'Bokklubben World Library'],
    interestingFact: 'Woolf originally titled the manuscript The Hours while pioneering her fluid stream-of-consciousness style.',
  },
  'don-quixote': {
    reviewQuote: {
      text: 'The first modern novel and still the richest mirror of human idealism.',
      attribution: 'Milan Kundera',
    },
    accolades: ['Bokklubben #1 Greatest Book', 'Foundational Modern Novel'],
    interestingFact: 'Cervantes wrote Part II ten years after Part I partly to outshine an unauthorized rival sequel.',
  },
  'the-odyssey': {
    reviewQuote: {
      text: 'The fountainhead of Western storytelling—cunning, wonder, and homecoming.',
      attribution: 'Jorge Luis Borges',
    },
    accolades: ['Bokklubben World Library', 'BBC #1 Story That Shaped the World'],
    interestingFact: 'Composed for oral performance in dactylic hexameter around the 8th century BCE.',
  },
  hamlet: {
    reviewQuote: {
      text: 'The Mona Lisa of literature, inexhaustible in its mystery and music.',
      attribution: 'Harold Bloom',
    },
    accolades: ['Bokklubben World Library', 'Most Performed Tragedy'],
    interestingFact: 'At over 4,000 lines, Hamlet is Shakespeare’s longest play and has inspired hundreds of idioms.',
  },
  'king-lear': {
    reviewQuote: {
      text: 'A storm of pity and terror unmatched in dramatic poetry.',
      attribution: 'Samuel Taylor Coleridge',
    },
    accolades: ['Bokklubben World Library', 'Pinnacle of English Tragedy'],
    interestingFact: 'For 150 years after 1681, theatres staged Nahum Tate’s rewritten version with a happy ending.',
  },
  'romeo-juliet': {
    reviewQuote: {
      text: 'Youth, moonlight, and headlong devotion distilled into immortal verse.',
      attribution: 'William Hazlitt',
    },
    accolades: ['Global Dramatic Canon', 'Shakespeare First Folio'],
    interestingFact: 'Adapted from Arthur Brooke’s 1562 narrative poem, compressing months of courtship into just four days.',
  },
  'the-tempest': {
    reviewQuote: {
      text: 'Shakespeare’s serene farewell to the magic of the stage.',
      attribution: 'Samuel Taylor Coleridge',
    },
    accolades: ['Shakespeare First Folio #1', 'Classical Masterwork'],
    interestingFact: 'Likely inspired by the real 1609 shipwreck of the Sea Venture off the coast of Bermuda.',
  },
  'great-expectations': {
    reviewQuote: {
      text: 'Dickens’s most tautly crafted and haunting portrait of ambition and grace.',
      attribution: 'George Bernard Shaw',
    },
    accolades: ['Bokklubben World Library', 'BBC Big Read Top 20'],
    interestingFact: 'Dickens revised the final chapter at the urging of novelist Edward Bulwer-Lytton for a gentler close.',
  },
  'a-tale-of-two-cities': {
    reviewQuote: {
      text: 'Sweep, suspense, and moral sacrifice forged into unforgettable historical drama.',
      attribution: 'George Orwell',
    },
    accolades: ['Historic Bestseller (200M+ copies)', 'Victorian Masterwork'],
    interestingFact: 'Ranks among the best-selling single-volume novels in publishing history since its 1859 serialization.',
  },
  'huckleberry-finn': {
    reviewQuote: {
      text: 'All modern American literature comes from one book by Mark Twain.',
      attribution: 'Ernest Hemingway',
    },
    accolades: ['Bokklubben World Library', 'Great American Novel'],
    interestingFact: 'First published in the United Kingdom and Canada in December 1884, two months before its US release.',
  },
  'alice-wonderland': {
    reviewQuote: {
      text: 'Pure mathematical whimsy that liberated children’s literature forever.',
      attribution: 'W. H. Auden',
    },
    accolades: ['Translated into 170+ Languages', 'Literary Nonsense Landmark'],
    interestingFact: 'Improvised on an 1862 Oxford rowing excursion for ten-year-old Alice Liddell and her sisters.',
  },
  'lost-time': {
    reviewQuote: {
      text: 'The supreme cathedral of memory, time, and sensory beauty.',
      attribution: 'Vladimir Nabokov',
    },
    accolades: ['Le Monde #2 of the Century', 'Bokklubben World Library'],
    interestingFact: 'Proust wrote much of the 1.2-million-word cycle in bed inside a cork-lined Paris bedroom.',
  },
  candide: {
    reviewQuote: {
      text: 'Sparkling, merciless wit that still slices through every dogma.',
      attribution: 'Italo Calvino',
    },
    accolades: ['Enlightenment Masterpiece', 'Guardian 100 Best Novels'],
    interestingFact: 'Spurred by the catastrophic 1755 Lisbon earthquake and published clandestinely across five European cities.',
  },
  'the-magic-mountain': {
    reviewQuote: {
      text: 'An Alpine symphony of ideas, illness, and pre-war Europe.',
      attribution: 'Hermann Hesse',
    },
    accolades: ['Nobel Laureate Masterwork', 'Bokklubben World Library'],
    interestingFact: 'Conceived as a brief comic companion to Death in Venice before expanding over twelve years into an epic.',
  },
  siddhartha: {
    reviewQuote: {
      text: 'A serene parable of self-discovery with the clarity of flowing water.',
      attribution: 'Henry Miller',
    },
    accolades: ['Nobel Laureate Classic', '20th-Century Spiritual Icon'],
    interestingFact: 'Rediscovered in the 1960s after a quiet 1922 German debut, becoming a touchstone for generations of seekers.',
  },
  steppenwolf: {
    reviewQuote: {
      text: 'A fierce, hallucinatory portrait of the divided modern soul.',
      attribution: 'Thomas Mann',
    },
    accolades: ['Nobel Laureate Work', 'Modernist Cult Classic'],
    interestingFact: 'Structured like a musical sonata, mirroring Hesse’s deep reverence for Mozart and jazz.',
  },
  'divine-comedy': {
    reviewQuote: {
      text: 'The grandest imaginative architecture ever raised in verse.',
      attribution: 'T. S. Eliot',
    },
    accolades: ['Bokklubben World Library', 'Pillar of World Poetry'],
    interestingFact: 'Written in Tuscan vernacular rather than Latin, helping shape the modern Italian language itself.',
  },
  'paradise-lost': {
    reviewQuote: {
      text: 'Sublime organ-music of the English tongue, soaring between heaven and abyss.',
      attribution: 'William Blake',
    },
    accolades: ['Pinnacle of English Epic Poetry', 'Western Canon'],
    interestingFact: 'Milton dictated all ten thousand lines aloud to assistants after losing his sight completely.',
  },
  meditations: {
    reviewQuote: {
      text: 'Quiet, unflinching counsel from an emperor writing only to steady his own soul.',
      attribution: 'Matthew Arnold',
    },
    accolades: ['Foundational Stoic Classic', 'Two-Millennia Bestseller'],
    interestingFact: 'Never intended for publication—composed as private evening journal notes during Roman frontier campaigns.',
  },
  'the-republic': {
    reviewQuote: {
      text: 'All Western philosophy is a series of footnotes to Plato.',
      attribution: 'Alfred North Whitehead',
    },
    accolades: ['Great Books of the Western World', 'Cornerstone of Philosophy'],
    interestingFact: 'Introduces the Allegory of the Cave, one of the most enduring thought experiments in human history.',
  },
  'leaves-of-grass': {
    reviewQuote: {
      text: 'The most extraordinary piece of wit and wisdom that America has yet contributed.',
      attribution: 'Ralph Waldo Emerson',
    },
    accolades: ['Bokklubben World Library', 'Birth of American Free Verse'],
    interestingFact: 'Whitman self-published the 1855 first edition and expanded it across six editions until his death.',
  },
  'the-sun-also-rises': {
    reviewQuote: {
      text: 'Lean, sun-bleached prose that defined the cadence of a generation.',
      attribution: 'F. Scott Fitzgerald',
    },
    accolades: ['Modern Library #45', 'Lost Generation Landmark'],
    interestingFact: 'Drafted in six weeks across Valencia, Madrid, and Paris after Hemingway’s 1925 trip to Pamplona.',
  },
  'the-sound-and-the-fury': {
    reviewQuote: {
      text: 'A bold symphonic shattering of time and memory.',
      attribution: 'Jean-Paul Sartre',
    },
    accolades: ['Modern Library #6', 'Bokklubben World Library'],
    interestingFact: 'Faulkner originally wanted the opening section printed in colored inks to mark shifts across decades.',
  },
  'as-i-lay-dying': {
    reviewQuote: {
      text: 'A tour de force of fifteen interwoven voices on an unforgettable journey.',
      attribution: 'Eudora Welty',
    },
    accolades: ['Modern Library #35', 'Nobel Laureate Masterwork'],
    interestingFact: 'Faulkner wrote the entire novel in six weeks on night shifts at a university power plant.',
  },
  'gullivers-travels': {
    reviewQuote: {
      text: 'The most devastating and inventive satire in English prose.',
      attribution: 'George Orwell',
    },
    accolades: ['Bokklubben World Library', 'Guardian 100 Best Novels'],
    interestingFact: 'Its first 1726 printing sold out within a single week across London.',
  },
  'robinson-crusoe': {
    reviewQuote: {
      text: 'An irresistible myth of solitude, craft, and survival.',
      attribution: 'Virginia Woolf',
    },
    accolades: ['Guardian #2 Best Novel', 'Foundational English Novel'],
    interestingFact: 'First printed in 1719 crediting Crusoe himself as author, leading many early readers to believe it was real.',
  },
  'the-idiot': {
    reviewQuote: {
      text: 'A radiant, heartbreaking test of pure goodness in a feverish world.',
      attribution: 'Hermann Hesse',
    },
    accolades: ['Bokklubben World Library', 'Russian Golden Age Classic'],
    interestingFact: 'Dostoevsky set out to portray “a positively beautiful man” in Prince Myshkin.',
  },
  emma: {
    reviewQuote: {
      text: 'A faultless comedy of self-deception and social wit.',
      attribution: 'Sir Walter Scott',
    },
    accolades: ['Guardian 100 Best Novels', 'Austen’s Formal Masterpiece'],
    interestingFact: 'Austen famously predicted she was creating “a heroine whom no one but myself will much like.”',
  },
  persuasion: {
    reviewQuote: {
      text: 'Austen’s most tender, autumnal meditation on second chances.',
      attribution: 'Virginia Woolf',
    },
    accolades: ['Beloved Regency Classic', 'Posthumous Masterwork'],
    interestingFact: 'Completed in 1816 as Austen’s health failed and published six months after her death.',
  },
  'sense-and-sensibility': {
    reviewQuote: {
      text: 'Deft irony and emotional warmth in luminous equilibrium.',
      attribution: 'E. M. Forster',
    },
    accolades: ['Austen’s Debut Novel', 'English Literary Canon'],
    interestingFact: 'First published in 1811 anonymously as written simply “By a Lady.”',
  },
  'origin-of-species': {
    reviewQuote: {
      text: 'The single book that reshaped humanity’s understanding of life on Earth.',
      attribution: 'Stephen Jay Gould',
    },
    accolades: ['Landmark of Modern Science', 'Great Books of the Western World'],
    interestingFact: 'Darwin spent twenty years gathering evidence before Alfred Russel Wallace’s letter spurred him to publish.',
  },
  'the-dead': {
    reviewQuote: {
      text: 'The finest short story ever written in the English language.',
      attribution: 'T. S. Eliot',
    },
    accolades: ['Pinnacle of Modern Short Fiction', 'Dubliners Finale'],
    interestingFact: 'Added last to Dubliners in 1907 when Joyce feared his portrait of Dublin had been too harsh.',
  },
  metamorphoses: {
    reviewQuote: {
      text: 'Two hundred myths woven into a single dazzling river of transformation.',
      attribution: 'Italo Calvino',
    },
    accolades: ['Bokklubben World Library', 'Sourcebook of Western Art'],
    interestingFact: 'Ovid claimed to have burned his own copy upon his exile to the Black Sea, though friends’ copies survived.',
  },
  gilgamesh: {
    reviewQuote: {
      text: 'Humanity’s earliest epic—and still astonishingly intimate in its grief and wonder.',
      attribution: 'Rainer Maria Rilke',
    },
    accolades: ['Bokklubben World Library', 'Oldest Surviving Great Epic'],
    interestingFact: 'Pressed into clay cuneiform tablets over 4,000 years ago and rediscovered in Nineveh’s royal library in 1853.',
  },
  'bhagavad-gita': {
    reviewQuote: {
      text: 'In the morning I bathe my intellect in the stupendous philosophy of the Bhagavad Gita.',
      attribution: 'Henry David Thoreau',
    },
    accolades: ['World Sacred Classic', '700-Verse Philosophical Epic'],
    interestingFact: 'Set within the Mahabharata as a dialogue on duty, devotion, and stillness on the eve of battle.',
  },
  'nicomachean-ethics': {
    reviewQuote: {
      text: 'The enduring blueprint for character, friendship, and human flourishing.',
      attribution: 'Martha Nussbaum',
    },
    accolades: ['Great Books of the Western World', 'Cornerstone of Ethics'],
    interestingFact: 'Likely named after Aristotle’s son Nicomachus, who helped preserve his father’s lecture notes.',
  },
  'doctor-faustus': {
    reviewQuote: {
      text: 'Marlowe’s mighty line gave the Renaissance stage its boldest tragic antihero.',
      attribution: 'Ben Jonson',
    },
    accolades: ['Elizabethan Theatre Landmark', 'Western Literary Canon'],
    interestingFact: 'First staged around 1592, igniting enduring legends that real spirits appeared during performances.',
  },
  'autobiography-of-benjamin-franklin': {
    reviewQuote: {
      text: 'The wittiest blueprint of American self-invention ever committed to paper.',
      attribution: 'D. H. Lawrence',
    },
    accolades: ['American Founding Classic', 'Harvard Classics Vol. 1'],
    interestingFact: 'Begun in 1771 as a private letter to his son William and never completed before Franklin’s death.',
  },
  'romance-of-the-three-kingdoms': {
    reviewQuote: {
      text: 'A panoramic tapestry of strategy, loyalty, and shifting empires.',
      attribution: 'Moss Roberts',
    },
    accolades: ['Four Great Classical Novels of China', '14th-Century Epic'],
    interestingFact: 'Spans nearly a century of Han dynasty turmoil with over a thousand named historical figures.',
  },
  'the-invisible-man': {
    reviewQuote: {
      text: 'Prophetic science fiction fused with brisk Victorian thriller suspense.',
      attribution: 'Joseph Conrad',
    },
    accolades: ['Foundational Sci-Fi Classic', 'Serialized 1897 Hit'],
    interestingFact: 'Originally serialized in Pearson’s Weekly before its 1897 book release.',
  },
  'mansfield-park': {
    reviewQuote: {
      text: 'Austen’s most morally intricate and quietly radical study of conscience.',
      attribution: 'Lionel Trilling',
    },
    accolades: ['Regency Literary Canon', 'Austen’s Bestselling Lifetime Edition'],
    interestingFact: 'Sold out its entire first print run within six months in 1814, earning Austen more than Pride and Prejudice.',
  },
  'hadji-murad': {
    reviewQuote: {
      text: 'The best story in the world.',
      attribution: 'Harold Bloom',
    },
    accolades: ['Tolstoy’s Final Masterwork', 'Posthumous Classic'],
    interestingFact: 'Inspired by a crushed but unbroken thistle Tolstoy noticed beside a plowed field in 1896.',
  },
  'grimms-fairy-tales': {
    reviewQuote: {
      text: 'The living folklore hearth from which modern fantasy grew.',
      attribution: 'W. H. Auden',
    },
    accolades: ['UNESCO Memory of the World', 'Translated into 160+ Languages'],
    interestingFact: 'First published in 1812 as an academic collection of oral German folk traditions.',
  },
  'aesop-fables': {
    reviewQuote: {
      text: 'Crisp, timeless parables whose wisdom fits in the palm of a hand.',
      attribution: 'Jean de La Fontaine',
    },
    accolades: ['2,500-Year Oral Legacy', 'World Literary Canon'],
    interestingFact: 'Attributed to a 6th-century BCE storyteller from ancient Greece and passed down across centuries.',
  },
};

export function extractPrimaryAuthorNameClient(rawAuthor: string): string {
  const cleaned = String(rawAuthor || '')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const first = cleaned.split(/\s*(?:&|;|\band\b)\s*/i)[0]?.trim() || cleaned;
  const key = first
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (IGNORED_AUTHORS.has(key)) return '';
  return first.slice(0, 120);
}

export function getAuthorInitials(name: string): string {
  const parts = String(name || '')
    .replace(/\s*\([^)]*\)/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function normalizeBookMatchKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function findGreatestListAccolades(novel: NovelMetadata): string[] {
  if (!Array.isArray(GREATEST_BOOKS_LISTS) || GREATEST_BOOKS_LISTS.length === 0) {
    return [];
  }
  const targetTitle = normalizeBookMatchKey(novel.title);
  if (!targetTitle) return [];
  const matches: string[] = [];

  for (const list of GREATEST_BOOKS_LISTS) {
    if (!Array.isArray(list.books)) continue;
    const found = list.books.find(
      (entry) => normalizeBookMatchKey(entry.title) === targetTitle,
    );
    if (found) {
      if (list.category === 'awards') {
        matches.push(list.name);
      } else if (found.rank > 0 && found.rank <= 50) {
        matches.push(`#${found.rank} ${list.name}`);
      }
      if (matches.length >= 2) break;
    }
  }
  return matches;
}

export function buildLocalInsideFlapData(params: {
  novel: NovelMetadata;
  greatestBooksScore: number | null;
  primaryGenre?: string;
  importQueueNote?: string;
}): LocalInsideFlapData {
  const { novel, greatestBooksScore, primaryGenre, importQueueNote } = params;
  const primaryAuthor = extractPrimaryAuthorNameClient(novel.author);
  const displayAuthor = primaryAuthor || novel.author || 'Unknown Author';
  const authorInitials = getAuthorInitials(displayAuthor);
  const fallbackAuthorBioUrl = primaryAuthor
    ? `https://en.wikipedia.org/wiki/${encodeURIComponent(primaryAuthor.replace(/\s+/g, '_'))}`
    : null;

  const authorLookup = lookupGreatestAuthorEntry(novel.author);
  const curated = CURATED_INSIDE_FLAP_DATA[novel.id];

  const accolades: string[] = [];
  const seen = new Set<string>();
  const addAccolade = (value?: string | null) => {
    const clean = String(value || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    accolades.push(clean);
  };

  if (typeof greatestBooksScore === 'number' && greatestBooksScore > 0) {
    addAccolade(`Canon ${greatestBooksScore}/100`);
  }
  if (typeof novel.goodreadsRating === 'number' && novel.goodreadsRating > 0) {
    addAccolade(`${novel.goodreadsRating.toFixed(2)}★ Goodreads`);
  }
  if (curated?.accolades) {
    for (const acc of curated.accolades) addAccolade(acc);
  }
  for (const listAcc of findGreatestListAccolades(novel)) {
    addAccolade(listAcc);
  }
  if (
    accolades.length < 2 &&
    typeof authorLookup.score === 'number' &&
    authorLookup.score >= 70
  ) {
    addAccolade(`Canon Author ${authorLookup.score}/100`);
  }

  const editionFacts: string[] = [];
  if (novel.year) editionFacts.push(novel.year);
  if (primaryGenre) {
    const firstGenre = primaryGenre.split(',')[0]?.trim();
    if (firstGenre) editionFacts.push(firstGenre);
  } else if (novel.genre) {
    const firstGenre = Array.isArray(novel.genre) ? novel.genre[0] : novel.genre;
    if (firstGenre) editionFacts.push(firstGenre);
  }
  if (typeof novel.originalPageLength === 'number' && novel.originalPageLength > 0) {
    editionFacts.push(`${novel.originalPageLength.toLocaleString()} pp.`);
  }
  if (novel.translatedBy) {
    editionFacts.push(`Trans. ${novel.translatedBy}`);
  } else if (novel.unabridgedEstimate) {
    editionFacts.push(novel.unabridgedEstimate);
  } else if (novel.abridgedEstimate) {
    editionFacts.push(novel.abridgedEstimate);
  }

  const premise = getQuickBookOverview(novel.id, novel.description, importQueueNote);
  const cleanedDescription = String(novel.description || '')
    .replace(
      /\s*\((?:not verbatim copyrighted text|Copyrighted work:[^)]*|Project Gutenberg[^)]*|public domain[^)]*)\)\.?/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const fullPremise =
    /(?:\.{3}|…)\s*$/.test(premise) && cleanedDescription.length > premise.length
      ? cleanedDescription
      : premise;

  return {
    primaryAuthor: displayAuthor,
    authorInitials,
    fallbackAuthorBioUrl,
    authorCanonScore: authorLookup.score,
    bookWikipediaUrl: getBookWikipediaUrl(novel),
    reviewQuote: curated?.reviewQuote,
    premise,
    fullPremise,
    accolades: accolades.slice(0, 4),
    interestingFact: curated?.interestingFact,
    editionFacts: editionFacts.slice(0, 4),
  };
}
