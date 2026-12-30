import { useEffect, useState } from 'react';
import type { BudgetPeriod, Transaction } from '@/types';
import { today } from '@/lib/date';
import { parseAmountToOre } from '@/lib/money';
import { getClient } from '@/lib/sync/cloud';
import { Workspace, type Editor } from '@/features/finance/Workspace';
import { createInitialData } from '@/lib/storage';
import { CORE_CATEGORIES } from '@/lib/defaults';
import { extras } from '@/features/finance/model';
import { useMemo } from 'react';
import { Button, LoadingState } from '@/ui/primitives';

type Period = Partial<Pick<BudgetPeriod, 'index' | 'plannedPayday'>> &
  Pick<BudgetPeriod, 'id' | 'startDate' | 'endDate' | 'netSalaryOre' | 'allocations' | 'status'>;
type Entry = Pick<
  Transaction,
  'sharedSubcategory' | 'sharedDescription' | 'id' | 'periodId' | 'kind' | 'categoryId' | 'amountOre' | 'date'
>;
export interface SharedBudget {
  enhanced?: boolean;
  revision: number;
  categories: { id: string; name: string; kind: string; archived?: boolean }[];
  periods: Period[];
  transactions: Entry[];
}

const labels = {
  income: 'Inntekt',
  expense: 'Utgift',
  saving: 'Sparing',
  debt: 'Gjeld',
  adjustment: 'Justering',
};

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
    <>
      {failed && (
        <p role="alert" className="p-3 text-center bg-surface">
          {budget
            ? 'Viser sist hentede tall. Forsøker å koble til igjen.'
            : 'Kunne ikke hente budsjettet. Prøver igjen automatisk.'}
        </p>
      )}
      {budget ? (
        <BudgetSummary budget={budget} refresh={() => setReload((n) => n + 1)} />
      ) : (
        !failed && <LoadingState label="Henter budsjettet …" />
      )}
    </>
  );
}
type Draft = { entry?: Entry; duplicate?: Entry; salary?: boolean; revision: number; period: Period };
export function BudgetSummary({ budget, refresh }: { budget: SharedBudget; refresh: () => void }) {
  const [draft, setDraft] = useState<Draft>();
  const [notice, setNotice] = useState('');
  const data = useMemo(() => {
    const initial = createInitialData();
    const periods = [...budget.periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
    return {
      ...initial,
      subcategories: [],
      categories: budget.categories.map((c, i) => ({
        ...initial.categories[0],
        ...c,
        coreKey: undefined,
        sortOrder: i,
        kind: c.kind as 'expense' | 'debt' | 'saving',
        icon: CORE_CATEGORIES.find((a) => a.name === c.name)?.icon ?? ('icon' in c ? String(c.icon) : 'tag'),
      })),
      periods: periods.map((p, i) => ({
        ...p,
        index: p.index ?? i + 1,
        createdAt: '',
        expectedNextPayday: p.plannedPayday ?? '',
      })),
      transactions: [...budget.transactions].reverse().map((t) => ({
        ...t,
        subcategoryName: null,
        createdAt: '',
        updatedAt: '',
      })),
    };
  }, [budget]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 3500);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  return (
    <>
      <Workspace
        data={data}
        sharedEdit={(args: Editor) => setDraft({ ...args, revision: budget.revision })}
      />
      {notice && (
        <div
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-ink text-bg p-3"
        >
          {notice}
        </div>
      )}
      {draft && (
        <SharedEditor
          draft={draft}
          period={draft.period}
          budget={budget}
          refresh={refresh}
          close={(text) => {
            setDraft(undefined);
            setNotice(text);
          }}
        />
      )}
    </>
  );
}
function SharedEditor({
  draft,
  period,
  budget,
  close,
  refresh,
}: {
  draft: Draft;
  period: Period;
  budget: SharedBudget;
  close: (message: string) => void;
  refresh: () => void;
}) {
  const { entry, salary } = draft;
  const source = entry ?? draft.duplicate;
  const [detail, setDetail] = useState(source?.sharedDescription ?? '');
  const [child, setChild] = useState(source?.sharedSubcategory ?? '');
  const [kind, setKind] = useState<Entry['kind']>(source?.kind ?? 'expense');
  const [category, setCategory] = useState(source?.categoryId ?? '');
  const [amount, setAmount] = useState(
    salary ? String(period.netSalaryOre / 100) : source ? String(source.amountOre / 100) : '',
  );
  const [date, setDate] = useState(
    entry?.date ??
      (period.status === 'active'
        ? today() < period.startDate
          ? period.startDate
          : today()
        : period.endDate),
  );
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
      const { error: failure } = await client.rpc(
        budget.enhanced ? 'edit_shared_entry' : 'edit_shared_budget',
        {
          ...(budget.enhanced ? { detail, child } : {}),
          expected: draft.revision,
          operation: remove ? 'delete' : salary ? 'salary' : entry ? 'edit' : 'add',
          period_id: period.id,
          entry_id: entry?.id ?? null,
          category_id: category || null,
          kind,
          amount: ore,
          booked: date,
        },
      );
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
    <dialog
      id="shared-editor"
      className="m-auto w-[92%] max-w-md rounded-2xl bg-surface p-5 text-ink backdrop:bg-black/50"
      aria-labelledby="shared-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close('');
      }}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!confirm) void save(false);
        }}
      >
        <h2 id="shared-title" className="text-xl font-semibold">
          {salary ? 'Endre nettolønn' : entry ? 'Endre føring' : 'Ny føring'}
        </h2>
        <p className="text-sm text-muted">Endringer blir synlige for alle.</p>
        <label className="block">
          Beløp i kroner
          <input
            className={field}
            required
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        {!salary && (
          <>
            <label className="block">
              Dato
              <input
                className={field}
                type="date"
                required
                min={period.startDate}
                max={period.status === 'active' ? undefined : period.endDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label className="block">
              Type
              <select
                className={field}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as Entry['kind']);
                  setCategory('');
                  setChild('');
                }}
              >
                {Object.entries(labels).map(([key, name]) => (
                  <option key={key} value={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Kategori
              <select
                className={field}
                value={category}
                required={needsCategory}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setChild('');
                }}
              >
                <option value="">{needsCategory ? 'Velg kategori' : 'Ingen kategori'}</option>
                {budget.categories
                  .filter(
                    (c) =>
                      (!c.archived || c.id === entry?.categoryId) &&
                      (!needsCategory || (c.kind === kind && c.id !== 'group_inntekt')),
                  )
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            {budget.enhanced && (
              <>
                <label className="block">
                  Underkategori
                  <input
                    list="suggestions"
                    className={field}
                    value={child}
                    maxLength={70}
                    onChange={(e) => setChild(e.target.value)}
                  />
                </label>
                <datalist id="suggestions">
                  {(
                    extras[
                      kind === 'income'
                        ? 'inntekt'
                        : (CORE_CATEGORIES.find(
                            (c) => c.name === budget.categories.find((a) => a.id === category)?.name,
                          )?.key ?? '')
                    ] ?? []
                  ).map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </datalist>
                <label className="block">
                  Offentlig beskrivelse (valgfritt)
                  <input
                    className={field}
                    maxLength={200}
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
                  />
                </label>
              </>
            )}
          </>
        )}
        {(changed || error) && (
          <p role="alert" className="text-danger">
            {changed ? 'Budsjettet er endret siden du åpnet skjemaet. Lukk og åpne det igjen.' : error}
          </p>
        )}
        {confirm && <p>Vil du slette føringen for alle?</p>}
        <div className="flex flex-wrap gap-2">
          {!confirm && (
            <Button type="submit" loading={busy} disabled={changed}>
              Lagre
            </Button>
          )}
          {entry && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy || changed}
              onClick={() => (confirm ? void save(true) : setConfirm(true))}
            >
              {confirm ? 'Ja, slett' : 'Slett'}
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={busy} onClick={() => close('')}>
            Avbryt
          </Button>
        </div>
      </form>
    </dialog>
  );
}
