export type AuthEventMethod = 'google' | 'apple' | 'yahoo' | 'facebook' | 'password';

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>;
  }
}

export function mapProviderIdToAuthEventMethod(providerId?: string | null): AuthEventMethod {
  switch (providerId) {
    case 'google.com':
      return 'google';
    case 'apple.com':
      return 'apple';
    case 'yahoo.com':
      return 'yahoo';
    case 'facebook.com':
      return 'facebook';
    case 'password':
    default:
      return 'password';
  }
}

/**
 * Pushes a non-PII authentication event to Google Tag Manager's `dataLayer`
 * so Google Ads / GA4 conversion triggers can fire on `sign_up` or `login`.
 */
export function pushAuthDataLayerEvent(params: {
  isNewUser: boolean;
  method: AuthEventMethod;
}): void {
  if (typeof window === 'undefined') return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: params.isNewUser ? 'sign_up' : 'login',
    auth_method: params.method,
    method: params.method,
    is_new_user: params.isNewUser,
  });
}
