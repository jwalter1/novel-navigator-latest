import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Heart, Mail, Moon, Sun } from 'lucide-react';
import { ABOUT_PAGE_CONTENT } from '../data/aboutPageContent';
import { DonateOptionsGrid } from './DonateOptionsGrid';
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

export const AboutPage: React.FC = () => {
  const doc = ABOUT_PAGE_CONTENT;
  const [isDarkMode, setIsDarkMode] = useState<boolean>(readInitialDarkMode);

  const translatableStrings = useMemo(
    () => [
      doc.pageTitle,
      'Features',
      'Tour',
      'Donate',
      'Support',
      'Privacy',
      'Open Library',
      doc.eyebrow,
      doc.headline,
      doc.lead,
      ...doc.storyParagraphs,
      'Support the Project',
      'Explore Features Guide',
      'Reader-Supported',
      doc.supportHeading,
      doc.supportLead,
      ...doc.fundingItems.flatMap((i) => [i.title, i.detail]),
      'Prefer to reach out with book requests, feedback, or questions?',
      'Visit Support & Help',
      'What Guides Novel Navigator',
      ...doc.pillars.flatMap((p) => [p.title, p.body]),
      'Independent Classic Literature Library',
      'Features Guide',
      'Interactive Tour',
      'Support & Donate',
      'Privacy Policy',
      'Switch to light mode',
      'Switch to dark mode',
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

  return (
    <div className="min-h-screen bg-[#d6bf9b] text-[#1e1915] dark:bg-[#120f0d] dark:text-[#efe9e0] font-sans antialiased selection:bg-[#7a4b2a]/20 dark:selection:bg-[#d8a978]/25">
      <header className="border-b border-[#bfa57d] dark:border-[#2e2721] bg-[#d6bf9b] dark:bg-[#120f0d]">
        <div className="mx-auto max-w-[1080px] px-6 md:px-10 py-5 flex items-center justify-between gap-6">
          <a
            href="/"
            className="font-serif text-[1.45rem] font-semibold tracking-tight text-[#1e1915] dark:text-[#efe9e0] whitespace-nowrap shrink-0"
          >
            {doc.appName}
          </a>

          <nav
            aria-label="About navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#564c42] dark:text-[#c2b6a6]"
          >
            <a
              href="/features"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Features')}
            </a>
            <a
              href="/intro"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Tour')}
            </a>
            <a
              href="#support-the-project"
              className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Donate')}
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
            <button
              type="button"
              onClick={() => setIsDarkMode((prev) => !prev)}
              aria-label={isDarkMode ? tr('Switch to light mode') : tr('Switch to dark mode')}
              className="inline-flex items-center justify-center w-10 h-10 rounded-md border border-[#bfa57d] dark:border-[#2e2721] bg-[#e2cfa9]/60 dark:bg-[#1a1613] text-[#1e1915] dark:text-[#efe9e0] hover:border-[#7a4b2a] dark:hover:border-[#d8a978] transition-colors cursor-pointer"
            >
              {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <a
              href="/"
              className="inline-flex items-center justify-center min-h-[40px] px-5 py-2 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-[13.5px] font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Open Library')}
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1080px] px-6 md:px-10 pt-12 md:pt-16 pb-24">
        {/* Hero */}
        <section className="pb-12 border-b border-[#bfa57d] dark:border-[#2e2721]">
          <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-[#7a4b2a] dark:text-[#d8a978] mb-3.5">
            {tr(doc.eyebrow)}
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl md:text-[3.5rem] font-semibold leading-[1.06] tracking-tight mb-5 max-w-[22ch] [text-wrap:balance]">
            {tr(doc.headline)}
          </h1>
          <p className="text-base sm:text-[1.08rem] leading-[1.7] text-[#4c4035] dark:text-[#c2b6a6] max-w-[66ch] mb-6">
            {tr(doc.lead)}
          </p>
          <div className="space-y-4 text-[15.5px] leading-[1.7] text-[#564c42] dark:text-[#c2b6a6] max-w-[66ch] mb-8">
            {doc.storyParagraphs.map((paragraph, idx) => (
              <p key={idx}>{tr(paragraph)}</p>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="#support-the-project"
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-sm font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] transition-colors"
            >
              <Heart className="w-4 h-4" />
              {tr('Support the Project')}
            </a>
            <a
              href="/features"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#7a4b2a] dark:text-[#d8a978] hover:underline underline-offset-4"
            >
              {tr('Explore Features Guide')}
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </section>

        {/* Reader Support / Donation Ask */}
        <section
          id="support-the-project"
          className="py-12 border-b border-[#bfa57d] dark:border-[#2e2721]"
        >
          <div className="mb-8">
            <p className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-[#7a4b2a] dark:text-[#d8a978] mb-3">
              <Heart className="w-3.5 h-3.5 fill-current" />
              {tr('Reader-Supported')}
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold leading-tight tracking-tight mb-3 [text-wrap:balance]">
              {tr(doc.supportHeading)}
            </h2>
            <p className="text-[15.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] max-w-[66ch]">
              {tr(doc.supportLead)}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
            {doc.fundingItems.map((item) => (
              <div
                key={item.title}
                className="rounded-lg bg-[#e2cfa9]/65 dark:bg-[#1a1613] border border-[#bfa57d] dark:border-[#2e2721] p-5"
              >
                <h3 className="font-serif text-[1.2rem] font-semibold text-[#1e1915] dark:text-[#efe9e0] mb-1.5">
                  {tr(item.title)}
                </h3>
                <p className="text-[14px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
                  {tr(item.detail)}
                </p>
              </div>
            ))}
          </div>

          <DonateOptionsGrid />

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-[14px] text-[#564c42] dark:text-[#c2b6a6]">
            <span>
              {tr('Prefer to reach out with book requests, feedback, or questions?')}
            </span>
            <div className="flex flex-wrap items-center gap-5">
              <a
                href="/support#donate"
                className="font-semibold text-[#7a4b2a] dark:text-[#d8a978] underline underline-offset-4 hover:text-[#5c351b] dark:hover:text-[#ecc69c]"
              >
                {tr('Visit Support & Help')}
              </a>
              <a
                href={`mailto:${doc.contactEmail}?subject=Novel%20Navigator`}
                className="inline-flex items-center gap-1.5 font-semibold text-[#7a4b2a] dark:text-[#d8a978] underline underline-offset-4 hover:text-[#5c351b] dark:hover:text-[#ecc69c]"
              >
                <Mail className="w-3.5 h-3.5" />
                {doc.contactEmail}
              </a>
            </div>
          </div>
        </section>

        {/* Guiding Principles */}
        <section className="pt-12">
          <h2 className="font-serif text-3xl sm:text-[2.15rem] font-semibold leading-tight mb-7 [text-wrap:balance]">
            {tr('What Guides Novel Navigator')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {doc.pillars.map((pillar) => (
              <div
                key={pillar.number}
                className="rounded-xl bg-[#f3ede4] dark:bg-[#1a1613] border border-[#cbb99d] dark:border-[#2e2721] p-6"
              >
                <span className="block text-xs font-semibold tabular-nums text-[#7a4b2a] dark:text-[#d8a978] mb-2">
                  {pillar.number}.
                </span>
                <h3 className="font-serif text-[1.35rem] font-semibold leading-snug text-[#1e1915] dark:text-[#efe9e0] mb-2">
                  {tr(pillar.title)}
                </h3>
                <p className="text-[14.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
                  {tr(pillar.body)}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#bfa57d] dark:border-[#2e2721] py-8 px-6 md:px-10">
        <div className="mx-auto max-w-[1080px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[13.5px] text-[#5f5041] dark:text-[#968979]">
          <span>{doc.appName} &middot; {tr('Independent Classic Literature Library')}</span>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[#4c4035] dark:text-[#c2b6a6]">
            <a href="/features" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4">
              {tr('Features Guide')}
            </a>
            <a href="/intro" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4">
              {tr('Interactive Tour')}
            </a>
            <a href="/support" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4">
              {tr('Support & Donate')}
            </a>
            <a href="/privacy" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4">
              {tr('Privacy Policy')}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
