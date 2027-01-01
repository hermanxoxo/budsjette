import { describe, expect, it } from 'vitest';
import { inspectApplePayPayload } from '../../supabase/functions/_shared/apple-pay-diagnostics';

describe('Apple Pay field diagnostics', () => {
  it.each([
    [79.8, 'number'],
    ['79,80', 'string'],
    ['79.80', 'string'],
    ['NOK 79,80', 'string'],
  ])('accepts the realistic amount representation %s without recording its value', (amount, type) => {
    const result = inspectApplePayPayload({
      action: 'ingest', amount, merchant: 'KIWI Oslo', card: 'DNB Visa', date: '2026-12-31T17:24:00+01:00',
    });
    expect(result.amount).toEqual({ type, status: 'valid', reason: 'accepted_as_nok' });
    expect(JSON.stringify(result)).not.toContain(String(amount));
  });

  it('identifies object values and reports exact compatibility reasons without logging their contents', () => {
    const result = inspectApplePayPayload({
      action: 'ingest',
      amount: { value: 79.8, currency: 'NOK' },
      merchant: { name: 'KIWI Oslo' },
      card: { lastFour: '1234' },
      date: { iso: '2026-12-31T17:24:00+01:00' },
    });
    expect(result).toMatchObject({
      action: { type: 'string', status: 'valid' },
      amount: { type: 'object', status: 'invalid', reason: 'unsupported_type' },
      merchant: { type: 'object', status: 'invalid', reason: 'expected_string' },
      card: { type: 'object', status: 'ignored', reason: 'optional_field_ignored_expected_string' },
      date: { type: 'object', status: 'invalid', reason: 'expected_string_or_number' },
    });
    expect(JSON.stringify(result)).not.toContain('1234');
    expect(JSON.stringify(result)).not.toContain('KIWI Oslo');
  });

  it('names missing and malformed required fields while keeping card optional', () => {
    expect(inspectApplePayPayload({ action: 'ingest' })).toMatchObject({
      amount: { type: 'missing', status: 'invalid', reason: 'missing' },
      merchant: { type: 'missing', status: 'invalid', reason: 'missing' },
      card: { type: 'missing', status: 'optional', reason: 'optional_field_not_provided' },
      date: { type: 'missing', status: 'valid', reason: 'missing_uses_server_received_time' },
    });
    expect(inspectApplePayPayload({ action: { name: 'ingest' } }).action)
      .toMatchObject({ type: 'object', status: 'invalid', reason: 'expected_string' });
    expect(inspectApplePayPayload({ action: 'wat' }).action)
      .toMatchObject({ type: 'string', status: 'invalid', reason: 'unsupported_action' });
  });
});
