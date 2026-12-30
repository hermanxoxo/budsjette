import { useEffect, useState } from 'react';
import type { BudgetPeriod, Transaction } from '@/types';
import { formatDayFull, today } from '@/lib/date';
import { periodTotals, signedAmount } from '@/lib/calc';
import { formatOre, parseAmountToOre } from '@/lib/money';
import { getClient } from '@/lib/sync/cloud';
import { SyncPanel } from '@/features/settings/SyncPanel';
import { Button, LoadingState } from '@/ui/primitives';

type Period = Pick<BudgetPeriod, 'id' | 'startDate' | 'endDate' | 'netSalaryOre' | 'allocations' | 'status'>;
type Entry = Pick<Transaction, 'id' | 'periodId' | 'kind' | 'categoryId' | 'amountOre' | 'date'>;
export interface SharedBudget {
  revision: number;
  categories: { id: string; name: string; kind: string }[];
  periods: Period[];
  transactions: Entry[];
}

const labels = { income: 'Inntekt', expense: 'Utgift', saving: 'Sparing', debt: 'Gjeld', adjustment: 'Justering' };

export function PublicBudget() {
  const [budget, setBudget] = useState<SharedBudget>();
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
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
  }, [reload]);

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Budsjette</h1>
        <span className="text-sm text-muted">Alle kan redigere</span>
      </header>
      {failed && <p role="alert">{budget ? 'Siste oppdatering mislyktes. Viser sist hentede tall.' : 'Kunne ikke hente budsjettet. Prøver igjen automatisk.'}</p>}
      {!budget && !failed && <LoadingState label="Henter budsjettet …" />}
      {budget && <BudgetSummary budget={budget} refresh={() => setReload(n => n + 1)} />}
      <details className="rounded-2xl border border-line bg-surface p-4">
        <summary className="cursor-pointer text-sm text-accent">Eierinnstillinger</summary>
        <div className="mt-4"><SyncPanel compact /></div>
      </details>
    </main>
  );
}

type Draft = { entry?: Entry; salary?: boolean; revision: number };

export function BudgetSummary({ budget, refresh }: { budget: SharedBudget; refresh: () => void }) {
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState<Draft>();
  const [notice, setNotice] = useState('');
  const periods = [...budget.periods].sort((a, b) => b.startDate.localeCompare(a.startDate));
  const period = periods.find(p => p.id === selected) ?? periods.find(p => p.status === 'active') ?? periods[0];
  if (!period) return <p>Ingen perioder ennå.</p>;
  const rows = budget.transactions.filter(t => t.periodId === period.id)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const totals = periodTotals(period, rows);
  function openEditor(options: Omit<Draft, 'revision'>) {
    setNotice('');
    setSelected(period.id);
    setDraft({ ...options, revision: budget.revision });
  }
  const names = new Map(budget.categories.map(c => [c.id, c.name]));
  const sums = new Map<string, number>();
  for (const entry of rows) {
    const name = names.get(entry.categoryId ?? '') ?? labels[entry.kind];
    sums.set(name, (sums.get(name) ?? 0) + signedAmount(entry));
  }
  return (
    <>
      <select aria-label="Lønnsperiode" className="w-full rounded-xl border border-line bg-surface p-3"
        disabled={!!draft} value={period.id} onChange={e => { setSelected(e.target.value); setNotice(''); }}>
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
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => openEditor({})}>Ny føring</Button>
        <Button variant="secondary" onClick={() => openEditor({ salary: true })}>Endre nettolønn</Button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {draft && <SharedEditor draft={draft} period={period} budget={budget} refresh={refresh}
        close={message => { setDraft(undefined); setNotice(message); }} />}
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
        {rows.map(t => (
          <button type="button" key={t.id} onClick={() => openEditor({ entry: t })}
            className="flex w-full items-center justify-between gap-3 border-b border-line py-3 text-left">
            <div>{names.get(t.categoryId ?? '') ?? labels[t.kind]}
              <p className="text-xs text-muted">{t.date && formatDayFull(t.date) + ' · '}{labels[t.kind]}</p>
            </div>
            <span className="ml-auto tabular-nums">{formatOre(signedAmount(t), { signed: true })}</span>
            <span className="text-sm text-accent">Endre</span>
          </button>
        ))}
      </section>
    </>
  );
}

