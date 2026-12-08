import { MARKETING_PAGE_CONTENT } from '../src/data/marketingPageContent.ts';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderMarketingPageHtml(): string {
  const doc = MARKETING_PAGE_CONTENT;
  const pageTitle = `${doc.appName} — Classic Literature as a Visual Novel`;

  const heroPlatesHtml = doc.heroBooks
    .map(
      (book, idx) => `
      <figure class="hero-plate hero-plate-${idx + 1}">
        <div class="cover-frame">
          <img
            src="${escapeHtml(book.coverSrc)}"
            alt="${escapeHtml(book.title)} by ${escapeHtml(book.author)} cover artwork"
            loading="${idx === 0 ? 'eager' : 'lazy'}"
            referrerpolicy="no-referrer"
            onerror="this.style.display='none'"
          />
          <div class="cover-fallback" aria-hidden="true">
            <span>${escapeHtml(book.title)}</span>
          </div>
        </div>
        <figcaption class="plate-label">
          <strong>${escapeHtml(book.title)}</strong>
          <span>${escapeHtml(book.author)}</span>
        </figcaption>
      </figure>`,
    )
    .join('');

  const metricsHtml = doc.metrics
    .map(
      (metric) => `
      <div class="metric-cell">
        <div class="metric-value">${escapeHtml(metric.value)}</div>
        <div class="metric-label">${escapeHtml(metric.label)}</div>
      </div>`,
    )
    .join('');

  const capabilitiesHtml = doc.capabilities
    .map(
      (cap) => `
      <article class="bento-card ${cap.span === 'wide' ? 'bento-wide' : 'bento-narrow'}">
        <span class="cap-num" aria-hidden="true">${escapeHtml(cap.number)}.</span>
        <h3>${escapeHtml(cap.title)}</h3>
        <p>${escapeHtml(cap.description)}</p>
      </article>`,
    )
    .join('');

  const archiveHtml = doc.featuredArchive
    .map(
      (book) => `
      <article class="book-card">
        <div class="cover-frame archive-cover">
          <img
            src="${escapeHtml(book.coverSrc)}"
            alt="${escapeHtml(book.title)} by ${escapeHtml(book.author)} cover illustration"
            loading="lazy"
            referrerpolicy="no-referrer"
            onerror="this.style.display='none'"
          />
          <div class="cover-fallback" aria-hidden="true">
            <span>${escapeHtml(book.title)}</span>
          </div>
        </div>
        <div class="book-meta">
          <p class="book-kicker">${escapeHtml(book.meta)}</p>
          <h3>${escapeHtml(book.title)}</h3>
          <p class="book-author">${escapeHtml(book.author)}</p>
        </div>
      </article>`,
    )
    .join('');

  const trustHtml = doc.trustItems
    .map(
      (item) => `
      <div class="trust-col">
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.description)}</p>
      </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>${escapeHtml(pageTitle)}</title>
    <meta name="description" content="${escapeHtml(doc.subheadline)}" />
    <meta property="og:title" content="${escapeHtml(pageTitle)}" />
    <meta property="og:description" content="${escapeHtml(doc.subheadline)}" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
    <style>
      :root {
        --bg: #faf7f2;
        --surface: #f2ece2;
        --ink: #1c1714;
        --ink-muted: #564c42;
        --ink-subtle: #786c5f;
        --rule: #ddd3c5;
        --accent: #7a4b2a;
        --accent-hover: #5c351b;
        --btn-bg: #1c1714;
        --btn-fg: #faf7f2;
        --btn-hover: #352d26;
      }

      @media (prefers-color-scheme: dark) {
        :root {
          --bg: #120f0d;
          --surface: #1a1613;
          --ink: #f1ebe2;
          --ink-muted: #c2b6a6;
          --ink-subtle: #968979;
          --rule: #2d2620;
          --accent: #d8a978;
          --accent-hover: #ecc69c;
          --btn-bg: #f1ebe2;
          --btn-fg: #120f0d;
          --btn-hover: #ddd3c5;
        }
      }

      * {
        box-sizing: border-box;
      }

      html {
        scroll-behavior: smooth;
        -webkit-text-size-adjust: 100%;
      }

      @media (prefers-reduced-motion: reduce) {
        html {
          scroll-behavior: auto;
        }
        *, *::before, *::after {
          transition-duration: 0.01ms !important;
        }
      }

      body {
        margin: 0;
        background: var(--bg);
        color: var(--ink);
        font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 16px;
        line-height: 1.65;
        -webkit-font-smoothing: antialiased;
        padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
      }

      .topbar {
        border-bottom: 1px solid var(--rule);
        background: var(--bg);
      }

      .topbar-inner {
        max-width: 1180px;
        margin: 0 auto;
        padding: 18px 24px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 32px;
      }

      @media (min-width: 768px) {
        .topbar-inner {
          padding: 20px 40px;
        }
      }

      .brand {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: 1.45rem;
        font-weight: 600;
        color: var(--ink);
        text-decoration: none;
        white-space: nowrap;
        flex-shrink: 0;
        letter-spacing: -0.01em;
      }

      .nav-links {
        display: none;
        align-items: center;
        gap: 28px;
      }

      @media (min-width: 768px) {
        .nav-links {
          display: flex;
        }
      }

      .nav-links a {
        font-size: 14px;
        font-weight: 500;
        color: var(--ink-muted);
        text-decoration: none;
        white-space: nowrap;
        flex-shrink: 0;
        transition: color 150ms ease;
      }

      .nav-links a:hover {
        color: var(--ink);
        text-decoration: underline;
        text-underline-offset: 5px;
      }

      .primary-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 11px 22px;
        border-radius: 6px;
        background: var(--btn-bg);
        color: var(--btn-fg);
        font-size: 14px;
        font-weight: 600;
        text-decoration: none;
        white-space: nowrap;
        flex-shrink: 0;
        min-height: 44px;
        transition: background-color 150ms ease;
      }

      .primary-btn:hover {
        background: var(--btn-hover);
      }

      .topbar .primary-btn {
        min-height: 40px;
        padding: 9px 18px;
        font-size: 13.5px;
      }

      .secondary-link {
        font-size: 14px;
        font-weight: 600;
        color: var(--ink);
        text-decoration: underline;
        text-underline-offset: 4px;
        white-space: nowrap;
        transition: color 150ms ease;
      }

      .secondary-link:hover {
        color: var(--accent);
      }

      a:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 3px;
      }

      .container {
        max-width: 1180px;
        margin: 0 auto;
        padding: 0 24px;
      }

      @media (min-width: 768px) {
        .container {
          padding: 0 40px;
        }
      }

      .hero {
        padding: 56px 0 48px;
      }

      @media (min-width: 960px) {
        .hero {
          padding: 80px 0 56px;
        }
      }

      .hero-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 44px;
        align-items: stretch;
      }

      @media (min-width: 960px) {
        .hero-grid {
          grid-template-columns: 1.05fr 0.95fr;
          gap: 56px;
        }
      }

      .hero-copy {
        display: flex;
        flex-direction: column;
        justify-content: center;
      }

      .kicker {
        font-size: 13px;
        font-weight: 500;
        color: var(--ink-subtle);
        margin: 0 0 18px;
      }

      h1 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: clamp(2.5rem, 4.6vw, 3.85rem);
        font-weight: 600;
        line-height: 1.05;
        letter-spacing: -0.02em;
        margin: 0 0 22px;
        text-wrap: balance;
      }

      .lead {
        margin: 0 0 32px;
        max-width: 56ch;
        font-size: 1.05rem;
        line-height: 1.7;
        color: var(--ink-muted);
      }

      .hero-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 16px 26px;
      }

      .hero-visual {
        background: var(--surface);
        border: 1px solid var(--rule);
        border-radius: 8px;
        padding: 24px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 18px;
      }

      .hero-plates {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 14px;
        align-items: end;
      }

      .hero-plate {
        margin: 0;
      }

      .cover-frame {
        position: relative;
        aspect-ratio: 2 / 3;
        width: 100%;
        border-radius: 4px;
        overflow: hidden;
        background: linear-gradient(145deg, #2a231d 0%, #171310 100%);
        border: 1px solid var(--rule);
      }

      .cover-frame img {
        position: relative;
        z-index: 1;
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .cover-fallback {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 12px;
        text-align: center;
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: 1rem;
        color: #efe9e0;
      }

      .plate-label {
        margin-top: 10px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 12px;
        line-height: 1.35;
      }

      .plate-label strong {
        color: var(--ink);
        font-weight: 600;
      }

      .plate-label span {
        color: var(--ink-subtle);
      }

      .figure-caption {
        margin: 0;
        padding-top: 14px;
        border-top: 1px solid var(--rule);
        font-family: "Cormorant Garamond", Georgia, serif;
        font-style: italic;
        font-size: 0.95rem;
        color: var(--ink-subtle);
      }

      .metrics-strip {
        margin-top: 44px;
        border-top: 1px solid var(--rule);
        border-bottom: 1px solid var(--rule);
        display: grid;
        grid-template-columns: repeat(2, 1fr);
      }

      @media (min-width: 768px) {
        .metrics-strip {
          grid-template-columns: repeat(4, 1fr);
        }
      }

      .metric-cell {
        padding: 24px 16px 24px 0;
      }

      .metric-value {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: 2rem;
        font-weight: 600;
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
        color: var(--ink);
        margin-bottom: 6px;
      }

      .metric-label {
        font-size: 13.5px;
        color: var(--ink-subtle);
      }

      .band {
        padding: 72px 0;
        border-bottom: 1px solid var(--rule);
      }

      .band-header {
        max-width: 640px;
        margin-bottom: 40px;
      }

      .band-header h2 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: clamp(2rem, 3.6vw, 2.75rem);
        font-weight: 600;
        line-height: 1.12;
        letter-spacing: -0.015em;
        margin: 0 0 14px;
        text-wrap: balance;
      }

      .band-header p {
        margin: 0;
        color: var(--ink-muted);
        font-size: 15.5px;
      }

      .bento-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 20px;
      }

      @media (min-width: 860px) {
        .bento-grid {
          grid-template-columns: repeat(3, 1fr);
        }
        .bento-wide {
          grid-column: span 2;
        }
        .bento-narrow {
          grid-column: span 1;
        }
      }

      .bento-card {
        background: var(--surface);
        border: 1px solid var(--rule);
        border-radius: 8px;
        padding: 28px;
      }

      .cap-num {
        display: block;
        font-size: 13px;
        font-weight: 600;
        color: var(--ink-subtle);
        font-variant-numeric: tabular-nums;
        margin-bottom: 12px;
      }

      .bento-card h3 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: 1.65rem;
        font-weight: 600;
        line-height: 1.2;
        margin: 0 0 10px;
      }

      .bento-card p {
        margin: 0;
        font-size: 15px;
        color: var(--ink-muted);
        max-width: 58ch;
      }

      .archive-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 24px 18px;
      }

      @media (min-width: 680px) {
        .archive-grid {
          grid-template-columns: repeat(3, 1fr);
          gap: 32px 24px;
        }
      }

      @media (min-width: 1024px) {
        .archive-grid {
          grid-template-columns: repeat(6, 1fr);
          gap: 24px 20px;
        }
      }

      .book-card {
        display: flex;
        flex-direction: column;
      }

      .book-meta {
        padding-top: 12px;
      }

      .book-kicker {
        margin: 0 0 4px;
        font-size: 12px;
        color: var(--ink-subtle);
      }

      .book-card h3 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: 1.2rem;
        font-weight: 600;
        line-height: 1.2;
        margin: 0 0 3px;
      }

      .book-author {
        margin: 0;
        font-size: 13px;
        color: var(--ink-muted);
      }

      .trust-statement {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-style: italic;
        font-size: clamp(1.5rem, 2.8vw, 2rem);
        line-height: 1.38;
        color: var(--ink);
        max-width: 44ch;
        margin: 0 0 36px;
      }

      .trust-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 28px;
        padding-top: 28px;
        border-top: 1px solid var(--rule);
      }

      @media (min-width: 768px) {
        .trust-grid {
          grid-template-columns: repeat(3, 1fr);
          gap: 36px;
        }
      }

      .trust-col h3 {
        font-size: 16px;
        font-weight: 600;
        margin: 0 0 8px;
      }

      .trust-col p {
        margin: 0;
        font-size: 14.5px;
        color: var(--ink-muted);
      }

      .trust-links {
        margin-top: 28px;
        display: flex;
        flex-wrap: wrap;
        gap: 14px 24px;
      }

      .closing {
        padding: 72px 0 84px;
        text-align: center;
      }

      .closing h2 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: clamp(2.1rem, 4vw, 3rem);
        font-weight: 600;
        line-height: 1.1;
        margin: 0 0 14px;
        text-wrap: balance;
      }

      .closing p {
        margin: 0 auto 28px;
        max-width: 52ch;
        color: var(--ink-muted);
        font-size: 15.5px;
      }

      .closing-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 16px 24px;
      }

      .footer {
        border-top: 1px solid var(--rule);
        padding: 28px 0 44px;
      }

      .footer-inner {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px 24px;
        font-size: 13.5px;
        color: var(--ink-subtle);
      }

      .footer-links {
        display: flex;
        flex-wrap: wrap;
        gap: 16px 24px;
      }

      .footer-links a {
        color: var(--ink-muted);
        text-decoration: none;
      }

      .footer-links a:hover {
        color: var(--ink);
        text-decoration: underline;
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="topbar-inner">
        <a href="/marketing" class="brand">${escapeHtml(doc.appName)}</a>
        <nav class="nav-links" aria-label="Page sections">
          <a href="#experience">Experience</a>
          <a href="#archive">Archive</a>
          <a href="#privacy">Privacy</a>
          <a href="/support">Support</a>
        </nav>
        <a href="${escapeHtml(doc.primaryCtaHref)}" class="primary-btn">${escapeHtml(doc.primaryCtaLabel)}</a>
      </div>
    </header>

    <main class="container">
      <section class="hero">
        <div class="hero-grid">
          <div class="hero-copy">
            <p class="kicker">${escapeHtml(doc.eyebrow)}</p>
            <h1>${escapeHtml(doc.headline)}</h1>
            <p class="lead">${escapeHtml(doc.subheadline)}</p>
            <div class="hero-actions">
              <a href="${escapeHtml(doc.primaryCtaHref)}" class="primary-btn">${escapeHtml(doc.primaryCtaLabel)}</a>
              <a href="${escapeHtml(doc.secondaryCtaHref)}" class="secondary-link">${escapeHtml(doc.secondaryCtaLabel)}</a>
            </div>
          </div>
          <div class="hero-visual">
            <div class="hero-plates">
              ${heroPlatesHtml}
            </div>
            <p class="figure-caption">${escapeHtml(doc.heroCaption)}</p>
          </div>
        </div>

        <div class="metrics-strip" aria-label="Archive overview">
          ${metricsHtml}
        </div>
      </section>

      <section id="experience" class="band">
        <div class="band-header">
          <p class="kicker">${escapeHtml(doc.capabilitiesIntro.kicker)}</p>
          <h2>${escapeHtml(doc.capabilitiesIntro.title)}</h2>
          <p>${escapeHtml(doc.capabilitiesIntro.description)}</p>
        </div>
        <div class="bento-grid">
          ${capabilitiesHtml}
        </div>
      </section>

      <section id="archive" class="band">
        <div class="band-header">
          <p class="kicker">${escapeHtml(doc.archiveIntro.kicker)}</p>
          <h2>${escapeHtml(doc.archiveIntro.title)}</h2>
          <p>${escapeHtml(doc.archiveIntro.description)}</p>
        </div>
        <div class="archive-grid">
          ${archiveHtml}
        </div>
      </section>

      <section id="privacy" class="band">
        <div class="band-header">
          <p class="kicker">${escapeHtml(doc.privacyIntro.kicker)}</p>
          <h2>${escapeHtml(doc.privacyIntro.title)}</h2>
        </div>
        <p class="trust-statement">&ldquo;${escapeHtml(doc.privacyIntro.statement)}&rdquo;</p>
        <div class="trust-grid">
          ${trustHtml}
        </div>
        <div class="trust-links">
          <a href="/privacy" class="secondary-link">Read Privacy Policy</a>
          <a href="/support" class="secondary-link">Visit Reader Support</a>
        </div>
      </section>

      <section class="closing">
        <h2>${escapeHtml(doc.closing.title)}</h2>
        <p>${escapeHtml(doc.closing.description)}</p>
        <div class="closing-actions">
          <a href="${escapeHtml(doc.closing.ctaHref)}" class="primary-btn">${escapeHtml(doc.closing.ctaLabel)}</a>
          <a href="/support" class="secondary-link">Need help? Visit Support</a>
        </div>
      </section>
    </main>

    <footer class="footer">
      <div class="container footer-inner">
        <span>${escapeHtml(doc.appName)} &middot; ${escapeHtml(doc.bundleId)}</span>
        <div class="footer-links">
          <a href="/support">Support</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a>
        </div>
      </div>
    </footer>
  </body>
</html>`;
}
