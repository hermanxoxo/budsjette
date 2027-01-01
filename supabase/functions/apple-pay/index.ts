import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import * as webpush from 'npm:web-push@3.6.7';
import { inspectApplePayPayload } from '../_shared/apple-pay-diagnostics.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-budsjette-integration-token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const appUrl = 'https://hermanxoxo.github.io/budsjette/';
const encoder = new TextEncoder();

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders });
}

function constantTimeEqual(left: string, right: string): boolean {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) difference |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return difference === 0;
}

function merchantKey(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function parseAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : null;
  if (typeof value !== 'string') return null;
  let raw = value.trim().replace(/[\s\u00a0\u202f]/g, '').replace(/[^0-9.,-]/g, '');
  if (!raw || raw.startsWith('-') || raw.includes('-')) return null;
  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    const decimal = Math.max(comma, dot);
    raw = raw.slice(0, decimal).replace(/[.,]/g, '') + '.' + raw.slice(decimal + 1).replace(/[.,]/g, '');
  } else if (comma >= 0) {
    raw = raw.replace(',', '.');
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const amount = Math.round(Number(raw) * 100);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 99_999_999_999 ? amount : null;
}

function parseDate(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return new Date().toISOString();
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function displayAmount(amountMinor: number): string {
  return new Intl.NumberFormat('nb-NO', { style: 'currency', currency: 'NOK' }).format(amountMinor / 100);
}

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function config() {
  const { data, error } = await db.from('apple_pay_config').select('enabled').eq('singleton', true).maybeSingle();
  if (error) throw error;
  return data?.enabled === true;
}

function configureVapid() {
  const subject = Deno.env.get('APPLE_PAY_VAPID_SUBJECT');
  const publicKey = Deno.env.get('APPLE_PAY_VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('APPLE_PAY_VAPID_PRIVATE_KEY');
  if (!subject || !publicKey || !privateKey) throw new Error('Push is not configured.');
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return publicKey;
}

async function sendPush(payload: Record<string, unknown>) {
  const { data: subscriptions, error } = await db.from('apple_pay_push_subscriptions').select('endpoint,p256dh,auth');
  if (error) throw error;
  if (!subscriptions?.length) return { sent: 0, failed: 0 };
  configureVapid();
  let sent = 0;
  let failed = 0;
  await Promise.all(subscriptions.map(async (row) => {
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60, urgency: 'high' },
      );
      sent += 1;
    } catch (error) {
      failed += 1;
      const status = Number((error as { statusCode?: number })?.statusCode ?? 0);
      console.error('apple_pay_push_delivery_failed', status);
      if (status === 404 || status === 410) {
        await db.from('apple_pay_push_subscriptions').delete().eq('endpoint', row.endpoint);
      }
    }
  }));
  return { sent, failed };
}

async function saveDraft(source: Record<string, unknown>, simulated: boolean) {
  const merchant = typeof source.merchant === 'string' ? source.merchant.trim().replace(/\s+/g, ' ') : '';
  const amountMinor = parseAmount(source.amount);
  const occurredAt = parseDate(source.date);
  const cardLabel = typeof source.card === 'string' ? source.card.trim().slice(0, 100) || null : null;
  if (!merchant || merchant.length > 200 || !amountMinor || !occurredAt) {
    return { error: 'missing_payment_details' as const };
  }
  const normalizedMerchant = merchantKey(merchant);
  const datePart = occurredAt.slice(0, 19);
  const dedupeKey = await digest([simulated ? 'simulation' : 'live', normalizedMerchant, amountMinor, merchantKey(cardLabel ?? ''), datePart].join('|'));
  const row = {
    dedupe_key: dedupeKey,
    merchant,
    card_label: cardLabel,
    amount_minor: amountMinor,
    occurred_at: occurredAt,
    is_simulated: simulated,
  };
  const { data: inserted, error: insertError } = await db
    .from('apple_pay_drafts')
    .upsert(row, { onConflict: 'dedupe_key', ignoreDuplicates: true })
    .select('id,merchant,card_label,amount_minor,occurred_at,is_simulated,status,created_at')
    .maybeSingle();
  if (insertError) throw insertError;
  const isDuplicate = !inserted;
  let draft = inserted;
  if (!draft) {
    const { data, error } = await db.from('apple_pay_drafts').select('*').eq('dedupe_key', dedupeKey).single();
    if (error) throw error;
    draft = data;
  }
  const { data: rule } = await db
    .from('apple_pay_merchant_rules')
    .select('category_id,subcategory_name')
    .eq('merchant_key', normalizedMerchant)
    .maybeSingle();
  return { draft, isDuplicate, suggestion: rule ?? null };
}

