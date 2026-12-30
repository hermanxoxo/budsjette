import { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Gauge,
  Landmark,
  PiggyBank,
  type LucideIcon,
} from 'lucide-react';
import type { AppData, BudgetPeriod, Transaction } from '@/types';
import { formatOre as kr } from '@/lib/money';
import { coreCategories, displayName, description, kinds, sub, stats, periodText, categoryBudget, budgetDaysRemaining } from './model';
import { formatDayFull, diffDays, today } from '@/lib/date';
import { signedAmount } from '@/lib/calc';
import { iconFor } from '@/lib/icons';
import { PendingPayments } from '@/features/applepay/PendingPayments';
import type { ApplePayDraft } from '@/features/applepay/client';

export function EntryRows({
  data,
  rows,
  edit,
  copy,
}: {
  data: AppData;
  rows: Transaction[];
  edit: (t: Transaction) => void;
  copy?: (t: Transaction) => void;
}) {
  return (
    <div>
      {!rows.length && <p className="empty">Ingen føringer å vise.</p>}
      {rows.map((t) => {
        const c = data.categories.find((x) => x.id === t.categoryId);
        const Icon = iconFor(c?.icon ?? 'cash');
        return (
          <div key={t.id} className="entry">
            <button onClick={() => edit(t)}>
              <span className={'ficon ' + t.kind}>
                <Icon />
              </span>
              <span className="fill">
                <strong>
                  {displayName(t, data.categories)}
                  {sub(t) && ' · ' + sub(t)}
                </strong>
                <small>
                  {formatDayFull(t.date)} · {kinds[t.kind]}
                  {description(t) && ' · ' + description(t)}
                </small>
              </span>
              <b className={signedAmount(t) > 0 ? 'good' : ''}>{kr(signedAmount(t), { signed: true })}</b>
            </button>
            {copy && (
              <button
                className="link"
                onClick={() => copy(t)}
                title="Dupliser føring"
                aria-label={'Dupliser ' + displayName(t, data.categories)}
              >
                Dupliser
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function Overview({
  data,
  p,
  rows,
  open,
  edit,
  openPaymentDraft,
}: {
  data: AppData;
  p: BudgetPeriod;
  rows: Transaction[];
  open: (i: number) => void;
  edit: (t: Transaction) => void;
  openPaymentDraft: (draft: ApplePayDraft) => void;
}) {
  const [referenceDate, setReferenceDate] = useState(today());
  useEffect(() => {
    const timer = window.setInterval(() => setReferenceDate(today()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const t = stats(p, rows);
  const daysRemaining = p.status === 'active' ? budgetDaysRemaining(p, referenceDate) : 0;
  const daysElapsed = p.status === 'active'
    ? 31 - daysRemaining
    : Math.min(31, Math.max(0, diffDays(p.startDate, p.endDate) + 1));
  const fixedCategoryIds = new Set(data.recurring.map((rule) => rule.categoryId));
  for (const row of rows) if (row.recurringId && row.categoryId) fixedCategoryIds.add(row.categoryId);
  const categoryRows = coreCategories(data).map((category) => {
    const values = categoryBudget(p, rows, category, referenceDate);
    const fixed = category.coreKey === 'bolig' || category.kind !== 'expense' || fixedCategoryIds.has(category.id);
    const expectedToDate = values.budgetOre * Math.max(1, daysElapsed) / 31;
    const pace = expectedToDate > 0 ? values.actualOre / expectedToDate : values.actualOre > 0 ? Infinity : 0;
    const tone = values.actualOre > values.budgetOre ? 'bad' : !fixed && pace >= 1.5 ? 'bad' : !fixed && pace >= 1.2 ? 'warn' : 'good';
    const status = values.actualOre > values.budgetOre
      ? 'Over budsjett'
      : fixed ? 'Innenfor plan' : pace >= 1.2 ? 'Over forventet' : 'I rute';
    const expectedPercent = Math.min(100, Math.max(0, (daysElapsed / 31) * 100));
    return { category, values, tone, fixed, status, expectedPercent, pace };
  });
  const running = categoryRows.filter(({ category, fixed }) => category.kind === 'expense' && !fixed);
  const runningRemainingOre = running.reduce((sum, { values }) => sum + values.remainingOre, 0);
  const runningDailyOre = daysRemaining > 0 ? Math.round(runningRemainingOre / daysRemaining) : runningRemainingOre;
  const periodPercent = Math.min(100, Math.max(0, (daysElapsed / 31) * 100));
  const items: [string, string, LucideIcon][] = [
    ['Nettolønn', kr(t.salaryOre), Banknote],
    ['Ekstrainntekter', kr(t.extraIncomeOre), ArrowDownLeft],
    ['Totalt forbruk', kr(t.expenseOre), ArrowUpRight],
    ['Sparing', kr(t.savingOre), PiggyBank],
    ['Gjeldsbetaling', kr(t.debtOre), Landmark],
    ['Budsjettavvik', kr(t.deviation, { signed: true }), Gauge],
  ];
  return (
    <>
      <section className="overview-lead">
        <div className="overview-period">
          <strong>{p.status === 'active' ? 'Aktiv periode ' + '\u00b7' + ' ' : ''}{periodText(p)}</strong>
          <span>{daysElapsed} dager g&#229;tt &#183; {daysRemaining} dager igjen av 31</span>
          <div className="overview-period-progress" role="img" aria-label={'Perioden er ' + Math.round(periodPercent) + ' prosent gjennomført'}><i style={{ width: periodPercent + '%' }} /></div>
        </div>
        <div className="overview-available">
          <small>Igjen &#229; bruke</small>
          <strong>{kr(t.availableOre)}</strong>
          <span>L&#248;pende forbruk per dag: {p.status === 'active' ? kr(runningDailyOre) : '-'}</span>
        </div>
      </section>
      <PendingPayments onOpen={openPaymentDraft} />
      <section className="overview-budget">
        <div className="row overview-section-head">
          <h2>Mitt budsjett</h2>
          <button className="link" onClick={() => open(1)}>Juster budsjett</button>
        </div>
        <div className="overview-budget-grid">
          {categoryRows.map(({ category, values, tone, fixed, status, expectedPercent }) => {
            const Icon = iconFor(category.icon);
            const percent = values.budgetOre > 0 ? values.percent : values.actualOre > 0 ? 100 : 0;
            return (
              <article className={'overview-budget-card ' + tone} key={category.id}>
                <div className="overview-budget-top">
                  <span className="overview-category-name"><span className="overview-category-icon"><Icon /></span>{category.name}</span>
                  <strong className="overview-remaining">{kr(values.remainingOre)} igjen</strong>
                </div>
                <div className="overview-budget-numbers">
                  <span>Budsjett <b>{kr(values.budgetOre)}</b></span>
                  <span>Brukt <b>{kr(values.actualOre)}</b></span>
                  <span>{Math.round(percent)} % brukt</span>
                </div>
                <div className={'overview-card-rail rail ' + tone} aria-label={category.name + ': ' + Math.round(percent) + ' prosent brukt'}>
                  <i style={{ width: Math.min(100, Math.max(0, percent)) + '%' }} />
                  {!fixed && values.budgetOre > 0 && <span className="overview-expected-marker" style={{ left: expectedPercent + '%' }} role="img" aria-label="Forventet forbruk" />}
                </div>
                <div className="overview-budget-footer">
                  <span className={'overview-status ' + tone}><i />{status}</span>
                  {!fixed && <strong className="overview-daily">{p.status === 'active' ? kr(values.dailyAllowanceOre) : '-'} <small>per dag</small></strong>}
                </div>
              </article>
            );
          })}
        </div>
      </section>
      <section className="card overview-latest">
        <div className="row overview-section-head">
          <h2>Siste f&#248;ringer</h2>
          <button className="link" onClick={() => open(2)}>Vis alle</button>
        </div>
        <EntryRows data={data} rows={rows.slice(0, 5)} edit={edit} />
      </section>
      <section className="metrics overview-metrics">
        {items.map(([label, value, Icon]) => (
          <div className="card" key={label}>
            <span><Icon />{label}</span>
            <b>{value}</b>
          </div>
        ))}
      </section>
    </>
  );
}
