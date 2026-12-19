import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import {AppRouterProvider} from './contexts/AppRouterContext.tsx';
import {LanguageProvider} from './contexts/LanguageContext.tsx';
import App from './App.tsx';
import {MarketingPage} from './components/MarketingPage.tsx';
import {AboutPage} from './components/AboutPage.tsx';
import {PrivacyPolicyPage} from './components/PrivacyPolicyPage.tsx';
import {SupportPage} from './components/SupportPage.tsx';
import {FeaturesPage} from './components/FeaturesPage.tsx';
import {IntroductionPage} from './components/IntroductionPage.tsx';
import './index.css';
import {installApiAuthFetchInterceptor} from './lib/apiAuthFetch';
import {ensureCoreCatalogLoaded} from './lib/catalogDataLoader';
import {isDynamicImportFetchError, triggerGuardedReloadOnce} from './lib/lazyWithRetry';
import {initNativeShell, isNativeApp} from './lib/platform';
import {AppErrorBoundary} from './components/AppErrorBoundary';
import {installGlobalClientErrorCapture} from './services/errorRepositoryService';

const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
if (typeof window !== 'undefined' && /^\/introduction\/?$/i.test(pathname)) {
  const host = window.location.hostname.toLowerCase();
  const target =
    host === 'novelnavigator.app' || host === 'www.novelnavigator.app'
      ? `https://www.novelnavigator.app/intro${window.location.search}${window.location.hash}`
      : `/intro${window.location.search}${window.location.hash}`;
  window.location.replace(target);
}
const standalonePage = /^\/privacy(?:-policy)?\/?$/i.test(pathname)
  ? 'privacy'
  : /^\/(?:support|help)\/?$/i.test(pathname)
    ? 'support'
    : /^\/about\/?$/i.test(pathname)
      ? 'about'
      : /^\/marketing\/?$/i.test(pathname)
        ? 'marketing'
        : /^\/(?:features|guide)\/?$/i.test(pathname)
          ? 'features'
          : /^\/(?:intro|introduction|welcome)\/?$/i.test(pathname)
            ? 'intro'
            : null;

if (standalonePage) {
  const StandaloneView =
    standalonePage === 'privacy'
      ? PrivacyPolicyPage
      : standalonePage === 'support'
        ? SupportPage
        : standalonePage === 'about'
          ? AboutPage
          : standalonePage === 'features'
            ? FeaturesPage
            : standalonePage === 'intro'
              ? IntroductionPage
              : MarketingPage;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <LanguageProvider>
        <StandaloneView />
      </LanguageProvider>
    </StrictMode>,
  );
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      (window as Window & {__dismissColdSplash?: () => void}).__dismissColdSplash?.();
    });
  });
} else {
  installApiAuthFetchInterceptor();
  installGlobalClientErrorCapture();
  initNativeShell(true);
  void ensureCoreCatalogLoaded().catch(() => {});

  if (typeof window !== 'undefined') {
    window.addEventListener('vite:preloadError', () => {
      // Trigger a single guarded reload without calling event.preventDefault():
      // calling preventDefault() causes Vite's __vitePreload to resolve to `undefined`,
      // which crashes `.then(m => ({ default: m.NamedExport }))` before the reload completes.
      triggerGuardedReloadOnce();
    });
    window.addEventListener('unhandledrejection', (event) => {
      if (isDynamicImportFetchError(event.reason) && triggerGuardedReloadOnce()) {
        event.preventDefault();
      }
    });
  }

  if (!isNativeApp() && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    if (import.meta.env.PROD) {
      const startSwRegistration = () => {
        const updateSW = registerSW({
          immediate: true,
          onRegisteredSW(_swUrl, registration) {
            if (!registration) return;
            void registration.update().catch(() => {});
            window.setInterval(() => {
              void registration.update().catch(() => {});
            }, 5 * 60 * 1000);
            document.addEventListener('visibilitychange', () => {
              if (document.visibilityState === 'visible') {
                void registration.update().catch(() => {});
              }
            });
          },
          onNeedRefresh() {
            void updateSW(false);
          },
        });
      };

      const scheduleSwRegistration = () => {
        window.setTimeout(startSwRegistration, 2000);
      };

      if (document.readyState === 'complete') {
        scheduleSwRegistration();
      } else {
        window.addEventListener('load', scheduleSwRegistration, {once: true});
      }
    } else {
      void navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const registration of registrations) {
            void registration.unregister();
          }
        })
        .catch(() => {});
    }
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <LanguageProvider>
          <AppRouterProvider>
            <App />
          </AppRouterProvider>
        </LanguageProvider>
      </AppErrorBoundary>
    </StrictMode>,
  );
}
