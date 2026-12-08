export interface MarketingMetric {
  value: string;
  label: string;
}

export interface MarketingCapability {
  number: string;
  title: string;
  description: string;
  span: 'wide' | 'narrow';
}

export interface MarketingBookEdition {
  id: string;
  title: string;
  author: string;
  meta: string;
  coverSrc: string;
}

export interface MarketingTrustItem {
  title: string;
  description: string;
}

export interface MarketingPageDocument {
  appName: string;
  bundleId: string;
  eyebrow: string;
  headline: string;
  subheadline: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel: string;
  secondaryCtaHref: string;
  heroBooks: MarketingBookEdition[];
  heroCaption: string;
  metrics: MarketingMetric[];
  capabilitiesIntro: {
    kicker: string;
    title: string;
    description: string;
  };
  capabilities: MarketingCapability[];
  archiveIntro: {
    kicker: string;
    title: string;
    description: string;
  };
  featuredArchive: MarketingBookEdition[];
  privacyIntro: {
    kicker: string;
    title: string;
    statement: string;
  };
  trustItems: MarketingTrustItem[];
  closing: {
    title: string;
    description: string;
    ctaLabel: string;
    ctaHref: string;
  };
  contactEmail: string;
}

export const MARKETING_PAGE_CONTENT: MarketingPageDocument = {
  appName: 'Novel Navigator',
  bundleId: 'com.novelnavigator.app',
  eyebrow: 'iPhone & Web · 150+ Unabridged Works',
  headline: 'Classic literature, staged as a living visual novel.',
  subheadline:
    'Read the exact, unabridged text of timeless novels paired with atmospheric scene art, expressive narration, ambient soundscapes, and an in-book literary companion.',
  primaryCtaLabel: 'Open Web Reader',
  primaryCtaHref: '/',
  secondaryCtaLabel: 'Support & FAQ',
  secondaryCtaHref: '/support',
  heroBooks: [
    {
      id: 'pride-prejudice',
      title: 'Pride and Prejudice',
      author: 'Jane Austen',
      meta: '1813 · Novel',
      coverSrc: '/images/covers/pride-prejudice.jpg',
    },
    {
      id: 'moby-dick',
      title: 'Moby-Dick',
      author: 'Herman Melville',
      meta: '1851 · Novel',
      coverSrc: '/images/covers/moby-dick.jpg',
    },
    {
      id: 'crime-punishment',
      title: 'Crime and Punishment',
      author: 'Fyodor Dostoevsky',
      meta: '1866 · Novel',
      coverSrc: '/images/covers/crime-punishment.jpg',
    },
  ],
  heroCaption: 'Fig. 1 — Selected editions from the 156-title Novel Navigator archive.',
  metrics: [
    { value: '156', label: 'Complete works in the archive' },
    { value: '100%', label: 'Unabridged original literary text' },
    { value: '0', label: 'Ads, trackers, or required accounts' },
    { value: 'iOS & Web', label: 'Optional Apple & Google sync' },
  ],
  capabilitiesIntro: {
    kicker: 'Reading Experience',
    title: 'Every passage intact. Every scene illuminated.',
    description:
      'Novel Navigator preserves the original author’s prose word for word while surrounding it with visual atmosphere, spoken voice, and study tools built for focused reading.',
  },
  capabilities: [
    {
      number: '01',
      title: 'Unabridged Text, Paced Scene by Scene',
      description:
        'Move naturally through dialogue and narration in a calm visual-novel stage or stacked reading flow. Jump directly to any chapter, adjust typography and theme, and resume from your exact sentence.',
      span: 'wide',
    },
    {
      number: '02',
      title: 'Atmospheric Artwork & Soundscapes',
      description:
        'Period-matched scene backdrops and subtle ambient soundscapes—from rain-lit parlors to open ocean decks—shift gently with the setting of each chapter.',
      span: 'narrow',
    },
    {
      number: '03',
      title: 'Expressive Narration & Character Voices',
      description:
        'Listen along with natural spoken narration and adjustable playback speed, making dense nineteenth-century prose and epic verse effortless to follow.',
      span: 'narrow',
    },
    {
      number: '04',
      title: 'In-Book Companion, Vocabulary & Character Guides',
      description:
        'Tap unfamiliar words for instant contextual definitions and save them to your Vocabulary Builder. Inspect dramatis personae, explore Shakespeare modern-English sidebars, and ask spoiler-aware questions about the passage on screen.',
      span: 'wide',
    },
  ],
  archiveIntro: {
    kicker: 'The Archive',
    title: 'From Homeric epics to modern psychology.',
    description:
      'Explore novels, plays, philosophy, and poetry from across centuries—with bookmarks, highlights, daily reading streaks, and offline caching built in.',
  },
  featuredArchive: [
    {
      id: 'the-odyssey',
      title: 'The Odyssey',
      author: 'Homer',
      meta: 'Ancient Epic',
      coverSrc: '/images/covers/the-odyssey.jpg',
    },
    {
      id: 'pride-prejudice',
      title: 'Pride and Prejudice',
      author: 'Jane Austen',
      meta: '1813 · Fiction',
      coverSrc: '/images/covers/pride-prejudice.jpg',
    },
    {
      id: 'moby-dick',
      title: 'Moby-Dick',
      author: 'Herman Melville',
      meta: '1851 · Fiction',
      coverSrc: '/images/covers/moby-dick.jpg',
    },
    {
      id: 'crime-punishment',
      title: 'Crime and Punishment',
      author: 'Fyodor Dostoevsky',
      meta: '1866 · Fiction',
      coverSrc: '/images/covers/crime-punishment.jpg',
    },
    {
      id: 'war-and-peace',
      title: 'War and Peace',
      author: 'Leo Tolstoy',
      meta: '1869 · Fiction',
      coverSrc: '/images/covers/war-and-peace.jpg',
    },
    {
      id: 'divine-comedy',
      title: 'The Divine Comedy',
      author: 'Dante Alighieri',
      meta: '1320 · Poetry',
      coverSrc: '/images/covers/divine-comedy.jpg',
    },
  ],
  privacyIntro: {
    kicker: 'Quiet by Design',
    title: 'A reading room without surveillance.',
    statement:
      'Reading should feel like opening a well-bound book, not stepping into an ad network. Novel Navigator lets you read privately from the first page.',
  },
  trustItems: [
    {
      title: 'Start Reading Immediately',
      description:
        'No sign-up wall and no mandatory account. Guest reading progress and preferences stay locally on your device.',
    },
    {
      title: 'Optional Cross-Device Sync',
      description:
        'Sign in with Apple or Google whenever you want to carry your bookmarks, highlights, vocabulary, and streaks between iPhone and the web.',
    },
    {
      title: 'Zero Tracking & Full Control',
      description:
        'No third-party advertising SDKs, no cross-app tracking, and permanent self-service account deletion built directly into Settings.',
    },
  ],
  closing: {
    title: 'Begin your next classic tonight.',
    description:
      'Open the archive on the web or pair it with the iPhone app for synchronized, distraction-free reading anywhere.',
    ctaLabel: 'Launch Novel Navigator',
    ctaHref: '/',
  },
  contactEmail: 'jwalter1@gmail.com',
};
