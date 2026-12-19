import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Heart, Landmark, Sparkles } from 'lucide-react';
import {
  DONATION_OPTIONS,
  type DonationOption,
} from '../data/donationOptions';
import { useTranslatedTexts } from '../hooks/useTranslatedTexts';

interface DonateOptionsGridProps {
  options?: DonationOption[];
  compact?: boolean;
}

function renderOptionIcon(id: DonationOption['id']) {
  switch (id) {
    case 'paypal':
      return <Heart className="w-4 h-4 text-[#7a4b2a] dark:text-[#d8a978]" />;
    case 'github-sponsors':
      return <Sparkles className="w-4 h-4 text-[#7a4b2a] dark:text-[#d8a978]" />;
    case 'zelle':
      return <Landmark className="w-4 h-4 text-[#7a4b2a] dark:text-[#d8a978]" />;
  }
}

export const DonateOptionsGrid: React.FC<DonateOptionsGridProps> = ({
  options = DONATION_OPTIONS,
  compact = false,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const translatableStrings = useMemo(() => {
    const list: string[] = ['Copied to Clipboard'];
    for (const option of options) {
      list.push(option.badge, option.description, option.ctaLabel);
      if (option.footnote && !/^(?:paypal\.me|github\.com)\//i.test(option.footnote)) {
        list.push(option.footnote);
      }
      if (option.qrCaption) list.push(option.qrCaption);
      if (option.qrImageAlt) list.push(option.qrImageAlt);
    }
    return list;
  }, [options]);
  const tr = useTranslatedTexts(translatableStrings);

  const handleCopy = async (id: string, value: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2400);
    } catch {
      // Fallback: ignore if clipboard is blocked
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
      {options.map((option) => {
        const isCopied = copiedId === option.id;
        return (
          <div
            key={option.id}
            className={`flex flex-col justify-between rounded-xl bg-[#f3ede4] dark:bg-[#1a1613] border border-[#cbb99d] dark:border-[#2e2721] ${
              compact ? 'p-5' : 'p-6'
            } shadow-sm`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="inline-flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#e5d5bc] dark:bg-[#26201a] border border-[#cbb99d] dark:border-[#362e27]">
                    {renderOptionIcon(option.id)}
                  </span>
                  <h3 className="font-serif text-[1.35rem] font-semibold leading-tight text-[#1e1915] dark:text-[#efe9e0]">
                    {option.name}
                  </h3>
                </div>
                <span className="text-[11px] font-semibold tracking-wide uppercase px-2.5 py-1 rounded-full bg-[#e6d7bf] dark:bg-[#27211b] text-[#6d4324] dark:text-[#d8a978] whitespace-nowrap">
                  {tr(option.badge)}
                </span>
              </div>

              <p className="text-[14.5px] leading-relaxed text-[#564c42] dark:text-[#c2b6a6] mb-5">
                {tr(option.description)}
              </p>
            </div>

            <div className="space-y-3">
              {option.qrImageSrc && (
                <div className="flex flex-col items-center gap-1.5">
                  <div className="rounded-xl bg-white p-2.5 border border-[#cbb99d] dark:border-[#3a3129] shadow-xs">
                    <img
                      src={option.qrImageSrc}
                      alt={option.qrImageAlt ? tr(option.qrImageAlt) : `${option.name} QR code`}
                      width={144}
                      height={144}
                      loading="lazy"
                      className={`${compact ? 'w-32 h-32' : 'w-36 h-36'} object-contain block`}
                    />
                  </div>
                  {option.qrCaption && (
                    <span className="text-[11.5px] font-medium text-[#6c5f52] dark:text-[#aba092]">
                      {tr(option.qrCaption)}
                    </span>
                  )}
                </div>
              )}

              {option.quickAmounts && option.quickAmounts.length > 0 && (
                <div className="flex items-center gap-2" aria-label={`Quick ${option.name} amounts`}>
                  {option.quickAmounts.map((amt) => (
                    <a
                      key={amt.label}
                      href={amt.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center min-h-[36px] px-2.5 py-1.5 rounded-md bg-[#e8dcc9] dark:bg-[#251f1a] border border-[#cbb99d] dark:border-[#3a3129] text-[13.5px] font-semibold text-[#1e1915] dark:text-[#efe9e0] hover:bg-[#decbb0] dark:hover:bg-[#312922] hover:border-[#7a4b2a] dark:hover:border-[#d8a978] transition-colors"
                    >
                      {amt.label}
                    </a>
                  ))}
                </div>
              )}

              {option.copyValue ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#eae0d0] dark:bg-[#120f0d] border border-[#cbb99d] dark:border-[#332b24] text-[13.5px] font-mono text-[#1e1915] dark:text-[#efe9e0]">
                    <span className="truncate select-all">{option.copyValue}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(option.id, option.copyValue!)}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-sm font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] transition-colors cursor-pointer"
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-4 h-4" />
                        {tr('Copied to Clipboard')}
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        {tr(option.ctaLabel)}
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <a
                  href={option.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-md bg-[#1e1915] text-[#faf7f2] dark:bg-[#efe9e0] dark:text-[#120f0d] text-sm font-semibold hover:bg-[#383029] dark:hover:bg-[#ddd3c5] transition-colors"
                >
                  <span>{tr(option.ctaLabel)}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}

              <p className="text-[12px] text-[#786c5f] dark:text-[#968979] text-center truncate">
                {tr(option.footnote)}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
};
