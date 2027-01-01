export type ApplePayFieldDiagnostic = {
  type: 'missing' | 'null' | 'string' | 'number' | 'boolean' | 'object' | 'array';
  status: 'valid' | 'invalid' | 'optional' | 'ignored';
  reason: string;
};

export type ApplePayPayloadDiagnostics = Record<'action' | 'amount' | 'merchant' | 'card' | 'date', ApplePayFieldDiagnostic>;
export type ApplePayDateResolution = { occurredAt: string; source: 'shortcut' | 'received_at' };

export function resolveApplePayDate(value: unknown, receivedAt = new Date()): ApplePayDateResolution {
  if (value === undefined || value === null || value === '') {
    return { occurredAt: receivedAt.toISOString(), source: 'received_at' };
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return { occurredAt: date.toISOString(), source: 'shortcut' };
  }
  return { occurredAt: receivedAt.toISOString(), source: 'received_at' };
}

function valueType(value: unknown): ApplePayFieldDiagnostic['type'] {
  if (value === undefined) return 'missing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value as ApplePayFieldDiagnostic['type'];
}

function amountReason(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return 'missing';
  if (typeof value !== 'number' && typeof value !== 'string') return 'unsupported_type';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'not_finite';
    if (value <= 0) return 'not_positive';
    const minor = Math.round(value * 100);
    if (minor <= 0) return 'below_one_ore';
    return Number.isSafeInteger(minor) && minor <= 99_999_999_999 ? null : 'out_of_range';
  }
  let raw = value.trim().replace(/[\s\u00a0\u202f]/g, '').replace(/[^0-9.,-]/g, '');
  if (!raw) return 'empty_after_normalization';
  if (raw.startsWith('-') || raw.includes('-')) return 'negative_amount';
  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    const decimal = Math.max(comma, dot);
    raw = raw.slice(0, decimal).replace(/[.,]/g, '') + '.' + raw.slice(decimal + 1).replace(/[.,]/g, '');
  } else if (comma >= 0) {
    raw = raw.replace(',', '.');
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return 'invalid_numeric_format';
  const minor = Math.round(Number(raw) * 100);
  if (!Number.isFinite(minor)) return 'not_finite';
  if (minor <= 0) return 'not_positive';
  return Number.isSafeInteger(minor) && minor <= 99_999_999_999 ? null : 'out_of_range';
}

export function inspectApplePayPayload(source: Record<string, unknown>): ApplePayPayloadDiagnostics {
  const actionType = valueType(source.action);
  const action = actionType !== 'string'
    ? { type: actionType, status: 'invalid' as const, reason: actionType === 'missing' ? 'missing_action' : 'expected_string' }
    : ['status', 'set_enabled', 'subscribe', 'unsubscribe', 'test_push', 'ingest', 'simulate', 'list', 'get_draft', 'dismiss', 'confirm'].includes(source.action as string)
      ? { type: actionType, status: 'valid' as const, reason: 'supported_action' }
      : { type: actionType, status: 'invalid' as const, reason: 'unsupported_action' };

  const amountType = valueType(source.amount);
  const amountFailure = amountReason(source.amount);
  const amount: ApplePayFieldDiagnostic = {
    type: amountType,
    status: amountFailure ? 'invalid' : 'valid',
    reason: amountFailure ?? 'accepted_as_nok',
  };

  const merchantType = valueType(source.merchant);
  let merchantReason = 'accepted';
  if (merchantType === 'missing' || merchantType === 'null' || source.merchant === '') merchantReason = 'missing';
  else if (merchantType !== 'string') merchantReason = 'expected_string';
  else if (!(source.merchant as string).trim()) merchantReason = 'empty_string';
  else if ((source.merchant as string).trim().length > 200) merchantReason = 'exceeds_200_characters';
  const merchant: ApplePayFieldDiagnostic = {
    type: merchantType,
    status: merchantReason === 'accepted' ? 'valid' : 'invalid',
    reason: merchantReason,
  };

  const cardType = valueType(source.card);
  const card: ApplePayFieldDiagnostic = cardType === 'missing' || cardType === 'null' || source.card === ''
    ? { type: cardType, status: 'optional', reason: 'optional_field_not_provided' }
    : cardType !== 'string'
      ? { type: cardType, status: 'ignored', reason: 'optional_field_ignored_expected_string' }
      : (source.card as string).trim().length > 100
        ? { type: cardType, status: 'valid', reason: 'accepted_truncated_to_100_characters' }
        : { type: cardType, status: 'valid', reason: 'accepted' };

  const dateType = valueType(source.date);
  const dateResolution = resolveApplePayDate(source.date);
  let dateReason = 'accepted';
  if (dateResolution.source === 'received_at') {
    dateReason = dateType === 'missing' || dateType === 'null' || source.date === ''
      ? 'missing_uses_server_received_time'
      : dateType === 'string' || dateType === 'number'
        ? 'unparseable_date_uses_server_received_time'
        : 'unsupported_type_uses_server_received_time';
  }
  const date: ApplePayFieldDiagnostic = {
    type: dateType,
    status: 'valid',
    reason: dateReason,
  };

  return { action, amount, merchant, card, date };
}
