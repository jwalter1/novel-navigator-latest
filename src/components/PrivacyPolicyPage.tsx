import React, { useEffect, useMemo, useState } from 'react';
import { PRIVACY_POLICY_CONTENT } from '../data/privacyPolicyContent';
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

export const PrivacyPolicyPage: React.FC = () => {
  const doc = PRIVACY_POLICY_CONTENT;
  const [isDarkMode] = useState<boolean>(readInitialDarkMode);

  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [isDarkMode]);

  const translatableStrings = useMemo(
    () => [
      doc.title,
      'Legal',
      doc.subtitle,
      'Effective Date:',
      doc.effectiveDate,
      'iOS App ID:',
      'Contact:',
      'At a Glance',
      ...doc.summaryRows.flatMap((r) => [r.label, r.value]),
      ...doc.sections.flatMap((s) => [
        s.title,
        ...(s.paragraphs ?? []),
        ...(s.bullets ?? []).flatMap((b) => [b.lead, b.text]),
        s.closing,
      ]),
      'Last updated',
      'Back to Library',
    ],
    [doc],
  );
  const tr = useTranslatedTexts(translatableStrings);

  useEffect(() => {
    document.title = `${tr(doc.title)} — ${doc.appName}`;
  }, [tr, doc.title, doc.appName]);

  return (
    <div className="min-h-screen bg-[#d6bf9b] text-[#1e1915] dark:bg-[#120f0d] dark:text-[#efe9e0] font-sans antialiased selection:bg-[#7a4b2a]/20 dark:selection:bg-[#d8a978]/25">
      <main className="mx-auto max-w-[760px] px-6 py-14 sm:px-10 sm:py-20">
        <header className="pb-8 border-b border-[#ddd3c5] dark:border-[#2e2721]">
          <div className="flex items-center justify-between gap-4 mb-3.5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#786c5f] dark:text-[#968979]">
              <a href="/" className="hover:underline underline-offset-4">
                {doc.appName}
              </a>{' '}
              &middot; {tr('Legal')}
            </p>
            <LanguageSelector isDarkMode={isDarkMode} variant="toolbar" />
          </div>
          <h1 className="font-serif text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] mb-4">
            {tr(doc.title)}
          </h1>
          <p className="text-base sm:text-[1.05rem] leading-relaxed text-[#574d43] dark:text-[#c2b6a6] max-w-[62ch] mb-6">
            {tr(doc.subtitle)}
          </p>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-[#786c5f] dark:text-[#968979]">
            <span>
              <strong className="font-medium text-[#1e1915] dark:text-[#efe9e0]">
                {tr('Effective Date:')}
              </strong>{' '}
              {tr(doc.effectiveDate)}
            </span>
            <span>
              <strong className="font-medium text-[#1e1915] dark:text-[#efe9e0]">
                {tr('iOS App ID:')}
              </strong>{' '}
              {doc.bundleId}
            </span>
            <span>
              <strong className="font-medium text-[#1e1915] dark:text-[#efe9e0]">
                {tr('Contact:')}
              </strong>{' '}
              <a
                href={`mailto:${doc.contactEmail}`}
                className="text-[#7a4b2a] dark:text-[#d8a978] underline underline-offset-4 hover:text-[#5c351b] dark:hover:text-[#ecc69c] transition-colors"
              >
                {doc.contactEmail}
              </a>
            </span>
          </div>
        </header>

        <aside
          aria-label="Privacy at a glance"
          className="my-10 bg-[#c7ae87] dark:bg-[#1a1613] border-t-2 border-[#1e1915] dark:border-[#efe9e0] border-b border-b-[#ddd3c5] dark:border-b-[#2e2721] px-6 pt-6 pb-2"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#786c5f] dark:text-[#968979] mb-4">
            {tr('At a Glance')}
          </p>
          <dl className="divide-y divide-[#ddd3c5] dark:divide-[#2e2721]">
            {doc.summaryRows.map((row) => (
              <div
                key={row.label}
                className="py-3 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-1 sm:gap-5"
              >
                <dt className="text-[13.5px] font-semibold text-[#1e1915] dark:text-[#efe9e0]">
                  {tr(row.label)}
                </dt>
                <dd className="text-[14.5px] leading-relaxed text-[#574d43] dark:text-[#c2b6a6]">
                  {tr(row.value)}
                </dd>
              </div>
            ))}
          </dl>
        </aside>

        <article className="divide-y divide-[#ddd3c5] dark:divide-[#2e2721]">
          {doc.sections.map((section) => (
            <section key={section.id} id={section.id} className="py-8">
              <div className="flex items-baseline gap-3.5 mb-4">
                <span
                  aria-hidden="true"
                  className="text-xs font-semibold tracking-[0.08em] text-[#786c5f] dark:text-[#968979] tabular-nums shrink-0"
                >
                  {section.number}
                </span>
                <h2 className="font-serif text-2xl sm:text-[1.9rem] font-semibold leading-tight">
                  {tr(section.title)}
                </h2>
              </div>

              <div className="max-w-[68ch] space-y-3.5 text-[15.5px] leading-[1.7] text-[#574d43] dark:text-[#c2b6a6]">
                {section.paragraphs?.map((paragraph, index) => (
                  <p key={index}>
                    {renderTextWithEmailLink(tr(paragraph), doc.contactEmail)}
                  </p>
                ))}

                {section.bullets && section.bullets.length > 0 && (
                  <ul className="list-disc pl-5 space-y-3 pt-1">
                    {section.bullets.map((bullet, index) => (
                      <li key={index} className="pl-1">
                        {bullet.lead && (
                          <strong className="font-semibold text-[#1e1915] dark:text-[#efe9e0]">
                            {tr(bullet.lead)}{' '}
                          </strong>
                        )}
                        {renderTextWithEmailLink(tr(bullet.text), doc.contactEmail)}
                      </li>
                    ))}
                  </ul>
                )}

                {section.closing && (
                  <p className="pt-1 font-medium text-[#1e1915] dark:text-[#efe9e0]">
                    {renderTextWithEmailLink(tr(section.closing), doc.contactEmail)}
                  </p>
                )}
              </div>
            </section>
          ))}
        </article>

        <footer className="mt-10 pt-6 border-t border-[#ddd3c5] dark:border-[#2e2721] flex flex-wrap justify-between gap-x-6 gap-y-2 text-[13px] text-[#786c5f] dark:text-[#968979]">
          <a href="/" className="hover:underline underline-offset-4">
            {tr('Back to Library')} · {doc.appName}
          </a>
          <span>
            {tr('Last updated')} {tr(doc.effectiveDate)}
          </span>
        </footer>
      </main>
    </div>
  );
};
