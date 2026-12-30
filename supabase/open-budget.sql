-- Kjøres etter finance.sql. Ingen direkte tabelltilgang for besøkende.
begin;
create table if not exists budsjette_backup.before_open as select s.*
from public.budsjette_state s join budsjette_backup.before_sharing b using(user_id);
alter table budsjette_backup.before_open enable row level security;
revoke all on budsjette_backup.before_open from public, anon, authenticated;
do $guard$
begin
 if (select count(*) from budsjette_backup.before_open)<>1
 or has_table_privilege('anon','public.budsjette_state','SELECT,INSERT,UPDATE,DELETE')
 or not (select relrowsecurity from pg_class where oid='public.budsjette_state'::regclass)
 then raise exception 'unexpected_access'; end if;
end $guard$;

create or replace function public.open_budget(expected bigint default null, changes jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare
 owner_id uuid; doc jsonb; rev bigint; result jsonb:='{}'; k text; a jsonb; row_data jsonb;
 prev jsonb; first_day date; n int; last_end date; p jsonb; period_count int;
begin
 select user_id into strict owner_id from budsjette_backup.before_open;
 if changes is null then
  select data,revision into strict doc,rev from public.budsjette_state where user_id=owner_id;
 else
  select data,revision into strict doc,rev from public.budsjette_state where user_id=owner_id for update;
  if expected is distinct from rev then raise exception 'revision_conflict'; end if;
  if octet_length(changes::text)>5000000 then raise exception 'size_limit'; end if;
  foreach k in array array['categories','subcategories','periods','transactions','recurring','favorites'] loop
   a:=changes->k;
   if jsonb_typeof(a) is distinct from 'array' or jsonb_array_length(a)>15000
    or (select count(distinct v->>'id') from jsonb_array_elements(a) v)<>jsonb_array_length(a)
   then raise exception 'invalid_list'; end if;
   for row_data in select * from jsonb_array_elements(a) loop
    if (jsonb_typeof(row_data->'id')='string' and (row_data->>'id') ~ '^[a-zA-Z0-9_-]{1,140}$'
     and row_data->>'id' not in ('constructor','prototype','__proto__')
     and (not row_data?'subcategoryName' or jsonb_typeof(row_data->'subcategoryName') in ('string','null'))
     and (not row_data?'note' or jsonb_typeof(row_data->'note') in ('string','null'))
     and (not row_data?'categoryId' or jsonb_typeof(row_data->'categoryId') in ('string','null'))
     and (not row_data?'createdAt' or jsonb_typeof(row_data->'createdAt')='string')
     and (not row_data?'updatedAt' or jsonb_typeof(row_data->'updatedAt')='string')
     and (not row_data?'lastUsedAt' or jsonb_typeof(row_data->'lastUsedAt')='string')
     and (not row_data?'archived' or jsonb_typeof(row_data->'archived')='boolean')
     and (not row_data?'amountOre' or jsonb_typeof(row_data->'amountOre') in ('number','null'))
     and (not row_data?'useCount' or jsonb_typeof(row_data->'useCount')='number')
     and case k
      when 'categories' then jsonb_typeof(row_data->'name')='string' and row_data->>'kind' in ('expense','saving','debt')
        and jsonb_typeof(row_data->'icon')='string'
        and row_data->>'color' in ('blue','aqua','yellow','magenta','green','violet','orange','red')
      when 'subcategories' then jsonb_typeof(row_data->'name')='string' and jsonb_typeof(row_data->'categoryId')='string'
      when 'recurring' then jsonb_typeof(row_data->'name')='string' and jsonb_typeof(row_data->'skipped')='array'
        and row_data->>'interval' in ('weekly','biweekly','monthly','quarterly','yearly')
        and row_data->>'anchorDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        and (row_data->>'anchorDate')::date between date '1900-01-01' and date '9998-12-31'
        and row_data->>'kind' in ('expense','saving','debt','income','adjustment') and jsonb_typeof(row_data->'amountOre')='number'
      when 'favorites' then jsonb_typeof(row_data->'label')='string' and row_data->>'kind' in ('expense','saving','debt','income','adjustment')
      when 'periods' then jsonb_typeof(row_data->'allocations')='array' and jsonb_typeof(row_data->'netSalaryOre')='number'
        and (row_data->>'netSalaryOre')::bigint between 0 and 99999999999
        and not exists(select from jsonb_array_elements(row_data->'allocations') x where
           jsonb_typeof(x->'amountOre') is distinct from 'number' or (x->>'amountOre')::bigint not between 0 and 99999999999
           or jsonb_typeof(x->'categoryId') is distinct from 'string'
           or exists(select from jsonb_each(x->'children') z where jsonb_typeof(z.value)<>'number' or z.value::text::bigint not between 0 and 99999999999))
      else row_data->>'kind' in ('expense','saving','debt','income','adjustment')
        and jsonb_typeof(row_data->'amountOre')='number' and (row_data->>'amountOre')::bigint between 1 and 99999999999
        and exists(select from jsonb_array_elements(changes->'periods') x where x->>'id'=row_data->>'periodId'
          and row_data->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          and (row_data->>'date')::date >= (x->>'startDate')::date
          and (x->>'status'='active' or (row_data->>'date')::date <= (x->>'endDate')::date))
     end) is not true then raise exception 'invalid_item %',k; end if;
   end loop;
   if k in ('categories','periods') and exists(select from jsonb_array_elements(doc->k) old
     where not exists(select from jsonb_array_elements(a) v where v->>'id'=old->>'id')) then raise exception 'missing_history'; end if;
   if k='periods' then
    n:=0; period_count:=jsonb_array_length(a);
    if period_count=0 then raise exception 'empty_periods'; end if;
    for p in select v from jsonb_array_elements(a) v order by v->>'startDate' loop
     n:=n+1; first_day:=(p->>'startDate')::date;
     if (first_day between date '1900-01-01' and date '9998-12-31' and (p->>'index')::int=n
       and jsonb_typeof(p->'index')='number'
       and p->>'startDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and p->>'endDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       and (n=1 or last_end+1=first_day)
       and (p->>'endDate')::date>=first_day
       and (p->>'status')=case when n=period_count then 'active' else 'closed' end
       and (p->>'plannedPayday' is null or (p->>'plannedPayday')::date>first_day)) is not true then raise exception 'invalid_period'; end if;
     last_end:=(p->>'endDate')::date;
    end loop;
   end if;
   if k in ('transactions','periods','recurring') then
    select jsonb_object_agg(v->>'id',v->'note') into prev from jsonb_array_elements(doc->k) v where v?'note';
    select coalesce(jsonb_agg((v-'note'-'sharedDescription'-'sharedSubcategory') ||
      case when prev?(v->>'id') then jsonb_build_object('note',prev->(v->>'id')) else '{}'::jsonb end ||
      case when k='transactions' then jsonb_build_object('sharedDescription',v->>'note','sharedSubcategory',v->>'subcategoryName') else '{}'::jsonb end
      order by ord),'[]') into a from jsonb_array_elements(a) with ordinality t(v,ord);
   end if;
   doc:=jsonb_set(doc,array[k],a);
  end loop;
  doc:=jsonb_set(doc,'{settings,categoryPack}','1');
  doc:=jsonb_set(doc,'{meta,updatedAt}',to_jsonb(now()));
  update public.budsjette_state set data=doc,revision=revision+1,updated_at=now() where user_id=owner_id returning revision into rev;
 end if;
 foreach k in array array['categories','subcategories','periods','transactions','recurring','favorites'] loop
  select coalesce(jsonb_agg((v-'note'-'sharedDescription'-'sharedSubcategory') ||
    case when k='transactions' then jsonb_strip_nulls(jsonb_build_object('note',v->>'sharedDescription',
      'subcategoryName',coalesce(nullif(v->>'sharedSubcategory',''),v->>'subcategoryName'))) else '{}'::jsonb end
    order by ord),'[]') into a from jsonb_array_elements(doc->k) with ordinality t(v,ord);
  result:=jsonb_set(result,array[k],a);
 end loop;
 return jsonb_build_object('revision',rev,'budget',result,'expanded',doc#>>'{settings,categoryPack}'='1');
end $body$;
revoke all on function public.open_budget(bigint,jsonb) from public;
grant execute on function public.open_budget(bigint,jsonb) to anon, authenticated;
commit;
