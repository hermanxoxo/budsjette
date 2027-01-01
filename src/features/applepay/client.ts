export const APPLE_PAY_TOKEN_KEY = 'budsjette.applePay.integrationToken.v1';
export const APPLE_PAY_PENDING_EVENT = 'budsjette:apple-pay-pending-updated';

export interface ApplePayDraft {
  id: string;
  merchant: string;
  card_label: string | null;
  amount_minor: number;
  currency_code?: string;
  occurred_at: string;
  is_simulated: boolean;
  status: 'pending' | 'confirmed' | 'dismissed';
  created_at: string;
  push_status?: 'untracked' | 'queued' | 'sending' | 'sent' | 'partial' | 'failed';
  push_attempts?: number;
  push_last_error_code?: string | null;
}

export interface ApplePayDiagnostics {
  lastIngestAt: string | null;
  lastIngestRequestId: string | null;
  lastIngestStatus: string | null;
  lastIngestErrorCode: string | null;
  lastIngestNoticeCode: string | null;
  lastPushAt: string | null;
  lastPushStatus: string | null;
  lastPushAttempts: number;
  lastPushErrorCode: string | null;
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
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(endpoint(), { cache: 'no-store', signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || typeof payload.publicKey !== 'string') throw new Error('Kunne ikke hente push-oppsettet.');
    return payload.publicKey;
  } catch {
    throw new Error(controller.signal.aborted ? 'Tidsavbrudd ved henting av push-oppsett.' : 'Nettverksfeil ved henting av push-oppsett.');
  } finally {
    clearTimeout(timer);
  }
}

export async function applePayRequest<T>(token: string, action: string, values: Record<string, unknown> = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetch(endpoint(), {
      method: 'POST',
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Budsjette-Integration-Token': token,
      },
      body: JSON.stringify({ action, ...values }),
    });
  } catch {
    throw new Error(controller.signal.aborted ? 'Tidsavbrudd fra Apple Pay-tjenesten. Prøv igjen.' : 'Nettverksfeil mot Apple Pay-tjenesten. Prøv igjen.');
  } finally {
    clearTimeout(timer);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) throw new Error('Tokenen stemmer ikke. Lim inn integrasjonstokenet på nytt.');
    const code = typeof payload.code === 'string' ? payload.code : typeof payload.error === 'string' ? payload.error : '';
    const messages: Record<string, string> = {
      merchant_missing: 'Butikknavn mangler i Wallet-dataene.',
      missing_payment_details: 'Butikknavn eller beløp mangler i Wallet-dataene.',
      invalid_merchant: 'Butikknavnet kunne ikke tolkes.',
      amount_missing: 'Beløp mangler i Wallet-dataene.',
      invalid_amount: 'Beløpet kunne ikke tolkes. Kontroller beløp og desimaltegn.',
      unsupported_currency: 'Valutaen er ikke NOK og kan ikke registreres automatisk.',
      invalid_date: 'Datoen må inneholde dato, klokkeslett og tidssone.',
      invalid_json: 'Snarveien sendte ikke gyldig JSON.',
      integration_disabled: 'Apple Pay-innlesing er slått av i Budsjette.',
    };
    throw new Error(messages[code] ?? (typeof payload.error === 'string' ? payload.error : 'Apple Pay-integrasjonen svarte med en feil.'));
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
