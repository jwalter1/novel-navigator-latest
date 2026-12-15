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
  secondaryScreenshotSrc?: string;
  secondaryScreenshotAlt?: string;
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
  eyebrow: 'Interactive Introduction · 100+ Books FREE · Scripture & Classics',
  headline: 'Step inside the Bible and the world’s greatest classics.',
  subheadline:
    'Read 100+ unabridged classics and Scripture editions completely FREE—paired with illustrated Visual Stages, continuous Stacked Reading View, Character Dossiers & Relationship Maps, reading progress tracking & daily goals, live word-by-word narration, 16-language translation, and offline reading.',
  primaryCtaLabel: 'Enter the Library',
  primaryCtaHref: '/',
  secondaryCtaLabel: 'Read Genesis Now',
  secondaryCtaHref: '/book/genesis',
  metrics: [
    { value: '100+ FREE', label: 'Classic books & Scripture editions — 100% free' },
    { value: '100%', label: 'Unabridged text preserved word for word' },
    { value: '16', label: 'Languages + original-script editions' },
    { value: '0', label: 'Ads, paywalls, or required sign-ups' },
  ],
  videoWalkthroughs: [
    {
      id: 'stacked-continuous-reading',
      number: '01',
      shortTitle: 'Stacked Reading & Audio',
      title: 'Continuous Stacked Reading with Audio, Auto-Scroll, Companion & Cast Map',
      subtitle:
        'Listen to live multi-voice narration as passages flow continuously with Auto-Scroll and Auto-Next—then highlight a line, share a quote card, ask the AI Companion, click any character for their dossier, and explore the Relationship Map.',
      exampleWork: 'Pride and Prejudice · Audio',
      videoSrc: '/videos/intro/stacked-continuous-reading.mp4',
      posterSrc: '/videos/intro/stacked-continuous-reading-poster.jpg',
      fallbackImageSrc: '/images/intro/stacked-reading-view.jpg',
      highlights: [
        'Continuous Stacked View reading with live narration audio, Auto-Scroll, and Auto-Next',
        'One-tap passage Highlights, formatted Quote Share cards, and context-aware AI Companion',
        'Click any character portrait inline to open their Cast Dossier and Relationship Map',
      ],
      overlays: [
        {
          id: 'stk-1',
          startSec: 0,
          endSec: 5.6,
          label: 'Step 1 · Continuous Stacked Reading',
          title: 'Smooth Continuous Reading with Auto-Scroll & Auto-Next',
          explanation:
            'Read continuously in Light Mode Stacked View as passages flow cleanly down the page with Auto-Scroll and Auto-Next ready whenever you want hands-free pacing.',
          exampleTag: 'Auto-Scroll · Auto-Next',
          hotspot: { x: 48, y: 94, align: 'center' },
        },
        {
          id: 'stk-2',
          startSec: 5.6,
          endSec: 12.2,
          label: 'Step 2 · Highlight a Passage',
          title: 'Save Memorable Lines Directly in Stacked View',
          explanation:
            'Open the passage options menu on any line and click Highlight to mark favorite sentences in warm gold and save them to your personal study notebook.',
          exampleTag: 'Passage Highlight',
          hotspot: { x: 64, y: 28, align: 'right' },
        },
        {
          id: 'stk-3',
          startSec: 12.2,
          endSec: 18.4,
          label: 'Step 3 · Share Quote Card',
          title: 'Generate & Share a Formatted Literary Quote Card',
          explanation:
            'Turn any passage into a beautifully typeset quote card with book-cover wash styling—ready to download, copy, or share in one click.',
          exampleTag: 'Quote Share Card',
          hotspot: { x: 50, y: 50, align: 'center' },
        },
        {
          id: 'stk-4',
          startSec: 18.4,
          endSec: 28.4,
          label: 'Step 4 · AI Literary Companion',
          title: 'Ask Context-Aware Questions About Any Line',
          explanation:
            'Open Companion from the toolbar to ask about irony, themes, or historical context—grounded in the exact chapter and passage you are reading.',
          exampleTag: 'AI Companion',
          hotspot: { x: 50, y: 45, align: 'center' },
        },
        {
          id: 'stk-5',
          startSec: 28.4,
          endSec: 32.5,
          label: 'Step 5 · Click for Cast Dossier',
          title: 'Tap Any Character Badge Inline to Inspect Their Profile',
          explanation:
            'Click a speaker’s portrait right beside their dialogue to jump straight into their Dramatis Personae dossier—personality, relationships, and literary role.',
          exampleTag: 'Cast Dossier',
          hotspot: { x: 42, y: 42, align: 'left' },
        },
        {
          id: 'stk-6',
          startSec: 32.5,
          endSec: 47,
          label: 'Step 6 · Character Relationship Map',
          title: 'Explore Family, Romantic & Social Ties Visually',
          explanation:
            'Switch directly from any character dossier into the interactive Relationship Map to trace how every figure in the novel connects.',
          exampleTag: 'Relationship Map',
          hotspot: { x: 46, y: 54, align: 'center' },
        },
      ],
    },
    {
      id: 'library-discovery',
      number: '02',
      shortTitle: 'Flip Covers & Search',
      title: 'Interactive 3D Flip Covers, Library Filters & Universal Search',
      subtitle:
        'Browse illustrated covers in warm paper mode, hover any book to flip it over and inspect its curated inside-flap premise, and search across every book, verse, character, and note at once.',
      exampleWork: 'Genesis · Psalms · Classics',
      videoSrc: '/videos/intro/library-discovery.mp4',
      posterSrc: '/videos/intro/library-discovery-poster.jpg',
      fallbackImageSrc: '/images/intro/library-gallery.jpg',
      highlights: [
        'Hover or tap any cover in Covers view to flip it and read its inside-flap premise',
        'Switch freely between Cards, List, and Flip Covers with genre & author filters',
        'Universal Search spans titles, characters, chapters, passages, and saved notes',
      ],
      overlays: [
        {
          id: 'lib-1',
          startSec: 0,
          endSec: 2.6,
          label: 'Step 1 · Warm Paper Archive',
          title: 'Switch Instantly to Visual Covers View',
          explanation:
            'Every work—from Genesis and Psalms to Shakespeare, Homer, and Austen—sits on a calm parchment shelf with progress tracking and reading goals.',
          exampleTag: 'Library Landing',
          hotspot: { x: 88, y: 52, align: 'right' },
        },
        {
          id: 'lib-2',
          startSec: 2.6,
          endSec: 8.6,
          label: 'Step 2 · Interactive Flip Covers',
          title: 'Hover Any Cover to Read the Inside Flap',
          explanation:
            'Covers smoothly flip in 3D on hover or tap, revealing the curated literary premise, author details, and one-click edition actions without leaving the shelf.',
          exampleTag: '3D Flip Cover',
          hotspot: { x: 20, y: 68, align: 'left' },
        },
        {
          id: 'lib-3',
          startSec: 8.6,
          endSec: 12.6,
          label: 'Step 3 · Universal Search',
          title: 'Find Any Verse, Character, or Quote',
          explanation:
            'Type "Genesis" or any character name into Universal Library Search to jump directly to books, chapters, scenes, passages, or saved highlights.',
          exampleTag: 'Search: "Genesis"',
          hotspot: { x: 48, y: 14, align: 'center' },
        },
        {
          id: 'lib-4',
          startSec: 12.6,
          endSec: 30,
          label: 'Step 4 · Title Page',
          title: 'Choose Edition & Reading View',
          explanation:
            'Every Title Page lets you pick Unabridged or Abridged, launch Visual Stage or Stacked Reading View, and inspect Dramatis Personae or Relationship Maps.',
          exampleTag: 'Book of Genesis',
          hotspot: { x: 58, y: 56, align: 'right' },
        },
      ],
    },
    {
      id: 'genesis-visual-stage',
      number: '03',
      shortTitle: 'Stage & Stacked View',
      title: 'The Book of Genesis: Visual Stage & Stacked Reading View',
      subtitle:
        'Experience Creation and Eden on an illustrated Visual Stage, then switch with one click into continuous Stacked Reading View (Book View) to scroll smoothly through passages like a finely typeset book.',
      exampleWork: 'The Bible · Genesis',
      videoSrc: '/videos/intro/genesis-visual-stage.mp4',
      posterSrc: '/videos/intro/genesis-visual-stage-poster.jpg',
      fallbackImageSrc: '/images/intro/stacked-reading-view.jpg',
      highlights: [
        'Illustrated Visual Stage frames each verse with bespoke scene artwork',
        'One-click switch to Stacked Reading View for continuous book-style scrolling',
        'Keep your exact verse, speaker labels, and narration controls across both views',
      ],
      overlays: [
        {
          id: 'gen-1',
          startSec: 0,
          endSec: 4.0,
          label: 'Step 1 · Illustrated Visual Stage',
          title: 'Genesis Chapter 1 on the Visual Stage',
          explanation:
            '“In the beginning God created the heaven and the earth.” Every scene pairs verbatim scripture with atmospheric artwork and clear, calm typography.',
          exampleTag: 'Genesis 1:1',
          hotspot: { x: 50, y: 44, align: 'center' },
        },
        {
          id: 'gen-2',
          startSec: 4.0,
          endSec: 9.2,
          label: 'Step 2 · Scene Transitions',
          title: 'Flow Naturally Into the Garden of Eden',
          explanation:
            'Step verse by verse—or turn on Full-Cast Voice Narration and Auto-Next—as artwork shifts seamlessly from Creation’s first light into the rivers of Eden.',
          exampleTag: 'Genesis 2:8',
          hotspot: { x: 50, y: 82, align: 'center' },
        },
        {
          id: 'gen-3',
          startSec: 9.2,
          endSec: 13.5,
          label: 'Step 3 · Stacked Reading View',
          title: 'Switch to Continuous Stacked Reading View',
          explanation:
            'Click Stacked View in the top toolbar to read an entire scene as a continuous vertical scroll—ideal for skimming ahead, rereading, or long-form study.',
          exampleTag: 'Stacked View (Book View)',
          hotspot: { x: 86, y: 10, align: 'right' },
        },
        {
          id: 'gen-4',
          startSec: 13.5,
          endSec: 30,
          label: 'Step 4 · Scroll & Read Here',
          title: 'Tap Any Passage to Narrate, Highlight, or Explain',
          explanation:
            'Every passage row in Stacked Reading View keeps inline Read Here narration, highlights, bookmarks, and quick-explain tools right at your fingertips.',
          exampleTag: 'Continuous Study',
          hotspot: { x: 50, y: 54, align: 'center' },
        },
      ],
    },
    {
      id: 'hamlet-modern-english',
      number: '04',
      shortTitle: 'Modern English & 16 Langs',
      title: 'Shakespeare’s Hamlet: Elsinore Stage, Modern English & 16 Languages',
      subtitle:
        'Read Shakespeare’s original First Folio verse on the moonlit battlements of Elsinore alongside a synchronized Modern English panel—or switch across 16 languages including Greek.',
      exampleWork: 'Shakespeare · Hamlet',
      videoSrc: '/videos/intro/hamlet-modern-english.mp4',
      posterSrc: '/videos/intro/hamlet-modern-english-poster.jpg',
      fallbackImageSrc: '/images/intro/hamlet-stage.jpg',
      highlights: [
        'Atmospheric Elsinore stage paired with verbatim First Folio dialogue',
        'Line-by-line synced Modern English panel updates as you advance',
        '16 interface & live-translation languages including Greek, Hebrew, Arabic & Japanese',
      ],
      overlays: [
        {
          id: 'ham-1',
          startSec: 0,
          endSec: 4.0,
          label: 'Step 1 · Elsinore Stage',
          title: 'Original Shakespearean Verse in Context',
          explanation:
            'Watch the midnight watch at Elsinore unfold against moonlit battlements with distinct speaker attribution for Marcellus, Horatio, and Prince Hamlet.',
          exampleTag: 'Hamlet · Act I',
          hotspot: { x: 34, y: 52, align: 'left' },
        },
        {
          id: 'ham-2',
          startSec: 4.0,
          endSec: 9.8,
          label: 'Step 2 · Synced Modern English',
          title: 'Clarify Archaic Lines Without Losing the Poetry',
          explanation:
            'The Modern English companion stays locked in sync as you step through each beat, letting you switch between This Passage and Full Scene anytime.',
          exampleTag: 'Parallel Rendering',
          hotspot: { x: 84, y: 36, align: 'right' },
        },
        {
          id: 'ham-3',
          startSec: 9.8,
          endSec: 30,
          label: 'Step 3 · 16 Languages',
          title: 'Read & Translate Across 16 Global Languages',
          explanation:
            'Switch the interface and live book translation between English, Spanish, French, German, Italian, Portuguese, Russian, Ukrainian, Greek, Japanese, Chinese, Korean, Arabic, Hebrew, Aramaic, and Pali.',
          exampleTag: 'Multilingual + Greek',
          hotspot: { x: 82, y: 14, align: 'right' },
        },
      ],
    },
    {
      id: 'characters-dossier-and-map',
      number: '05',
      shortTitle: 'Dossier & Character Map',
      title: 'Character Dossier (Dramatis Personae) & Relationship Map',
      subtitle:
        'Never lose track of large casts in Shakespeare, Tolstoy, or scripture. Inspect full character dossiers—personality, significance, and voice casting—then explore the interactive Character Relationship Map.',
      exampleWork: 'Pride & Prejudice · Cast & Relationships',
      videoSrc: '/videos/intro/characters-dossier-and-map.mp4',
      posterSrc: '/videos/intro/characters-dossier-and-map-poster.jpg',
      fallbackImageSrc: '/images/intro/character-dossier.jpg',
      highlights: [
        'Dramatis Personae pairs illustrated character portraits with biographies, roles & voices',
        'Interactive Relationship Map visualizes family ties, romances, alliances & rivalries',
        'Jump smoothly between any portrait node on the map and its full Character Dossier',
      ],
      overlays: [
        {
          id: 'char-1',
          startSec: 0,
          endSec: 4.5,
          label: 'Step 1 · Open Dramatis Personae',
          title: 'Click Any Speaker Portrait Inline to Inspect the Cast',
          explanation:
            'Tap a character’s portrait directly beside their dialogue—or from the Title Page—to open the complete illustrated cast without leaving your chapter.',
          exampleTag: 'Pride & Prejudice Cast',
          hotspot: { x: 48, y: 76, align: 'center' },
        },
        {
          id: 'char-2',
          startSec: 4.5,
          endSec: 12.5,
          label: 'Step 2 · Illustrated Character Dossier',
          title: 'Deep Dossiers: Portrait, Personality & Literary Role',
          explanation:
            'Select Elizabeth Bennet, Mr. Darcy, or Mrs. Bennet to inspect their painted portrait, temperament, social connections, and literary significance.',
          exampleTag: 'Character Dossier',
          hotspot: { x: 64, y: 44, align: 'right' },
        },
        {
          id: 'char-3',
          startSec: 12.5,
          endSec: 22,
          label: 'Step 3 · Character Relationship Map',
          title: 'Interactive Visual Web of Every Connection',
          explanation:
            'Switch directly to the Relationship Map to see how characters connect across families, romances, and rivalries—click any portrait node to spotlight their ties.',
          exampleTag: 'Relationship Map',
          hotspot: { x: 50, y: 50, align: 'center' },
        },
      ],
    },
    {
      id: 'study-and-offline',
      number: '06',
      shortTitle: 'Companion & Offline',
      title: 'Pride & Prejudice: Pemberley Stage, Settings, Companion & Offline',
      subtitle:
        'Read Jane Austen in a sunlit Regency drawing room, tune typography and themes in Settings, ask the spoiler-aware Companion about the scene, and save books for offline travel.',
      exampleWork: 'Jane Austen · Pride & Prejudice',
      videoSrc: '/videos/intro/study-and-offline.mp4',
      posterSrc: '/videos/intro/study-and-offline-poster.jpg',
      fallbackImageSrc: '/images/intro/pride-prejudice-stage.jpg',
      highlights: [
        'Sunlit Regency staging paired with Austen’s exact 1813 prose',
        'Customize font family, speed (0.5x–2.5x), parchment/dark themes & soundscapes',
        'Download complete books for offline reading on flights or commutes',
      ],
      overlays: [
        {
          id: 'std-1',
          startSec: 0,
          endSec: 3.4,
          label: 'Step 1 · Pemberley Stage',
          title: 'Warm Regency Atmosphere in Light Mode',
          explanation:
            'Pride and Prejudice pairs Jane Austen’s iconic opening lines with luminous Georgian interiors, character labels, and tap-to-define vocabulary.',
          exampleTag: 'Pride & Prejudice',
          hotspot: { x: 48, y: 48, align: 'center' },
        },
        {
          id: 'std-2',
          startSec: 3.4,
          endSec: 7.4,
          label: 'Step 2 · Reader Settings',
          title: 'Tailor Typography, Pacing & Soundscapes',
          explanation:
            'Adjust serif/sans typography, Light Paper or Dark Walnut mode, variable narration pacing, character voices, and independent ambient audio sliders.',
          exampleTag: 'Personalization',
          hotspot: { x: 78, y: 24, align: 'right' },
        },
        {
          id: 'std-3',
          startSec: 7.4,
          endSec: 10.8,
          label: 'Step 3 · Literary Companion',
          title: 'Spoiler-Aware Study & Historical Context',
          explanation:
            'Ask the in-book Companion about themes, Regency etiquette, or character motives—strictly bounded to the chapters you have already read.',
          exampleTag: 'Spoiler-Safe AI',
          hotspot: { x: 54, y: 22, align: 'center' },
        },
        {
          id: 'std-4',
          startSec: 10.8,
          endSec: 30,
          label: 'Step 4 · Offline Library',
          title: 'Download Books for Offline Reading',
          explanation:
            'Save entire classics locally from the Offline Library modal so your books, bookmarks, and highlights remain ready even without Wi-Fi.',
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
      backdropSrc: '/images/intro/backdrops/genesis-eden.jpg',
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
      castNote:
        'Switch between Visual Stage and Stacked Reading View anytime—your verse, Hebrew original, and full-cast narration stay synced.',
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
      backdropSrc: '/images/intro/backdrops/hamlet-elsinore.jpg',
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
      castNote:
        'Explore the Dramatis Personae dossier and Relationship Map for Hamlet, Horatio, Ophelia, Claudius, and Gertrude mid-scene.',
      openHref: '/book/hamlet',
    },
    {
      id: 'sample-pride',
      workTitle: 'Pride and Prejudice',
      author: 'Jane Austen · 1813',
      category: 'Classic Novel',
      chapterLabel: 'Chapter 1 · Longbourn & Pemberley',
      sceneLabel: 'Scene 1 · A Truth Universally Acknowledged',
      speaker: 'Narrator',
      backdropSrc: '/images/intro/backdrops/pride-pemberley.jpg',
      originalText:
        'It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.',
      parallelLabel: 'Greek Live Translation (Ελληνικά)',
      parallelText:
        'Είναι μια αλήθεια παγκοσμίως αναγνωρισμένη ότι ένας ανύπαντρος άνδρας με μεγάλη περιουσία έχει ανάγκη από σύζυγο.',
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
      castNote:
        'Read in continuous Stacked Reading View or sunlit Pemberley Visual Stage, with live translation across 16 languages including Greek.',
      openHref: '/book/pride-prejudice',
    },
  ],
  featurePillars: [
    {
      id: 'pillar-stacked-view',
      number: '01',
      title: 'Stacked Reading View: Built for Deep, Continuous Reading',
      tagline: 'Book View & Instant Narration',
      description:
        'Prefer the effortless flow of a finely typeset book? Stacked Reading View presents an entire scene as a clean, scrollable parchment column with speaker badges, chapter progress, and one-tap Read Here narration on every single line.',
      exampleQuote:
        '“And the LORD God planted a garden eastward in Eden; and there he put the man whom he had formed.”',
      exampleSource: 'Genesis 2:8 · Stacked Reading View',
      screenshotSrc: '/images/intro/stacked-reading-view.jpg',
      screenshotAlt: 'Book of Genesis in Light Mode Stacked Reading View (Book View)',
      bullets: [
        'Scroll smoothly across verses and dialogue without clicking passage by passage',
        'Tap Read Here, Highlight, Bookmark, or Explain directly on any individual line',
        'Toggle between Stacked Reading View and Illustrated Visual Stage without losing your place',
      ],
    },
    {
      id: 'pillar-visual-stage',
      number: '02',
      title: 'Illustrated Visual Stage & Full-Cast Voices',
      tagline: 'Atmospheric Artwork, Immersive Read-Along & Soundscapes',
      description:
        'Step into luminous, period-matched scenes—from the rivers of Eden and Elsinore’s moonlit battlements to sunlit Regency drawing rooms—paired with distinct character voices, live word-by-word highlighting, and gentle ambient soundscapes.',
      exampleQuote:
        '“It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.”',
      exampleSource: 'Pride and Prejudice · Pemberley Visual Stage',
      screenshotSrc: '/images/intro/pride-prejudice-stage.jpg',
      screenshotAlt: 'Pride and Prejudice in Light Mode Visual Stage with sunlit Pemberley drawing room',
      bullets: [
        'Independent progress tracking for both Unabridged and Abridged editions',
        'Adjustable playback speed (0.5x–2.5x) with dynamic natural pausing',
        'Warm Light Paper mode by default, with one-click Dark Walnut mode for night reading',
      ],
    },
    {
      id: 'pillar-characters',
      number: '03',
      title: 'Character Dossiers & Interactive Relationship Maps',
      tagline: 'Dramatis Personae & Cast Network',
      description:
        'Keep complex casts effortlessly clear—whether tracking royal intrigue in Hamlet, aristocratic families in War and Peace, or generations in Genesis. Open rich Character Dossiers and explore every connection in the interactive Relationship Map.',
      exampleQuote:
        '“Good Hamlet, cast thy nighted colour off, and let thine eye look like a friend on Denmark.”',
      exampleSource: 'Hamlet · Dramatis Personae & Relationship Map',
      screenshotSrc: '/images/intro/character-dossier.jpg',
      screenshotAlt: 'Pride and Prejudice Dramatis Personae Character Dossier with illustrated portrait in Light Mode',
      secondaryScreenshotSrc: '/images/intro/relationship-map.jpg',
      secondaryScreenshotAlt: 'Pride and Prejudice interactive Character Relationship Map with populated character portraits in Light Mode',
      bullets: [
        'Full character dossiers with literary biography, personality, significance & voice cast',
        'Interactive Relationship Map visualizes family ties, alliances, and rivalries at a glance',
        'Click any character node on the map to jump straight into their dossier',
      ],
    },
    {
      id: 'pillar-languages-modern',
      number: '04',
      title: '16 Languages, Original Scripts & Synced Modern English',
      tagline: 'Multilingual & Parallel Reading',
      description:
        'Read Shakespeare’s First Folio verse beside a synchronized Modern English panel, compare Genesis against Biblical Hebrew, or switch the interface and live book translation across 16 languages including Greek.',
      exampleQuote:
        '“O, farewell, honest soldier: Who hath relieved you?” ↔ “Oh, goodbye, honest soldier: who relieved you?”',
      exampleSource: 'Hamlet · Elsinore Stage + Modern English',
      screenshotSrc: '/images/intro/hamlet-stage.jpg',
      screenshotAlt: 'Hamlet Visual Stage on Elsinore battlements with synced Modern English side panel in Light Mode',
      bullets: [
        'Side-by-side Modern English panel locked in sync passage by passage',
        'Live translation in 16 languages (including Greek, Hebrew, Spanish, French & Japanese)',
        'Inline Original option compares any translation against the author’s original text',
      ],
    },
    {
      id: 'pillar-discovery',
      number: '05',
      title: 'Interactive Flip Covers, Universal Search & Offline Library',
      tagline: 'Effortless Discovery & Travel-Ready Reading',
      description:
        'Hover or tap illustrated covers to flip them over and read curated inside-flap premises. Search across every book, character, chapter, verse, and saved note at once, and download complete editions for offline reading.',
      exampleQuote:
        '“The LORD is my shepherd; I shall not want.”',
      exampleSource: 'The Book of Psalms · Library & Offline Study',
      screenshotSrc: '/images/intro/library-gallery.jpg',
      screenshotAlt: 'Light Mode Library with interactive 3D Flip Covers revealing inside-flap premise',
      secondaryScreenshotSrc: '/images/intro/library-search.jpg',
      secondaryScreenshotAlt: 'Light Mode Universal Library Search across books, characters, and passages',
      bullets: [
        '3D Flip Covers reveal curated inside-flap premises and quick edition launchers',
        'Universal Search spans titles, characters, passages, highlights, and Companion chats',
        'Offline Library caches complete books, bookmarks, and progress for flights or commutes',
      ],
    },
    {
      id: 'pillar-progress-tracking',
      number: '06',
      title: 'Reading Progress Tracking, Daily Goals & Streaks',
      tagline: 'Page Goals, Reading Calendar Heatmap & Timeline',
      description:
        'Build a lasting reading habit with effortless progress tracking across every book and edition. Set daily page or minute targets, watch your streak grow on the visual calendar heatmap, and review your reading timeline and completion milestones at a glance.',
      exampleQuote:
        '“A lady’s imagination is very rapid; it jumps from admiration to love, from love to matrimony in a moment.”',
      exampleSource: 'Pride and Prejudice · Daily Goal & Progress Tracking',
      screenshotSrc: '/images/intro/progress-tracking.jpg',
      screenshotAlt: 'Light Mode Reading Goals, Streaks, and Progress Tracking dashboard in Novel Navigator',
      bullets: [
        'Track independent completion percentages and exact pages read for every book and edition',
        'Set flexible daily page or time goals with live streak counters and gentle milestone celebrations',
        'Visualize your consistency with the Reading Calendar Heatmap, Session Log, and Reading Timeline',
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
      coverSrc: '/images/intro/backdrops/genesis-eden.jpg',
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
        'Navigate Tolstoy’s grand cast effortlessly with Relationship Maps, Stacked Reading View, and independent Abridged & Unabridged progress.',
      coverSrc: '/images/covers/war-and-peace.jpg',
      href: '/book/war-and-peace',
    },
  ],
};
