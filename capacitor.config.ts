import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.novelnavigator.app',
  appName: 'Novel Navigator',
  webDir: 'dist',
  backgroundColor: '#0f0d0b',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#0f0d0b',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    scheme: 'Novel Navigator',
    contentInset: 'never',
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
    scrollEnabled: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      launchFadeOutDuration: 250,
      backgroundColor: '#0f0d0b',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0f0d0b',
    },
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
      style: 'DARK',
    },
    FirebaseAuthentication: {
      skipNativeAuth: true,
      providers: ['apple.com', 'google.com', 'yahoo.com'],
    },
  },
};

export default config;
