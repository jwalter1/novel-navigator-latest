# Novel Navigator — Android Google Play Store Guide (Capacitor)

This repository is configured with **Capacitor 8** (`com.novelnavigator.app`) to build and publish **Novel Navigator** to the **Google Play Store** as a signed Android App Bundle (`.aab`).

## What Is Already Configured

- **Capacitor 8 Android Project (`android/`)** targeting **Android 16 (`compileSdk 36`, `targetSdk 36`, `minSdk 24`)** — compliant with Google Play's 2026 target API requirements — with:
  - `@capacitor/app`, `@capacitor/browser`, `@capacitor/haptics`, `@capacitor/share`, `@capacitor/splash-screen`, `@capacitor/status-bar`
  - `@capacitor-firebase/authentication` with `rgcfaIncludeGoogle = true` in `android/variables.gradle` (bundles Android Credential Manager + Google Sign-In bridged into the Firebase JS SDK, plus Apple OAuth Custom Tab support for cross-platform users)
- **Hosted Backend Routing (`VITE_API_BASE_URL`)**:
  - `src/lib/platform.ts` and `src/lib/apiAuthFetch.ts` automatically route `/api/*`, `/data/novels/*`, `/images/*`, and `/audio/*` requests to your deployed HTTPS backend when `VITE_API_BASE_URL` is set, keeping the `.aab` small.
  - `capacitor.config.ts` serves the WebView on `https://localhost`, which is already allowed by the CORS middleware in `server.ts`.
- **Android UX & Native Polish**:
  - **Hardware / Gesture Back Button**: `src/App.tsx` intercepts Android's `backButton` event to close open modals/dialogs, step back from the reader to the book title screen and library, and minimize the app only from the root library screen.
  - **Android 15/16 Edge-to-Edge & System Bars**: Configured with Capacitor 8's `SystemBars` (`insetsHandling: 'css'`, `initialViewportFitValueHint: 'cover'`), dynamic light/dark icon contrast for both status and navigation bars, and safe-area top/bottom/side insets across headers and reader footers.
  - **Continuous Audio & TTS**: `MainActivity.java` enables `setMediaPlaybackRequiresUserGesture(false)` so chained TTS narration auto-advance, ambient soundscapes, and animated covers play uninterrupted.
  - **Adaptive Icons & Dark Splash Screen**: Full `mdpi`–`xxxhdpi` adaptive icons (`mipmap-anydpi-v26/ic_launcher*.xml` with matching deep-navy gradient background), legacy/round icons, and Android 12+ `androidx.core:core-splashscreen` dark splash screen (`#0f0d0b`) with zero white launch flash.
  - **Auth Modal Ordering**: Presents **Continue with Google** first on Android while retaining **Continue with Apple** for cross-platform iPhone readers and guest reading without forcing sign-in.
- **Google Play Store Security & Policy Compliance**:
  - **HTTPS-Only Network Security**: `usesCleartextTraffic="false"` and `res/xml/network_security_config.xml` enforce TLS, `allowBackup="false"`, minimal permissions (`INTERNET`, `ACCESS_NETWORK_STATE`), and R8 shrinking/obfuscation (`minifyEnabled true`, `shrinkResources true`) with tailored `proguard-rules.pro`.
  - **In-App & Web Account Deletion**: Users can permanently delete their account and cloud reading data in-app (**Account** avatar or **Settings → Account Settings & Data Deletion**), and `server.ts` serves hosted **`/privacy`**, **`/support`** (`#account-deletion`), and **`/data-deletion`** pages required by Google Play Console.
  - **Release Signing Ready**: `android/app/build.gradle` automatically loads upload keystore credentials from `android/keystore.properties` (gitignored; template at `android/keystore.properties.example`) or environment variables (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).

---

## Step-by-Step Release Checklist

### 1. Deploy Backend & Verify Legal URLs

1. Deploy your backend (`server.ts`) and `firestore.rules` (database `ai-studio-98776b45-8e7d-4ded-9eb6-0501eed89d81`).
2. Confirm these HTTPS endpoints respond properly on your deployed URL:
   - `https://<your-deployed-url>/api/health` → `{"status":"ok",...}`
   - `https://<your-deployed-url>/privacy` → Privacy Policy page (use in Play Console)
   - `https://<your-deployed-url>/data-deletion` (or `/support#account-deletion`) → Account & Data Deletion page (use in Play Console)

### 2. Generate Your Android Upload Keystore

Google Play uses **Play App Signing** — you sign your `.aab` locally with an **upload key**, and Google signs the distributed APKs with your Play-managed app signing key.

Run this once on your developer machine (keep `upload-keystore.jks` and passwords backed up securely — never commit them to git):

```bash
keytool -genkeypair -v \
  -keystore android/upload-keystore.jks \
  -storetype PKCS12 \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias upload
```

Copy `android/keystore.properties.example` to `android/keystore.properties` (gitignored) and enter your passwords:

```properties
storeFile=upload-keystore.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=upload
keyPassword=YOUR_KEY_PASSWORD
```

Inspect your upload key's SHA-1 and SHA-256 fingerprints (you'll need them in Step 3):

