-- Apple Pay drafts are private to the Edge Function service role.
-- This migration is additive and does not modify existing budget tables or rows.
begin;

create table if not exists public.apple_pay_drafts (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null unique check (dedupe_key ~ '^[a-f0-9]{64}$'),
  merchant text not null check (length(merchant) between 1 and 200),
  card_label text check (card_label is null or length(card_label) <= 100),
  amount_minor bigint not null check (amount_minor between 1 and 99999999999),
  occurred_at timestamptz not null,
  is_simulated boolean not null default false,
  status text not null default 'pending' check (status in ('pending','confirmed','dismissed')),
  category_id text,
  subcategory_name text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  dismissed_at timestamptz
);
create index if not exists apple_pay_drafts_pending_created_idx
  on public.apple_pay_drafts (created_at desc) where status = 'pending';

create table if not exists public.apple_pay_push_subscriptions (
  endpoint text primary key check (endpoint ~ '^https://'),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.apple_pay_merchant_rules (
  merchant_key text primary key check (length(merchant_key) between 1 and 200),
  merchant text not null check (length(merchant) between 1 and 200),
  category_id text not null,
  subcategory_name text,
  use_count integer not null default 1 check (use_count > 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.apple_pay_config (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.apple_pay_config (singleton, enabled)
values (true, false)
on conflict (singleton) do nothing;

alter table public.apple_pay_drafts enable row level security;
alter table public.apple_pay_push_subscriptions enable row level security;
alter table public.apple_pay_merchant_rules enable row level security;
alter table public.apple_pay_config enable row level security;

revoke all on public.apple_pay_drafts from public, anon, authenticated;
revoke all on public.apple_pay_push_subscriptions from public, anon, authenticated;
revoke all on public.apple_pay_merchant_rules from public, anon, authenticated;
revoke all on public.apple_pay_config from public, anon, authenticated;
grant all on public.apple_pay_drafts to service_role;
grant all on public.apple_pay_push_subscriptions to service_role;
grant all on public.apple_pay_merchant_rules to service_role;
grant all on public.apple_pay_config to service_role;

commit;
