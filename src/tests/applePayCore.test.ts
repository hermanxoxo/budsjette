import { describe, expect, it, vi } from 'vitest';
import { normalizeMerchant, parseNokAmount, parsePaymentDate, retryAsync, validatePaymentPayload } from '../../supabase/functions/_shared/apple-pay-core';
import { isoDateInTimeZone } from '@/lib/date';

describe('Apple Pay data normalization', () => {
  it.each([
    [517.6, 51760],
    ['79,80', 7980],
    ['79.80', 7980],
    ['517,60', 51760],
    ['517.60', 51760],
    ['1 234,50 kr', 123450],
    ['NOK 1.234,50', 123450],
    ['1,234.50 NOK', 123450],
    ['1.234', 123400],
  ])('normalizes %s to %i øre', (input, expected) => {
    const result = parseNokAmount(input);
    expect(result).toMatchObject({ ok: true, amountMinor: expected, currencyCode: 'NOK' });
  });

  it('uses explicit NOK and reports when currency was assumed for the existing shortcut', () => {
    expect(parseNokAmount('517,60 kr')).toMatchObject({ ok: true, currencyAssumed: true });
    expect(parseNokAmount('NOK 517,60')).toMatchObject({ ok: true, currencyAssumed: false });
    expect(parseNokAmount(517.6, 'NOK')).toMatchObject({ ok: true, currencyAssumed: false });
  });

  it.each(['1,2,3', '12,3456', '-517,60', '0', ''])('rejects malformed or non-positive amount %s', (input) => {
    expect(parseNokAmount(input).ok).toBe(false);
  });

  it('rejects non-NOK and unknown currency objects rather than relabeling them as NOK', () => {
    expect(parseNokAmount('10.00', 'EUR')).toMatchObject({ ok: false, error: 'unsupported_currency' });
    expect(parseNokAmount('€10,00')).toMatchObject({ ok: false, error: 'unsupported_currency' });
    expect(parseNokAmount({ amount: 10, currency: 'NOK' })).toMatchObject({ ok: false, error: 'invalid_amount' });
  });

  it('converts an offset timestamp to UTC without changing the instant', () => {
    expect(parsePaymentDate('2026-12-31T14:45:00+01:00')).toEqual({
      ok: true,
      occurredAt: '2026-12-31T13:45:00.000Z',
      source: 'shortcut',
    });
  });

  it('shows the Norwegian calendar date across the UTC midnight boundary', () => {
    expect(isoDateInTimeZone('2027-01-01T00:30:00+01:00')).toBe('2027-01-01');
    expect(isoDateInTimeZone('2026-12-31T23:30:00Z')).toBe('2027-01-01');
  });

  it('uses server receive time only when date is absent and rejects ambiguous local timestamps', () => {
    const receiveTime = new Date('2026-12-31T13:45:00.000Z');
    expect(parsePaymentDate(undefined, receiveTime)).toEqual({ ok: true, occurredAt: receiveTime.toISOString(), source: 'received_at' });
    expect(parsePaymentDate('2026-12-31T14:45:00')).toMatchObject({ ok: false, error: 'invalid_date' });
  });

  it('reports missing fields separately and keeps the current shortcut card optional', () => {
    expect(validatePaymentPayload({ action: 'ingest' }, new Date('2026-12-31T13:45:00Z'))).toMatchObject({
      ok: false, error: 'missing_payment_details', code: 'merchant_missing', fields: ['merchant'],
    });
    expect(validatePaymentPayload({ merchant: 'Clas Ohlson' })).toMatchObject({
      ok: false, error: 'missing_payment_details', code: 'amount_missing', fields: ['amount'],
    });
    expect(validatePaymentPayload({ merchant: ' Clas   Ohlson ', amount: '517,60', date: '2026-12-31T14:45:00+01:00' }))
      .toMatchObject({ ok: true, merchant: 'Clas Ohlson', amountMinor: 51760, cardLabel: null });
  });

  it('normalizes merchant labels and keeps Shortcut request identifiers stable', () => {
    expect(normalizeMerchant('Clas Ohlson AS')).toBe('clas ohlson as');
    expect(validatePaymentPayload({ merchant: 'Clas Ohlson', amount: '517,60', request_id: 'wallet-event-123' }))
      .toMatchObject({ ok: true, requestId: 'wallet-event-123' });
    expect(validatePaymentPayload({ merchant: 'Clas Ohlson', amount: '517,60', request_id: 'wallet event 123' }))
      .toMatchObject({ ok: false, code: 'invalid_request_id' });
  });
});

describe('Apple Pay push retries', () => {
  it('retries transient failures and stops once delivery succeeds', async () => {
    const operation = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('timeout')).mockResolvedValue('sent');
    const wait = vi.fn().mockResolvedValue(undefined);
    await expect(retryAsync(operation, 3, wait)).resolves.toEqual({ value: 'sent', attempts: 3 });
    expect(operation).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenNthCalledWith(1, 250);
    expect(wait).toHaveBeenNthCalledWith(2, 500);
  });

  it('returns a safe failure after the retry limit', async () => {
    const operation = vi.fn().mockRejectedValue(new Error('private detail'));
    const result = await retryAsync(operation, 2, async () => undefined);
    expect(result.attempts).toBe(2);
    expect(result.value).toBeUndefined();
    expect(operation).toHaveBeenCalledTimes(2);
  });
});
