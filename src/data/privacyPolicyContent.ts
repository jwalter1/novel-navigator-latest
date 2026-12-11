export interface PrivacySummaryRow {
  label: string;
  value: string;
}

export interface PrivacyBullet {
  lead?: string;
  text: string;
}

export interface PrivacySection {
  id: string;
  number: string;
  title: string;
  paragraphs?: string[];
  bullets?: PrivacyBullet[];
  closing?: string;
}

export interface PrivacyPolicyDocument {
  appName: string;
  bundleId: string;
  title: string;
  subtitle: string;
  effectiveDate: string;
  contactEmail: string;
  summaryRows: PrivacySummaryRow[];
  sections: PrivacySection[];
}

export const PRIVACY_POLICY_CONTENT: PrivacyPolicyDocument = {
  appName: 'Novel Navigator',
  bundleId: 'com.novelnavigator.app',
  title: 'Privacy Policy',
  subtitle:
    'How Novel Navigator handles your account information, reading library, local device storage, and optional cloud features on iOS and the web.',
  effectiveDate: 'December 3, 2026',
  contactEmail: 'jwalter1@gmail.com',
  summaryRows: [
    {
      label: 'Guest Reading',
      value: 'No account required. Reading progress stays locally on your device unless you choose to sign in.',
    },
    {
      label: 'Account Data (Optional)',
      value: 'Email address, display name, and user ID when signing in with Apple, Google, Facebook, or Yahoo — used solely for app functionality.',
    },
    {
      label: 'Tracking & Advertising',
      value: 'None. We do not track you across apps or websites, use ad SDKs, or sell personal data.',
    },
    {
      label: 'Account & Data Deletion',
      value: 'Permanent self-service deletion is built directly into the app under Account or Settings.',
    },
  ],
  sections: [
    {
      id: 'overview',
      number: '01',
      title: 'Overview & Scope',
      paragraphs: [
        'This Privacy Policy describes how Novel Navigator ("we," "our," or "us") collects, uses, stores, and protects information when you use the Novel Navigator iOS application (bundle identifier com.novelnavigator.app) and web application.',
        'Novel Navigator is designed so you can browse and read classic literature immediately without creating an account. Optional sign-in is provided only if you wish to synchronize your reading progress and library across devices.',
      ],
    },
    {
      id: 'information-we-collect',
      number: '02',
      title: 'Information We Collect',
      paragraphs: [
        'We collect only the minimum information necessary to deliver the reading experience and the optional features you choose to use:',
      ],
      bullets: [
        {
          lead: 'Account Information (Optional):',
          text: 'If you sign in with Apple, Google, Facebook, or Yahoo (powered by Firebase Authentication), we receive your display name, email address (including an Apple Hide My Email relay address if selected), optional profile photo URL, and a unique User ID. In accordance with our iOS Privacy Manifest, Email Address, Name, and User ID are linked to your account exclusively for App Functionality and are never used for tracking.',
        },
        {
          lead: 'Synced Reading & Library Data (When Signed In):',
          text: 'When you are signed in, we store your reading position, chapter progress, bookmarks, highlights, annotations, saved vocabulary words, reading history, daily reading goals and streaks, library preferences (such as pinned titles, shelves, and display settings), and optional book-companion chat history.',
        },
        {
          lead: 'On-Device Storage:',
          text: 'Whether you read as a guest or signed-in user, Novel Navigator stores preferences, reading state, and cached media (novel text, cover artwork, scene backgrounds, and narration audio) locally on your device using iOS UserDefaults, browser localStorage, and IndexedDB to support fast loading and offline reading.',
        },
        {
          lead: 'Optional AI & Narration Requests:',
          text: 'When you initiate an optional feature — such as asking the reading companion a question, requesting a passage explanation or vocabulary definition, or playing text-to-speech narration — the relevant passage text and your prompt are transmitted to our backend to generate the requested response or audio.',
        },
        {
          lead: 'Information We Do Not Collect:',
          text: 'Novel Navigator does not access or collect your precise location, contacts, photos, camera, microphone, health records, financial or payment card details, or advertising identifiers (IDFA).',
        },
      ],
    },
    {
      id: 'how-we-use-information',
      number: '03',
      title: 'How We Use Your Information',
      paragraphs: [
        'We use the information described above strictly to operate and maintain Novel Navigator:',
      ],
      bullets: [
        {
          text: 'Authenticate your optional account and synchronize your reading progress, bookmarks, highlights, vocabulary, and preferences across devices.',
        },
        {
          text: 'Deliver visual novel artwork, chapter text, ambient soundscapes, and optional narrated audio.',
        },
        {
          text: 'Respond to optional reading-assistant queries, literary explanations, and vocabulary lookups that you explicitly request.',
        },
        {
          text: 'Maintain service stability, protect against abuse, and enforce fair-use API rate limits.',
        },
      ],
    },
    {
      id: 'third-party-services',
      number: '04',
      title: 'Third-Party Service Providers',
      paragraphs: [
        'Novel Navigator relies on a small set of trusted infrastructure providers to run optional cloud sync, media delivery, AI reading assistance, and narration. We do not sell, rent, or trade your personal data, and we do not integrate third-party advertising networks or cross-app tracking SDKs.',
      ],
      bullets: [
        {
          lead: 'Google Firebase (Authentication & Cloud Firestore):',
          text: 'Handles optional Sign in with Apple, Google, Facebook, and Yahoo authentication and stores synced reading progress and library data for signed-in accounts.',
        },
        {
          lead: 'Google Gemini API:',
          text: 'Processes optional passage explanations, vocabulary definitions, scene artwork generation, and book-companion questions initiated by the user through our server-side proxy.',
        },
        {
          lead: 'ElevenLabs:',
          text: 'Converts novel passages into spoken narration audio when audio narration is requested.',
        },
        {
          lead: 'Amazon Web Services (Amazon S3):',
          text: 'Hosts static and cached literary media assets such as cover illustrations, scene backgrounds, and narration audio files.',
        },
      ],
    },
    {
      id: 'storage-retention-security',
      number: '05',
      title: 'Data Storage, Retention & Security',
      paragraphs: [
        'All network traffic between Novel Navigator, our backend servers, and third-party infrastructure providers is encrypted in transit using HTTPS/TLS. Access to synced cloud records in Cloud Firestore is restricted by user-scoped security rules so only your authenticated account can read or modify your personal reading data.',
        'Account information and synced reading data are retained only while your account remains active or until you delete your account. Locally stored preferences and offline media caches remain on your device until you clear app storage or uninstall Novel Navigator.',
      ],
    },
    {
      id: 'your-choices-and-deletion',
      number: '06',
      title: 'Your Choices, Rights & Account Deletion',
      paragraphs: [
        'You remain in full control of your information while using Novel Navigator:',
      ],
      bullets: [
        {
          lead: 'Use Without an Account:',
          text: 'You may choose "Continue reading without an account" at any time. Guest reading data stays solely on your device and is not synced to cloud servers.',
        },
        {
          lead: 'Permanent In-App Account Deletion:',
          text: 'Signed-in users can permanently delete their account and all associated cloud data directly inside the app: open Account (tap your avatar in the header) or navigate to Settings -> Account Settings & Data Deletion, select "Delete Account & Data…", type DELETE to confirm, and tap "Permanently Delete Account". This permanently removes your profile, synced reading progress, reading history, bookmarks, highlights, vocabulary list, and book chat history.',
        },
        {
          lead: 'Clear Local Device Data:',
          text: 'You can erase locally stored reading progress and offline caches at any time by clearing website data in your browser or uninstalling the Novel Navigator app from your iOS device.',
        },
        {
          lead: 'Facebook Data Deletion Requests:',
          text: 'If you signed in with Facebook, you can also initiate data deletion directly from Facebook Settings -> Apps and Websites -> Novel Navigator -> Remove, or view instructions and check a confirmation code at /data-deletion/facebook.',
        },
        {
          lead: 'Email Deletion & Privacy Requests:',
          text: 'If you no longer have access to the app or would like to request access to, correction of, or deletion of your personal data, email us at jwalter1@gmail.com and we will respond promptly.',
        },
      ],
    },
    {
      id: 'childrens-privacy',
      number: '07',
      title: "Children's Privacy",
      paragraphs: [
        'Novel Navigator is not directed to children under the age of 13 (or the applicable age of digital consent in your jurisdiction), and we do not knowingly collect personal information from children. If you believe a child has provided personal information through an account, please contact us at jwalter1@gmail.com and we will promptly delete it.',
      ],
    },
    {
      id: 'policy-changes',
      number: '08',
      title: 'Changes to This Privacy Policy',
      paragraphs: [
        'We may update this Privacy Policy from time to time to reflect feature updates, infrastructure changes, or legal requirements. When we make material changes, we will update the Effective Date at the top of this page.',
      ],
    },
    {
      id: 'contact',
      number: '09',
      title: 'Contact Us',
      paragraphs: [
        'If you have questions about this Privacy Policy, our data practices, or your privacy rights, please contact us at:',
      ],
      closing: 'Email: jwalter1@gmail.com',
    },
  ],
};
