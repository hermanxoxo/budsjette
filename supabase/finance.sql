-- Etter public-budget.sql (entries) og shared-edit.sql. Ingen endring av lagrede rader.
begin;
create or replace function public.edit_shared_entry(
  expected bigint, operation text, period_id text, entry_id text,
  category_id text, kind text, amount bigint, booked date, detail text, child text
) returns bigint language plpgsql security definer set search_path = '' as $body$
declare
  owner_id uuid;
  doc jsonb;
  period jsonb;
  previous jsonb;
  item jsonb;
  pos integer;
  period_pos integer;
  stamp text := to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select user_id into strict owner_id from budsjette_backup.before_sharing;
  select data into doc from public.budsjette_state where user_id = owner_id and revision = expected for update;
  if not found then raise exception 'revision_conflict'; end if;
  select v, n-1 into strict period, period_pos from jsonb_array_elements(doc->'periods') with ordinality a(v,n)
    where v->>'id' = period_id;
  if operation is null or operation not in ('add','edit','delete','salary') then raise exception 'invalid_operation'; end if;
  if operation <> 'delete' and (amount is null or amount < 0 or amount > 99999999999 or (amount = 0 and operation <> 'salary')) then
    raise exception 'invalid_amount';
  end if;
  if operation in ('edit','delete') then
    select v, n-1 into strict previous, pos from jsonb_array_elements(doc->'transactions') with ordinality a(v,n)
      where v->>'id' = entry_id and v->>'periodId' = period_id;
  end if;
  if operation = 'salary' then
    doc := jsonb_set(doc,array['periods',period_pos::text,'netSalaryOre'],to_jsonb(amount));
  elsif operation = 'delete' then
    doc := doc #- array['transactions',pos::text];
  else
    if booked is null or not isfinite(booked) or booked < (period->>'startDate')::date
       or booked > date '9999-12-31' or (period->>'status' <> 'active' and booked > (period->>'endDate')::date)
       or length(detail) > 200 or length(child) > 70
       or kind is null or kind not in ('income','expense','debt','saving','adjustment') then
      raise exception 'invalid_entry';
    end if;
    if category_id is null and kind in ('expense','debt','saving') then raise exception 'missing_category'; end if;
    if category_id is not null and not exists (
      select from jsonb_array_elements(doc->'categories') c where c->>'id'=category_id
        and (kind in ('income','adjustment') or c->>'kind'=kind)
    ) then raise exception 'invalid_category'; end if;
    item := jsonb_build_object('periodId',period_id,'amountOre',amount,'kind',kind,
      'categoryId',category_id,'date',booked,'updatedAt',stamp);
    if detail is not null then item := item || jsonb_build_object('sharedDescription',btrim(detail)); end if;
    if child is not null then item := item || jsonb_build_object('sharedSubcategory',btrim(child)); end if;
    if operation = 'add' then
      if jsonb_array_length(doc->'transactions') >= 10000 then raise exception 'entry_limit'; end if;
      item := item || jsonb_build_object('id',gen_random_uuid(),'createdAt',stamp,'subcategoryName',null);
      doc := jsonb_set(doc,'{transactions}',(doc->'transactions') || jsonb_build_array(item));
    else
      if previous->>'categoryId' is distinct from category_id then
        item := item || jsonb_build_object('subcategoryName',null);
      end if;
      doc := jsonb_set(doc,array['transactions',pos::text],previous || item);
    end if;
  end if;
  update public.budsjette_state set data=jsonb_set(doc,'{meta,updatedAt}',to_jsonb(stamp)),
    updated_at=now(), revision=revision+1 where user_id=owner_id and revision=expected;
  if not found then raise exception 'revision_conflict'; end if;
  return expected+1;
end $body$;
revoke all on function public.edit_shared_entry(bigint,text,text,text,text,text,bigint,date,text,text) from public;
grant execute on function public.edit_shared_entry(bigint,text,text,text,text,text,bigint,date,text,text) to anon, authenticated;


-- Behold den gamle signaturen for installerte PWA-er.
create or replace function public.edit_shared_budget(
  expected bigint, operation text, period_id text, entry_id text,
  category_id text, kind text, amount bigint, booked date
) returns bigint language sql security invoker set search_path = '' as $compat$
  select public.edit_shared_entry($1,$2,$3,$4,$5,$6,$7,$8,null,null)
$compat$;

do $guard$
begin
  if not (select relrowsecurity from pg_class where oid='public.budsjette_state'::regclass)
      or has_table_privilege('anon','public.budsjette_state','SELECT,INSERT,UPDATE,DELETE')
      or (select count(*) from budsjette_backup.before_sharing) <> 1
      or (select count(*) from public.budsjette_public) <> 1
      or not exists (select 1 from public.budsjette_public where jsonb_array_length(budget->'transactions')=0
        or budget#>'{transactions,0}' ? 'id') then raise exception 'Unexpected sharing policy'; end if;
end $guard$;

create or replace view public.budsjette_public with (security_barrier=true) as
select distinct jsonb_build_object(
  'revision', s.revision, 'enhanced', true,
  'periods',array(select jsonb_build_object(
    'id',p->>'id','index',(p->>'index')::int,'status',p->>'status',
    'startDate',p->>'startDate','endDate',p->>'endDate','allocations','[]'::jsonb,
    'netSalaryOre',(p->>'netSalaryOre')::bigint)
    from jsonb_array_elements(s.data->'periods') p),
  'categories',array(select jsonb_build_object(
    'id',c->>'id','name',c->>'name','kind',c->>'kind','icon',c->>'icon','archived',c->'archived')
    from jsonb_array_elements(s.data->'categories') c
    where c->>'archived'='false' or exists(select from jsonb_array_elements(s.data->'transactions') t where t->>'categoryId'=c->>'id')),
  'transactions',array(select jsonb_build_object(
    'id',t->>'id','kind',t->>'kind','date',t->>'date','amountOre',(t->>'amountOre')::bigint,
    'categoryId',t->>'categoryId','periodId',t->>'periodId',
    'sharedDescription',t->>'sharedDescription','sharedSubcategory',t->>'sharedSubcategory')
    from jsonb_array_elements(s.data->'transactions') t)
) as budget from public.budsjette_state s join budsjette_backup.before_sharing b on s.user_id=b.user_id;
commit;
