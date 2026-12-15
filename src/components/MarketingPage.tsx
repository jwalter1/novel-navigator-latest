import React, { useEffect, useState } from 'react';
import { MARKETING_PAGE_CONTENT, type MarketingBookEdition } from '../data/marketingPageContent';

const BookCoverThumb: React.FC<{ book: MarketingBookEdition; eager?: boolean }> = ({
  book,
  eager = false,
}) => {
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative aspect-[2/3] w-full rounded overflow-hidden bg-gradient-to-br from-[#2a231d] to-[#171310] border border-[#ddd3c5] dark:border-[#2d2620]">
      {!failed ? (
        <img
          src={book.coverSrc}
          alt={`${book.title} by ${book.author} cover artwork`}
          loading={eager ? 'eager' : 'lazy'}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="relative z-10 w-full h-full object-cover block"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-3 text-center font-serif text-base text-[#efe9e0]">
          <span>{book.title}</span>
        </div>
      )}
    </div>
  );
};

export const MarketingPage: React.FC = () => {
  const doc = MARKETING_PAGE_CONTENT;

  useEffect(() => {
    document.title = `${doc.appName} — Classic Literature as a Visual Novel`;
  }, [doc.appName]);

  return (
    <div className="min-h-screen bg-[#d6bf9b] text-[#1c1714] dark:bg-[#120f0d] dark:text-[#f1ebe2] font-sans antialiased">
      <header className="border-b border-[#ddd3c5] dark:border-[#2d2620] bg-[#d6bf9b] dark:bg-[#120f0d]">
        <div className="mx-auto max-w-[1180px] px-6 md:px-10 py-5 flex items-center justify-between gap-8">
          <a
            href="/marketing"
            className="font-serif text-[1.45rem] font-semibold tracking-tight text-[#1c1714] dark:text-[#f1ebe2] whitespace-nowrap shrink-0"
          >
            {doc.appName}
          </a>
          <nav
            aria-label="Page sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[#564c42] dark:text-[#c2b6a6]"
          >
            <a href="#experience" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              Experience
            </a>
            <a href="#archive" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              Archive
            </a>
            <a href="#privacy" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              Privacy
            </a>
            <a href="/intro" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              Tour
            </a>
            <a href="/support" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors">
              Support
            </a>
          </nav>
          <a
            href={doc.primaryCtaHref}
            className="inline-flex items-center justify-center min-h-[40px] px-4.5 py-2 rounded-md bg-[#1c1714] text-[#faf7f2] dark:bg-[#f1ebe2] dark:text-[#120f0d] text-[13.5px] font-semibold hover:bg-[#352d26] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors"
          >
            {doc.primaryCtaLabel}
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-[1180px] px-6 md:px-10">
        <section className="pt-14 pb-12 lg:pt-20 lg:pb-14">
          <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-11 lg:gap-14 items-stretch">
            <div className="flex flex-col justify-center">
              <p className="text-[13px] font-medium text-[#786c5f] dark:text-[#968979] mb-4">
                {doc.eyebrow}
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[3.75rem] font-semibold leading-[1.05] tracking-[-0.02em] mb-5 [text-wrap:balance]">
                {doc.headline}
              </h1>
              <p className="text-base sm:text-[1.05rem] leading-[1.7] text-[#564c42] dark:text-[#c2b6a6] max-w-[56ch] mb-8">
                {doc.subheadline}
              </p>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
                <a
                  href={doc.primaryCtaHref}
                  className="inline-flex items-center justify-center min-h-[44px] px-5.5 py-2.5 rounded-md bg-[#1c1714] text-[#faf7f2] dark:bg-[#f1ebe2] dark:text-[#120f0d] text-sm font-semibold hover:bg-[#352d26] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors"
                >
                  {doc.primaryCtaLabel}
                </a>
                <a
                  href={doc.secondaryCtaHref}
                  className="text-sm font-semibold text-[#1c1714] dark:text-[#f1ebe2] underline underline-offset-4 hover:text-[#7a4b2a] dark:hover:text-[#d8a978] whitespace-nowrap transition-colors"
                >
                  {doc.secondaryCtaLabel}
                </a>
              </div>
            </div>

            <div className="bg-[#f2ece2] dark:bg-[#1a1613] border border-[#ddd3c5] dark:border-[#2d2620] rounded-lg p-6 flex flex-col justify-between gap-4">
              <div className="grid grid-cols-3 gap-3.5 items-end">
                {doc.heroBooks.map((book, idx) => (
                  <figure key={book.id} className="m-0">
                    <BookCoverThumb book={book} eager={idx === 0} />
                    <figcaption className="mt-2.5 flex flex-col gap-0.5 text-xs leading-snug">
                      <strong className="font-semibold text-[#1c1714] dark:text-[#f1ebe2] truncate">
                        {book.title}
                      </strong>
                      <span className="text-[#786c5f] dark:text-[#968979] truncate">
                        {book.author}
                      </span>
                    </figcaption>
                  </figure>
                ))}
              </div>
              <p className="pt-3.5 border-t border-[#ddd3c5] dark:border-[#2d2620] font-serif italic text-[0.95rem] text-[#786c5f] dark:text-[#968979]">
                {doc.heroCaption}
              </p>
            </div>
          </div>

          <div
            aria-label="Archive overview"
            className="mt-11 border-y border-[#ddd3c5] dark:border-[#2d2620] grid grid-cols-2 md:grid-cols-4"
          >
            {doc.metrics.map((metric) => (
              <div key={metric.label} className="py-6 pr-4">
                <div className="font-serif text-[2rem] font-semibold leading-tight tabular-nums text-[#1c1714] dark:text-[#f1ebe2] mb-1.5">
                  {metric.value}
                </div>
                <div className="text-[13.5px] text-[#786c5f] dark:text-[#968979]">
                  {metric.label}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section id="experience" className="py-18 border-b border-[#ddd3c5] dark:border-[#2d2620]">
          <div className="max-w-[640px] mb-10">
            <p className="text-[13px] font-medium text-[#786c5f] dark:text-[#968979] mb-3">
              {doc.capabilitiesIntro.kicker}
            </p>
            <h2 className="font-serif text-3xl sm:text-[2.65rem] font-semibold leading-[1.12] tracking-tight mb-3.5 [text-wrap:balance]">
              {doc.capabilitiesIntro.title}
            </h2>
            <p className="text-[15.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
              {doc.capabilitiesIntro.description}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {doc.capabilities.map((cap) => (
              <article
                key={cap.number}
                className={`bg-[#f2ece2] dark:bg-[#1a1613] border border-[#ddd3c5] dark:border-[#2d2620] rounded-lg p-7 ${
                  cap.span === 'wide' ? 'lg:col-span-2' : 'lg:col-span-1'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="block text-[13px] font-semibold text-[#786c5f] dark:text-[#968979] tabular-nums mb-3"
                >
                  {cap.number}.
                </span>
                <h3 className="font-serif text-[1.65rem] font-semibold leading-snug mb-2.5">
                  {cap.title}
                </h3>
                <p className="text-[15px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] max-w-[58ch]">
                  {cap.description}
                </p>
              </article>
            ))}
          </div>
        </section>

        <section id="archive" className="py-18 border-b border-[#ddd3c5] dark:border-[#2d2620]">
          <div className="max-w-[640px] mb-10">
            <p className="text-[13px] font-medium text-[#786c5f] dark:text-[#968979] mb-3">
              {doc.archiveIntro.kicker}
            </p>
            <h2 className="font-serif text-3xl sm:text-[2.65rem] font-semibold leading-[1.12] tracking-tight mb-3.5 [text-wrap:balance]">
              {doc.archiveIntro.title}
            </h2>
            <p className="text-[15.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
              {doc.archiveIntro.description}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-5 gap-y-7">
            {doc.featuredArchive.map((book) => (
              <article key={book.id} className="flex flex-col">
                <BookCoverThumb book={book} />
                <div className="pt-3">
                  <p className="text-xs text-[#786c5f] dark:text-[#968979] mb-1">
                    {book.meta}
                  </p>
                  <h3 className="font-serif text-[1.2rem] font-semibold leading-tight mb-1">
                    {book.title}
                  </h3>
                  <p className="text-[13px] text-[#564c42] dark:text-[#c2b6a6]">
                    {book.author}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section id="privacy" className="py-18 border-b border-[#ddd3c5] dark:border-[#2d2620]">
          <div className="max-w-[640px] mb-8">
            <p className="text-[13px] font-medium text-[#786c5f] dark:text-[#968979] mb-3">
              {doc.privacyIntro.kicker}
            </p>
            <h2 className="font-serif text-3xl sm:text-[2.65rem] font-semibold leading-[1.12] tracking-tight [text-wrap:balance]">
              {doc.privacyIntro.title}
            </h2>
          </div>

          <p className="font-serif italic text-2xl sm:text-[2rem] leading-[1.38] text-[#1c1714] dark:text-[#f1ebe2] max-w-[44ch] mb-9">
            &ldquo;{doc.privacyIntro.statement}&rdquo;
          </p>

          <div className="pt-7 border-t border-[#ddd3c5] dark:border-[#2d2620] grid grid-cols-1 md:grid-cols-3 gap-8">
            {doc.trustItems.map((item) => (
              <div key={item.title}>
                <h3 className="text-base font-semibold mb-2">{item.title}</h3>
                <p className="text-[14.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6]">
                  {item.description}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-7 flex flex-wrap gap-x-6 gap-y-3">
            <a
              href="/privacy"
              className="text-sm font-semibold text-[#1c1714] dark:text-[#f1ebe2] underline underline-offset-4 hover:text-[#7a4b2a] dark:hover:text-[#d8a978]"
            >
              Read Privacy Policy
            </a>
            <a
              href="/support"
              className="text-sm font-semibold text-[#1c1714] dark:text-[#f1ebe2] underline underline-offset-4 hover:text-[#7a4b2a] dark:hover:text-[#d8a978]"
            >
              Visit Reader Support
            </a>
          </div>
        </section>

        <section className="py-18 md:py-22 text-center">
          <h2 className="font-serif text-3xl sm:text-5xl font-semibold leading-tight mb-3.5 [text-wrap:balance]">
            {doc.closing.title}
          </h2>
          <p className="mx-auto max-w-[52ch] text-[15.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] mb-7">
            {doc.closing.description}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
            <a
              href={doc.closing.ctaHref}
              className="inline-flex items-center justify-center min-h-[44px] px-5.5 py-2.5 rounded-md bg-[#1c1714] text-[#faf7f2] dark:bg-[#f1ebe2] dark:text-[#120f0d] text-sm font-semibold hover:bg-[#352d26] dark:hover:bg-[#ddd3c5] whitespace-nowrap shrink-0 transition-colors"
            >
              {doc.closing.ctaLabel}
            </a>
            <a
              href="/support"
              className="text-sm font-semibold text-[#1c1714] dark:text-[#f1ebe2] underline underline-offset-4 hover:text-[#7a4b2a] dark:hover:text-[#d8a978] whitespace-nowrap"
            >
              Need help? Visit Support
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#ddd3c5] dark:border-[#2d2620] py-8 px-6 md:px-10">
        <div className="mx-auto max-w-[1180px] flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[13.5px] text-[#786c5f] dark:text-[#968979]">
          <span>
            {doc.appName} &middot; {doc.bundleId}
          </span>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[#564c42] dark:text-[#c2b6a6]">
            <a href="/support" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4">
              Support
            </a>
            <a href="/privacy" className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4">
              Privacy Policy
            </a>
            <a href={`mailto:${doc.contactEmail}`} className="hover:text-[#1c1714] dark:hover:text-[#f1ebe2] hover:underline underline-offset-4">
              {doc.contactEmail}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