```bash
keytool -list -v -keystore android/upload-keystore.jks -alias upload
```

*(Also grab your debug keystore SHA-1 if testing debug builds: `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android`.)*

### 3. Register Android App in Firebase Console (`google-services.json`)

1. Open **Firebase Console** → project **`gen-lang-client-0269906931`** → **Project settings → Your apps → Add app → Android**.
2. Enter:
   - **Android package name**: `com.novelnavigator.app`
   - **App nickname**: `Novel Navigator Android`
   - **Debug / Upload signing certificate SHA-1**: paste the SHA-1 fingerprint from Step 2 (and add the SHA-256 fingerprint too under Project Settings → Android app → SHA certificate fingerprints).
3. Download **`google-services.json`** and place it at:
   ```text
   android/app/google-services.json
   ```
   (`android/app/build.gradle` automatically detects `google-services.json` and applies the `com.google.gms.google-services` plugin to inject `default_web_client_id` for Google Sign-In.)
4. In **Firebase Console → Authentication → Sign-in method**, confirm **Google** is enabled (and **Apple** is enabled with a Services ID if you want Sign in with Apple to work on Android too).

> **Important after first Play Console upload:** Once you create the app in Google Play Console and upload your first `.aab`, go to **Play Console → Test and release → Setup → App signing**, copy the **App signing key certificate** SHA-1 and SHA-256, and add **both** to Firebase Console → Project Settings → `com.novelnavigator.app` → SHA certificate fingerprints. Without the Play App Signing fingerprints in Firebase, Google Sign-In will fail on Play Store installs!

### 4. Build & Sync Web Assets + Create Signed Android App Bundle (`.aab`)

Create `.env.production.local` (gitignored) in the repository root with your deployed HTTPS backend URL:

```bash
VITE_API_BASE_URL=https://your-deployed-backend.example.com
```

Then install dependencies and build the signed release `.aab`:

```bash
npm install
npm run android:build:aab
```

Your Play Store–ready bundle will be output at:

```text
android/app/build/outputs/bundle/release/app-release.aab
```

Or open the project in **Android Studio** to run on an emulator/device or generate a signed bundle via **Build → Generate Signed App Bundle / APK**:

```bash
npm run android:sync
npm run android:open
```

### 5. Test on a Physical Android Device

Before submitting, install a release or debug build (`npm run android:build:debug`) on a physical Android phone and verify:
- **Guest reading** works immediately without signing in
- **Continue with Google** signs in via Android Credential Manager and syncs reading progress/bookmarks to Firestore
- **Continue with Apple** (if configured in Firebase) completes OAuth in Chrome Custom Tabs
- **Hardware / gesture Back button** closes modals cleanly and returns from reader → book title screen → library → minimizes app
- **TTS narration & ambient soundscapes** auto-advance across dialogue lines cleanly
- **Light & dark themes** update both the top status bar and bottom navigation bar icons
- **Account Settings & Data Deletion** permanently deletes a test account cleanly

### 6. Submit to Google Play Console

1. Create a new app in **Google Play Console** (`Novel Navigator`, default language English, App, Free).
2. **Store Listing**:
   - **App icon (512×512 PNG)**: upload `public/pwa-512x512.png`
   - **Feature graphic (1024×500 PNG/JPG)**: upload a widescreen banner showcasing Novel Navigator
   - **Screenshots**: upload at least 2 phone screenshots (and optional 7"/10" tablet screenshots — `resizeableActivity="true"` supports large screens)
3. **App Content (Policy Declarations)**:
   - **Privacy Policy URL**: `https://<your-deployed-url>/privacy`
   - **Account Deletion URL** (under **Data safety**): `https://<your-deployed-url>/data-deletion` (or `https://<your-deployed-url>/support#account-deletion`)
   - **Data Safety**:
     - Does your app collect or share required user data? **Yes** (optional sign-in collects Name, Email address, and User ID for **App functionality** & **Account management**; data is encrypted in transit, users can request deletion, and data is **not** shared with third parties for advertising/tracking).
   - **Ads**: No, app does not contain ads.
   - **App Access**: All reading features are available as a guest without login; note that optional Google Sign-In syncs reading progress across devices.
   - **Content Rating & Target Audience**: Complete the IARC questionnaire (classic literature reader, 13+ / Teen or equivalent).
4. **Release Track**:
   - Upload `android/app/build/outputs/bundle/release/app-release.aab` to **Internal testing** first to verify Play App Signing and capture the Play App Signing SHA-1/SHA-256 for Firebase (see Step 3).
   - Move to **Closed testing** (personal Google Play developer accounts created after Nov 2023 require 12 opted-in testers for 14 consecutive days) before applying for **Production** rollout.

---

## Ongoing Development Workflow

Whenever you update the web app or import new books:

```bash
npm run android:sync
```

For each new Play Store release, increment `versionCode` (must strictly increase on every upload) and `versionName` — either in `android/app/build.gradle` or directly on the command line:

```bash
npm run android:sync
cd android && ./gradlew bundleRelease -PversionCode=2 -PversionName=1.0.1
```
