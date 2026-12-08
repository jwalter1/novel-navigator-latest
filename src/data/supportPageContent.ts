export interface SupportFaqItem {
  id: string;
  category: string;
  question: string;
  answer: string[];
}

export interface SupportTroubleshootingItem {
  number: string;
  title: string;
  steps: string;
}

export interface SupportPageDocument {
  appName: string;
  bundleId: string;
  title: string;
  subtitle: string;
  contactEmail: string;
  responseExpectation: string;
  platforms: string;
  faqs: SupportFaqItem[];
  troubleshooting: SupportTroubleshootingItem[];
  contactChecklist: string[];
}

export const SUPPORT_PAGE_CONTENT: SupportPageDocument = {
  appName: 'Novel Navigator',
  bundleId: 'com.novelnavigator.app',
  title: 'Support & Help',
  subtitle:
    'Answers for reading, audio narration, cloud sync, offline caching, and account management in Novel Navigator on iPhone and the web.',
  contactEmail: 'jwalter1@gmail.com',
  responseExpectation: 'Typically within 1–2 business days',
  platforms: 'iPhone (iOS) & Web',
  faqs: [
    {
      id: 'guest-reading',
      category: 'Getting Started',
      question: 'Do I need an account to read books in Novel Navigator?',
      answer: [
        'No. You can browse the archive and read any book immediately as a guest without creating an account. When reading without an account, your reading position, bookmarks, and display preferences are saved locally on your device.',
        'Signing in with Apple or Google is completely optional and is only needed if you want to sync your library across devices.',
      ],
    },
    {
      id: 'cloud-sync',
      category: 'Account & Sync',
      question: 'How do I sync my reading progress across iPhone and the web?',
      answer: [
        'Tap the Account icon in the top header and sign in with either Continue with Apple or Continue with Google. Sign in with the same provider on your other devices to keep your reading position, bookmarks, highlights, saved vocabulary, daily reading goals, and pinned books synchronized automatically.',
      ],
    },
    {
      id: 'audio-narration',
      category: 'Audio & Atmosphere',
      question: 'How do narration voices and ambient soundscapes work?',
      answer: [
        'While reading any book, open the reader controls to play spoken narration, adjust reading speed, or choose an ambient soundscape matched to the setting. On iPhone, make sure your device is not muted via the side Ring/Silent switch or Focus settings and that media volume is turned up.',
      ],
    },
    {
      id: 'navigation-features',
      category: 'Reading Tools',
      question: 'How do I jump between chapters, save words, or ask about a passage?',
      answer: [
        'Use the Quick Jump menu from the book title view or reader bar to browse chapters and jump directly to any section. Tap unfamiliar words in the text to view contextual definitions and add them to your Vocabulary Builder, or open the in-book reader companion to ask questions about the passage you are currently reading.',
      ],
    },
    {
      id: 'offline-storage',
      category: 'Offline & Storage',
      question: 'How is offline reading data stored, and how can I clear local storage?',
      answer: [
        'Novel Navigator caches book text, cover art, scene backgrounds, and recently played audio locally on your device so chapters open smoothly even on slower connections.',
        'To free local storage on the web, clear site data for Novel Navigator in your browser settings. On iPhone, you can uninstall and reinstall the app—if you are signed in, your synced progress and library will restore automatically when you sign back in.',
      ],
    },
    {
      id: 'account-deletion',
      category: 'Account & Sync',
      question: 'How do I permanently delete my account and cloud data?',
      answer: [
        'You can delete your account directly inside Novel Navigator at any time. Open Account (tap your avatar in the header) or navigate to Settings -> Account Settings & Data Deletion, choose "Delete Account & Data…", type DELETE to confirm, and select "Permanently Delete Account".',
        'Deletion permanently removes your profile, synced reading progress, reading history, bookmarks, highlights, vocabulary list, and book chat history. If you no longer have access to the app, email jwalter1@gmail.com and we will complete the deletion for you.',
      ],
    },
  ],
  troubleshooting: [
    {
      number: '01',
      title: 'Audio narration does not play on iPhone',
      steps:
        'Check that the iPhone Ring/Silent switch is off and media volume is raised. Close and reopen the passage narration toggle, and ensure you have an active internet connection the first time a chapter passage is narrated.',
    },
    {
      number: '02',
      title: 'Sign in with Apple or Google does not complete',
      steps:
        'Verify your device has an active network connection and that system date and time are set automatically. If using Sign in with Apple on iPhone, confirm you are signed into iCloud in iOS Settings and retry from the Account menu.',
    },
    {
      number: '03',
      title: 'Reading progress looks out of date on another device',
      steps:
        'Confirm both devices are signed in using the exact same sign-in provider (Apple or Google). Pull to refresh or reopen the book while online to fetch the latest saved chapter position.',
    },
    {
      number: '04',
      title: 'Cover artwork or scene backgrounds load slowly',
      steps:
        'Artwork is cached automatically after its first load. If you switched networks mid-load, refresh the page or reopen the book once you have a stable connection.',
    },
  ],
  contactChecklist: [
    'Your device model and iOS or browser version (for example, iPhone 16 on iOS 18)',
    'The title of the book and chapter where the issue occurred, if applicable',
    'Whether you were reading as a guest or signed in with Apple or Google',
    'A brief description of what happened or any error message displayed',
  ],
};
