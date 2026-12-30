import { useEffect, useState } from 'react';
import type { BudgetPeriod, Transaction } from '@/types';
import { formatDayFull } from '@/lib/date';
import { periodTotals, signedAmount } from '@/lib/calc';
import { formatOre } from '@/lib/money';
import { getClient } from '@/lib/sync/cloud';
import { SyncPanel } from '@/features/settings/SyncPanel';
import { LoadingState } from '@/ui/primitives';

type Period = Pick<BudgetPeriod, 'id' | 'startDate' | 'endDate' | 'netSalaryOre' | 'allocations' | 'status'>;
type Entry = Pick<Transaction, 'periodId' | 'kind' | 'categoryId' | 'amountOre'> & { date?: string };
export interface SharedBudget {
  categories: { id: string; name: string }[];
  periods: Period[];
  transactions: Entry[];
}

const labels = { income: 'Inntekt', expense: 'Utgift', saving: 'Sparing', debt: 'Gjeld', adjustment: 'Justering' };

export function PublicBudget() {
  const [budget, setBudget] = useState<SharedBudget>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const client = await getClient();
        const { data, error } = await client.from('budsjette_public').select('budget').single();
        if (error || !data?.budget) throw new Error();
        if (active) {
          setBudget(data.budget);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, []);

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Budsjette</h1>
        <span className="text-sm text-muted">Kun lesing</span>
      </header>
      {failed && <p role="alert">{budget ? 'Siste oppdatering mislyktes. Viser sist hentede tall.' : 'Kunne ikke hente budsjettet. Prøver igjen automatisk.'}</p>}
      {!budget && !failed && <LoadingState label="Henter budsjettet …" />}
      {budget && <BudgetSummary budget={budget} />}
      <details className="rounded-2xl border border-line bg-surface p-4">
        <summary className="cursor-pointer text-sm text-accent">Logg inn for å redigere</summary>
        <div className="mt-4"><SyncPanel compact /></div>
      </details>
    </main>
  );
}

export function BudgetSummary({ budget }: { budget: SharedBudget }) {
  const [selected, setSelected] = useState('');
  const periods = [...budget.periods].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const period = periods.find(p => p.id === selected) ?? periods.find(p => p.status === 'active') ?? periods[0];
  if (!period) return <p>Ingen perioder ennå.</p>;
  const rows = budget.transactions.filter(t => t.periodId === period.id)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const totals = periodTotals(period, rows);
  const names = new Map(budget.categories.map(c => [c.id, c.name]));
  const sums = new Map<string, number>();
  for (const entry of rows) {
    const name = names.get(entry.categoryId ?? '') ?? labels[entry.kind];
    sums.set(name, (sums.get(name) ?? 0) + signedAmount(entry));
  }
  return (
    <>
      <select aria-label="Lønnsperiode" className="w-full rounded-xl border border-line bg-surface p-3"
        value={period.id} onChange={e => setSelected(e.target.value)}>
        {periods.map(p => <option key={p.id} value={p.id}>
          {formatDayFull(p.startDate)} – {formatDayFull(p.endDate)}{p.status === 'active' ? ' (aktiv)' : ''}
        </option>)}
      </select>
      <section className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="text-sm text-muted">Igjen å bruke</h2>
        <p className="mb-5 text-3xl font-semibold tabular-nums">{formatOre(totals.availableOre)}</p>
        {Object.entries({ Nettolønn: totals.salaryOre, Ekstrainntekt: totals.extraIncomeOre,
          Justeringer: totals.adjustmentOre, Utgifter: totals.expenseOre, Sparing: totals.savingOre,
          Gjeldsbetaling: totals.debtOre }).map(([name, value]) =>
          <div key={name} className="flex justify-between py-1 text-sm">
            <span>{name}</span><span className="tabular-nums">{formatOre(value)}</span>
          </div>)}
      </section>
      {rows.some(t => t.date) && (
        <section className="rounded-2xl border border-line bg-surface p-5">
          <h2 className="mb-3 text-lg font-semibold">Netto per kategori</h2>
          {[...sums].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).map(([name, amount]) => (
            <div key={name} className="flex justify-between gap-3 py-1 text-sm">
              <span>{name}</span><span className="tabular-nums">{formatOre(amount, { signed: true })}</span>
            </div>
          ))}
        </section>
      )}
      <section>
        <h2 className="mb-2 text-lg font-semibold">{rows.some(t => t.date) ? 'Føringer' : 'Kategorier'}</h2>
        {!rows.length && <p>Ingen føringer i perioden.</p>}
        {rows.map((t, index) => (
          <div key={index} className="flex items-center justify-between gap-3 border-b border-line py-3">
            <div>{names.get(t.categoryId ?? '') ?? labels[t.kind]}
              <p className="text-xs text-muted">{t.date && formatDayFull(t.date) + ' · '}{labels[t.kind]}</p>
            </div>
            <span className="tabular-nums">{formatOre(signedAmount(t), { signed: true })}</span>
          </div>
        ))}
      </section>
    </>
  );
}
