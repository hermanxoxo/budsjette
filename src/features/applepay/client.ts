export const APPLE_PAY_TOKEN_KEY = 'budsjette.applePay.integrationToken.v1';
export const APPLE_PAY_PENDING_EVENT = 'budsjette:apple-pay-pending-updated';

export interface ApplePayDraft {
  id: string;
  merchant: string;
  card_label: string | null;
  amount_minor: number;
  occurred_at: string;
  is_simulated: boolean;
  status: 'pending' | 'confirmed' | 'dismissed';
  created_at: string;
}

export interface ApplePaySuggestion {
  category_id: string;
  subcategory_name: string | null;
}

export function getApplePayToken(): string {
  try {
    return localStorage.getItem(APPLE_PAY_TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveApplePayToken(token: string): void {
  localStorage.setItem(APPLE_PAY_TOKEN_KEY, token.trim());
}

export function clearApplePayToken(): void {
  localStorage.removeItem(APPLE_PAY_TOKEN_KEY);
}

function endpoint(): string {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!base) throw new Error('Supabase-tilkoblingen mangler i denne publiseringen.');
  return `${base.replace(/\/$/, '')}/functions/v1/apple-pay`;
}

export async function applePayPublicKey(): Promise<string> {
  const response = await fetch(endpoint(), { cache: 'no-store' });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || typeof payload.publicKey !== 'string') throw new Error('Kunne ikke hente push-oppsettet.');
  return payload.publicKey;
}

export async function applePayRequest<T>(token: string, action: string, values: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch(endpoint(), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-Budsjette-Integration-Token': token,
    },
    body: JSON.stringify({ action, ...values }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) throw new Error('Tokenen stemmer ikke. Lim inn integrasjonstokenet på nytt.');
    throw new Error(typeof payload.error === 'string' ? payload.error : 'Apple Pay-integrasjonen svarte med en feil.');
  }
  return payload as T;
}

export function updateAppBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  if (count > 0) void nav.setAppBadge?.(count).catch(() => undefined);
  else void nav.clearAppBadge?.().catch(() => undefined);
}

export function announcePendingPaymentsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(APPLE_PAY_PENDING_EVENT));
}

export function applicationServerKey(value: string): Uint8Array {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + padding);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
