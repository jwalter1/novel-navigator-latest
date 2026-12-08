import { PRIVACY_POLICY_CONTENT } from '../src/data/privacyPolicyContent.ts';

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

export function renderPrivacyPolicyHtml(): string {
  const doc = PRIVACY_POLICY_CONTENT;
  const pageTitle = `${doc.title} — ${doc.appName}`;

  const summaryRowsHtml = doc.summaryRows
    .map(
      (row) => `
        <div class="summary-row">
          <dt>${escapeHtml(row.label)}</dt>
          <dd>${escapeHtml(row.value)}</dd>
        </div>`,
    )
    .join('');

  const sectionsHtml = doc.sections
    .map((section) => {
      const paragraphsHtml = (section.paragraphs || [])
        .map((p) => `<p>${linkifyEmail(escapeHtml(p), doc.contactEmail)}</p>`)
        .join('');

      const bulletsHtml =
        section.bullets && section.bullets.length > 0
          ? `<ul>${section.bullets
              .map((b) => {
                const body = linkifyEmail(escapeHtml(b.text), doc.contactEmail);
                const lead = b.lead ? `<strong>${escapeHtml(b.lead)}</strong> ` : '';
                return `<li>${lead}${body}</li>`;
              })
              .join('')}</ul>`
          : '';

      const closingHtml = section.closing
        ? `<p class="closing">${linkifyEmail(escapeHtml(section.closing), doc.contactEmail)}</p>`
        : '';

      return `
      <section id="${escapeHtml(section.id)}" class="policy-section">
        <div class="section-heading">
          <span class="section-number" aria-hidden="true">${escapeHtml(section.number)}</span>
          <h2>${escapeHtml(section.title)}</h2>
        </div>
        <div class="section-body">
          ${paragraphsHtml}
          ${bulletsHtml}
          ${closingHtml}
        </div>
      </section>`;
    })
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
    <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400&family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
    <style>
      :root {
        --bg: #faf7f2;
        --surface: #f4efe6;
        --ink: #1e1915;
        --ink-muted: #574d43;
        --ink-subtle: #786c5f;
        --rule: #ddd3c5;
        --accent: #7a4b2a;
        --accent-hover: #5c351b;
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
        }
      }

      * {
        box-sizing: border-box;
      }

      html {
        -webkit-text-size-adjust: 100%;
      }

      body {
        margin: 0;
        background: var(--bg);
        color: var(--ink);
        font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 16px;
        line-height: 1.7;
        -webkit-font-smoothing: antialiased;
        padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
      }

      .page {
        max-width: 760px;
        margin: 0 auto;
        padding: 56px 24px 88px;
      }

      @media (min-width: 640px) {
        .page {
          padding: 80px 40px 112px;
        }
      }

      .masthead {
        padding-bottom: 32px;
        border-bottom: 1px solid var(--rule);
      }

      .eyebrow {
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--ink-subtle);
        margin: 0 0 14px;
      }

      h1 {
        font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif;
        font-size: clamp(2.5rem, 6vw, 3.5rem);
        font-weight: 600;
        line-height: 1.08;
        letter-spacing: -0.015em;
        margin: 0 0 16px;
        color: var(--ink);
      }

      .subtitle {
        margin: 0 0 24px;
        max-width: 62ch;
        font-size: 1.05rem;
        line-height: 1.65;
        color: var(--ink-muted);
      }

      .meta-bar {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 24px;
        font-size: 13px;
        color: var(--ink-subtle);
      }

      .meta-bar span strong {
        color: var(--ink);
        font-weight: 500;
      }

      .summary-block {
        margin: 36px 0 44px;
        padding: 24px 24px 8px;
        background: var(--surface);
        border-top: 2px solid var(--ink);
        border-bottom: 1px solid var(--rule);
      }

      .summary-title {
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--ink-subtle);
        margin: 0 0 16px;
      }

      .summary-list {
        margin: 0;
        padding: 0;
      }

      .summary-row {
        display: grid;
        grid-template-columns: 1fr;
        gap: 4px;
        padding: 12px 0;
        border-top: 1px solid var(--rule);
      }

      @media (min-width: 640px) {
        .summary-row {
          grid-template-columns: 200px 1fr;
          gap: 20px;
        }
      }

      .summary-row dt {
        font-size: 13.5px;
        font-weight: 600;
        color: var(--ink);
      }

      .summary-row dd {
        margin: 0;
        font-size: 14.5px;
        line-height: 1.55;
        color: var(--ink-muted);
      }

      .policy-section {
        padding: 32px 0;
        border-bottom: 1px solid var(--rule);
      }

      .policy-section:last-of-type {
        border-bottom: none;
      }

      .section-heading {
        display: flex;
        align-items: baseline;
        gap: 14px;
        margin-bottom: 16px;
      }

      .section-number {
        font-size: 12px;
        font-weight: 600;
        letter-spacing: 0.08em;
        color: var(--ink-subtle);
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }

      h2 {
        font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif;
        font-size: clamp(1.55rem, 3.2vw, 1.95rem);
        font-weight: 600;
        line-height: 1.2;
        margin: 0;
        color: var(--ink);
      }

      .section-body {
        max-width: 68ch;
      }

      .section-body p {
        margin: 0 0 14px;
        color: var(--ink-muted);
      }

      .section-body p:last-child {
        margin-bottom: 0;
      }

      .section-body ul {
        margin: 14px 0 0;
        padding-left: 20px;
        color: var(--ink-muted);
      }

      .section-body li {
        margin-bottom: 12px;
        padding-left: 4px;
      }

      .section-body li:last-child {
        margin-bottom: 0;
      }

      .section-body strong {
        color: var(--ink);
        font-weight: 600;
      }

      .closing {
        margin-top: 12px;
        font-weight: 500;
        color: var(--ink);
      }

      a {
        color: var(--accent);
        text-decoration: underline;
        text-underline-offset: 3px;
      }

      a:hover {
        color: var(--accent-hover);
      }

      .colophon {
        margin-top: 40px;
        padding-top: 24px;
        border-top: 1px solid var(--rule);
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 8px 24px;
        font-size: 13px;
        color: var(--ink-subtle);
      }

      @media print {
        :root {
          --bg: #ffffff;
          --surface: #f7f7f7;
          --ink: #111111;
          --ink-muted: #333333;
          --ink-subtle: #555555;
          --rule: #cccccc;
          --accent: #111111;
        }
        .page {
          padding: 24px 0;
        }
      }
    </style>
  </head>
  <body>
    <main class="page">
      <header class="masthead">
        <p class="eyebrow">${escapeHtml(doc.appName)} &middot; Legal</p>
        <h1>${escapeHtml(doc.title)}</h1>
        <p class="subtitle">${escapeHtml(doc.subtitle)}</p>
        <div class="meta-bar">
          <span><strong>Effective Date:</strong> ${escapeHtml(doc.effectiveDate)}</span>
          <span><strong>iOS App ID:</strong> ${escapeHtml(doc.bundleId)}</span>
          <span><strong>Contact:</strong> <a href="mailto:${escapeHtml(doc.contactEmail)}">${escapeHtml(doc.contactEmail)}</a></span>
        </div>
      </header>

      <aside class="summary-block" aria-label="Privacy at a glance">
        <p class="summary-title">At a Glance</p>
        <dl class="summary-list">
          ${summaryRowsHtml}
        </dl>
      </aside>

      <article>
        ${sectionsHtml}
      </article>

      <footer class="colophon">
        <span>${escapeHtml(doc.appName)}</span>
        <span>Last updated ${escapeHtml(doc.effectiveDate)}</span>
      </footer>
    </main>
  </body>
</html>`;
}
