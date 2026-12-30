import { it, expect } from 'vitest';
import { dataWithPeriod, KR } from './helpers';
import { reducer } from '@/state/reducer';
import { csv, extendCategories, periodText, stats } from '@/features/finance/model';
import { mergeData } from '@/lib/sync/merge';
import { findPeriodForDate } from '@/lib/periods';
import { migrate } from '@/lib/storage';
import { pendingOccurrences } from '@/lib/recurring';
const { data, cat } = dataWithPeriod();
const plan = [{ categoryId: cat('mat'), amountOre: KR(5000), children: { kiwi: KR(2500) } }];
const dec = reducer(data, {
  type: 'startNewPeriod',
  input: { startDate: '2026-12-18', netSalaryOre: KR(43000), allocations: plan, plannedPayday: '2027-01-20' },
});
const jan = {
  type: 'startNewPeriod',
  input: { startDate: '2027-01-20', netSalaryOre: KR(42000), allocations: plan },
} as const;
const input = {
  date: '2027-01-21',
  kind: 'expense',
  amountOre: KR(240),
  categoryId: cat('mat'),
  subcategoryName: 'Kiwi',
} as const;

it('holder 18. desember åpen også etter forventet lønn og ny innlasting', () => {
  const d = migrate(JSON.parse(JSON.stringify(dec)));
  expect(d.periods).toHaveLength(2);
  expect(periodText(d.periods[1])).toBe('Periode 2 | Startet 18. desember 2026');
  expect(findPeriodForDate(d.periods, '2027-02-01')?.index).toBe(2);
  expect(d.periods[0].endDate).toBe('2026-12-17');
  expect(reducer(d, { ...jan, input: { ...jan.input, startDate: '2026-12-18' } })).toBe(d);
});
it('bevarer kvitteringer ved nye grenser, endring av startdato og kopiering av planer', () => {
  const before = reducer(dec, { type: 'addTransaction', input });
  const after = reducer(before, jan);
  expect(after.periods[1].endDate).toBe('2027-01-19');
  expect(after.periods[2].index).toBe(3);
  expect(after.periods[2].allocations).toEqual(plan);
  expect(after.transactions[0].periodId).toBe(after.periods[2].id);
  const edit = reducer(after, {
    type: 'setPeriodStartDate',
    periodId: after.periods[2].id,
    startDate: '2027-01-22',
  });
  expect(edit.transactions[0]).toEqual(before.transactions[0]);
  expect(edit.periods[1].endDate).toBe('2027-01-21');
  expect(
    reducer(edit, { type: 'setPeriodStartDate', periodId: edit.periods[1].id, startDate: '2027-02-01' }),
  ).toBe(edit);
});
it('plasserer en føring fra en annen enhet i den nye perioden', () => {
  const result = mergeData(dec, reducer(dec, jan), reducer(dec, { type: 'addTransaction', input }));
  expect(result.transactions[0].periodId).toBe(result.periods[2].id);
});
it('skiller forbruk, sparing og gjeld og unngår dobbelttelling av underplaner', () => {
  const d = reducer(dec, {
    type: 'addTransactions',
    inputs: [
      { ...input, date: '2026-12-19' },
      { ...input, date: '2026-12-19', kind: 'saving', amountOre: KR(4300) },
      { ...input, date: '2026-12-19', kind: 'debt', amountOre: KR(1000) },
    ],
  });
  const r = stats(d.periods[1], d.transactions, '2026-12-19');
  expect(r).toMatchObject({
    expenseOre: KR(240),
    daily: KR(120),
    share: 10,
    availableOre: KR(37460),
    deviation: KR(-540),
  });
  expect(r.forecast).toBe(KR(37460 - 31 * 120));
});
it('supplerer kategoriene én gang og beholder gamle valg ved arkivering', () => {
  const old = reducer(dec, { type: 'addTransaction', input });
  const pack = extendCategories(old);
  expect(extendCategories({ ...old, ...pack })).toEqual(pack);
  expect(pack.subcategories).toEqual(expect.arrayContaining(old.subcategories));
  for (const name of ['Mastercard DNB', 'Mastercard Bank Norwegian', 'Hederbank bolig'])
    expect(pack.subcategories.filter((s) => s.name === name)).toHaveLength(1);
  const next = reducer(old, {
    type: 'archiveSubcategory',
    id: old.subcategories.find((s) => s.name === 'Kiwi')!.id,
    archived: true,
  });
  expect(next.transactions).toEqual(old.transactions);
});
it('beskytter eksport mot regnearkformler og beholder norske desimaler', () => {
  const d = reducer(dec, { type: 'addTransaction', input: { ...input, note: '=1+1', amountOre: 12345 } });
  const contents = csv(d.transactions, d);
  expect(contents).toContain("'=1+1");
  expect(contents).toContain('-123,45');
});
it('bokfører samme faste utgift bare én gang ved synk og omstart', () => {
  const d = reducer(dec, {
    type: 'addRecurring',
    rule: {
      ...input,
      name: 'Fast',
      anchorDate: '2027-01-21',
      interval: 'monthly',
      active: true,
      autoPost: true,
    },
  });
  const [o] = pendingOccurrences(d.recurring, [], '2027-01-21');
  const item = { ...input, occurrenceKey: o.key, recurringId: o.rule.id };
  const result = reducer(d, { type: 'addTransactions', inputs: [item, item] });
  expect(result.transactions).toHaveLength(1);
  expect(pendingOccurrences(d.recurring, result.transactions, '2027-01-21')).toHaveLength(0);
});