async function pendingCount() {
  const { count, error } = await db
    .from('apple_pay_drafts')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  if (error) throw error;
  return count ?? 0;
}

async function notificationFor(draft: Record<string, unknown>, simulated: boolean) {
  const amount = Number(draft.amount_minor);
  const merchant = String(draft.merchant);
  const title = `${simulated ? 'TEST · ' : ''}Registrere kjøp hos ${merchant}?`;
  return sendPush({
    title,
    body: displayAmount(amount),
    url: `${appUrl}?applePayDraft=${encodeURIComponent(String(draft.id))}#/oversikt`,
    draftId: draft.id,
    badgeCount: await pendingCount(),
  });
}

async function handle(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (request.method === 'GET') return json({ publicKey: configureVapid() });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const expected = Deno.env.get('APPLE_PAY_INTEGRATION_TOKEN') ?? '';
  const supplied = request.headers.get('x-budsjette-integration-token') ?? '';
  if (!expected || !constantTimeEqual(supplied, expected)) return json({ error: 'unauthorized' }, 401);

  const raw = await request.text();
  if (encoder.encode(raw).byteLength > 16_384) return json({ error: 'payload_too_large' }, 413);
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: 'invalid_json' }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  const diagnosticId = crypto.randomUUID();
  const fieldDiagnostics = inspectApplePayPayload(body);
  const knownActions = new Set(['status', 'set_enabled', 'subscribe', 'unsubscribe', 'test_push', 'ingest', 'simulate', 'list', 'get_draft', 'dismiss', 'confirm']);
  const diagnosePayload = body.action === 'ingest' || body.action === 'simulate' || !knownActions.has(String(body.action));
  if (diagnosePayload) {
    console.info(JSON.stringify({
      event: 'apple_pay_payload_diagnostic',
      diagnosticId,
      fields: fieldDiagnostics,
    }));
  }

  try {
    switch (body.action) {
      case 'status': {
        const enabled = await config();
        const { count, error } = await db.from('apple_pay_push_subscriptions').select('endpoint', { count: 'exact', head: true });
        if (error) throw error;
        return json({ enabled, subscriptions: count ?? 0, pending: await pendingCount() });
      }
      case 'set_enabled': {
        const enabled = body.enabled === true;
        const { error } = await db.from('apple_pay_config').upsert({ singleton: true, enabled, updated_at: new Date().toISOString() });
        if (error) throw error;
        return json({ enabled });
      }
      case 'subscribe': {
        const value = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
        if (typeof value?.endpoint !== 'string' || !value.endpoint.startsWith('https://') || value.endpoint.length > 2048 ||
          typeof value.keys?.p256dh !== 'string' || typeof value.keys?.auth !== 'string') return json({ error: 'invalid_subscription' }, 400);
        const { error } = await db.from('apple_pay_push_subscriptions').upsert({
          endpoint: value.endpoint,
          p256dh: value.keys.p256dh,
          auth: value.keys.auth,
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        return json({ ok: true });
      }
      case 'unsubscribe': {
        const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
        if (!endpoint.startsWith('https://') || endpoint.length > 2048) return json({ error: 'invalid_endpoint' }, 400);
        const { error } = await db.from('apple_pay_push_subscriptions').delete().eq('endpoint', endpoint);
        if (error) throw error;
        const { count, error: countError } = await db.from('apple_pay_push_subscriptions').select('endpoint', { count: 'exact', head: true });
        if (countError) throw countError;
        if (!count) await db.from('apple_pay_config').upsert({ singleton: true, enabled: false, updated_at: new Date().toISOString() });
        return json({ ok: true });
      }
      case 'test_push': {
        const count = await pendingCount();
        const delivery = await sendPush({ title: 'Testvarsel fra Budsjette', body: 'Apple Pay-varsler er koblet opp.', url: `${appUrl}#/innstillinger`, badgeCount: count });
        return json({ ok: true, ...delivery });
      }
      case 'ingest':
      case 'simulate': {
        const simulated = body.action === 'simulate';
        if (!simulated && !(await config())) return json({ accepted: false, reason: 'integration_disabled' }, 200);
        const saved = await saveDraft(body, simulated);
        if ('error' in saved) {
          console.warn(JSON.stringify({
            event: 'apple_pay_validation_rejected',
            diagnosticId,
            error: saved.error,
            fields: fieldDiagnostics,
          }));
          return json({ error: saved.error, diagnosticId, fields: fieldDiagnostics }, 400);
        }
        let delivery = { sent: 0, failed: 0 };
        if (!saved.isDuplicate) delivery = await notificationFor(saved.draft, simulated);
        console.info(JSON.stringify({
          event: 'apple_pay_validation_accepted',
          diagnosticId,
          duplicate: saved.isDuplicate,
          fields: fieldDiagnostics,
        }));
        return json({
          accepted: true,
          duplicate: saved.isDuplicate,
          draft: saved.draft,
          suggestion: saved.suggestion,
          push: delivery,
        }, saved.isDuplicate ? 200 : 201);
      }
      case 'list': {
        const { data, error } = await db.from('apple_pay_drafts').select('id,merchant,card_label,amount_minor,occurred_at,is_simulated,status,created_at')
          .eq('status', 'pending').order('created_at', { ascending: false }).limit(100);
        if (error) throw error;
        return json({ drafts: data ?? [] });
      }
      case 'get_draft': {
        const id = typeof body.id === 'string' ? body.id : '';
        const { data, error } = await db.from('apple_pay_drafts').select('*').eq('id', id).eq('status', 'pending').maybeSingle();
        if (error) throw error;
        if (!data) return json({ error: 'draft_not_found' }, 404);
        const { data: rule } = await db.from('apple_pay_merchant_rules').select('category_id,subcategory_name')
          .eq('merchant_key', merchantKey(data.merchant)).maybeSingle();
        return json({ draft: data, suggestion: rule ?? null });
      }
      case 'dismiss': {
        const id = typeof body.id === 'string' ? body.id : '';
        const { error } = await db.from('apple_pay_drafts').update({ status: 'dismissed', dismissed_at: new Date().toISOString() })
          .eq('id', id).eq('status', 'pending');
        if (error) throw error;
        return json({ ok: true, pending: await pendingCount() });
      }
      case 'confirm': {
        const id = typeof body.id === 'string' ? body.id : '';
        const categoryId = typeof body.categoryId === 'string' ? body.categoryId : '';
        const subcategoryName = typeof body.subcategoryName === 'string' ? body.subcategoryName.trim().slice(0, 120) || null : null;
        if (!id || !/^[\w-]{1,140}$/.test(categoryId)) return json({ error: 'invalid_confirmation' }, 400);
        const { data: draft, error: readError } = await db.from('apple_pay_drafts').select('*').eq('id', id).single();
        if (readError) throw readError;
        if (draft.is_simulated) return json({ error: 'simulation_cannot_be_confirmed' }, 409);
        if (draft.status === 'confirmed') return json({ ok: true, duplicate: true });
        if (draft.status !== 'pending') return json({ error: 'draft_not_pending' }, 409);
        const { error: updateError } = await db.from('apple_pay_drafts').update({
          status: 'confirmed', category_id: categoryId, subcategory_name: subcategoryName, confirmed_at: new Date().toISOString(),
        }).eq('id', id).eq('status', 'pending');
        if (updateError) throw updateError;
        const key = merchantKey(draft.merchant);
        const { data: prior } = await db.from('apple_pay_merchant_rules').select('use_count').eq('merchant_key', key).maybeSingle();
        const { error: ruleError } = await db.from('apple_pay_merchant_rules').upsert({
          merchant_key: key, merchant: draft.merchant, category_id: categoryId, subcategory_name: subcategoryName,
          use_count: (prior?.use_count ?? 0) + 1, updated_at: new Date().toISOString(),
        });
        if (ruleError) throw ruleError;
        return json({ ok: true, pending: await pendingCount() });
      }
      default:
        return json({ error: 'unknown_action', diagnosticId, fields: fieldDiagnostics }, 400);
    }
  } catch {
    console.error('apple_pay_request_failed');
    return json({ error: 'request_failed' }, 500);
  }
}

Deno.serve(handle);
