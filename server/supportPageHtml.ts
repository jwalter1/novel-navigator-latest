import { SUPPORT_PAGE_CONTENT } from '../src/data/supportPageContent.ts';
import {
  DONATION_OPTIONS,
  DONATION_SECTION_COPY,
} from '../src/data/donationOptions.ts';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function linkifyEmail(escapedText: string, email: string): string {
  const escapedEmail = escapeHtml(email);
  const anchor = `<a href="mailto:${escapedEmail}">${escapedEmail}</a>`;
  return escapedText.split(escapedEmail).join(anchor);
}

export function renderSupportPageHtml(): string {
  const doc = SUPPORT_PAGE_CONTENT;
  const pageTitle = `${doc.title} — ${doc.appName}`;

  const donateCardsHtml = DONATION_OPTIONS.map((option) => {
    const quickAmountsHtml =
      option.quickAmounts && option.quickAmounts.length > 0
        ? `<div class="donate-amounts" aria-label="Quick ${escapeHtml(option.name)} amounts">${option.quickAmounts
            .map(
              (amt) =>
                `<a href="${escapeHtml(amt.href)}" target="_blank" rel="noopener noreferrer" class="donate-amt-btn">${escapeHtml(amt.label)}</a>`,
            )
            .join('')}</div>`
        : '';

    const qrHtml = option.qrImageSrc
      ? `<div class="donate-qr-wrap">
           <div class="donate-qr-frame">
             <img src="${escapeHtml(option.qrImageSrc)}" alt="${escapeHtml(option.qrImageAlt || `${option.name} QR code`)}" width="144" height="144" loading="lazy" />
           </div>
           ${option.qrCaption ? `<span class="donate-qr-caption">${escapeHtml(option.qrCaption)}</span>` : ''}
         </div>`
      : '';

    const actionHtml = option.copyValue
      ? `<div class="donate-copy-box"><code>${escapeHtml(option.copyValue)}</code></div>
         <button type="button" class="donate-primary-btn" data-copy-value="${escapeHtml(option.copyValue)}">${escapeHtml(option.ctaLabel)}</button>`
      : `<a href="${escapeHtml(option.href || '#')}" target="_blank" rel="noopener noreferrer" class="donate-primary-btn">${escapeHtml(option.ctaLabel)} &rarr;</a>`;

    return `
      <div class="donate-card">
        <div>
          <div class="donate-card-top">
            <h3>${escapeHtml(option.name)}</h3>
            <span class="donate-badge">${escapeHtml(option.badge)}</span>
          </div>
          <p class="donate-desc">${escapeHtml(option.description)}</p>
        </div>
        <div class="donate-actions">
          ${qrHtml}
          ${quickAmountsHtml}
          ${actionHtml}
          <p class="donate-footnote">${escapeHtml(option.footnote)}</p>
        </div>
      </div>`;
  }).join('');

  const faqsHtml = doc.faqs
    .map(
      (item, index) => `
      <details class="faq-item"${index === 0 ? ' open' : ''} id="${escapeHtml(item.id)}">
        <summary class="faq-summary">
          <div class="faq-heading-group">
            <span class="faq-category">${escapeHtml(item.category)}</span>
            <span class="faq-question">${escapeHtml(item.question)}</span>
          </div>
          <span class="faq-chevron" aria-hidden="true"></span>
        </summary>
        <div class="faq-answer">
          ${item.answer.map((p) => `<p>${linkifyEmail(escapeHtml(p), doc.contactEmail)}</p>`).join('')}
        </div>
      </details>`,
    )
    .join('');

  const troubleshootingHtml = doc.troubleshooting
    .map(
      (item) => `
      <div class="trouble-row">
        <span class="trouble-num" aria-hidden="true">${escapeHtml(item.number)}.</span>
        <div>
          <h3>${escapeHtml(item.title)}</h3>
          <p>${escapeHtml(item.steps)}</p>
        </div>
      </div>`,
    )
    .join('');

  const checklistHtml = doc.contactChecklist
    .map((line) => `<li>${escapeHtml(line)}</li>`)
    .join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>${escapeHtml(pageTitle)}</title>
    <meta name="description" content="${escapeHtml(doc.subtitle)}" />
    <meta property="og:title" content="${escapeHtml(pageTitle)}" />
    <meta property="og:description" content="${escapeHtml(doc.subtitle)}" />
    <link rel="icon" type="image/svg+xml" href="/icon.svg" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@400;500;600&display=swap" rel="stylesheet" />
    <style>
      :root {
        --bg: #faf7f2;
        --surface: #f3ede4;
        --ink: #1e1915;
        --ink-muted: #564c42;
        --ink-subtle: #786c5f;
        --rule: #ddd3c5;
        --accent: #7a4b2a;
        --accent-hover: #5c351b;
        --btn-bg: #1e1915;
        --btn-fg: #faf7f2;
        --btn-hover: #383029;
      }

      @media (prefers-color-scheme: dark) {
        :root {
          --bg: #120f0d;
          --surface: #1a1613;
          --ink: #efe9e0;
          --ink-muted: #c2b6a6;
          --ink-subtle: #968979;
          --rule: #2e2721;
          --accent: #d8a978;
          --accent-hover: #ecc69c;
          --btn-bg: #efe9e0;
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
        max-width: 1080px;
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
        font-size: 1.4rem;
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

      .cta-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 10px 20px;
        border-radius: 6px;
        background: var(--btn-bg);
        color: var(--btn-fg);
        font-size: 13.5px;
        font-weight: 600;
        text-decoration: none;
        white-space: nowrap;
        flex-shrink: 0;
        min-height: 40px;
        transition: background-color 150ms ease, transform 150ms ease;
      }

      .cta-btn:hover {
        background: var(--btn-hover);
      }

      .cta-btn:focus-visible,
      a:focus-visible,
      summary:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 3px;
      }

      .page {
        max-width: 1080px;
        margin: 0 auto;
        padding: 52px 24px 92px;
      }

      @media (min-width: 768px) {
        .page {
          padding: 72px 40px 112px;
        }
      }

      .masthead {
        padding-bottom: 36px;
        border-bottom: 1px solid var(--rule);
      }

      .kicker {
        font-size: 13px;
        font-weight: 500;
        color: var(--ink-subtle);
        margin: 0 0 14px;
      }

      h1 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: clamp(2.5rem, 5vw, 3.6rem);
        font-weight: 600;
        line-height: 1.08;
        letter-spacing: -0.015em;
        margin: 0 0 18px;
        text-wrap: balance;
      }

      .subtitle {
        margin: 0 0 28px;
        max-width: 64ch;
        font-size: 1.05rem;
        color: var(--ink-muted);
      }

      .op-ribbon {
        display: flex;
        flex-wrap: wrap;
        gap: 10px 24px;
        padding-top: 20px;
        border-top: 1px solid var(--rule);
        font-size: 13.5px;
        color: var(--ink-subtle);
      }

      .op-ribbon strong {
        color: var(--ink);
        font-weight: 600;
      }

      .section {
        padding: 52px 0;
        border-bottom: 1px solid var(--rule);
      }

      .section:last-of-type {
        border-bottom: none;
      }

      .section-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 28px;
      }

      @media (min-width: 900px) {
        .section-grid {
          grid-template-columns: 280px 1fr;
          gap: 56px;
        }
      }

      .section-meta h2 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: clamp(1.75rem, 3vw, 2.2rem);
        font-weight: 600;
        line-height: 1.15;
        margin: 0 0 12px;
        text-wrap: balance;
      }

      .section-meta p {
        margin: 0;
        font-size: 14.5px;
        color: var(--ink-muted);
      }

      .faq-list {
        border-top: 1px solid var(--rule);
      }

      .faq-item {
        border-bottom: 1px solid var(--rule);
      }

      .faq-summary {
        list-style: none;
        cursor: pointer;
        padding: 20px 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 20px;
        min-height: 44px;
      }

      .faq-summary::-webkit-details-marker {
        display: none;
      }

      .faq-heading-group {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .faq-category {
        font-size: 12.5px;
        color: var(--ink-subtle);
      }

      .faq-question {
        font-size: 16px;
        font-weight: 600;
        color: var(--ink);
        line-height: 1.4;
      }

      .faq-chevron {
        width: 10px;
        height: 10px;
        border-right: 1.75px solid var(--ink-subtle);
        border-bottom: 1.75px solid var(--ink-subtle);
        transform: rotate(45deg);
        transition: transform 180ms ease;
        flex-shrink: 0;
        margin-right: 4px;
      }

      .faq-item[open] .faq-chevron {
        transform: rotate(-135deg);
      }

      .faq-answer {
        padding: 0 0 22px;
        max-width: 66ch;
        font-size: 15px;
        color: var(--ink-muted);
      }

      .faq-answer p {
        margin: 0 0 12px;
      }

      .faq-answer p:last-child {
        margin-bottom: 0;
      }

      .trouble-list {
        display: flex;
        flex-direction: column;
      }

      .trouble-row {
        display: grid;
        grid-template-columns: 36px 1fr;
        gap: 14px;
        padding: 20px 0;
        border-top: 1px solid var(--rule);
      }

      .trouble-row:first-child {
        padding-top: 0;
        border-top: none;
      }

      .trouble-num {
        font-size: 13.5px;
        font-weight: 600;
        color: var(--ink-subtle);
        font-variant-numeric: tabular-nums;
        padding-top: 3px;
      }

      .trouble-row h3 {
        margin: 0 0 6px;
        font-size: 16px;
        font-weight: 600;
        color: var(--ink);
      }

      .trouble-row p {
        margin: 0;
        max-width: 64ch;
        font-size: 14.5px;
        color: var(--ink-muted);
      }

      .contact-panel {
        background: var(--surface);
        border: 1px solid var(--rule);
        border-radius: 8px;
        padding: 28px;
      }

      .contact-panel h3 {
        font-family: "Cormorant Garamond", Georgia, serif;
        font-size: 1.65rem;
        font-weight: 600;
        margin: 0 0 10px;
      }

      .contact-panel p {
        margin: 0 0 18px;
        max-width: 62ch;
        font-size: 15px;
        color: var(--ink-muted);
      }

      .checklist-title {
        font-size: 13.5px;
        font-weight: 600;
        color: var(--ink);
        margin: 22px 0 10px;
      }

      .contact-panel ul {
        margin: 0 0 24px;
        padding-left: 20px;
        color: var(--ink-muted);
        font-size: 14.5px;
      }

      .contact-panel li {
        margin-bottom: 8px;
      }

      .contact-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 16px 24px;
      }

      .response-note {
        font-size: 13.5px;
        color: var(--ink-subtle);
      }

      a {
        color: var(--accent);
        text-decoration: underline;
        text-underline-offset: 3px;
      }

      a:hover {
        color: var(--accent-hover);
      }

      .footer {
        border-top: 1px solid var(--rule);
        padding: 28px 24px 44px;
      }

      .footer-inner {
        max-width: 1080px;
        margin: 0 auto;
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

      .donate-section {
        padding-bottom: 44px;
        margin-bottom: 40px;
        border-bottom: 1px solid var(--rule);
      }

      .donate-header-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px 24px;
        margin-bottom: 14px;
      }

      .donate-eyebrow {
        margin: 0;
        font-size: 12.5px;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--accent);
      }

      .donate-story-link {
        font-size: 13.5px;
        font-weight: 500;
        color: var(--accent);
        text-decoration: underline;
        text-underline-offset: 4px;
      }

      .donate-story-link:hover {
        color: var(--accent-hover);
      }

      .donate-heading {
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: clamp(2.35rem, 5vw, 3.4rem);
        font-weight: 600;
        line-height: 1.06;
        letter-spacing: -0.02em;
        margin: 0 0 14px;
      }

      .donate-lead {
        font-size: 1.04rem;
        line-height: 1.65;
        color: var(--ink-muted);
        max-width: 66ch;
        margin: 0 0 28px;
      }

      .donate-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 18px;
      }

      @media (max-width: 820px) {
        .donate-grid {
          grid-template-columns: 1fr;
        }
      }

      .donate-card {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        background: var(--surface);
        border: 1px solid var(--rule);
        border-radius: 12px;
        padding: 22px;
      }

      .donate-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 10px;
      }

      .donate-card-top h3 {
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: 1.38rem;
        font-weight: 600;
        margin: 0;
        color: var(--ink);
      }

      .donate-badge {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid var(--rule);
        color: var(--accent);
        white-space: nowrap;
      }

      .donate-desc {
        font-size: 14.5px;
        line-height: 1.6;
        color: var(--ink-muted);
        margin: 0 0 18px;
      }

      .donate-actions {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .donate-amounts {
        display: flex;
        gap: 8px;
      }

      .donate-amt-btn {
        flex: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-height: 36px;
        border-radius: 6px;
        border: 1px solid var(--rule);
        background: var(--bg);
        color: var(--ink);
        font-size: 13.5px;
        font-weight: 600;
        text-decoration: none;
        transition: border-color 140ms ease, background 140ms ease;
      }

      .donate-amt-btn:hover {
        border-color: var(--accent);
        color: var(--accent);
      }

      .donate-qr-wrap {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
      }

      .donate-qr-frame {
        background: #ffffff;
        padding: 10px;
        border-radius: 12px;
        border: 1px solid var(--rule);
        line-height: 0;
      }

      .donate-qr-frame img {
        display: block;
        width: 144px;
        height: 144px;
        object-fit: contain;
      }

      .donate-qr-caption {
        font-size: 11.5px;
        font-weight: 500;
        color: var(--ink-muted);
      }

      .donate-copy-box {
        padding: 8px 12px;
        border-radius: 6px;
        border: 1px solid var(--rule);
        background: var(--bg);
        font-size: 13.5px;
        color: var(--ink);
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .donate-copy-box code {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        user-select: all;
      }

      .donate-primary-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        min-height: 42px;
        padding: 10px 16px;
        border-radius: 6px;
        border: none;
        background: var(--btn-bg);
        color: var(--btn-fg);
        font-size: 14px;
        font-weight: 600;
        text-decoration: none;
        cursor: pointer;
        font-family: inherit;
        transition: background 140ms ease;
      }

      .donate-primary-btn:hover {
        background: var(--btn-hover);
      }

      .donate-footnote {
        margin: 0;
        font-size: 12px;
        color: var(--ink-subtle);
        text-align: center;
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="topbar-inner">
        <a href="/" class="brand">${escapeHtml(doc.appName)}</a>
        <nav class="nav-links" aria-label="Support sections">
          <a href="#donate">Donate</a>
          <a href="#faq">Common Questions</a>
          <a href="#troubleshooting">Troubleshooting</a>
          <a href="#contact">Contact</a>
          <a href="/about">About</a>
        </nav>
        <a href="mailto:${escapeHtml(doc.contactEmail)}?subject=Novel%20Navigator%20Support" class="cta-btn">Email Support</a>
      </div>
    </header>

    <main class="page">
      <section id="donate" class="donate-section">
        <div class="donate-header-row">
          <p class="donate-eyebrow">${escapeHtml(DONATION_SECTION_COPY.eyebrow)}</p>
          <a href="/about" class="donate-story-link">Read our story &rarr;</a>
        </div>
        <h1 class="donate-heading">${escapeHtml(DONATION_SECTION_COPY.heading)}</h1>
        <p class="donate-lead">${escapeHtml(DONATION_SECTION_COPY.lead)}</p>
        <div class="donate-grid">
          ${donateCardsHtml}
        </div>
      </section>

      <section class="masthead">
        <p class="kicker">${escapeHtml(doc.appName)} &middot; Reader Support</p>
        <h2 class="donate-heading" style="font-size:clamp(2rem,4vw,2.75rem);">${escapeHtml(doc.title)}</h2>
        <p class="subtitle">${escapeHtml(doc.subtitle)}</p>
        <div class="op-ribbon">
          <span><strong>Email:</strong> <a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a></span>
          <span><strong>Platforms:</strong> ${escapeHtml(doc.platforms)}</span>
          <span><strong>iOS App ID:</strong> ${escapeHtml(doc.bundleId)}</span>
          <span><strong>Response:</strong> ${escapeHtml(doc.responseExpectation)}</span>
        </div>
      </section>

      <section id="faq" class="section">
        <div class="section-grid">
          <div class="section-meta">
            <h2>Common Questions</h2>
            <p>Quick guides for guest reading, cross-device sync, audio narration, offline caches, and account management.</p>
          </div>
          <div class="faq-list">
            ${faqsHtml}
          </div>
        </div>
      </section>

      <section id="troubleshooting" class="section">
        <div class="section-grid">
          <div class="section-meta">
            <h2>Troubleshooting</h2>
            <p>Step-by-step checks for the most common iPhone and web playback or sync questions.</p>
          </div>
          <div class="trouble-list">
            ${troubleshootingHtml}
          </div>
        </div>
      </section>

      <section id="contact" class="section">
        <div class="section-grid">
          <div class="section-meta">
            <h2>Direct Support</h2>
            <p>Need help with a specific book, account request, or bug report? Reach us directly by email.</p>
          </div>
          <div class="contact-panel">
            <h3>Contact Novel Navigator Support</h3>
            <p>Send a message to <a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a> for technical support, account deletion assistance, or library feedback.</p>
            <p class="checklist-title">Helpful details to include:</p>
            <ul>
              ${checklistHtml}
            </ul>
            <div class="contact-actions">
              <a href="mailto:${escapeHtml(doc.contactEmail)}?subject=Novel%20Navigator%20Support" class="cta-btn">Send Support Email</a>
              <span class="response-note">${escapeHtml(doc.responseExpectation)}</span>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="footer">
      <div class="footer-inner">
        <span>${escapeHtml(doc.appName)} &middot; ${escapeHtml(doc.bundleId)}</span>
        <div class="footer-links">
          <a href="/about">About Novel Navigator</a>
          <a href="/features">Features Guide</a>
          <a href="/privacy">Privacy Policy</a>
          <a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a>
        </div>
      </div>
    </footer>
    <script>
      (function () {
        document.querySelectorAll('[data-copy-value]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var val = btn.getAttribute('data-copy-value');
            if (!val) return;
            var orig = btn.textContent;
            function done() {
              btn.textContent = 'Copied to Clipboard';
              setTimeout(function () { btn.textContent = orig; }, 2400);
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(val).then(done).catch(done);
            } else {
              var ta = document.createElement('textarea');
              ta.value = val;
              ta.style.position = 'fixed';
              ta.style.opacity = '0';
              document.body.appendChild(ta);
              ta.select();
              try { document.execCommand('copy'); } catch (e) {}
              document.body.removeChild(ta);
              done();
            }
          });
        });
      })();
    </script>
  </body>
</html>`;
}
