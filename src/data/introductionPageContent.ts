export interface WalkthroughOverlayStep {
  id: string;
  /** Timestamp in seconds where this explanation becomes active */
  startSec: number;
  /** Timestamp in seconds where this explanation ends */
  endSec: number;
  label: string;
  title: string;
  explanation: string;
  exampleTag: string;
  /** Hotspot position in percentage (0–100) over the 16:9 video frame */
  hotspot: {
    x: number;
    y: number;
    align: 'left' | 'right' | 'center';
  };
}

export interface VideoWalkthroughChapter {
  id: string;
  number: string;
  shortTitle: string;
  title: string;
  subtitle: string;
  exampleWork: string;
  videoSrc: string;
  posterSrc: string;
  fallbackImageSrc: string;
  highlights: string[];
  overlays: WalkthroughOverlayStep[];
}

export interface InteractiveSamplePassage {
  id: string;
  workTitle: string;
  author: string;
  category: 'Scripture' | 'Shakespeare' | 'Classic Novel';
  chapterLabel: string;
  sceneLabel: string;
  speaker: string;
  backdropSrc: string;
  originalText: string;
  parallelLabel: string;
  parallelText: string;
  parallelDir?: 'ltr' | 'rtl';
  glossary: Array<{
    word: string;
    partOfSpeech: string;
    definition: string;
  }>;
  castNote: string;
  openHref: string;
}

export interface ReaderFeaturePillar {
  id: string;
  number: string;
  title: string;
  tagline: string;
  description: string;
  exampleQuote: string;
  exampleSource: string;
  screenshotSrc: string;
  screenshotAlt: string;
  bullets: string[];
}

export interface FeaturedClassicEdition {
  id: string;
  title: string;
  author: string;
  era: string;
  category: 'The Bible' | 'Classic Literature';
  premise: string;
  coverSrc: string;
  href: string;
}

export interface IntroductionPageDocument {
  appName: string;
  eyebrow: string;
  headline: string;
  subheadline: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel: string;
  secondaryCtaHref: string;
  metrics: Array<{ value: string; label: string }>;
  videoWalkthroughs: VideoWalkthroughChapter[];
  interactiveSamples: InteractiveSamplePassage[];
  featurePillars: ReaderFeaturePillar[];
  featuredEditions: FeaturedClassicEdition[];
}

