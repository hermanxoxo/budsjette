export type AmountResult =
  | { ok: true; amountMinor: number; currencyCode: 'NOK'; currencyAssumed: boolean }
  | { ok: false; error: 'invalid_amount' | 'unsupported_currency' };

export type DateResult =
  | { ok: true; occurredAt: string; source: 'shortcut' | 'received_at' }
  | { ok: false; error: 'invalid_date' };

export type PaymentValidation =
  | {
      ok: true;
      merchant: string;
      normalizedMerchant: string;
      amountMinor: number;
      currencyCode: 'NOK';
      currencyAssumed: boolean;
      occurredAt: string;
      dateSource: 'shortcut' | 'received_at';
      cardLabel: string | null;
      normalizedCard: string;
      requestId: string;
    }
  | { ok: false; error: string; code: string; fields: string[] };

export function normalizeMerchant(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseLocalizedNumber(value: string): number | null {
  let raw = value.trim().replace(/[\s\u00a0\u202f]/g, '');
  if (!raw || raw.startsWith('-') || raw.includes('-') || raw.startsWith('+')) return null;
  if (!/^\d+(?:[.,]\d+)*$/.test(raw)) return null;

  const commas = [...raw.matchAll(/,/g)].length;
  const dots = [...raw.matchAll(/\./g)].length;
  if (commas && dots) {
    const decimal = Math.max(raw.lastIndexOf(','), raw.lastIndexOf('.'));
    const integerPart = raw.slice(0, decimal);
    const fraction = raw.slice(decimal + 1);
    if (!/^\d{1,3}(?:[.,]\d{3})*$/.test(integerPart) || !/^\d{1,2}$/.test(fraction)) return null;
    raw = integerPart.replace(/[.,]/g, '') + '.' + fraction;
  } else if (commas || dots) {
    const separator = commas ? ',' : '.';
    const parts = raw.split(separator);
    if (parts.length > 1 && parts.slice(1).every((part) => part.length === 3) && parts[0].length <= 3) {
      raw = parts.join('');
    } else {
      if (parts.length !== 2 || !/^\d{1,2}$/.test(parts[1])) return null;
      raw = parts[0] + '.' + parts[1];
    }
  }

  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const amountMinor = Math.round(Number(raw) * 100);
  return Number.isSafeInteger(amountMinor) && amountMinor > 0 && amountMinor <= 99_999_999_999
    ? amountMinor
    : null;
}

export function parseNokAmount(value: unknown, currency?: unknown): AmountResult {
  let currencyAssumed = currency === undefined || currency === null || currency === '';
  if (!currencyAssumed) {
    if (typeof currency !== 'string' || currency.trim().toUpperCase() !== 'NOK') {
      return { ok: false, error: 'unsupported_currency' };
    }
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return { ok: false, error: 'invalid_amount' };
    const amountMinor = Math.round(value * 100);
    return Number.isSafeInteger(amountMinor) && amountMinor > 0 && amountMinor <= 99_999_999_999
      ? { ok: true, amountMinor, currencyCode: 'NOK', currencyAssumed }
      : { ok: false, error: 'invalid_amount' };
  }
  if (typeof value !== 'string') return { ok: false, error: 'invalid_amount' };

  let raw = value.trim();
  const explicitNok = /\bNOK\b/i.test(raw);
  raw = raw.replace(/\bNOK\b/ig, '').replace(/\bNKr\b/ig, '').replace(/kr/ig, '').trim();
  if (/[A-Za-z$€£¥₹]/.test(raw)) return { ok: false, error: 'unsupported_currency' };
  if (explicitNok) currencyAssumed = false;
  const amountMinor = parseLocalizedNumber(raw);
  return amountMinor === null
    ? { ok: false, error: 'invalid_amount' }
    : { ok: true, amountMinor, currencyCode: 'NOK', currencyAssumed };
}

export function parsePaymentDate(value: unknown, receivedAt = new Date()): DateResult {
  if (value === undefined || value === null || value === '') {
    return { ok: true, occurredAt: receivedAt.toISOString(), source: 'received_at' };
  }
  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? { ok: false, error: 'invalid_date' }
      : { ok: true, occurredAt: date.toISOString(), source: 'shortcut' };
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(value.trim())) {
    return { ok: false, error: 'invalid_date' };
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? { ok: false, error: 'invalid_date' }
    : { ok: true, occurredAt: date.toISOString(), source: 'shortcut' };
}

export function validatePaymentPayload(source: Record<string, unknown>, receivedAt = new Date()): PaymentValidation {
  const merchant = typeof source.merchant === 'string' ? source.merchant.trim().replace(/\s+/g, ' ') : '';
  if (!merchant) return { ok: false, error: 'missing_payment_details', code: 'merchant_missing', fields: ['merchant'] };
  if (merchant.length > 200 || !normalizeMerchant(merchant)) return { ok: false, error: 'invalid_merchant', code: 'merchant_invalid', fields: ['merchant'] };
  if (source.amount === undefined || source.amount === null || source.amount === '') {
    return { ok: false, error: 'missing_payment_details', code: 'amount_missing', fields: ['amount'] };
  }
  const parsedAmount = parseNokAmount(source.amount, source.currency);
  if (!parsedAmount.ok) {
    return {
      ok: false,
      error: parsedAmount.error,
      code: parsedAmount.error,
      fields: ['amount', ...(parsedAmount.error === 'unsupported_currency' ? ['currency'] : [])],
    };
  }
  const parsedDate = parsePaymentDate(source.date, receivedAt);
  if (!parsedDate.ok) return { ok: false, error: parsedDate.error, code: parsedDate.error, fields: ['date'] };
  const cardLabel = typeof source.card === 'string' ? source.card.trim().slice(0, 100) || null : null;
  const requestId = typeof source.request_id === 'string' ? source.request_id.trim() : '';
  if (requestId && (requestId.length > 128 || !/^[\w.:-]+$/.test(requestId))) {
    return { ok: false, error: 'invalid_request_id', code: 'invalid_request_id', fields: ['request_id'] };
  }
  return {
    ok: true,
    merchant,
    normalizedMerchant: normalizeMerchant(merchant),
    amountMinor: parsedAmount.amountMinor,
    currencyCode: parsedAmount.currencyCode,
    currencyAssumed: parsedAmount.currencyAssumed,
    occurredAt: parsedDate.occurredAt,
    dateSource: parsedDate.source,
    cardLabel,
    normalizedCard: normalizeMerchant(cardLabel ?? ''),
    requestId,
  };
}

export async function retryAsync<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  wait: (milliseconds: number) => Promise<void> = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
): Promise<{ value?: T; attempts: number; error?: unknown }> {
  let error: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return { value: await operation(), attempts: attempt };
    } catch (reason) {
      error = reason;
      if (attempt < maxAttempts) await wait(250 * (2 ** (attempt - 1)));
    }
  }
  return { attempts: maxAttempts, error };
}
