-- Velg 'entries' eller 'totals' før kjøring. NULL deler ingenting.
-- Stopp deling med DROP VIEW public.budsjette_public;
do $setup$
declare
  sharing text := null;
  owner_id uuid;
  entries_sql text;
begin
  if sharing is null or sharing not in ('entries', 'totals') then
    raise exception 'Velg detaljnivå før publisering';
  end if;
  -- Avbryt ved null eller flere budsjetter. Bind visningen til én fast eier.
  select user_id into strict owner_id from public.budsjette_state;
  if sharing = 'entries' then
    entries_sql := $entries$
      select jsonb_build_object('id', t->>'id', 'periodId', t->>'periodId', 'kind', t->>'kind',
        'categoryId', t->>'categoryId', 'amountOre', (t->>'amountOre')::bigint,
        'date', (t->>'date')::date)
      from jsonb_array_elements(s.data->'transactions') t
    $entries$;
  else
    entries_sql := $totals$
      select jsonb_build_object('periodId', t->>'periodId', 'kind', t->>'kind',
        'categoryId', t->>'categoryId', 'amountOre', sum((t->>'amountOre')::bigint))
      from jsonb_array_elements(s.data->'transactions') t
      group by t->>'periodId', t->>'kind', t->>'categoryId'
    $totals$;
  end if;
  -- Eierens leserett brukes bare for denne avgrensede, ikke-oppdaterbare visningen.
  execute format($view$
    create or replace view public.budsjette_public with (security_barrier = true) as
    select distinct jsonb_build_object(
      'revision', s.revision,
      'periods', array(
        select jsonb_build_object('id', p->>'id', 'status', p->>'status',
          'startDate', (p->>'startDate')::date, 'endDate', (p->>'endDate')::date,
          'netSalaryOre', (p->>'netSalaryOre')::bigint, 'allocations', '[]'::jsonb)
        from jsonb_array_elements(s.data->'periods') p
      ),
      'categories', array(
        select jsonb_build_object('id', c->>'id', 'name', c->>'name', 'kind', c->>'kind')
        from jsonb_array_elements(s.data->'categories') c
        where c->>'archived' = 'false' or exists (select from jsonb_array_elements(s.data->'transactions') t
          where t->>'categoryId' = c->>'id')
      ),
      'transactions', array(%s)
    ) as budget from public.budsjette_state s where s.user_id = %L::uuid
  $view$, entries_sql, owner_id);
  revoke all on public.budsjette_public from public, anon, authenticated;
  grant select on public.budsjette_public to anon, authenticated;
  if has_table_privilege('anon','public.budsjette_state','SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('anon','public.budsjette_public','INSERT,UPDATE,DELETE') then
    raise exception 'Uventet anonym tilgang';
  end if;
end
$setup$;
