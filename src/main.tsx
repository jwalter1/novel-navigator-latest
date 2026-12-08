import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {MarketingPage} from './components/MarketingPage.tsx';
import {PrivacyPolicyPage} from './components/PrivacyPolicyPage.tsx';
import {SupportPage} from './components/SupportPage.tsx';
import './index.css';
import {installApiAuthFetchInterceptor} from './lib/apiAuthFetch';
import {initNativeShell, isNativeApp} from './lib/platform';

const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
const standalonePage = /^\/privacy(?:-policy)?\/?$/i.test(pathname)
  ? 'privacy'
  : /^\/(?:support|help)\/?$/i.test(pathname)
    ? 'support'
    : /^\/(?:marketing|about)\/?$/i.test(pathname)
      ? 'marketing'
      : null;

if (standalonePage) {
  const StandaloneView =
    standalonePage === 'privacy'
      ? PrivacyPolicyPage
      : standalonePage === 'support'
        ? SupportPage
        : MarketingPage;
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <StandaloneView />
    </StrictMode>,
  );
} else {
  installApiAuthFetchInterceptor();
  initNativeShell(true);

  if (!isNativeApp() && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
    if (import.meta.env.PROD) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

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
          void updateSW(true);
        },
      });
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
      <App />
    </StrictMode>,
  );
}