export const INTRODUCTION_PAGE_CONTENT: IntroductionPageDocument = {
  appName: 'Novel Navigator',
  eyebrow: 'Interactive Introduction · Scripture & Classic Literature',
  headline: 'Step inside the Bible and the world’s greatest classics.',
  subheadline:
    'Novel Navigator transforms unabridged scripture, epic poetry, Shakespearean drama, and timeless novels into an illustrated, full-cast reading room—complete with live word-by-word narration, parallel Modern English and original-language text, study companions, and offline reading.',
  primaryCtaLabel: 'Enter the Library',
  primaryCtaHref: '/',
  secondaryCtaLabel: 'Read Genesis Now',
  secondaryCtaHref: '/book/genesis',
  metrics: [
    { value: '340+', label: 'Scripture & classic literary works' },
    { value: '100%', label: 'Unabridged text preserved word for word' },
    { value: '16', label: 'Languages + original-script editions' },
    { value: '0', label: 'Ads, distractions, or required sign-ups' },
  ],
  videoWalkthroughs: [
    {
      id: 'library-discovery',
      number: '01',
      shortTitle: 'Library & Search',
      title: 'Browse Scripture & Classics, Flip Covers & Search Everything',
      subtitle:
        'Explore the library by genre, author, or acclaim, inspect inside-flap premises on cover cards, and jump directly to any verse, character, or quote with Universal Library Search.',
      exampleWork: 'Genesis · Psalms · Classic Archive',
      videoSrc: '/videos/intro/library-discovery.mp4',
      posterSrc: '/videos/intro/library-discovery-poster.jpg',
      fallbackImageSrc: '/images/intro/library-gallery.jpg',
      highlights: [
        'Switch instantly between Cards, List, and Flip Covers',
        'Filter by Genre, Author, Reading Status, or Acclaim',
        'Universal Search spans books, characters, passages & notes',
      ],
      overlays: [
        {
          id: 'lib-1',
          startSec: 0,
          endSec: 3.6,
          label: 'Step 1 · Curated Shelf',
          title: 'A Calm, Bookshop-Style Archive',
          explanation:
            'Every work—from Genesis and Psalms to Homer, Austen, and Dostoevsky—is organized with reading-time estimates, progress bars, and daily reading goals.',
          exampleTag: 'Library Landing',
          hotspot: { x: 24, y: 28, align: 'left' },
        },
        {
          id: 'lib-2',
          startSec: 3.6,
          endSec: 6.5,
          label: 'Step 2 · Visual Covers',
          title: 'Interactive Flip Covers & Filters',
          explanation:
            'Switch to Covers view to browse illustrated editions across genres. Hover or tap any cover to flip it and read its curated inside-flap premise.',
          exampleTag: 'Covers View',
          hotspot: { x: 76, y: 38, align: 'right' },
        },
        {
          id: 'lib-3',
          startSec: 6.5,
          endSec: 10.2,
          label: 'Step 3 · Universal Search',
          title: 'Find Any Verse, Character, or Quote',
          explanation:
            'Search across your entire library at once—typing "Genesis" surfaces the book, its chapters, characters, matching passages, and your saved highlights.',
          exampleTag: 'Search: "Genesis"',
          hotspot: { x: 50, y: 16, align: 'center' },
        },
        {
          id: 'lib-4',
          startSec: 10.2,
          endSec: 30,
          label: 'Step 4 · Title Page',
          title: 'Unabridged & Abridged Editions',
          explanation:
            'Each book’s Title Page lets you choose Unabridged or Abridged editions, pick Visual Stage or Book View, inspect Dramatis Personae, and jump straight into any chapter.',
          exampleTag: 'Book of Genesis',
          hotspot: { x: 58, y: 54, align: 'right' },
        },
      ],
    },
    {
      id: 'genesis-visual-stage',
      number: '02',
      shortTitle: 'Visual Stage & Book View',
      title: 'The Book of Genesis: Illustrated Stage to Continuous Book View',
      subtitle:
        'Experience Creation and the Garden of Eden framed by luminous scene artwork, step passage by passage with full-cast narration, and switch to continuous Book View whenever you prefer to scroll.',
      exampleWork: 'The Bible · Book of Genesis',
      videoSrc: '/videos/intro/genesis-visual-stage.mp4',
      posterSrc: '/videos/intro/genesis-visual-stage-poster.jpg',
      fallbackImageSrc: '/images/intro/genesis-visual-eden.jpg',
      highlights: [
        'Period-matched scene art shifts naturally with each chapter',
        'Exact King James scripture preserved word for word',
        'One-click switch between Visual Stage and Book View',
      ],
      overlays: [
        {
          id: 'gen-1',
          startSec: 0,
          endSec: 4.2,
          label: 'Step 1 · Illustrated Canvas',
          title: 'Genesis Chapter 1 on the Visual Stage',
          explanation:
            'Opening verses unfold against bespoke atmospheric artwork—"In the beginning God created the heaven and the earth"—with calm, high-contrast typography.',
          exampleTag: 'Genesis 1:1',
          hotspot: { x: 50, y: 46, align: 'center' },
        },
        {
          id: 'gen-2',
          startSec: 4.2,
          endSec: 8.8,
          label: 'Step 2 · Paced Progression',
          title: 'Step Through Voices, Immersive Highlighting & Audio',
          explanation:
            'Advance passage by passage—or turn on Auto-Next and Full-Cast Voice Narration with word-by-word Immersive spotlighting and subtle ambient soundscapes.',
          exampleTag: 'Let There Be Light',
          hotspot: { x: 50, y: 80, align: 'center' },
        },
        {
          id: 'gen-3',
          startSec: 8.8,
          endSec: 12.2,
          label: 'Step 3 · Scene Transitions',
          title: 'Seamless Shift into the Garden of Eden',
          explanation:
            'As the narrative moves from Creation to the Garden Eastward in Eden, the scene artwork, chapter tracker, and atmospheric mood transition automatically.',
          exampleTag: 'Genesis 2:8',
          hotspot: { x: 35, y: 24, align: 'left' },
        },
        {
          id: 'gen-4',
          startSec: 12.2,
          endSec: 30,
          label: 'Step 4 · Book View',
          title: 'Switch Instantly to Continuous Book View',
          explanation:
            'Click Stacked View / Book View in the top toolbar to read continuously like a printed page—tap Read Here on any verse to resume narration from that exact line.',
          exampleTag: 'Dual Reading Modes',
          hotspot: { x: 82, y: 12, align: 'right' },
        },
      ],
    },
    {
      id: 'hamlet-modern-english',
      number: '03',
      shortTitle: 'Modern English & 16 Languages',
      title: 'Shakespeare’s Hamlet: Parallel Modern English & Live Translation',
      subtitle:
        'Keep Shakespeare’s First Folio verse intact on stage while syncing a clear Modern English panel beside it—or translate any book and the entire interface into 16 languages.',
      exampleWork: 'William Shakespeare · Hamlet',
      videoSrc: '/videos/intro/hamlet-modern-english.mp4',
      posterSrc: '/videos/intro/hamlet-modern-english-poster.jpg',
      fallbackImageSrc: '/images/intro/hamlet-stage.jpg',
      highlights: [
        'Line-by-line synced Modern English companion for Shakespeare',
        '16 interface & live-translation languages including Greek, Hebrew, Arabic & Japanese',
        'Inline Original option compares translation against the author’s original text',
      ],
      overlays: [
        {
          id: 'ham-1',
          startSec: 0,
          endSec: 3.5,
          label: 'Step 1 · Original Verse',
          title: 'First Folio Dialogue on the Elsinore Stage',
          explanation:
            'Every line of Hamlet is presented verbatim with clear speaker attributions—Marcellus, Horatio, and Prince Hamlet—each cast with a distinct voice.',
          exampleTag: 'Hamlet · Act I',
          hotspot: { x: 36, y: 74, align: 'left' },
        },
        {
          id: 'ham-2',
          startSec: 3.5,
          endSec: 8.5,
          label: 'Step 2 · Synced Modern English',
          title: 'Clarify Archaic Phrasing Without Losing the Poetry',
          explanation:
            'The Modern English side panel stays locked in sync as you step through each beat, letting you toggle between This Passage and Full Scene at a glance.',
          exampleTag: 'Parallel Rendering',
          hotspot: { x: 82, y: 34, align: 'right' },
        },
        {
          id: 'ham-3',
          startSec: 8.5,
          endSec: 30,
          label: 'Step 3 · 16 Languages',
          title: 'Read & Translate Across 16 Global Languages',
          explanation:
            'Open the Language selector in the header to switch between English, Spanish, French, German, Italian, Portuguese, Russian, Ukrainian, Greek, Japanese, Chinese, Korean, Arabic, Hebrew, Aramaic, and Pali.',
          exampleTag: 'Multilingual Reader',
          hotspot: { x: 74, y: 16, align: 'right' },
        },
      ],
    },
    {
      id: 'study-and-offline',
      number: '04',
      shortTitle: 'Study Tools & Offline',
      title: 'Pride & Prejudice: Reader Settings, Companion & Offline Library',
      subtitle:
        'Customize typography, playback speed, and parchment or dark themes, consult the spoiler-aware Literary Companion, and download complete books for offline travel.',
      exampleWork: 'Jane Austen · Pride and Prejudice',
      videoSrc: '/videos/intro/study-and-offline.mp4',
      posterSrc: '/videos/intro/study-and-offline-poster.jpg',
      fallbackImageSrc: '/images/intro/pride-prejudice-stage.jpg',
      highlights: [
        'Spoiler-aware Literary Companion answers questions up to your current page',
        'Custom typography, reading speed (0.5x–2.5x), and parchment/dark themes',
        'Save full books and audio for offline reading on flights or commutes',
      ],
      overlays: [
        {
          id: 'std-1',
          startSec: 0,
          endSec: 3.5,
          label: 'Step 1 · Period Atmosphere',
          title: 'Regency Dialogue on a Tailored Stage',
          explanation:
            'Pride and Prejudice pairs Jane Austen’s exact 1813 prose with warm Regency staging, speaker labels, and tap-to-define vocabulary on any word.',
          exampleTag: 'Pride & Prejudice',
          hotspot: { x: 48, y: 66, align: 'center' },
        },
        {
          id: 'std-2',
          startSec: 3.5,
          endSec: 7.5,
          label: 'Step 2 · Reading Settings',
          title: 'Tailor Typography, Pacing & Soundscapes',
          explanation:
            'Fine-tune font family, text size, variable narration pacing, character voices, and independent music/soundscape volumes in Settings.',
          exampleTag: 'Personalization',
          hotspot: { x: 78, y: 22, align: 'right' },
        },
        {
          id: 'std-3',
          startSec: 7.5,
          endSec: 11.2,
          label: 'Step 3 · Literary Companion',
          title: 'Spoiler-Aware Study & Character Context',
          explanation:
            'Open the in-book Companion to ask about themes, historical context, or character motives—strictly bounded to the chapters you have already read.',
          exampleTag: 'Spoiler-Safe AI',
          hotspot: { x: 54, y: 20, align: 'center' },
        },
        {
          id: 'std-4',
          startSec: 11.2,
          endSec: 30,
          label: 'Step 4 · Offline Library',
          title: 'Download Books for Offline Reading',
          explanation:
            'Manage downloaded editions from the Offline Library modal so your scripture, novels, bookmarks, and highlights stay accessible even without Wi-Fi.',
          exampleTag: 'Offline Ready',
          hotspot: { x: 76, y: 18, align: 'right' },
        },
      ],
    },
  ],
  interactiveSamples: [
    {
      id: 'sample-genesis',
      workTitle: 'The Book of Genesis',
      author: 'King James Version · 1611',
      category: 'Scripture',
      chapterLabel: 'Chapter 1 · The Dawn of Creation',
      sceneLabel: 'Scene 1 · Let There Be Light',
      speaker: 'Narrator',
      backdropSrc: '/images/intro/genesis-visual-light.jpg',
      originalText:
        'In the beginning God created the heaven and the earth. And the earth was without form, and void; and darkness was upon the face of the deep.',
      parallelLabel: 'Original Biblical Hebrew (Masoretic)',
      parallelText:
        'בְּרֵאשִׁית בָּרָא אֱלֹהִים אֵת הַשָּׁמַיִם וְאֵת הָאָרֶץ׃ וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ וְחֹשֶׁךְ עַל־פְּנֵי תְהוֹם',
      parallelDir: 'rtl',
      glossary: [
        {
          word: 'void',
          partOfSpeech: 'adjective',
          definition:
            'Empty and uninhabited; paired with "without form" to render the Hebrew tohu va-bohu—primordial unformed stillness before order.',
        },
        {
          word: 'deep',
          partOfSpeech: 'noun',
          definition:
            'The primordial abyssal waters (Hebrew tehom) covering the earth prior to the separation of sea and sky.',
        },
      ],
      castNote: 'Full-cast narration distinguishes the solemn Narrator from spoken Creation declarations.',
      openHref: '/book/genesis',
    },
    {
      id: 'sample-hamlet',
      workTitle: 'Hamlet',
      author: 'William Shakespeare · 1603',
      category: 'Shakespeare',
      chapterLabel: 'Act I · Freezing Battlements of Elsinore',
      sceneLabel: 'Scene 5 · Horatio & the Prince',
      speaker: 'Prince Hamlet',
      backdropSrc: '/images/intro/hamlet-stage.jpg',
      originalText:
        'There are more things in heaven and earth, Horatio, than are dreamt of in your philosophy.',
      parallelLabel: 'Synced Modern English',
      parallelText:
        'There are far more mysteries in heaven and earth, Horatio, than your natural philosophy can ever imagine.',
      parallelDir: 'ltr',
      glossary: [
        {
          word: 'philosophy',
          partOfSpeech: 'noun',
          definition:
            'In Elizabethan usage, natural philosophy—the entire body of scholarly science and rational inquiry studied at Wittenberg.',
        },
        {
          word: 'dreamt',
          partOfSpeech: 'verb',
          definition:
            'Conceived or accounted for in thought; Hamlet gently challenges Horatio’s scholarly skepticism after seeing the Ghost.',
        },
      ],
      castNote: 'Toggle the Modern English panel beside any Shakespeare play without altering a syllable of the original verse.',
      openHref: '/book/hamlet',
    },
    {
      id: 'sample-pride',
      workTitle: 'Pride and Prejudice',
      author: 'Jane Austen · 1813',
      category: 'Classic Novel',
      chapterLabel: 'Chapter 1 · Longbourn & Meryton',
      sceneLabel: 'Scene 1 · A Truth Universally Acknowledged',
      speaker: 'Narrator',
      backdropSrc: '/images/intro/pride-prejudice-stage.jpg',
      originalText:
        'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.',
      parallelLabel: 'Spanish Live Translation (ES)',
      parallelText:
        'Es una verdad mundialmente reconocida que un hombre soltero, poseedor de una gran fortuna, necesita una esposa.',
      parallelDir: 'ltr',
      glossary: [
        {
          word: 'acknowledged',
          partOfSpeech: 'adjective',
          definition:
            'Accepted as self-evident—used here with Austen’s signature dry irony to lampoon Regency marriage-market assumptions.',
        },
        {
          word: 'fortune',
          partOfSpeech: 'noun',
          definition:
            'Inherited estate and annual income (measured in pounds per year), the central social barometer of rural gentry.',
        },
      ],
      castNote: 'Dramatis Personae and Relationship Maps track the Bennet family, Bingleys, and Darcys as the plot unfolds.',
      openHref: '/book/pride-prejudice',
    },
  ],
  featurePillars: [
    {
      id: 'pillar-visual-stage',
      number: '01',
      title: 'Two Ways to Read Every Classic',
      tagline: 'Visual Stage & Continuous Book View',
      description:
        'Immerse yourself in illustrated scene canvases—from the rivers of Eden in Genesis to candlelit Regency parlors—or switch to continuous Book View for rapid scrolling and focused long-form reading.',
      exampleQuote: '“And the LORD God planted a garden eastward in Eden; and there he put the man whom he had formed.”',
      exampleSource: 'Genesis 2:8 · Visual Stage',
      screenshotSrc: '/images/intro/genesis-visual-eden.jpg',
      screenshotAlt: 'Genesis Chapter 1 Scene 4 The Garden Eastward in Eden in Visual Stage',
      bullets: [
        'Independent progress tracking for both Unabridged and Abridged editions',
        'Quick Jump across chapters, scenes, bookmarks, and speaker filters',
        'Distraction-free Fullscreen mode with Parchment and Dark Walnut themes',
      ],
    },
    {
      id: 'pillar-audio-immersive',
      number: '02',
      title: 'Full-Cast Voices & Live Word Highlighting',
      tagline: 'Audio Narration, Immersive Reader & Soundscapes',
      description:
        'Listen as narrators and characters speak with distinct voices while each word illuminates in real time. Layer gentle rain, hearth fire, or subtle thematic music beneath the prose with independent volume sliders.',
      exampleQuote: '“And God said, Let there be light: and there was light.”',
      exampleSource: 'Genesis 1:3 · Immersive Read-Along',
      screenshotSrc: '/images/intro/genesis-visual-light.jpg',
      screenshotAlt: 'Genesis Creation scene with luminous dawn artwork and audio controls',
      bullets: [
        'Adjustable playback speed from 0.5x to 2.5x with dynamic variable pacing',
        'Tap Read Here on any line in Book View to begin narration immediately',
        'Works seamlessly across English, translated prose, RTL Hebrew/Arabic, and CJK',
      ],
    },
    {
      id: 'pillar-languages-modern',
      number: '03',
      title: '16 Languages, Original Scripts & Modern English',
      tagline: 'Multilingual & Parallel Reading',
      description:
        'Read Shakespeare alongside synced Modern English, study Genesis with Biblical Hebrew inline, or switch the interface and live book translation across 16 languages.',
      exampleQuote: '“O, farewell, honest soldier: Who hath relieved you?” ↔ “Oh, goodbye, honest soldier: who relieved you?”',
      exampleSource: 'Hamlet · Act I, Scene 1',
      screenshotSrc: '/images/intro/hamlet-stage.jpg',
      screenshotAlt: 'Hamlet Visual Stage with synced Modern English side panel',
      bullets: [
        'Side-by-side Modern English panel synced passage by passage',
        'Live translation in 16 languages with Inline Original comparison',
        'Original-language text for classic works authored in Hebrew, Greek, French & more',
      ],
    },
    {
      id: 'pillar-study-discovery',
      number: '04',
      title: 'Universal Search, Companion & Offline Library',
      tagline: 'Built for Deep Study & Everyday Reading',
      description:
        'Search across every book, character, chapter, passage, and saved note at once. Ask the spoiler-aware Literary Companion about the scene on screen, build a personal vocabulary list, and download books for offline travel.',
      exampleQuote: '“I could easily forgive his pride, if he had not mortified mine.”',
      exampleSource: 'Pride and Prejudice · Study & Annotations',
      screenshotSrc: '/images/intro/library-search.jpg',
      screenshotAlt: 'Universal Library Search modal across books, characters, and passages',
      bullets: [
        'Dramatis Personae & interactive Relationship Maps for every major work',
        'Tap any word for a context-aware definition and save it to Vocabulary Builder',
        'Session Goal timers, reading streaks, cloud sync, and offline book downloads',
      ],
    },
  ],
  featuredEditions: [
    {
      id: 'genesis',
      title: 'Genesis',
      author: 'King James Version',
      era: 'Scripture · Creation & Patriarchs',
      category: 'The Bible',
      premise:
        'From the first dawn of Creation and the rivers of Eden to Noah’s Ark and Joseph in Egypt—staged with luminous artwork and original Hebrew text.',
      coverSrc: '/images/intro/genesis-book-menu.jpg',
      href: '/book/genesis',
    },
    {
      id: 'book-of-psalms',
      title: 'The Book of Psalms',
      author: 'King David & Asaph',
      era: 'Scripture · Sacred Poetry',
      category: 'The Bible',
      premise:
        '150 timeless hymns of solace, lament, and praise—ideal for calm evening listening with full-cast narration and ambient soundscapes.',
      coverSrc: '/images/covers/book-of-psalms.jpg',
      href: '/book/book-of-psalms',
    },
    {
      id: 'job',
      title: 'The Book of Job',
      author: 'Wisdom Literature (KJV)',
      era: 'Scripture · Poetic Drama',
      category: 'The Bible',
      premise:
        'A towering philosophical dialogue on suffering, faithfulness, and the voice answering from the whirlwind.',
      coverSrc: '/images/covers/job.jpg',
      href: '/book/job',
    },
    {
      id: 'ecclesiastes',
      title: 'Ecclesiastes',
      author: 'Qoheleth (KJV)',
      era: 'Scripture · Wisdom',
      category: 'The Bible',
      premise:
        '“To every thing there is a season”—a meditative reflection on time, labor, and joy under the sun.',
      coverSrc: '/images/covers/ecclesiastes.jpg',
      href: '/book/ecclesiastes',
    },
    {
      id: 'the-iliad',
      title: 'The Iliad',
      author: 'Homer',
      era: '800 BCE · Ancient Epic',
      category: 'Classic Literature',
      premise:
        'The wrath of Achilles and the fate of Troy, brought to life with cast guides, relationship maps, and dramatic narration.',
      coverSrc: '/images/covers/the-iliad.jpg',
      href: '/book/the-iliad',
    },
    {
      id: 'divine-comedy',
      title: 'The Divine Comedy',
      author: 'Dante Alighieri',
      era: '1320 · Epic Poetry',
      category: 'Classic Literature',
      premise:
        'Journey with Virgil and Beatrice through Inferno, Purgatorio, and Paradiso with spoiler-safe historical context at every canto.',
      coverSrc: '/images/covers/divine-comedy.jpg',
      href: '/book/divine-comedy',
    },
    {
      id: 'crime-punishment',
      title: 'Crime and Punishment',
      author: 'Fyodor Dostoevsky',
      era: '1866 · Psychological Novel',
      category: 'Classic Literature',
      premise:
        'Follow Raskolnikov through St. Petersburg’s alleys with character voice casting and instant Dramatis Personae reminders.',
      coverSrc: '/images/covers/crime-punishment.jpg',
      href: '/book/crime-punishment',
    },
    {
      id: 'war-and-peace',
      title: 'War and Peace',
      author: 'Leo Tolstoy',
      era: '1869 · Historical Epic',
      category: 'Classic Literature',
      premise:
        'Navigate Tolstoy’s grand cast effortlessly with Relationship Maps, Book View, and independent Abridged & Unabridged progress.',
      coverSrc: '/images/covers/war-and-peace.jpg',
      href: '/book/war-and-peace',
    },
  ],
};
