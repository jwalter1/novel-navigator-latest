export interface DonationQuickAmount {
  label: string;
  href: string;
}

export interface DonationOption {
  id: 'paypal' | 'github-sponsors' | 'zelle';
  name: string;
  badge: string;
  description: string;
  ctaLabel: string;
  href?: string;
  copyValue?: string;
  qrImageSrc?: string;
  qrImageAlt?: string;
  qrCaption?: string;
  quickAmounts?: DonationQuickAmount[];
  footnote: string;
}

export const DONATION_SECTION_COPY = {
  eyebrow: 'Independent & Reader-Supported',
  heading: 'Support Novel Navigator',
  lead: 'Novel Navigator is built and maintained independently so anyone can read classic literature with visual staging, spoken narration, and study tools. If the library has brought a book to life for you, a quick contribution directly helps cover cloud hosting, narration audio, and new editions.',
};

export const DONATION_OPTIONS: DonationOption[] = [
  {
    id: 'paypal',
    name: 'PayPal',
    badge: 'One-Time or Custom',
    description:
      'Send a quick one-time tip using your PayPal balance, debit card, or credit card—no account required. Scan the QR code or use a link below.',
    ctaLabel: 'Donate via PayPal',
    href: 'https://paypal.me/novelnavigator',
    qrImageSrc: '/images/paypal-qr.png',
    qrImageAlt: 'PayPal QR code to donate to Novel Navigator',
    qrCaption: 'Scan in the PayPal app',
    quickAmounts: [
      { label: '$5', href: 'https://paypal.me/novelnavigator/5' },
      { label: '$10', href: 'https://paypal.me/novelnavigator/10' },
      { label: '$25', href: 'https://paypal.me/novelnavigator/25' },
    ],
    footnote: 'paypal.me/novelnavigator',
  },
  {
    id: 'github-sponsors',
    name: 'GitHub Sponsors',
    badge: 'Monthly or One-Time',
    description:
      'Sponsor ongoing development directly on GitHub with recurring monthly tiers or a one-time contribution.',
    ctaLabel: 'Sponsor on GitHub',
    href: 'https://github.com/sponsors/jwalter1',
    footnote: 'github.com/sponsors/jwalter1',
  },
  {
    id: 'zelle',
    name: 'Zelle',
    badge: 'Zero Fees (US)',
    description:
      'Send directly from your US banking app with zero processing fees. Scan the QR code below or copy the email into Zelle.',
    ctaLabel: 'Copy Zelle Email',
    copyValue: 'jwalter1@gmail.com',
    qrImageSrc: '/images/zelle-qr.png',
    qrImageAlt: 'Zelle QR code to pay Jordan (jwalter1@gmail.com)',
    qrCaption: 'Scan in your banking app · Jordan',
    footnote: 'Direct bank transfer · 100% goes to the project',
  },
];
