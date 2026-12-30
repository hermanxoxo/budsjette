import { afterEach, describe, expect, it, vi } from 'vitest';
import { applicationServerKey, clearApplePayToken, getApplePayToken, saveApplePayToken } from '@/features/applepay/client';

const values = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};

describe('Apple Pay local setup', () => {
  afterEach(() => { values.clear(); vi.unstubAllGlobals(); });

  it('stores the integration token only in local device storage', () => {
    vi.stubGlobal('localStorage', localStorageMock);
    saveApplePayToken('  private-token  ');
    expect(getApplePayToken()).toBe('private-token');
    expect([...values.values()]).toEqual(['private-token']);
    clearApplePayToken();
    expect(getApplePayToken()).toBe('');
  });

  it('decodes a URL-safe VAPID application-server key', () => {
    expect([...applicationServerKey('AQID')]).toEqual([1, 2, 3]);
  });
});
