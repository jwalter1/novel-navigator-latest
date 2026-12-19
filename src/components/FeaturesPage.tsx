import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Moon,
  Search,
  Sun,
  X,
} from 'lucide-react';
import {
  FEATURES_GUIDE_CONTENT,
  type FeatureChapter,
  type FeatureWalkthrough,
} from '../data/featuresPageContent';
import { LanguageSelector } from './LanguageSelector';
import { useTranslatedTexts } from '../hooks/useTranslatedTexts';

function readInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = localStorage.getItem('themePreference');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage read errors
  }
  return document.documentElement.classList.contains('dark');
}

function matchesSearchQuery(
  chapter: FeatureChapter,
  feature: FeatureWalkthrough,
  normalizedQuery: string,
  tr: (raw: string | null | undefined) => string,
): boolean {
  if (!normalizedQuery) return true;
  const haystack = [
    chapter.title,
    tr(chapter.title),
    chapter.shortTitle,
    tr(chapter.shortTitle),
    chapter.intro,
    tr(chapter.intro),
    feature.title,
    tr(feature.title),
    feature.summary,
    tr(feature.summary),
    ...feature.steps,
    ...feature.steps.map((s) => tr(s)),
    feature.tip ?? '',
    feature.tip ? tr(feature.tip) : '',
    ...feature.keywords,
  ]
    .join(' ')
    .toLowerCase();

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  return terms.every((term) => haystack.includes(term));
}

