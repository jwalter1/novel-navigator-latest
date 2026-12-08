# Novel Navigator — iPhone Apple App Store Guide (Capacitor)

This repository is configured with **Capacitor 8** (`com.novelnavigator.app`) to build and ship **Novel Navigator** to the Apple App Store for iPhone.

## What Is Already Configured in This Branch

- **Capacitor 8 iOS Project (`ios/`)** using Swift Package Manager (`CapApp-SPM`) with:
  - `@capacitor/app`, `@capacitor/browser`, `@capacitor/haptics`, `@capacitor/share`, `@capacitor/splash-screen`, `@capacitor/status-bar`
  - `@capacitor-firebase/authentication` (native **Sign in with Apple** + **Google Sign-In** bridged into the Firebase JS SDK)
- **Hosted Backend Routing (`VITE_API_BASE_URL`)**:
  - `src/lib/platform.ts` and `src/lib/apiAuthFetch.ts` automatically route `/api/*`, `/data/novels/*`, `/images/*`, and `/audio/*` requests to your deployed HTTPS backend when `VITE_API_BASE_URL` is set, keeping the iOS `.ipa` lightweight.
  - `server.ts` includes CORS headers for `capacitor://localhost` and `ionic://localhost` (plus optional `CORS_ALLOWED_ORIGINS`).
- **App Store Compliance Built-In**:
  - **Guideline 4.8 (Sign in with Apple)**: `AuthModal` presents Apple HIG-styled **Continue with Apple** alongside **Continue with Google**, plus guest reading without forcing sign-in.
  - **Guideline 5.1.1(v) (Account Deletion)**: Signed-in users can permanently delete their Firestore reading data and Firebase Auth account via **Account** (header avatar) or **Settings → Account Settings & Data Deletion**. `firestore.rules` has been updated to allow users to delete their own profile/settings/progress/novel records.
  - **PWA Prompts Suppressed**: `usePWAInstall` treats native Capacitor builds as installed so Safari "Add to Home Screen" banners never appear inside the App Store binary.
  - **iPhone Safe Areas & Icons**: `viewport-fit=cover`, safe-area top insets on headers, dark status bar sync, 1024×1024 opaque RGB App Icon (`AppIcon-512@2x.png`), matching dark launch screen, `ITSAppUsesNonExemptEncryption = false`, iPhone-only target (`TARGETED_DEVICE_FAMILY = "1"`), and `PrivacyInfo.xcprivacy`.

---

## Step-by-Step Release Checklist (macOS + Xcode)

### 1. Deploy Backend & Updated Firestore Rules (via Google AI Studio)

1. Merge this branch into `main` and sync it into your **Google AI Studio** app (`ai.studio/apps/3b71331b-8d3f-4f58-9a2d-072f4325bcbd`).
2. Use Google AI Studio's built-in deploy so it automatically updates:
   - Your Cloud Run backend (`server.ts`, including the new Capacitor CORS middleware)
   - Your Firestore security rules (`firestore.rules` on database `ai-studio-98776b45-8e7d-4ded-9eb6-0501eed89d81`, enabling in-app account deletion)
3. Copy your deployed HTTPS Cloud Run URL (e.g. `https://*.run.app`) and verify `https://<your-url>/api/health` returns `{"status":"ok",...}`.

*(If you ever deploy Firestore rules manually instead of through AI Studio, publish `firestore.rules` to database **`ai-studio-98776b45-8e7d-4ded-9eb6-0501eed89d81`** in Firebase Console → Firestore Database → Rules.)*

### 2. Enable Sign in with Apple in Firebase Console

`GoogleService-Info.plist` (for `com.novelnavigator.app`), its `REVERSED_CLIENT_ID` URL scheme in `Info.plist`, and `PrivacyInfo.xcprivacy` are **already added** to `ios/App/App/` and registered in the `App` target of `ios/App/App.xcodeproj`.

In **Firebase Console → Authentication → Sign-in method** (project `gen-lang-client-0269906931`):
- Enable **Apple** (required alongside Google Sign-In for App Store Guideline 4.8).
- Confirm **Google** is enabled.

### 3. Build & Sync Web Assets for iOS

Create `.env.production.local` (gitignored) with your deployed HTTPS backend URL:

```bash
VITE_API_BASE_URL=https://your-deployed-backend.example.com
```

Then build and sync into the Xcode project:

```bash
npm install
npm run ios:sync
npm run ios:open
```

### 4. Configure Signing & Sign in with Apple Capability in Xcode

1. Select the **App** project → **App** target → **Signing & Capabilities**:
   - Select your **Apple Developer Team** and confirm **Bundle Identifier** (`com.novelnavigator.app`).
   - Click **+ Capability** and add **Sign in with Apple**.
2. Verify **General → Supported Destinations** shows **iPhone** (and update **Version** / **Build** numbers as needed).
3. Test on a physical iPhone (recommended for Sign in with Apple, Google Sign-In, TTS audio, and soundscapes):
   - Sign in with Apple & verify cloud sync
   - Sign in with Google & verify cloud sync
   - Verify guest reading works without signing in
   - Test **Account Settings & Data Deletion** on a test account

### 5. Archive & Submit to App Store Connect

1. In Xcode, select **Any iOS Device (arm64)** as the destination.
2. Choose **Product → Archive**.
3. In the Organizer window, click **Distribute App → App Store Connect → Upload**.
4. In **App Store Connect**:
   - Fill out App Information, Description, Keywords, Support URL, and a hosted **Privacy Policy URL**.
   - Upload iPhone screenshots (6.9" / 6.7" / 6.5" iPhone display sizes).
   - Complete **App Privacy** questionnaire (matching `PrivacyInfo.xcprivacy`: Email Address, Name, User ID — App Functionality, linked to user, not used for tracking).
   - Under **App Review Information**, note that users can test guest reading immediately or sign in with Apple/Google, and can delete their account in-app from the Account menu or Settings.
   - Submit for **TestFlight** first, then **App Store Review**.

---

## Ongoing Development Workflow

Whenever you update the React app:

```bash
npm run ios:sync
```

Then build/archive in Xcode (`npm run ios:open`).
