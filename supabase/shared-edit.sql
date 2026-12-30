-- Kjør etter public-budget.sql med entries. Stopp offentlig redigering med
-- revoke execute on function public.edit_shared_budget(bigint,text,text,text,text,text,bigint,date) from anon, authenticated;
create schema budsjette_backup;
revoke all on schema budsjette_backup from public, anon, authenticated;
create table budsjette_backup.before_sharing as select * from public.budsjette_state;
alter table budsjette_backup.before_sharing enable row level security;
revoke all on budsjette_backup.before_sharing from public, anon, authenticated;
do $check$
begin
  if (select count(*) from budsjette_backup.before_sharing) <> 1
     or (select count(*) from public.budsjette_public) <> 1 then
    raise exception 'Expected one shared budget';
  end if;
end $check$;

create function public.edit_shared_budget(
  expected bigint, operation text, period_id text, entry_id text,
  category_id text, kind text, amount bigint, booked date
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
    if booked is null or booked not between (period->>'startDate')::date and (period->>'endDate')::date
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
revoke all on function public.edit_shared_budget(bigint,text,text,text,text,text,bigint,date) from public;
grant execute on function public.edit_shared_budget(bigint,text,text,text,text,text,bigint,date) to anon, authenticated;
