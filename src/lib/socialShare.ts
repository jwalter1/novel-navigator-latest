export function truncateSocialText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function formatQuoteForSocial(text: string, attribution?: string): string {
  const cleanText = text.trim();
  const cleanAttribution = attribution?.trim();
  if (!cleanAttribution) return `"${cleanText}"`;
  return `"${cleanText}"\n— ${cleanAttribution}`;
}

export function formatFittedSocialPost(
  text: string,
  attribution: string | undefined,
  maxLength: number,
): string {
  const cleanText = text.replace(/\s+/g, ' ').trim();
  const cleanAttribution = attribution?.trim();
  const suffix = cleanAttribution ? `\n— ${cleanAttribution}` : '';
  const maxQuoteLen = Math.max(40, maxLength - suffix.length - 2);
  const fittedQuote = truncateSocialText(cleanText, maxQuoteLen);
  return truncateSocialText(`"${fittedQuote}"${suffix}`, maxLength);
}

export function buildXShareIntentUrl(text: string, attribution?: string): string {
  const post = formatFittedSocialPost(text, attribution, 280);
  return `https://x.com/intent/tweet?text=${encodeURIComponent(post)}`;
}

export function buildThreadsShareIntentUrl(text: string, attribution?: string): string {
  const post = formatFittedSocialPost(text, attribution, 500);
  return `https://www.threads.net/intent/post?text=${encodeURIComponent(post)}`;
}

export function buildBlueskyShareIntentUrl(text: string, attribution?: string): string {
  const post = formatFittedSocialPost(text, attribution, 300);
  return `https://bsky.app/intent/compose?text=${encodeURIComponent(post)}`;
}

export function buildWhatsAppShareIntentUrl(text: string, attribution?: string): string {
  const body = truncateSocialText(formatQuoteForSocial(text, attribution), 1800);
  return `https://wa.me/?text=${encodeURIComponent(body)}`;
}

export function buildRedditShareIntentUrl(
  title: string,
  text: string,
  attribution?: string,
): string {
  const body = truncateSocialText(formatQuoteForSocial(text, attribution), 2500);
  return `https://www.reddit.com/submit?type=TEXT&title=${encodeURIComponent(truncateSocialText(title, 200))}&text=${encodeURIComponent(body)}`;
}

export function buildGmailShareIntentUrl(subject: string, fullText: string): string {
  return `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(truncateSocialText(fullText, 2500))}`;
}

export function buildSmsShareIntentUrl(fullText: string): string {
  return `sms:&body=${encodeURIComponent(truncateSocialText(fullText, 1800))}`;
}

export function canUseNativeWebShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function triggerNativeWebShare(params: {
  title: string;
  text: string;
}): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canUseNativeWebShare()) return 'unsupported';
  try {
    await navigator.share({ title: params.title, text: params.text });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'cancelled';
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy copy
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
