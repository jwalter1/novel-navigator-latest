import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, Heart } from 'lucide-react';
import { SUPPORT_PAGE_CONTENT } from '../data/supportPageContent';
import { DONATION_SECTION_COPY } from '../data/donationOptions';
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

function renderTextWithEmailLink(text: string, email: string): React.ReactNode {
  if (!text.includes(email)) {
    return text;
  }
  const parts = text.split(email);
  return parts.map((part, idx) => (
    <React.Fragment key={idx}>
      {part}
      {idx < parts.length - 1 && (
        <a
          href={`mailto:${email}`}
          className="text-[#7a4b2a] dark:text-[#d8a978] underline underline-offset-4 hover:text-[#5c351b] dark:hover:text-[#ecc69c] transition-colors"
        >
          {email}
        </a>
      )}
    </React.Fragment>
  ));
}

export const SupportPage: React.FC = () => {
  const doc = SUPPORT_PAGE_CONTENT;
  const [openFaqId, setOpenFaqId] = useState<string | null>(doc.faqs[0]?.id ?? null);
  const [isDarkMode] = useState<boolean>(readInitialDarkMode);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDarkMode]);

  const translatableStrings = useMemo(
    () => [
      doc.title,
      'Donate',
      'Common Questions',
      'Troubleshooting',
      'Contact',
      'About',
      'Email Support',
      DONATION_SECTION_COPY.eyebrow,
      'Read our story',
      DONATION_SECTION_COPY.heading,
      DONATION_SECTION_COPY.lead,
      'Reader Support',
      doc.subtitle,
      'Email:',
      'Platforms:',
      doc.platforms,
      'iOS App ID:',
      'Response:',
      doc.responseExpectation,
      'Quick guides for guest reading, cross-device sync, audio narration, offline caches, and account management.',
      ...doc.faqs.flatMap((f) => [f.category, f.question, ...f.answer]),
      'Step-by-step checks for the most common iPhone and web playback or sync questions.',
      ...doc.troubleshooting.flatMap((t) => [t.title, t.steps]),
      'Direct Support',
      'Need help with a specific book, account request, or bug report? Reach us directly by email.',
      'Contact Novel Navigator Support',
      'Send a message to',
      'for technical support, account deletion assistance, or library feedback.',
      'Helpful details to include:',
      ...doc.contactChecklist,
      'Send Support Email',
      'About Novel Navigator',
      'Privacy Policy',
    ],
    [doc],
  );
  const tr = useTranslatedTexts(translatableStrings);

  useEffect(() => {
    document.title = `${tr(doc.title)} — ${doc.appName}`;
  }, [tr, doc.title, doc.appName]);

  return (
    <div className="min-h-screen bg-[#d6bf9b] text-[#1e1915] dark:bg-[#120f0d] dark:text-[#efe9e0] font-sans antialiased">
      <header className="border-b border-[#ddd3c5] dark:border-[#2e2721] bg-[#d6bf9b] dark:bg-[#120f0d]">
        <div className="mx-auto max-w-[1080px] px-6 md:px-10 py-5 flex items-center justify-between gap-8">
          <a
            href="/"
            className="font-serif text-[1.4rem] font-semibold tracking-tight text-[#1e1915] dark:text-[#efe9e0] whitespace-nowrap shrink-0"
          >
            {doc.appName}
          </a>
          <nav
            aria-label="Support sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#564c42] dark:text-[#c2b6a6]"
          >
            <a href="#donate" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              {tr('Donate')}
            </a>
            <a href="#faq" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              {tr('Common Questions')}
            </a>
            <a href="#troubleshooting" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              {tr('Troubleshooting')}
            </a>
            <a href="#contact" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              {tr('Contact')}
            </a>
            <a href="/about" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              {tr('About')}
            </a>
          </nav>
          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageSelector isDarkMode={isDarkMode} variant="toolbar" />
            <a
              href={`mailto:${doc.contactEmail}?subject=Novel%20Navigator%20Support`}
              className="inline-flex items-center justify-center min-h-[40px] px-5 py-2 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-[13.5px] font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors"
            >
              {tr('Email Support')}
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1080px] px-6 md:px-10 pt-12 md:pt-16 pb-24">
        <section id="donate" className="pb-12 border-b border-[#bfa57d] dark:border-[#2e2721]">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <p className="inline-flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.08em] text-[#7a4b2a] dark:text-[#d8a978]">
              <Heart className="w-3.5 h-3.5 fill-current" />
              {tr(DONATION_SECTION_COPY.eyebrow)}
            </p>
            <a
              href="/about"
              className="text-[13.5px] font-medium text-[#7a4b2a] dark:text-[#d8a978] underline underline-offset-4 hover:text-[#5c351b] dark:hover:text-[#ecc69c] transition-colors"
            >
              {tr('Read our story')} &rarr;
            </a>
          </div>
          <h1 className="font-serif text-4xl sm:text-5xl md:text-[3.4rem] font-semibold leading-[1.06] tracking-tight mb-4 [text-wrap:balance]">
            {tr(DONATION_SECTION_COPY.heading)}
          </h1>
          <p className="text-base sm:text-[1.05rem] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] max-w-[66ch] mb-8">
            {tr(DONATION_SECTION_COPY.lead)}
          </p>
          <DonateOptionsGrid />
        </section>

        <section className="pt-12 pb-9 border-b border-[#ddd3c5] dark:border-[#2e2721]">
          <p className="text-[13px] font-medium text-[#786c5f] dark:text-[#968979] mb-3.5">
            {doc.appName} &middot; {tr('Reader Support')}
          </p>
          <h2 className="font-serif text-3xl sm:text-4xl md:text-[2.75rem] font-semibold leading-[1.08] tracking-tight mb-4 [text-wrap:balance]">
            {tr(doc.title)}
          </h2>
          <p className="text-base sm:text-[1.05rem] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] max-w-[64ch] mb-7">
            {tr(doc.subtitle)}
          </p>
          <div className="pt-5 border-t border-[#ddd3c5] dark:border-[#2e2721] flex flex-wrap gap-x-6 gap-y-2.5 text-[13.5px] text-[#786c5f] dark:text-[#968979]">
            <span>
              <strong className="font-semibold text-[#1e1915] dark:text-[#efe9e0]">{tr('Email:')}</strong>{' '}
              <a
                href={`mailto:${doc.contactEmail}`}
                className="text-[#7a4b2a] dark:text-[#d8a978] underline underline-offset-4 hover:text-[#5c351b] dark:hover:text-[#ecc69c]"
              >
                {doc.contactEmail}
              </a>
            </span>
            <span>
              <strong className="font-semibold text-[#1e1915] dark:text-[#efe9e0]">{tr('Platforms:')}</strong>{' '}
              {tr(doc.platforms)}
            </span>
            <span>
              <strong className="font-semibold text-[#1e1915] dark:text-[#efe9e0]">{tr('iOS App ID:')}</strong>{' '}
              {doc.bundleId}
            </span>
            <span>
              <strong className="font-semibold text-[#1e1915] dark:text-[#efe9e0]">{tr('Response:')}</strong>{' '}
              {tr(doc.responseExpectation)}
            </span>
          </div>
        </section>

        <section id="faq" className="py-13 border-b border-[#ddd3c5] dark:border-[#2e2721]">
          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-7 lg:gap-14">
            <div>
              <h2 className="font-serif text-3xl sm:text-[2.15rem] font-semibold leading-tight mb-3 [text-wrap:balance]">
                {tr('Common Questions')}
              </h2>
              <p className="text-[14.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
                {tr('Quick guides for guest reading, cross-device sync, audio narration, offline caches, and account management.')}
              </p>
            </div>

            <div className="border-t border-[#ddd3c5] dark:border-[#2e2721]">
              {doc.faqs.map((item) => {
                const isOpen = openFaqId === item.id;
                return (
                  <div
                    key={item.id}
                    id={item.id}
                    className="border-b border-[#ddd3c5] dark:border-[#2e2721]"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                      className="w-full py-5 min-h-[44px] flex items-center justify-between gap-5 text-left cursor-pointer"
                    >
                      <span className="flex flex-col gap-1">
                        <span className="text-[12.5px] text-[#786c5f] dark:text-[#968979]">
                          {tr(item.category)}
                        </span>
                        <span className="text-base font-semibold text-[#1e1915] dark:text-[#efe9e0] leading-snug">
                          {tr(item.question)}
                        </span>
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 text-[#786c5f] dark:text-[#968979] transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="pb-5 max-w-[66ch] space-y-3 text-[15px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
                        {item.answer.map((paragraph, idx) => (
                          <p key={idx}>
                            {renderTextWithEmailLink(tr(paragraph), doc.contactEmail)}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="troubleshooting" className="py-13 border-b border-[#ddd3c5] dark:border-[#2e2721]">
          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-7 lg:gap-14">
            <div>
              <h2 className="font-serif text-3xl sm:text-[2.15rem] font-semibold leading-tight mb-3 [text-wrap:balance]">
                {tr('Troubleshooting')}
              </h2>
              <p className="text-[14.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
                {tr('Step-by-step checks for the most common iPhone and web playback or sync questions.')}
              </p>
            </div>

            <div className="divide-y divide-[#ddd3c5] dark:divide-[#2e2721]">
              {doc.troubleshooting.map((item, idx) => (
                <div
                  key={item.number}
                  className={`grid grid-cols-[36px_1fr] gap-3.5 ${idx === 0 ? 'pb-5' : 'py-5'}`}
                >
                  <span
                    aria-hidden="true"
                    className="text-[13.5px] font-semibold text-[#786c5f] dark:text-[#968979] tabular-nums pt-0.5"
                  >
                    {item.number}.
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-[#1e1915] dark:text-[#efe9e0] mb-1.5">
                      {tr(item.title)}
                    </h3>
                    <p className="text-[14.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] max-w-[64ch]">
                      {tr(item.steps)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="contact" className="pt-13">
          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-7 lg:gap-14">
            <div>
              <h2 className="font-serif text-3xl sm:text-[2.15rem] font-semibold leading-tight mb-3 [text-wrap:balance]">
                {tr('Direct Support')}
              </h2>
              <p className="text-[14.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
                {tr('Need help with a specific book, account request, or bug report? Reach us directly by email.')}
              </p>
            </div>

            <div className="bg-[#f3ede4] dark:bg-[#1a1613] border border-[#ddd3c5] dark:border-[#2e2721] rounded-lg p-7">
              <h3 className="font-serif text-[1.65rem] font-semibold mb-2.5">
                {tr('Contact Novel Navigator Support')}
              </h3>
              <p className="text-[15px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] max-w-[62ch] mb-5">
                {tr('Send a message to')}{' '}
                <a
                  href={`mailto:${doc.contactEmail}`}
                  className="text-[#7a4b2a] dark:text-[#d8a978] underline underline-offset-4 hover:text-[#5c351b] dark:hover:text-[#ecc69c]"
                >
                  {doc.contactEmail}
                </a>{' '}
                {tr('for technical support, account deletion assistance, or library feedback.')}
              </p>
              <p className="text-[13.5px] font-semibold text-[#1e1915] dark:text-[#efe9e0] mb-2.5">
                {tr('Helpful details to include:')}
              </p>
              <ul className="list-disc pl-5 space-y-2 text-[14.5px] text-[#564c42] dark:text-[#c2b6a6] mb-6">
                {doc.contactChecklist.map((line, idx) => (
                  <li key={idx}>{tr(line)}</li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <a
                  href={`mailto:${doc.contactEmail}?subject=Novel%20Navigator%20Support`}
                  className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-sm font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors"
                >
                  {tr('Send Support Email')}
                </a>
                <span className="text-[13.5px] text-[#786c5f] dark:text-[#968979]">
                  {tr(doc.responseExpectation)}
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#ddd3c5] dark:border-[#2e2721] py-8 px-6 md:px-10">
        <div className="mx-auto max-w-[1080px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[13.5px] text-[#786c5f] dark:text-[#968979]">
          <span>
            {doc.appName} &middot; {doc.bundleId}
          </span>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[#564c42] dark:text-[#c2b6a6]">
            <a href="/about" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4">
              {tr('About Novel Navigator')}
            </a>
            <a href="/privacy" className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4">
              {tr('Privacy Policy')}
            </a>
            <a href={`mailto:${doc.contactEmail}`} className="hover:text-[#1e1915] dark:hover:text-[#efe9e0] hover:underline underline-offset-4">
              {doc.contactEmail}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
