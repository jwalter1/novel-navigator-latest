export interface FeatureWalkthrough {
  id: string;
  title: string;
  summary: string;
  steps: string[];
  tip?: string;
  keywords: string[];
}

export interface FeatureChapter {
  id: string;
  number: string;
  shortTitle: string;
  title: string;
  intro: string;
  features: FeatureWalkthrough[];
}

export interface KeyboardShortcutItem {
  keys: string[];
  action: string;
  context: string;
}

export interface QuickStartStep {
  number: string;
  title: string;
  description: string;
  targetSectionId: string;
}

export interface FeaturesGuideDocument {
  appName: string;
  pageTitle: string;
  subtitle: string;
  quickStart: QuickStartStep[];
  chapters: FeatureChapter[];
  shortcuts: KeyboardShortcutItem[];
}

export const FEATURES_GUIDE_CONTENT: FeaturesGuideDocument = {
  appName: 'Novel Navigator',
  pageTitle: 'Features & Reader Guide',
  subtitle:
    'A complete, practical manual for exploring classic literature in Novel Navigator—from illustrated visual stages and full-cast voice narration to live translation, study tools, and offline reading.',
  quickStart: [
    {
      number: '01',
      title: 'Choose a book & edition',
      description:
        'Browse by genre, author, or acclaim on the landing page, then open either the Unabridged or Abridged edition.',
      targetSectionId: 'library',
    },
    {
      number: '02',
      title: 'Pick your reading view',
      description:
        'Switch freely between illustrated Visual Stage scenes and continuous scrolling Book View at any time.',
      targetSectionId: 'reading-modes',
    },
    {
      number: '03',
      title: 'Listen & read along',
      description:
        'Turn on character voice narration, live word-by-word Immersive Reading, and gentle ambient soundscapes.',
      targetSectionId: 'audio-immersive',
    },
    {
      number: '04',
      title: 'Translate, annotate & save',
      description:
        'Read in 16 languages with inline originals, save highlights and vocabulary, and download books for offline travel.',
      targetSectionId: 'multilingual',
    },
  ],
  chapters: [
    {
      id: 'library',
      number: '01',
      shortTitle: 'Library & Discovery',
      title: 'Browsing & Organizing Your Library',
      intro:
        'Find classic works quickly, organize your active reading shelf, and search across every book, character, chapter, and saved note in one place.',
      features: [
        {
          id: 'currently-reading-shelf',
          title: 'Currently Reading Shelf & Pinning',
          summary:
            'Keep active books at the top of the landing page with visual progress bars, drag-and-drop ordering, and quick resume.',
          steps: [
            'Open any book from the catalog to add it automatically to your Currently Reading shelf, or right-click a book card and choose Add to Currently Reading.',
            'Drag books horizontally by their handle to arrange your shelf in your preferred reading order.',
            'Right-click a book and choose Pin to Top to keep favorite titles anchored first, or use Clear to tidy finished shelves.',
          ],
          tip: 'Collapse the Currently Reading shelf anytime with the toggle arrow to jump straight into the full catalog.',
          keywords: ['shelf', 'pin', 'reorder', 'drag', 'currently reading', 'resume'],
        },
        {
          id: 'views-filters-sorting',
          title: 'Catalog Views, Filters, Grouping & Sorting',
          summary:
            'Switch between Cards, List, and interactive Flip Covers while filtering by genre, author, reading status, or source collection.',
          steps: [
            'Use the View switcher above the catalog to toggle between detailed Cards, compact List rows, and visual Covers (hover or tap covers to inspect the inside-flap premise).',
            'Narrow the catalog with the Genre, Author, Status, and Source dropdowns, or combine them with the instant catalog filter box.',
            'Change Grouping (Genre, Author, Status, Source, Publication Date, Greatest Books Score, or Import Date) and Sort order (Featured, Title, Author, Acclaim, Progress, or Publication Year).',
          ],
          keywords: ['cards', 'list', 'covers', 'filter', 'sort', 'group', 'genre', 'author', 'flip'],
        },
        {
          id: 'universal-library-search',
          title: 'Universal Library Search',
          summary:
            'Search across your entire library simultaneously—books, characters, chapters, scenes, passages, highlights, bookmarks, and saved Companion chats.',
          steps: [
            'Click the search bar in the landing page header (or tap the magnifying glass on mobile) to open Universal Library Search.',
            'Type a title, author, character name, quote fragment, or keyword, then narrow results with the category tabs (All, Books, Characters, Chapters, Scenes, Passages, Highlights, Bookmarks, Chats).',
            'Select any passage, bookmark, or highlight result to jump directly to that exact line inside the reader.',
          ],
          keywords: ['search', 'find', 'passages', 'characters', 'chapters', 'highlights', 'bookmarks'],
        },
        {
          id: 'book-context-menu-related',
          title: 'Book Quick-Action Menu & Related Works',
          summary:
            'Right-click any book card—or open its Title Page—to switch editions, inspect cast lists, view related classics, or manage offline downloads.',
          steps: [
            'Right-click (or long-press on touch devices) any book card to open the context menu for instant edition launch, Progress view, Dramatis Personae, Relationship Map, Mark Complete, Reset Progress, or Save for Offline.',
            'Click a book to open its Title Page for the full overview, estimated reading time, page count, author bibliography, and curated Related Books.',
          ],
          keywords: ['context menu', 'right click', 'related books', 'author biography', 'title page'],
        },
      ],
    },
    {
      id: 'reading-modes',
      number: '02',
      shortTitle: 'Reading Modes',
      title: 'Reading Modes, Editions & Navigation',
      intro:
        'Read classic literature either as an illustrated visual stage or as a continuous book scroll, with effortless jumping between chapters, scenes, and lines.',
      features: [
        {
          id: 'visual-stage-vs-book-view',
          title: 'Visual Stage vs. Book View',
          summary:
            'Choose between a cinematic illustrated scene canvas with expressive character portraits and a continuous, book-like scrolling column.',
          steps: [
            'From a book’s Title Page or right-click menu, choose Visual Stage (illustrated scene backdrop and character portraits) or Book View (continuous scrollable passages).',
            'Inside the reader, switch between Visual Stage and Book View anytime from the top toolbar or Settings without losing your exact passage.',
            'In Visual Stage, toggle Show/Hide Backdrop or adjust the woven linen Stage Surface Texture in Settings for comfortable contrast.',
          ],
          tip: 'Book View lets you skim ahead or scroll back through a scene while keeping a single click to start narration from any line.',
          keywords: ['visual stage', 'book view', 'stacked view', 'backdrop', 'portraits', 'illustrations'],
        },
        {
          id: 'unabridged-and-abridged',
          title: 'Unabridged & Abridged Editions',
          summary:
            'Read the complete unabridged text or a carefully paced abridged edition—each tracks its own reading progress independently.',
          steps: [
            'Open a book’s Title Page and select Unabridged or Abridged before beginning.',
            'Your bookmark position, reading progress, and completion state are tracked separately per edition so you can sample an abridged overview before diving into the full text.',
          ],
          keywords: ['unabridged', 'abridged', 'edition', 'complete text'],
        },
        {
          id: 'quick-jump-scene-filter',
          title: 'Quick Jump, Chapter Tree & Scene Filters',
          summary:
            'Move directly to any chapter, scene, or speaker without endless scrolling.',
          steps: [
            'Use the Chapter and Scene selectors in the reader header—or open Quick Jump—to search chapter titles, scene descriptions, and bookmarked locations.',
            'Open the Filter button inside a scene to filter passages by keyword or isolate lines spoken by a specific character.',
            'Click Fullscreen in the reader toolbar for distraction-free reading, and press Esc anytime to exit.',
          ],
          keywords: ['quick jump', 'chapters', 'scenes', 'filter', 'speaker', 'fullscreen', 'navigation'],
        },
      ],
    },
    {
      id: 'audio-immersive',
      number: '03',
      shortTitle: 'Audio & Immersive',
      title: 'Voice Narration, Immersive Reader & Soundscapes',
      intro:
        'Bring every dialogue and narration block to life with full-cast voices, synchronized word highlighting, and atmospheric background audio.',
      features: [
        {
          id: 'full-cast-voice-narration',
          title: 'Full-Cast Character Voice Narration',
          summary:
            'Each narrator and character is cast with a distinct voice that you can preview, customize, or regenerate.',
          steps: [
            'Toggle Audio (Voice On) in the reader controls to listen to passages read aloud automatically as you advance.',
            'In Book View, tap Read Here on any passage to begin narration from that exact line, or click Voice / Regenerate on a line to adjust or refresh its audio.',
            'Open Settings → Character Voice Settings to preview the cast and assign custom voices to individual characters.',
          ],
          keywords: ['audio', 'narration', 'voices', 'character voice', 'tts', 'cast', 'listen'],
        },
        {
          id: 'immersive-read-along',
          title: 'Immersive Reader (Word-by-Word Highlighting)',
          summary:
            'Follow spoken narration visually with live word-by-word read-along highlighting and active-passage spotlighting across every supported language.',
          steps: [
            'Turn on Immersive in the reader toolbar (or Settings → Immersive Reader) while voice narration is active.',
            'Watch each word illuminate in real time as it is spoken—working seamlessly for English, translated prose, right-to-left scripts, and CJK text.',
            'When reading a translated or modern-English view with Inline Original enabled, the original passage appears cleanly beneath the active highlighted line.',
          ],
          keywords: ['immersive', 'read along', 'word highlighting', 'spotlight', 'synced'],
        },
        {
          id: 'reading-speed-and-pacing',
          title: 'Reading Speed, Auto-Advance & Variable Pacing',
          summary:
            'Fine-tune playback speed from 0.5x to 2.5x and control how naturally the reader pauses between passages.',
          steps: [
            'Adjust Reading Speed (0.5x to 2.5x) from the reader speed control, Settings, or keyboard shortcuts [ and ].',
            'Enable Auto-Advance (Auto-Next) so the reader progresses automatically from one passage to the next after each spoken block finishes.',
            'Choose Dynamic Variable Pacing in Settings to let pauses breathe naturally with sentence length and punctuation, or switch to Static for a fixed delay.',
          ],
          keywords: ['speed', 'pacing', 'auto advance', 'auto next', 'delay', 'pause'],
        },
        {
          id: 'ambient-atmosphere-music',
          title: 'Ambient Atmosphere & Light Thematic Music',
          summary:
            'Layer subtle environmental soundscapes and gentle reading music beneath narration with independent volume sliders.',
          steps: [
            'Open Settings → Ambient Atmosphere & Music (or the atmosphere control in the reader) to turn on environmental soundscapes or light thematic music.',
            'Balance Soundscape Volume and Background Music Volume independently so voices stay crisp and effortless to hear.',
          ],
          keywords: ['ambient', 'atmosphere', 'music', 'soundscape', 'volume', 'background audio'],
        },
      ],
    },
    {
      id: 'multilingual',
      number: '04',
      shortTitle: 'Languages & Translation',
      title: 'Multilingual Reading & Original-Language Editions',
      intro:
        'Read the interface and book passages in 16 languages, compare translations side-by-side with the original text, or experience works in their originally authored language.',
      features: [
        {
          id: 'interface-and-live-translation',
          title: '16 Supported Languages & Live Book Translation',
          summary:
            'Switch the entire interface and on-demand book translation between English, Spanish, French, German, Italian, Portuguese, Russian, Ukrainian, Greek, Japanese, Chinese, Korean, Arabic, Hebrew, Aramaic, and Pali.',
          steps: [
            'Click the Globe language selector in the top bar (on the landing page or inside the reader) or open Settings → Language & Translation to choose your language.',
            'On a first visit, Novel Navigator automatically detects your browser or device language if supported; your manual selection is then saved for future visits.',
            'Enable Translate book text while reading to translate book titles, metadata, chapter headings, scene descriptions, and passages on demand (cached locally for fast repeat reading).',
          ],
          tip: 'Right-to-left (RTL) reading layout activates automatically when you select Arabic, Hebrew, or Aramaic.',
          keywords: ['language', 'translate', 'multilingual', 'spanish', 'french', 'russian', 'ukrainian', 'hebrew', 'aramaic', 'pali', 'rtl', 'browser'],
        },
        {
          id: 'bilingual-and-modern-english',
          title: 'Inline Original Bilingual View & Modern English Aid',
          summary:
            'Display the original passage directly beneath a translation, or toggle Modern English alongside archaic and Shakespearean works.',
          steps: [
            'While reading in another language, toggle Original in the reader toolbar (or Settings → Show original text alongside translation) to display the original text beneath each translated passage.',
            'For early modern and Shakespearean plays, tap Modern in the reader toolbar to compare a clear contemporary English rendering with the original verse.',
          ],
          keywords: ['bilingual', 'inline original', 'modern english', 'shakespeare', 'side by side'],
        },
        {
          id: 'originally-authored-editions',
          title: 'Verbatim Originally Authored Language & Native Voices',
          summary:
            'Books imported with their authoritative verbatim original-language text automatically display the authentic original script and use dedicated native-language voice casting when you switch to that language.',
          steps: [
            'When reading a work originally authored in another language (such as French, Russian, German, Spanish, Japanese, Hebrew, or Ukrainian) that includes verbatim original text, select that language in the language switcher.',
            'The reader serves the authentic original-language passages directly—and if native-language voices were cast for that edition, narration automatically speaks with that language’s dedicated character cast.',
          ],
          keywords: ['original language', 'verbatim', 'native voice', 'authored language', 'voice casting'],
        },
      ],
    },
    {
      id: 'study-tools',
      number: '05',
      shortTitle: 'Study & Companion',
      title: 'Highlights, Bookmarks, Vocabulary & Literary Tools',
      intro:
        'Turn passive reading into active study with passage annotations, shareable quote cards, vocabulary tracking, character maps, and an in-context literary companion.',
      features: [
        {
          id: 'highlights-notes-bookmarks',
          title: 'Highlights, Notes & Bookmarks',
          summary:
            'Save memorable passages with custom notes, drop bookmarks on key scenes, and review everything in one organized drawer.',
          steps: [
            'Select text or click Highlight on any passage to save it and optionally attach a personal reflection or study note.',
            'Tap Bookmark on a passage to mark your spot for instant return later.',
            'Open Bookmarks & Highlights from the reader toolbar or a book’s Title Page to search, edit, or jump directly back to any saved passage.',
          ],
          keywords: ['highlights', 'bookmarks', 'notes', 'annotations', 'save passage'],
        },
        {
          id: 'quote-cards-and-copy',
          title: 'Shareable Quote Cards & Quick Copy',
          summary:
            'Copy clean passage text or generate an editorial-styled quote image card to share with friends or study groups.',
          steps: [
            'Click Copy on any passage to place the formatted quote on your clipboard.',
            'Click Share on a passage to open the Quote Share studio, preview a typographic quote card with book and author attribution, and download or share it.',
          ],
          keywords: ['share', 'quote card', 'copy', 'export', 'image'],
        },
        {
          id: 'vocabulary-builder',
          title: 'Vocabulary Builder & Word Definitions',
          summary:
            'Look up unfamiliar literary words right inside the text and collect them into your personal vocabulary deck.',
          steps: [
            'Hover over or tap highlighted literary vocabulary terms inside a passage to view concise contextual definitions.',
            'Open Vocab in the reader toolbar to review words gathered from the current book, filter saved terms, and reinforce your reading vocabulary.',
          ],
          keywords: ['vocabulary', 'vocab', 'dictionary', 'definitions', 'words', 'study'],
        },
        {
          id: 'dramatis-personae-and-map',
          title: 'Dramatis Personae & Character Relationship Map',
          summary:
            'Keep large casts straight with illustrated character dossiers and an interactive visual web of alliances, family ties, and rivalries.',
          steps: [
            'Open Dramatis Personae from a book’s context menu, Title Page, or reader menu to browse every character’s portrait, role, and concise biography.',
            'Open Relationship Map to explore an interactive node graph showing how characters connect—filter by relationship type or tap any character to inspect their ties.',
          ],
          keywords: ['dramatis personae', 'characters', 'relationship map', 'graph', 'cast', 'portraits'],
        },
        {
          id: 'reader-companion',
          title: 'Reader Companion & Passage Explanations',
          summary:
            'Ask spoiler-aware literary questions, unpack dense symbolism, or request an instant explanation of any passage.',
          steps: [
            'Click Explain on any individual passage for an immediate breakdown of its meaning, historical context, or rhetorical nuance.',
            'Open Companion in the reader toolbar to hold an ongoing conversation grounded in the book and scene you are currently reading; past chats stay searchable in Universal Library Search.',
          ],
          keywords: ['companion', 'explain', 'chat', 'analysis', 'literary', 'context', 'symbolism'],
        },
      ],
    },
    {
      id: 'goals-analytics',
      number: '06',
      shortTitle: 'Goals & Progress',
      title: 'Session Timers, Reading Streaks & Progress Analytics',
      intro:
        'Build a steady reading habit with countdown session timers, daily page goals, visual heatmaps, and detailed session logs.',
      features: [
        {
          id: 'session-goal-timer',
          title: 'Session Goal Countdown Timer',
          summary:
            'Pace a focused reading block with quick presets or custom minutes, an optional completion chime, and automatic audio pause at 00:00.',
          steps: [
            'Tap Goal in the reader toolbar to open the Session Goal timer.',
            'Choose a quick preset or enter custom minutes, optionally add a short goal note, and toggle the gentle completion chime or Pause narration at 00:00.',
            'When the countdown completes, pause cleanly or tap Keep Reading to continue your session.',
          ],
          keywords: ['timer', 'session goal', 'countdown', 'chime', 'sleep timer', 'pause'],
        },
        {
          id: 'streaks-heatmaps-history',
          title: 'Daily Goals, Streaks, Heatmaps & Session Logs',
          summary:
            'Track pages read, time spent reading, active streaks, and long-term reading momentum across your entire library.',
          steps: [
            'Click the reading stats strip (pages read, streak, or daily goal) on the landing page to open your Reading Goals & Analytics dashboard.',
            'Inspect your Reading Calendar Heatmap, accumulation charts, milestone progress bars, and Today’s Reading Timeline.',
            'Open History or Session Log from the landing page or a book’s Title Page to review past reading sessions and revisit recently read chapters.',
          ],
          keywords: ['streak', 'daily goal', 'heatmap', 'calendar', 'history', 'analytics', 'progress', 'session log'],
        },
      ],
    },
    {
      id: 'offline-sync',
      number: '07',
      shortTitle: 'Offline & Sync',
      title: 'Offline Library, Guest Reading & Cross-Device Sync',
      intro:
        'Read reliably on flights or commutes without an internet connection, and optionally sign in to keep your library synced across devices.',
      features: [
        {
          id: 'offline-library-downloads',
          title: 'Saving Books for Offline Reading',
          summary:
            'Download full book editions to local storage and switch smoothly into Offline Mode whenever you lose connectivity.',
          steps: [
            'Right-click any book card and select Save for Offline Reading, or click the Offline Library icon in the top bar (or Settings → Manage Offline Library).',
            'When your device goes offline, Novel Navigator automatically enters Offline Mode and filters the shelf to show every book saved on your device.',
            'Manage storage space or remove downloaded editions anytime inside the Offline Library modal.',
          ],
          tip: 'Live on-demand translation and Reader Companion explanations require an internet connection, while saved offline book text and cached passages remain readable anywhere.',
          keywords: ['offline', 'download', 'cache', 'airplane', 'storage', 'no internet'],
        },
        {
          id: 'guest-and-cloud-sync',
          title: 'Guest Mode & Optional Cloud Sync',
          summary:
            'Start reading immediately with no account required, or sign in with Apple or Google to sync progress, bookmarks, highlights, and goals across web and mobile.',
          steps: [
            'Read immediately as a guest—all progress, settings, bookmarks, and highlights are saved privately on your device.',
            'Click Sign In in the header (or Settings → Sign In) with Apple or Google whenever you want to back up and synchronize your library across devices.',
            'If you make changes while offline, queued updates automatically synchronize as soon as your connection returns; manage account preferences or full data deletion anytime under Account Settings.',
          ],
          keywords: ['sync', 'cloud', 'sign in', 'account', 'apple', 'google', 'guest', 'delete account'],
        },
      ],
    },
    {
      id: 'appearance-shortcuts',
      number: '08',
      shortTitle: 'Appearance & Shortcuts',
      title: 'Appearance, Accessibility & Keyboard Shortcuts',
      intro:
        'Tailor paper warmth, dark mode, typography, and installable web-app ergonomics—plus navigate effortlessly from the keyboard.',
      features: [
        {
          id: 'themes-and-typography',
          title: 'Light Paper, Dark Mode & Typography Controls',
          summary:
            'Read comfortably day or night with warm archival parchment light mode, low-glare dark mode, and serif or sans-serif typefaces.',
          steps: [
            'Click the Sun/Moon icon in the landing page header—or open Settings → Theme—to switch between Light Paper and Dark mode.',
            'In Settings → Typography, switch between classic Serif and clean Sans-Serif prose styling, and adjust Stage Surface Texture to Off, Subtle, or Full.',
          ],
          keywords: ['theme', 'dark mode', 'light mode', 'paper', 'serif', 'sans', 'typography', 'font'],
        },
        {
          id: 'pwa-install',
          title: 'Install as an App (PWA) & Mobile Support',
          summary:
            'Install Novel Navigator directly onto your desktop dock or mobile home screen for a fast, full-screen reading app experience.',
          steps: [
            'Click the Install icon in the landing page header when supported by your browser, or use your mobile browser’s Add to Home Screen action.',
            'Launch Novel Navigator directly from your home screen or dock with full touch navigation and offline library access.',
          ],
          keywords: ['pwa', 'install', 'app', 'mobile', 'home screen', 'ios', 'desktop'],
        },
      ],
    },
  ],
  shortcuts: [
    {
      keys: ['→', 'Enter'],
      action: 'Advance to the next passage',
      context: 'Visual Stage & Book View',
    },
    {
      keys: ['←', 'Backspace'],
      action: 'Return to the previous passage',
      context: 'Visual Stage & Book View',
    },
    {
      keys: ['↓', '↑'],
      action: 'Step forward or backward through passages',
      context: 'Book View',
    },
    {
      keys: ['Space'],
      action: 'Play or pause narration / advance active passage',
      context: 'Reader',
    },
    {
      keys: ['['],
      action: 'Decrease narration reading speed',
      context: 'Reader',
    },
    {
      keys: [']'],
      action: 'Increase narration reading speed',
      context: 'Reader',
    },
    {
      keys: ['Esc'],
      action: 'Exit fullscreen or close open panels and dialogs',
      context: 'Everywhere',
    },
  ],
};
