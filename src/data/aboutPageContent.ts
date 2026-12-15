export interface AboutPillar {
  number: string;
  title: string;
  body: string;
}

export interface AboutFundingItem {
  title: string;
  detail: string;
}

export const ABOUT_PAGE_CONTENT = {
  appName: 'Novel Navigator',
  pageTitle: 'About Novel Navigator',
  eyebrow: 'About the Project',
  headline: 'Classic literature, staged with care—and kept open for every reader.',
  lead: 'Novel Navigator started as an independent passion project with a simple idea: the greatest books ever written deserve a reading experience as vivid and welcoming as the worlds inside them, without altering a single word of the original text.',
  storyParagraphs: [
    'Every edition in the archive pairs the faithful text of classic novels, plays, philosophy, and sacred works with bespoke atmospheric artwork, interactive character dossiers, relationship maps, spoken narration, and multilingual study tools.',
    'There is no venture-backed studio or subscription paywall behind Novel Navigator—just one independent builder curating editions, refining the reading engine, and keeping the library fast and accessible on the web and iPhone.',
  ],
  pillars: [
    {
      number: '01',
      title: 'Faithful to the Original Text',
      body: 'Every book preserves the author’s exact prose and structure, whether you prefer continuous stacked reading or scene-by-scene visual staging.',
    },
    {
      number: '02',
      title: 'Built for Deep Understanding',
      body: 'From tap-to-define vocabulary and character maps to parallel language reading and passage-aware Q&A, every tool exists to help you stay immersed.',
    },
    {
      number: '03',
      title: 'Independent & Ad-Free',
      body: 'No pop-up ads, no paywalls, and no account required to start reading. Optional sign-in exists solely to sync your bookmarks and progress across devices.',
    },
  ] as AboutPillar[],
  supportHeading: 'Help Keep Novel Navigator Growing',
  supportLead:
    'Running an illustrated, narrated library comes with real monthly infrastructure costs. If Novel Navigator has helped you finish a classic, study a difficult text, or discover a new favorite author, please consider supporting the project.',
  fundingItems: [
    {
      title: 'Cloud Hosting & Global CDN',
      detail: 'Keeps hundreds of books, high-resolution covers, and scene plates loading fast around the world.',
    },
    {
      title: 'Narration & Interactive Tools',
      detail: 'Covers voice synthesis, on-demand translations, vocabulary lookups, and passage companion queries.',
    },
    {
      title: 'New Classic Editions',
      detail: 'Funds the curation, artwork, character casting, and proofing of newly requested public-domain works.',
    },
  ] as AboutFundingItem[],
  contactEmail: 'jwalter1@gmail.com',
};