export const FeaturesPage: React.FC = () => {
  const doc = FEATURES_GUIDE_CONTENT;
  const [isDarkMode, setIsDarkMode] = useState<boolean>(readInitialDarkMode);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSectionId, setActiveSectionId] = useState<string>(
    doc.chapters[0]?.id ?? 'library',
  );

  // Open the first feature of every chapter by default so step-by-step instructions
  // are immediately scannable while keeping the guide easy to navigate.
  const allFeatureIds = useMemo(
    () => doc.chapters.flatMap((chapter) => chapter.features.map((f) => f.id)),
    [doc.chapters],
  );

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const chapter of doc.chapters) {
      if (chapter.features[0]) {
        initial.add(chapter.features[0].id);
      }
    }
    return initial;
  });

  const translatableStrings = useMemo(
    () => [
      // Header & navigation
      'Guide navigation',
      'Guide',
      'Shortcuts',
      'Tour',
      'About',
      'Support',
      'Privacy',
      'Open Library',
      // Hero & quick-start strip
      'Complete Reader Manual',
      'Chapters',
      'Guides',
      doc.pageTitle,
      doc.subtitle,
      ...doc.quickStart.flatMap((step) => [step.title, step.description]),
      'Jump to section',
      // Utility strip
      'Guide search and display controls',
      'Search features, workflows, or tips (e.g. offline, voice, Russian, highlights)…',
      'Search features guide',
      'Clear guide search',
      'matching',
      'guide',
      'guides',
      'Collapse all guides',
      'Expand all guides',
      'Switch to Light Paper theme',
      'Switch to Dark theme',
      'Light Paper',
      'Dark Mode',
      // TOC & chapter navigation
      'Guide chapters',
      'Table of contents',
      'Contents',
      'Keyboard Shortcuts',
      'Helpful Links',
      'Return to Library',
      'Reader Support & FAQ',
      'Privacy Policy',
      // Empty state
      'No matching features found',
      'Try another keyword such as “offline”, “voice”, “translation”, or “highlights”.',
      'Clear search',
      // Chapter & feature labels
      'Chapter',
      'topic',
      'topics',
      'How to use',
      'Tip:',
      // Chapters & features
      ...doc.chapters.flatMap((chapter) => [
        chapter.shortTitle,
        chapter.title,
        chapter.intro,
        ...chapter.features.flatMap((feature) => [
          feature.title,
          feature.summary,
          ...feature.steps,
          feature.tip,
        ]),
      ]),
      // Shortcuts table
      'Desktop Controls',
      'Move through scenes, control audio narration, and adjust reading pace directly from your keyboard.',
      'Keys',
      'Action',
      'Where',
      ...doc.shortcuts.flatMap((row) => [row.action, row.context]),
      // Closing CTA & footer
      'Ready to read—or need a hand?',
      'Jump back into the library to open your next book, check troubleshooting answers in Reader Support, or review how your data and privacy are protected.',
      'Reader Support',
      'Reader Guide',
      'Landing Page',
    ],
    [doc],
  );
  const tr = useTranslatedTexts(translatableStrings);

  useEffect(() => {
    document.title = `${tr(doc.pageTitle)} — ${doc.appName}`;
  }, [tr, doc.pageTitle, doc.appName]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('themePreference', isDarkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage write errors
    }
  }, [isDarkMode]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredChapters = useMemo(() => {
    if (!normalizedQuery) return doc.chapters;
    return doc.chapters
      .map((chapter) => ({
        ...chapter,
        features: chapter.features.filter((feature) =>
          matchesSearchQuery(chapter, feature, normalizedQuery, tr),
        ),
      }))
      .filter((chapter) => chapter.features.length > 0);
  }, [doc.chapters, normalizedQuery, tr]);

  const filteredShortcuts = useMemo(() => {
    if (!normalizedQuery) return doc.shortcuts;
    const terms = normalizedQuery.split(/\s+/).filter(Boolean);
    return doc.shortcuts.filter((item) => {
      const hay = `${item.keys.join(' ')} ${item.action} ${tr(item.action)} ${item.context} ${tr(item.context)} keyboard shortcut`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }, [doc.shortcuts, normalizedQuery, tr]);

  const totalMatchingFeatures = useMemo(
    () => filteredChapters.reduce((sum, ch) => sum + ch.features.length, 0),
    [filteredChapters],
  );

  // Scroll-spy to highlight the active chapter in the left Table of Contents rail
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const sectionIds = [...doc.chapters.map((c) => c.id), 'shortcuts'];
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-12% 0px -68% 0px',
        threshold: 0,
      },
    );

    for (const el of elements) {
      observer.observe(el);
    }
    return () => observer.disconnect();
  }, [doc.chapters, filteredChapters]);

  const allExpanded = expandedIds.size >= allFeatureIds.length;

  const toggleFeature = (featureId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(featureId)) {
        next.delete(featureId);
      } else {
        next.add(featureId);
      }
      return next;
    });
  };

  const handleToggleAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(allFeatureIds));
    }
  };

  const jumpToSection = (sectionId: string) => {
    if (normalizedQuery) {
      setSearchQuery('');
    }
    setActiveSectionId(sectionId);
    const targetChapter = doc.chapters.find((c) => c.id === sectionId);
    if (targetChapter?.features[0]) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        next.add(targetChapter.features[0].id);
        return next;
      });
    }
    requestAnimationFrame(() => {
      const el = document.getElementById(sectionId);
      if (el) {
        const prefersReduced =
          typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({
          behavior: prefersReduced ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#d6bf9b] text-[#1e1915] dark:bg-[#120f0d] dark:text-[#efe9e0] font-sans antialiased selection:bg-[#7a4b2a]/20 dark:selection:bg-[#d8a978]/25">
      {/* Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="border-b border-[#bfa57d] dark:border-[#2e2721] bg-[#d6bf9b] dark:bg-[#120f0d]">
        <div className="mx-auto max-w-[1160px] px-6 md:px-10 py-5 flex items-center justify-between gap-8">
          <a
            href="/"
            className="font-serif text-[1.45rem] font-semibold tracking-tight text-[#1e1915] dark:text-[#efe9e0] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978] rounded-sm"
          >
            {doc.appName}
          </a>

          <nav
            aria-label={tr('Guide navigation')}
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#564c42] dark:text-[#c2b6a6]"
          >
            <a
              href="#guide"
              onClick={(e) => {
                e.preventDefault();
                jumpToSection(doc.chapters[0]?.id ?? 'library');
              }}
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Guide')}
            </a>
            <a
              href="#shortcuts"
              onClick={(e) => {
                e.preventDefault();
                jumpToSection('shortcuts');
              }}
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Shortcuts')}
            </a>
            <a
              href="/intro"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Tour')}
            </a>
            <a
              href="/about"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('About')}
            </a>
            <a
              href="/support"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Support')}
            </a>
            <a
              href="/privacy"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Privacy')}
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageSelector isDarkMode={isDarkMode} variant="toolbar" />
            <a
              href="/about"
              className="md:hidden text-sm font-medium text-[#564c42] dark:text-[#c2b6a6] hover:text-[#1e1915] dark:hover:text-[#efe9e0] underline underline-offset-4 whitespace-nowrap transition-colors"
            >
              {tr('About')}
            </a>
            <a
              href="/"
              className="inline-flex items-center justify-center min-h-[40px] px-5 py-2 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-[13.5px] font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978]"
            >
              {tr('Open Library')}
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-6 md:px-10 pt-12 md:pt-16 pb-24">
        {/* Editorial Hero */}
        <section className="pb-10 border-b border-[#bfa57d] dark:border-[#2e2721]">
          <p className="text-[13px] font-medium text-[#5f5041] dark:text-[#a69888] mb-3.5">
            {doc.appName} &middot; {tr('Complete Reader Manual')} &middot; {doc.chapters.length} {tr('Chapters')} &middot; {allFeatureIds.length} {tr('Guides')}
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl md:text-[3.5rem] font-semibold leading-[1.06] tracking-tight mb-4 max-w-[20ch] [text-wrap:balance]">
            {tr(doc.pageTitle)}
          </h1>
          <p className="text-base sm:text-[1.05rem] leading-[1.7] text-[#4c4035] dark:text-[#c2b6a6] max-w-[66ch] mb-8">
            {tr(doc.subtitle)}
          </p>

          {/* 4-Step Quick-Start Strip */}
          <div className="pt-7 border-t border-[#bfa57d] dark:border-[#2e2721] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-7">
            {doc.quickStart.map((step) => (
              <button
                key={step.number}
                type="button"
                onClick={() => jumpToSection(step.targetSectionId)}
                className="group text-left flex flex-col justify-between p-4 rounded-lg bg-[#e2cfa9]/60 dark:bg-[#1a1613] border border-[#bfa57d] dark:border-[#2e2721] hover:border-[#7a4b2a] dark:hover:border-[#d8a978] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978]"
              >
                <div>
                  <span className="block text-xs font-semibold tabular-nums text-[#7a4b2a] dark:text-[#d8a978] mb-1.5">
                    {step.number}.
                  </span>
                  <h2 className="font-serif text-[1.2rem] font-semibold leading-snug text-[#1e1915] dark:text-[#efe9e0] mb-1.5 group-hover:text-[#7a4b2a] dark:group-hover:text-[#d8a978] transition-colors">
                    {tr(step.title)}
                  </h2>
                  <p className="text-[13.5px] leading-relaxed text-[#4f4338] dark:text-[#b8ac9c]">
                    {tr(step.description)}
                  </p>
                </div>
                <span className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#7a4b2a] dark:text-[#d8a978]">
                  <span>{tr('Jump to section')}</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180" />
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Operational Guide Utility Strip: Search, Expand/Collapse, Theme Toggle */}
        <section
          aria-label={tr('Guide search and display controls')}
          className="py-6 border-b border-[#bfa57d] dark:border-[#2e2721] flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="relative flex-1 max-w-[520px]">
            <Search
              aria-hidden="true"
              className="w-4 h-4 text-[#6b5b4b] dark:text-[#968979] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tr('Search features, workflows, or tips (e.g. offline, voice, Russian, highlights)…')}
              aria-label={tr('Search features guide')}
              className="w-full min-h-[42px] ps-10 pe-10 py-2 rounded-md bg-[#eadbc0] dark:bg-[#1a1613] border border-[#b59970] dark:border-[#342c24] text-sm text-[#1e1915] dark:text-[#efe9e0] placeholder:text-[#6f5e4d] dark:placeholder:text-[#8f8273] focus:outline-none focus:ring-2 focus:ring-[#7a4b2a] dark:focus:ring-[#d8a978]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={tr('Clear guide search')}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded inline-flex items-center justify-center text-[#5f5041] dark:text-[#a69888] hover:text-[#1e1915] dark:hover:text-[#efe9e0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            {normalizedQuery && (
              <span className="text-[#564c42] dark:text-[#c2b6a6] tabular-nums">
                {totalMatchingFeatures} {tr('matching')}{' '}
                {tr(totalMatchingFeatures === 1 ? 'guide' : 'guides')}
              </span>
            )}
            <button
              type="button"
              onClick={handleToggleAll}
              className="min-h-[40px] px-3.5 py-2 rounded-md border border-[#b59970] dark:border-[#342c24] bg-[#e2cfa9]/60 dark:bg-[#1a1613] text-[#1e1915] dark:text-[#efe9e0] font-medium hover:border-[#7a4b2a] dark:hover:border-[#d8a978] whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978]"
            >
              {tr(allExpanded ? 'Collapse all guides' : 'Expand all guides')}
            </button>
            <button
              type="button"
              onClick={() => setIsDarkMode((prev) => !prev)}
              aria-label={tr(isDarkMode ? 'Switch to Light Paper theme' : 'Switch to Dark theme')}
              className="min-h-[40px] px-3.5 py-2 rounded-md border border-[#b59970] dark:border-[#342c24] bg-[#e2cfa9]/60 dark:bg-[#1a1613] text-[#1e1915] dark:text-[#efe9e0] font-medium hover:border-[#7a4b2a] dark:hover:border-[#d8a978] inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978]"
            >
              {isDarkMode ? (
                <>
                  <Sun className="w-4 h-4 text-[#d8a978]" />
                  <span>{tr('Light Paper')}</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-[#5f5041]" />
                  <span>{tr('Dark Mode')}</span>
                </>
              )}
            </button>
          </div>
        </section>

        {/* Mobile Chapter Jump Strip */}
        <nav
          aria-label={tr('Guide chapters')}
          className="lg:hidden py-4 border-b border-[#bfa57d] dark:border-[#2e2721] flex items-center gap-2 overflow-x-auto"
        >
          {doc.chapters.map((chapter) => {
            const isActive = activeSectionId === chapter.id;
            return (
              <button
                key={chapter.id}
                type="button"
                onClick={() => jumpToSection(chapter.id)}
                className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d]'
                    : 'bg-[#e2cfa9]/60 dark:bg-[#1a1613] text-[#4c4035] dark:text-[#c2b6a6] border border-[#bfa57d] dark:border-[#2e2721]'
                }`}
              >
                {chapter.number}. {tr(chapter.shortTitle)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => jumpToSection('shortcuts')}
            className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSectionId === 'shortcuts'
                ? 'bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d]'
                : 'bg-[#e2cfa9]/60 dark:bg-[#1a1613] text-[#4c4035] dark:text-[#c2b6a6] border border-[#bfa57d] dark:border-[#2e2721]'
            }`}
          >
            09. {tr('Shortcuts')}
          </button>
        </nav>

        {/* Main 2-Column Editorial Guide Layout */}
        <div
          id="guide"
          className="pt-10 lg:pt-12 grid grid-cols-1 lg:grid-cols-[248px_1fr] gap-10 lg:gap-14 items-start"
        >
          {/* Sticky Desktop Table of Contents */}
          <aside className="hidden lg:block sticky top-8 space-y-8">
            <nav aria-label={tr('Table of contents')}>
              <p className="text-xs font-semibold text-[#5f5041] dark:text-[#968979] mb-3.5">
                {tr('Contents')}
              </p>
              <ol className="space-y-1 border-t border-[#bfa57d] dark:border-[#2e2721] pt-3">
                {doc.chapters.map((chapter) => {
                  const isActive = activeSectionId === chapter.id;
                  return (
                    <li key={chapter.id}>
                      <button
                        type="button"
                        onClick={() => jumpToSection(chapter.id)}
                        className={`w-full text-start py-2 px-2.5 rounded-md text-[13.5px] flex items-baseline gap-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978] ${
                          isActive
                            ? 'bg-[#c9b086]/80 dark:bg-[#1f1a16] text-[#1e1915] dark:text-[#efe9e0] font-semibold'
                            : 'text-[#524539] dark:text-[#b4a796] hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:bg-[#cbb38b]/40 dark:hover:bg-[#1a1613]'
                        }`}
                      >
                        <span className="text-xs tabular-nums text-[#7a4b2a] dark:text-[#d8a978] shrink-0">
                          {chapter.number}.
                        </span>
                        <span className="truncate">{tr(chapter.shortTitle)}</span>
                      </button>
                    </li>
                  );
                })}
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('shortcuts')}
                    className={`w-full text-start py-2 px-2.5 rounded-md text-[13.5px] flex items-baseline gap-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978] ${
                      activeSectionId === 'shortcuts'
                        ? 'bg-[#c9b086]/80 dark:bg-[#1f1a16] text-[#1e1915] dark:text-[#efe9e0] font-semibold'
                        : 'text-[#524539] dark:text-[#b4a796] hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:bg-[#cbb38b]/40 dark:hover:bg-[#1a1613]'
                    }`}
                  >
                    <span className="text-xs tabular-nums text-[#7a4b2a] dark:text-[#d8a978] shrink-0">
                      09.
                    </span>
                    <span className="truncate">{tr('Keyboard Shortcuts')}</span>
                  </button>
                </li>
              </ol>
            </nav>

            <div className="border-t border-[#bfa57d] dark:border-[#2e2721] pt-5 space-y-2.5 text-[13.5px]">
              <p className="text-xs font-semibold text-[#5f5041] dark:text-[#968979] mb-2">
                {tr('Helpful Links')}
              </p>
              <a
                href="/"
                className="block text-[#7a4b2a] dark:text-[#d8a978] font-medium hover:underline underline-offset-4"
              >
                {tr('Return to Library')}
              </a>
              <a
                href="/support"
                className="block text-[#524539] dark:text-[#b4a796] hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4"
              >
                {tr('Reader Support & FAQ')}
              </a>
              <a
                href="/privacy"
                className="block text-[#524539] dark:text-[#b4a796] hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4"
              >
                {tr('Privacy Policy')}
              </a>
            </div>
          </aside>

          {/* Guide Chapters Column */}
          <div className="min-w-0 space-y-14">
            {filteredChapters.length === 0 && filteredShortcuts.length === 0 ? (
              <div className="py-12 px-6 rounded-lg bg-[#e2cfa9]/60 dark:bg-[#1a1613] border border-[#bfa57d] dark:border-[#2e2721] text-center">
                <h2 className="font-serif text-2xl font-semibold mb-2">
                  {tr('No matching features found')}
                </h2>
                <p className="text-sm text-[#524539] dark:text-[#b4a796] mb-5">
                  {tr('Try another keyword such as “offline”, “voice”, “translation”, or “highlights”.')}
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-sm font-semibold cursor-pointer hover:bg-[#383029] dark:hover:bg-[#ddd3c5] transition-colors"
                >
                  {tr('Clear search')}
                </button>
              </div>
            ) : (
              filteredChapters.map((chapter) => (
                <section
                  key={chapter.id}
                  id={chapter.id}
                  className="scroll-mt-8 pb-12 border-b border-[#bfa57d] dark:border-[#2e2721]"
                >
                  <div className="mb-6">
                    <p className="text-xs font-semibold tabular-nums text-[#7a4b2a] dark:text-[#d8a978] mb-2">
                      {tr('Chapter')} {chapter.number} &middot; {chapter.features.length}{' '}
                      {tr(chapter.features.length === 1 ? 'topic' : 'topics')}
                    </p>
                    <h2 className="font-serif text-3xl sm:text-[2.15rem] font-semibold leading-tight tracking-tight mb-2.5 [text-wrap:balance]">
                      {chapter.number}. {tr(chapter.title)}
                    </h2>
                    <p className="text-[15px] leading-[1.68] text-[#4c4035] dark:text-[#c2b6a6] max-w-[66ch]">
                      {tr(chapter.intro)}
                    </p>
                  </div>

                  <div className="border-t border-[#bfa57d] dark:border-[#2e2721]">
                    {chapter.features.map((feature) => {
                      const isOpen =
                        Boolean(normalizedQuery) || expandedIds.has(feature.id);
                      return (
                        <div
                          key={feature.id}
                          id={feature.id}
                          className="border-b border-[#bfa57d] dark:border-[#2e2721]"
                        >
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => toggleFeature(feature.id)}
                            className="w-full py-5 min-h-[44px] flex items-start justify-between gap-5 text-start cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978] rounded-sm"
                          >
                            <span className="space-y-1.5 pe-2">
                              <span className="block text-[16.5px] font-semibold text-[#1e1915] dark:text-[#efe9e0] leading-snug group-hover:text-[#7a4b2a] dark:group-hover:text-[#d8a978] transition-colors">
                                {tr(feature.title)}
                              </span>
                              <span className="block text-[14.5px] leading-relaxed text-[#4f4338] dark:text-[#b8ac9c] max-w-[64ch]">
                                {tr(feature.summary)}
                              </span>
                            </span>
                            <ChevronDown
                              aria-hidden="true"
                              className={`w-4 h-4 mt-1 shrink-0 text-[#6b5b4b] dark:text-[#968979] transition-transform duration-150 ${
                                isOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {isOpen && (
                            <div className="pb-6 pt-1 max-w-[66ch] space-y-4">
                              <div>
                                <p className="text-xs font-semibold text-[#6b5b4b] dark:text-[#968979] mb-2.5">
                                  {tr('How to use')}
                                </p>
                                <ol className="space-y-2.5">
                                  {feature.steps.map((stepText, idx) => (
                                    <li
                                      key={idx}
                                      className="grid grid-cols-[24px_1fr] gap-2 text-[14.5px] leading-[1.68] text-[#3a3027] dark:text-[#d2c7b8]"
                                    >
                                      <span
                                        aria-hidden="true"
                                        className="font-semibold tabular-nums text-[#7a4b2a] dark:text-[#d8a978]"
                                      >
                                        {idx + 1}.
                                      </span>
                                      <span>{tr(stepText)}</span>
                                    </li>
                                  ))}
                                </ol>
                              </div>

                              {feature.tip && (
                                <p className="pt-3 border-t border-[#c7b18c] dark:border-[#2a231d] text-[13.5px] leading-relaxed text-[#4f4338] dark:text-[#b8ac9c]">
                                  <strong className="font-semibold text-[#1e1915] dark:text-[#efe9e0]">
                                    {tr('Tip:')}{' '}
                                  </strong>
                                  {tr(feature.tip)}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )}

            {/* Keyboard Shortcuts Reference Table */}
            {filteredShortcuts.length > 0 && (
              <section
                id="shortcuts"
                className="scroll-mt-8 pb-12 border-b border-[#bfa57d] dark:border-[#2e2721]"
              >
                <div className="mb-6">
                  <p className="text-xs font-semibold tabular-nums text-[#7a4b2a] dark:text-[#d8a978] mb-2">
                    {tr('Chapter')} 09 &middot; {tr('Desktop Controls')}
                  </p>
                  <h2 className="font-serif text-3xl sm:text-[2.15rem] font-semibold leading-tight tracking-tight mb-2.5 [text-wrap:balance]">
                    09. {tr('Keyboard Shortcuts')}
                  </h2>
                  <p className="text-[15px] leading-[1.68] text-[#4c4035] dark:text-[#c2b6a6] max-w-[66ch]">
                    {tr('Move through scenes, control audio narration, and adjust reading pace directly from your keyboard.')}
                  </p>
                </div>

                <div className="overflow-x-auto rounded-lg border border-[#bfa57d] dark:border-[#2e2721] bg-[#e2cfa9]/55 dark:bg-[#1a1613]">
                  <table className="w-full text-start border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[#bfa57d] dark:border-[#2e2721] text-xs font-semibold text-[#5f5041] dark:text-[#968979]">
                        <th className="py-3 px-4 w-[180px]">{tr('Keys')}</th>
                        <th className="py-3 px-4">{tr('Action')}</th>
                        <th className="py-3 px-4 w-[200px]">{tr('Where')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#c7b18c] dark:divide-[#29221c]">
                      {filteredShortcuts.map((row, idx) => (
                        <tr key={idx}>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums" dir="ltr">
                              {row.keys.map((keyLabel, kIdx) => (
                                <React.Fragment key={keyLabel}>
                                  {kIdx > 0 && (
                                    <span className="text-[#6b5b4b] dark:text-[#8f8273] font-sans">
                                      /
                                    </span>
                                  )}
                                  <kbd className="px-2 py-1 rounded bg-[#f0e4ce] dark:bg-[#26201a] border border-[#b59970] dark:border-[#3d332a] text-[#1e1915] dark:text-[#efe9e0] font-semibold">
                                    {keyLabel}
                                  </kbd>
                                </React.Fragment>
                              ))}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-[#1e1915] dark:text-[#efe9e0]">
                            {tr(row.action)}
                          </td>
                          <td className="py-3.5 px-4 text-[#564c42] dark:text-[#b4a796] whitespace-nowrap">
                            {tr(row.context)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Next Steps & Related Resources */}
            <section className="rounded-lg bg-[#e2cfa9]/60 dark:bg-[#1a1613] border border-[#bfa57d] dark:border-[#2e2721] p-7">
              <h2 className="font-serif text-[1.8rem] font-semibold leading-tight mb-2.5">
                {tr('Ready to read—or need a hand?')}
              </h2>
              <p className="text-[15px] leading-relaxed text-[#4c4035] dark:text-[#c2b6a6] max-w-[62ch] mb-6">
                {tr('Jump back into the library to open your next book, check troubleshooting answers in Reader Support, or review how your data and privacy are protected.')}
              </p>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <a
                  href="/"
                  className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-sm font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a4b2a] dark:focus-visible:ring-[#d8a978]"
                >
                  {tr('Return to Library')}
                </a>
                <a
                  href="/support"
                  className="text-sm font-semibold text-[#7a4b2a] dark:text-[#d8a978] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                >
                  {tr('Reader Support')}
                </a>
                <a
                  href="/privacy"
                  className="text-sm font-semibold text-[#7a4b2a] dark:text-[#d8a978] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                >
                  {tr('Privacy Policy')}
                </a>
              </div>
            </section>
          </div>
        </div>
      </main>

      <footer className="border-t border-[#bfa57d] dark:border-[#2e2721] py-8 px-6 md:px-10">
        <div className="mx-auto max-w-[1160px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[13.5px] text-[#5f5041] dark:text-[#968979]">
          <span>{doc.appName} &middot; {tr('Reader Guide')}</span>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[#4c4035] dark:text-[#c2b6a6]">
            <a
              href="/"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4"
            >
              {tr('Landing Page')}
            </a>
            <a
              href="/support"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4"
            >
              {tr('Support')}
            </a>
            <a
              href="/privacy"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4"
            >
              {tr('Privacy Policy')}
            </a>
            <a
              href="/marketing"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4"
            >
              {tr('About')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
