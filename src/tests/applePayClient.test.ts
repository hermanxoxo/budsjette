import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applePayRequest, applicationServerKey, clearApplePayToken, getApplePayToken, saveApplePayToken } from '@/features/applepay/client';

const values = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};

describe('Apple Pay local setup', () => {
  beforeEach(() => { vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co'); });
  afterEach(() => { values.clear(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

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

  it('sends the existing Shortcut token and preserves the ingest action and payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ accepted: true }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(applePayRequest('test-only-token', 'ingest', {
      amount: '517,60', merchant: 'Clas Ohlson', card: 'Visa', date: '2026-12-31T14:45:00+01:00',
    })).resolves.toEqual({ accepted: true });

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/functions/v1/apple-pay');
    expect(options.headers).toMatchObject({ 'X-Budsjette-Integration-Token': 'test-only-token' });
    expect(JSON.parse(String(options.body))).toEqual({
      action: 'ingest', amount: '517,60', merchant: 'Clas Ohlson', card: 'Visa', date: '2026-12-31T14:45:00+01:00',
    });
  });

  it('maps payment validation responses to a Norwegian actionable error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'invalid_amount', code: 'invalid_amount' }), { status: 400 })));
    await expect(applePayRequest('test-only-token', 'ingest', { amount: '1,2,3' }))
      .rejects.toThrow('Beløpet kunne ikke tolkes. Kontroller beløp og desimaltegn.');
  });

  it('reports token rejection without exposing the token', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })));
    await expect(applePayRequest('test-only-token', 'status')).rejects.toThrow('Tokenen stemmer ikke. Lim inn integrasjonstokenet på nytt.');
  });
});