function SharedEditor({ draft, period, budget, close, refresh }: {
  draft: Draft; period: Period; budget: SharedBudget; close: (message: string) => void; refresh: () => void;
}) {
  const { entry, salary } = draft;
  const [kind, setKind] = useState<Entry['kind']>(entry?.kind ?? 'expense');
  const [category, setCategory] = useState(entry?.categoryId ?? '');
  const [amount, setAmount] = useState(salary ? String(period.netSalaryOre / 100) : entry ? String(entry.amountOre / 100) : '');
  const [date, setDate] = useState(entry?.date ?? [today(), period.startDate, period.endDate].sort()[1]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const needsCategory = kind !== 'income' && kind !== 'adjustment';
  const changed = budget.revision !== draft.revision;
  const field = 'mt-1 block w-full rounded-xl border border-line bg-bg p-3';
  useEffect(() => {
    const dialog = document.querySelector<HTMLDialogElement>('#shared-editor');
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  async function save(remove: boolean) {
    if (busy || changed) return;
    const ore = parseAmountToOre(amount);
    if (!remove && (ore === null || ore < (salary ? 0 : 1) || ore > 99999999999)) {
      setError('Sjekk beløpet i kroner.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const client = await getClient();
      const { error: failure } = await client.rpc('edit_shared_budget', {
        expected: draft.revision, operation: remove ? 'delete' : salary ? 'salary' : entry ? 'edit' : 'add',
        period_id: period.id, entry_id: entry?.id ?? null, category_id: category || null,
        kind, amount: ore, booked: date,
      });
      if (failure) throw failure;
      close(remove ? 'Føringen er slettet.' : 'Lagret i fellesbudsjettet.');
    } catch {
      setError('Kunne ikke bekrefte endringen. Sjekk budsjettet før du prøver igjen.');
    } finally {
      refresh();
      setBusy(false);
    }
  }

  return (
    <dialog id="shared-editor" className="m-auto w-[92%] max-w-md rounded-2xl bg-surface p-5 text-ink backdrop:bg-black/50"
      aria-labelledby="shared-title" onCancel={e => { e.preventDefault(); if (!busy) close(''); }}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!confirm) void save(false); }}>
        <h2 id="shared-title" className="text-xl font-semibold">{salary ? 'Endre nettolønn' : entry ? 'Endre føring' : 'Ny føring'}</h2>
        <p className="text-sm text-muted">Endringer blir synlige for alle.</p>
        <label className="block">Beløp i kroner
          <input className={field} required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} />
        </label>
        {!salary && <>
          <label className="block">Dato
            <input className={field} type="date" required min={period.startDate} max={period.endDate}
              value={date} onChange={e => setDate(e.target.value)} />
          </label>
          <label className="block">Type
            <select className={field} value={kind} onChange={e => { setKind(e.target.value as Entry['kind']); setCategory(''); }}>
              {Object.entries(labels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <label className="block">Kategori
            <select className={field} value={category} required={needsCategory} onChange={e => setCategory(e.target.value)}>
              <option value="">{needsCategory ? 'Velg kategori' : 'Ingen kategori'}</option>
              {budget.categories.filter(c => !needsCategory || c.kind === kind).map(c =>
                <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </>}
        {(changed || error) && <p role="alert" className="text-danger">{changed ? 'Budsjettet er endret siden du åpnet skjemaet. Lukk og åpne det igjen.' : error}</p>}
        {confirm && <p>Vil du slette føringen for alle?</p>}
        <div className="flex flex-wrap gap-2">
          {!confirm && <Button type="submit" loading={busy} disabled={changed}>Lagre</Button>}
          {entry && <Button type="button" variant="secondary" disabled={busy || changed}
            onClick={() => confirm ? void save(true) : setConfirm(true)}>{confirm ? 'Ja, slett' : 'Slett'}</Button>}
          <Button type="button" variant="secondary" disabled={busy} onClick={() => close('')}>Avbryt</Button>
        </div>
      </form>
    </dialog>
  );
}
