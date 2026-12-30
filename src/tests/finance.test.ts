import { it, expect } from 'vitest';
import { dataWithPeriod, KR } from './helpers';
import { reducer } from '@/state/reducer';
import { CORE_CATEGORIES } from '@/lib/defaults';
import { budgetDaysRemaining, categoryBudget, coreCategories, csv, periodText, stats } from '@/features/finance/model';
import { mergeData } from '@/lib/sync/merge';
import { findPeriodForDate } from '@/lib/periods';
import { migrate } from '@/lib/storage';
import { pendingOccurrences } from '@/lib/recurring';
import type { Transaction } from '@/types';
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

it('beregner kategoriens tilgjengelige beløp fra en 31-dagersperiode', () => {
  const period = { ...dec.periods[1], allocations: plan };
  expect(budgetDaysRemaining(period, '2026-12-18')).toBe(31);
  expect(budgetDaysRemaining(period, '2026-12-19')).toBe(30);
  expect(budgetDaysRemaining(period, '2027-01-17')).toBe(1);
  expect(budgetDaysRemaining(period, '2027-01-18')).toBe(0);

  const rows = [
    { ...input, amountOre: KR(1200), date: '2026-12-19' },
    { ...input, amountOre: KR(300), kind: 'saving' as const, date: '2026-12-19' },
    { ...input, amountOre: KR(9000), kind: 'income' as const, date: '2026-12-19' },
  ] as Transaction[];
  expect(categoryBudget(period, rows, dec.categories.find((c) => c.id === cat('mat'))!, '2026-12-19')).toMatchObject({
    budgetOre: KR(5000),
    actualOre: KR(1500),
    remainingOre: KR(3500),
    daysRemaining: 30,
    dailyAllowanceOre: Math.round(KR(3500) / 30),
    percent: 30,
  });
});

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
    deviation: KR(540),
  });
  expect(r.forecast).toBe(KR(37460 - 31 * 120));
});
it('viser bare hovedkategoriene som finnes i databasekategoriene', () => {
  const custom = { ...data.categories[0], id: 'custom-category', coreKey: undefined, name: 'Familie og hjem' };
  const expanded = { ...data, categories: [...data.categories, custom] };
  expect(coreCategories(expanded).map((category) => category.name)).toEqual(CORE_CATEGORIES.map((category) => category.name));
  expect(expanded.categories).toContain(custom);
  expect(expanded.subcategories).toEqual(data.subcategories);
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
