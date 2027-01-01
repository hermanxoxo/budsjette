-- Additive Apple Pay delivery state and non-sensitive diagnostics.
begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

alter table public.apple_pay_drafts
  add column if not exists currency_code text not null default 'NOK',
  add column if not exists push_status text not null default 'untracked',
  add column if not exists push_attempts integer not null default 0,
  add column if not exists push_last_attempt_at timestamptz,
  add column if not exists push_sent_at timestamptz,
  add column if not exists push_next_attempt_at timestamptz,
  add column if not exists push_last_error_code text,
  add column if not exists fingerprint text;

alter table public.apple_pay_drafts
  add constraint apple_pay_drafts_currency_code_check check (currency_code ~ '^[A-Z]{3}$'),
  add constraint apple_pay_drafts_push_status_check check (push_status in ('untracked','queued','sending','sent','partial','failed')),
  add constraint apple_pay_drafts_push_attempts_check check (push_attempts >= 0);

create index if not exists apple_pay_drafts_retry_idx
  on public.apple_pay_drafts (push_next_attempt_at, created_at)
  where status = 'pending' and push_status in ('queued','sending','partial','failed');
create index if not exists apple_pay_drafts_fingerprint_time_idx
  on public.apple_pay_drafts (fingerprint, occurred_at desc)
  where fingerprint is not null;

alter table public.apple_pay_config
  add column if not exists last_ingest_at timestamptz,
  add column if not exists last_ingest_request_id text,
  add column if not exists last_ingest_status text,
  add column if not exists last_ingest_error_code text,
  add column if not exists last_ingest_notice_code text,
  add column if not exists last_push_at timestamptz,
  add column if not exists last_push_status text,
  add column if not exists last_push_attempts integer not null default 0,
  add column if not exists last_push_error_code text;

create or replace function public.apple_pay_confirm_draft(
  p_id uuid,
  p_category_id text,
  p_subcategory_name text,
  p_merchant_key text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  payment public.apple_pay_drafts%rowtype;
  next_count integer;
begin
  if p_category_id is null or p_category_id !~ '^[A-Za-z0-9_-]{1,140}$' then
    return jsonb_build_object('error', 'invalid_confirmation');
  end if;
  if p_merchant_key is null or length(p_merchant_key) not between 1 and 200 then
    return jsonb_build_object('error', 'invalid_confirmation');
  end if;
  select * into payment from public.apple_pay_drafts where id = p_id for update;
  if not found then return jsonb_build_object('error', 'draft_not_found'); end if;
  if payment.is_simulated then return jsonb_build_object('error', 'simulation_cannot_be_confirmed'); end if;
  if payment.status = 'confirmed' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if payment.status <> 'pending' then return jsonb_build_object('error', 'draft_not_pending'); end if;

  update public.apple_pay_drafts
    set status = 'confirmed', category_id = p_category_id,
        subcategory_name = nullif(left(trim(coalesce(p_subcategory_name, '')), 120), ''),
        confirmed_at = pg_catalog.now()
    where id = p_id and status = 'pending';

  insert into public.apple_pay_merchant_rules (merchant_key, merchant, category_id, subcategory_name, use_count, updated_at)
    values (p_merchant_key, payment.merchant, p_category_id,
      nullif(left(trim(coalesce(p_subcategory_name, '')), 120), ''), 1, pg_catalog.now())
    on conflict (merchant_key) do update set
      merchant = excluded.merchant,
      category_id = excluded.category_id,
      subcategory_name = excluded.subcategory_name,
      use_count = public.apple_pay_merchant_rules.use_count + 1,
      updated_at = pg_catalog.now();

  select count(*)::integer into next_count from public.apple_pay_drafts where status = 'pending';
  return jsonb_build_object('ok', true, 'duplicate', false, 'pending', next_count);
end
$function$;

revoke all on function public.apple_pay_confirm_draft(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.apple_pay_confirm_draft(uuid,text,text,text) to service_role;

create or replace function public.apple_pay_insert_draft(
  p_dedupe_key text,
  p_fingerprint text,
  p_merchant text,
  p_card_label text,
  p_amount_minor bigint,
  p_currency_code text,
  p_occurred_at timestamptz,
  p_is_simulated boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  existing public.apple_pay_drafts%rowtype;
  inserted public.apple_pay_drafts%rowtype;
begin
  if p_dedupe_key is null or p_fingerprint is null
     or p_dedupe_key !~ '^[a-f0-9]{64}$' or p_fingerprint !~ '^[a-f0-9]{64}$'
     or p_merchant is null or length(trim(p_merchant)) not between 1 and 200
     or p_amount_minor is null or p_amount_minor not between 1 and 99999999999
     or p_currency_code is distinct from 'NOK' or p_occurred_at is null then
    return jsonb_build_object('error', 'invalid_payment_payload');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_fingerprint, 0));
  select * into existing
    from public.apple_pay_drafts
    where dedupe_key = p_dedupe_key
       or (fingerprint = p_fingerprint and occurred_at between p_occurred_at - interval '120 seconds' and p_occurred_at + interval '120 seconds')
    order by case when dedupe_key = p_dedupe_key then 0 else 1 end,
      abs(extract(epoch from (occurred_at - p_occurred_at)))
    limit 1
    for update;
  if found then return jsonb_build_object('duplicate', true, 'draft', pg_catalog.to_jsonb(existing)); end if;

  insert into public.apple_pay_drafts (
    dedupe_key, fingerprint, merchant, card_label, amount_minor, currency_code,
    occurred_at, is_simulated, push_status
  ) values (
    p_dedupe_key, p_fingerprint, trim(p_merchant), nullif(left(trim(coalesce(p_card_label, '')), 100), ''),
    p_amount_minor, p_currency_code, p_occurred_at, p_is_simulated, 'queued'
  ) on conflict (dedupe_key) do nothing returning * into inserted;
  if found then return jsonb_build_object('duplicate', false, 'draft', pg_catalog.to_jsonb(inserted)); end if;

  select * into existing from public.apple_pay_drafts where dedupe_key = p_dedupe_key;
  return jsonb_build_object('duplicate', true, 'draft', pg_catalog.to_jsonb(existing));
end
$function$;

revoke all on function public.apple_pay_insert_draft(text,text,text,text,bigint,text,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.apple_pay_insert_draft(text,text,text,text,bigint,text,timestamptz,boolean) to service_role;

commit;
