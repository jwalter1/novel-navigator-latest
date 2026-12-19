import { INTRODUCTION_PAGE_CONTENT } from '../src/data/introductionPageContent.ts';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const INTRO_PATH_RE = /^\/(?:intro|introduction|welcome)\/?$/i;

export function isIntroPagePath(pathname: string): boolean {
  return INTRO_PATH_RE.test(pathname);
}

/** Injects crawlable, intro-specific content and metadata into the SPA shell. */
export function renderIntroPageShell(indexHtml: string): string {
  const doc = INTRODUCTION_PAGE_CONTENT;
  const title = `${doc.appName} — ${doc.headline}`;

  const editions = doc.featuredEditions
    .map(
      (e) =>
        `<li><a href="${escapeHtml(e.href)}"><strong>${escapeHtml(e.title)}</strong></a> (${escapeHtml(e.author)}) — ${escapeHtml(e.premise)}</li>`,
    )
    .join('');
  const pillars = doc.featurePillars
    .map(
      (p) =>
        `<li><strong>${escapeHtml(p.title)}</strong> — ${escapeHtml(p.description)}</li>`,
    )
    .join('');

  const body = `<main style="max-width:720px;margin:0 auto;padding:32px 24px;font-family:Georgia,serif;color:#ece6dd">
        <p>${escapeHtml(doc.eyebrow)}</p>
        <h1>${escapeHtml(doc.headline)}</h1>
        <p>${escapeHtml(doc.subheadline)}</p>
        <p><a href="${escapeHtml(doc.primaryCtaHref)}">${escapeHtml(doc.primaryCtaLabel)}</a> · <a href="${escapeHtml(doc.secondaryCtaHref)}">${escapeHtml(doc.secondaryCtaLabel)}</a></p>
        <h2>Features</h2><ul>${pillars}</ul>
        <h2>Featured editions</h2><ul>${editions}</ul>
        <nav aria-label="Site"><a href="/marketing">About</a> · <a href="/support">Support</a> · <a href="/privacy">Privacy Policy</a></nav>
      </main>`;

  return indexHtml
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`)
    .replace(
      /(<meta\s+name="description"\s+content=")[^"]*(")/,
      `$1${escapeHtml(doc.subheadline)}$2`,
    )
    .replace(
      /(<div id="root">)[\s\S]*?(<\/div>\s*<script type="module")/,
      (_m, open: string, close: string) => `${open}\n      ${body}\n    ${close}`,
    );
}
