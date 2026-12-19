import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mapProviderIdToAuthEventMethod,
  pushAuthDataLayerEvent,
} from '../src/lib/analyticsEvents';

describe('analyticsEvents', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { dataLayer: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pushes sign_up event for newly created accounts without PII', () => {
    pushAuthDataLayerEvent({ isNewUser: true, method: 'google' });
    expect((globalThis.window as { dataLayer: unknown[] }).dataLayer).toEqual([
      {
        event: 'sign_up',
        auth_method: 'google',
        method: 'google',
        is_new_user: true,
      },
    ]);
  });

  it('pushes login event for returning users', () => {
    pushAuthDataLayerEvent({ isNewUser: false, method: 'password' });
    expect((globalThis.window as { dataLayer: unknown[] }).dataLayer).toEqual([
      {
        event: 'login',
        auth_method: 'password',
        method: 'password',
        is_new_user: false,
      },
    ]);
  });

  it('initializes window.dataLayer when missing', () => {
    vi.stubGlobal('window', {});
    pushAuthDataLayerEvent({ isNewUser: true, method: 'apple' });
    expect((globalThis.window as { dataLayer: unknown[] }).dataLayer).toHaveLength(1);
  });

  it('maps Firebase provider IDs to event method names', () => {
    expect(mapProviderIdToAuthEventMethod('google.com')).toBe('google');
    expect(mapProviderIdToAuthEventMethod('apple.com')).toBe('apple');
    expect(mapProviderIdToAuthEventMethod('yahoo.com')).toBe('yahoo');
    expect(mapProviderIdToAuthEventMethod('facebook.com')).toBe('facebook');
    expect(mapProviderIdToAuthEventMethod('password')).toBe('password');
    expect(mapProviderIdToAuthEventMethod(undefined)).toBe('password');
  });
});
