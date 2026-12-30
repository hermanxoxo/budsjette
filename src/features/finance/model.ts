import type { AppData, BudgetPeriod, Transaction, BudgetCategory, Subcategory } from '@/types';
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
    deviation: t.budgetedOre - t.totalOutOre,
    share: t.totalIncomeOre > 0 ? (t.savingOre / t.totalIncomeOre) * 100 : 0,
  };
}
export const sumUsed = (rows: Transaction[]) => rows.reduce((n, t) => n - signedAmount(t), 0);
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
export const extras: Record<string, string[]> = {
  bolig: [
    'Boliglån',
    'Felleskostnader',
    'Strøm',
    'Internett',
    'Forsikring',
    'Vedlikehold og oppussing',
    'Hederbank bolig',
  ],
  mat: ['Dagligvarer', 'Restaurant', 'Takeaway', 'Kafé'],
  transport: ['Drivstoff', 'Bompenger', 'Parkering', 'Kollektivtransport', 'Bilforsikring', 'Bilvedlikehold'],
  gjeld: ['Mastercard Bank Norwegian', 'Mastercard DNB', 'Studielån', 'Andre lån'],
  sparing: ['Bufferkonto', 'Fond', 'Aksjer', 'Ferie', 'Bryllup', 'Barn'],
  familie: ['Barn', 'Hund', 'Møbler og interiør', 'Husholdningsartikler'],
  fritid: ['Trening', 'Klær', 'Underholdning', 'Reise', 'Gaver', 'Abonnementer'],
  helse: ['Medisiner', 'Lege', 'Tannlege'],
  annet: ['Diverse utgifter'],
  inntekt: ['Nettolønn', 'Bonus', 'Leieinntekter', 'Refusjoner', 'Andre inntekter'],
};
const extraGroups = [
  ['familie', 'Familie og hjem', 'baby'],
  ['fritid', 'Fritid og livsstil', 'gym'],
  ['helse', 'Helse', 'health'],
  ['inntekt', 'Inntekter', 'cash'],
];
export function extendCategories(data: AppData) {
  const categories = [...data.categories],
    subcategories = [...data.subcategories];
  const match = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  for (const [key, names] of Object.entries(extras)) {
    const group = extraGroups.find((g) => g[0] === key);
    const label = group?.[1] ?? CORE_CATEGORIES.find((c) => c.key === key)?.name;
    let category = categories.find(
      (c) => c.coreKey === key || c.id === 'group_' + key || match(c.name, label ?? ''),
    );
    if (!category && group) {
      category = {
        id: 'group_' + key,
        name: group[1],
        icon: group[2],
        kind: 'expense',
        color: 'aqua',
        archived: false,
        sortOrder: categories.length,
      };
      categories.push(category);
    }
    if (!category) continue;
    const categoryId = category.id;
    names.forEach((name, i) => {
      const id = 'suggestion_' + categoryId + '_' + i;
      if (!subcategories.some((s) => s.id === id || (s.categoryId === categoryId && match(s.name, name))))
        subcategories.push({ id, name, categoryId, useCount: 0, source: 'seed' } satisfies Subcategory);
    });
  }
  return { categories, subcategories };
}
