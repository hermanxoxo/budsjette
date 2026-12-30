import type { AppData, BudgetPeriod, Transaction, BudgetCategory } from '@/types';
import { diffDays, today, formatDayFull } from '@/lib/date';
import { periodTotals, signedAmount } from '@/lib/calc';
import { CORE_CATEGORIES } from '@/lib/defaults';

export const kinds = {
  expense: 'Utgift',
  saving: 'Sparing',
  debt: 'Gjeld',
  income: 'Ekstrainntekt',
  adjustment: 'Justering',
};
export const periodText = (p: BudgetPeriod) =>
  'Periode ' +
  p.index +
  ' | ' +
  (p.status === 'active'
    ? 'Startet ' + formatDayFull(p.startDate)
    : formatDayFull(p.startDate) + ' – ' + formatDayFull(p.endDate));
export const sub = (t: Transaction) => t.subcategoryName || t.sharedSubcategory || '';
export const isCoreCategory = (category: BudgetCategory) => {
  const name = category.name.trim().toLocaleLowerCase('nb');
  return CORE_CATEGORIES.some(
    (definition) => definition.key === category.coreKey || definition.name.toLocaleLowerCase('nb') === name,
  );
};
export const coreCategories = (data: AppData) =>
  data.categories.filter(isCoreCategory).sort((a, b) => a.sortOrder - b.sortOrder);
export const description = (t: Transaction) => [t.note, t.sharedDescription].filter(Boolean).join(' · ');
export const displayName = (t: Transaction, cats: BudgetCategory[]) =>
  cats.find((c) => c.id === t.categoryId)?.name ?? (t.kind === 'income' ? 'Inntekter' : kinds[t.kind]);
export const visibleCategories = (data: AppData, p: BudgetPeriod) =>
  data.categories.filter(
    (c) =>
      !c.archived ||
      p.allocations.some((a) => a.categoryId === c.id && a.amountOre > 0) ||
      data.transactions.some((t) => t.categoryId === c.id && t.periodId === p.id),
  );
export function stats(p: BudgetPeriod, rows: Transaction[], ref = today()) {
  const t = periodTotals(p, rows);
  const days = Math.max(1, 1 + diffDays(p.startDate, p.status === 'closed' ? p.endDate : ref));
  const daily = t.expenseOre / days;
  const remaining =
    p.status === 'active' && p.plannedPayday && p.plannedPayday > ref
      ? Math.max(0, diffDays(ref, p.plannedPayday) - 1)
      : null;
  return {
    ...t,
    days,
    daily,
    forecast: remaining === null ? null : Math.round(t.availableOre - daily * remaining),
    deviation: t.totalOutOre - t.budgetedOre,
    share: t.totalIncomeOre > 0 ? (t.savingOre / t.totalIncomeOre) * 100 : 0,
  };
}
export const sumUsed = (rows: Transaction[]) => rows.reduce((n, t) => n - signedAmount(t), 0);
export function budgetDaysRemaining(p:BudgetPeriod,reference=today()){
 return Math.max(0,31-Math.max(0,diffDays(p.startDate,reference)));
}
export function categoryBudget(p:BudgetPeriod,rows:Transaction[],category:BudgetCategory,reference=today()){
 const budgetOre=p.allocations.find(a=>a.categoryId===category.id)?.amountOre??0;
 const actualOre=rows.filter(t=>t.categoryId===category.id).reduce((n,t)=>n+(['expense','saving','debt'].includes(t.kind)?t.amountOre:t.kind==='adjustment'?-t.amountOre:0),0);
 const remainingOre=budgetOre-actualOre,daysRemaining=budgetDaysRemaining(p,reference);
 return {budgetOre,actualOre,remainingOre,daysRemaining,dailyAllowanceOre:daysRemaining?Math.round(remainingOre/daysRemaining):remainingOre,percent:budgetOre?100*actualOre/budgetOre:actualOre?100:0};
}
export function csv(rows: Transaction[], data: AppData) {
  function cell(v: string) {
    return '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replace(/"/g, '""') + '"';
  }
  return (
    '\uFEFFDato;Periode;Type;Hovedkategori;Underkategori;Beskrivelse;Kroner\r\n' +
    rows
      .map(
        (t) =>
          [
            t.date,
            String(data.periods.find((p) => p.id === t.periodId)?.index ?? ''),
            kinds[t.kind],
            displayName(t, data.categories),
            sub(t),
            description(t),
          ]
            .map(cell)
            .join(';') +
          ';' +
          (signedAmount(t) / 100).toFixed(2).replace('.', ','),
      )
      .join('\r\n')
  );
}
