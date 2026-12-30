import { useState } from 'react';
import { Lock, LockOpen, Pencil, ChevronDown } from 'lucide-react';
import { formatOre as kr, parseAmountToOre } from '@/lib/money';
import { iconFor } from '@/lib/icons';
import type { AppData, BudgetCategory, BudgetPeriod, Transaction } from '@/types';
import { useAppStore } from '@/state/AppStore';
import { sumUsed, visibleCategories, stats, sub } from './model';
import { CategorySheet } from '@/features/budget/CategorySheet';

type Draft = Record<string, string>;
const amount = (text: string | undefined) => parseAmountToOre(text || '0') ?? 0;
const key = (id: string, child = '') => JSON.stringify([id, child]);
const unchanged = (p: BudgetPeriod) => JSON.stringify(p.allocations);
function initial(p: BudgetPeriod) {
  const d: Draft = {};
  for (const a of p.allocations) {
    d[key(a.categoryId)] = String(a.amountOre / 100);
    for (const [id, v] of Object.entries(a.children ?? {})) d[key(a.categoryId, id)] = String(v / 100);
  }
  return d;
}
function Line({
  name,
  actual,
  value,
  change,
  limit,
  extra,
}: {
  name: string;
  actual: number;
  value: string;
  change?: (v: string) => void;
  limit: number;
  extra?: React.ReactNode;
}) {
  const planned = amount(value);
  const percent = planned ? Math.max(0, (100 * actual) / planned) : 0;
  const tone = actual > planned ? 'bad' : percent >= 85 ? 'warn' : 'good';
  return (
    <div className="planline">
      <div className="row">
        <strong>{name}</strong>
        {extra}
        <b className={'ml-auto ' + tone}>{kr(planned - actual)} igjen</b>
      </div>
      <div className="row linelegend">
        <span>Plan {kr(planned)}</span>
        <span>Brukt {kr(actual)}</span>
        <span className={tone}>{planned ? Math.round(percent) + ' %' : actual > 0 ? 'Over plan' : '–'}</span>
      </div>
      <div className={'rail ' + tone}>
        <i style={{ width: (planned ? Math.min(percent, 100) : actual > 0 ? 100 : 0) + '%' }} />
      </div>
      {change && (
        <div className="row adjust">
          <input
            type="range"
            min={0}
            max={Math.max(limit, planned, 100000)}
            step={100}
            value={planned}
            aria-label={'Juster ' + name}
            onChange={(e) => change(String(Number(e.target.value) / 100))}
          />
          <input
            aria-label={'Budsjett for ' + name}
            inputMode="decimal"
            value={value}
            onChange={(e) => change(e.target.value)}
          />
          <span>kr</span>
        </div>
      )}
    </div>
  );
}
export function Plan({
  data,
  p,
  rows,
  guest,
  login,
  dirty,
}: {
  data: AppData;
  p: BudgetPeriod;
  rows: Transaction[];
  guest: boolean;
  login: () => void;
  dirty: (on: boolean) => void;
}) {
  const { dispatch } = useAppStore();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [base, setBase] = useState('');
  const [editing, setEditing] = useState<BudgetCategory>();
  const d = draft ?? initial(p);
  const t = stats(p, rows);
  const cats = visibleCategories(data, p).filter((c) => c.id !== 'group_inntekt');
  const total = Object.entries(d).reduce((n, [k, v]) => n + (JSON.parse(k)[1] ? 0 : amount(v)), 0);
  const signature =
    unchanged(p) + JSON.stringify(data.categories) + JSON.stringify(data.subcategories.map((s) => s.id));
  const conflict = !!draft && base !== signature;
  const invalid = Object.values(d).some(
    (v) => v !== '' && ((parseAmountToOre(v) ?? -1) < 0 || amount(v) > 99999999999),
  );
  const childTotal = (id: string) =>
    Object.entries(d).reduce((n, [k, v]) => {
      const [cat, child] = JSON.parse(k);
      return n + (cat === id && child ? amount(v) : 0);
    }, 0);
  const over = cats.some((c) => childTotal(c.id) > amount(d[key(c.id)]));
  function finish(save: boolean) {
    if (save)
      dispatch({
        type: 'setAllocations',
        periodId: p.id,
        allocations: [
          ...p.allocations.filter((a) => !cats.some((c) => c.id === a.categoryId)),
          ...cats.map((c) => ({
            categoryId: c.id,
            amountOre: amount(d[key(c.id)]),
            children: Object.fromEntries(
              Object.entries(d).flatMap(([k, v]) => {
                const [id, child] = JSON.parse(k);
                return id === c.id && child && amount(v) > 0 ? [[child, amount(v)]] : [];
              }),
            ),
          })),
        ],
      });
    setDraft(null);
    dirty(false);
  }
  if (guest) {
    return (
      <>
        <section className="card">
          <h2>Budsjettplanen er privat</h2>
          <p>Logg inn for å se planlagte beløp, fordele nettolønnen og lagre endringer.</p>
          <button className="primary" onClick={login}>
            <Lock /> Gå til innlogging
          </button>
        </section>
        <section className="card">
          <h2>Faktiske utbetalinger</h2>
          <p>Andel av inntekten som er brukt per kategori, inkludert sparing og gjeld.</p>
          {cats.map((category) => {
            const Icon = iconFor(category.icon);
            const spent = rows
              .filter((t) => t.categoryId === category.id && t.kind !== 'income' && t.kind !== 'adjustment')
              .reduce((sum, t) => sum + t.amountOre, 0);
            const ratio = t.totalIncomeOre > 0 ? (100 * spent) / t.totalIncomeOre : 0;
            return (
              <div className="rank" key={category.id}>
                <div className="row">
                  <Icon />
                  <span className="fill">{category.name}</span>
                  <b>{kr(spent)}</b>
                  <small>{t.totalIncomeOre > 0 ? Math.round(ratio) + ' %' : '–'}</small>
                </div>
                <div className="rail">
                  <i style={{ width: Math.min(ratio, 100) + '%' }} />
                </div>
              </div>
            );
          })}
        </section>
      </>
    );
  }
  return (
    <>
      <section className="card planbar">
        <div className="row">
          <div>
            <small>Ufordelt beløp</small>
            <h2 className={total > t.totalIncomeOre ? 'bad' : ''}>{kr(t.totalIncomeOre - total)}</h2>
          </div>
          {draft ? (
            <>
              <button className="link" onClick={() => finish(false)}>
                Forkast
              </button>
              <button disabled={invalid || over || conflict} className="primary" onClick={() => finish(true)}>
                <LockOpen />
                Lagre
              </button>
            </>
          ) : (
            <button
              className="soft"
              onClick={() => {
                setBase(signature);
                setDraft(initial(p));
                dirty(true);
              }}
            >
              <Lock />
              Lås opp
            </button>
          )}
        </div>
        <p>
          <span>Nettolønn</span> {kr(t.salaryOre)} · Planlagt {kr(total)} · Faktisk igjen {kr(t.availableOre)}
        </p>
        {draft && <p>Underkategorier fordeles innenfor hovedbeløpet. Planen endrer ikke føringene.</p>}
        {(conflict || invalid || over) && (
          <p role="alert" className="bad">
            {conflict
              ? 'Planen ble endret på en annen enhet. Forkast og åpne den på nytt.'
              : invalid
                ? 'Sjekk beløpene. Bruk positive tall.'
                : 'Underkategoriene overstiger hovedbeløpet.'}
          </p>
        )}
      </section>
      {cats.map((c) => {
        const Icon = iconFor(c.icon);
        const tx = rows.filter((t) => t.categoryId === c.id);
        const children = data.subcategories.filter(
          (s) =>
            s.categoryId === c.id &&
            (!s.archived || amount(d[key(c.id, s.id)]) || tx.some((t) => sub(t) === s.name)),
        );
        const change = (id = '') =>
          draft ? (v: string) => setDraft({ ...d, [key(c.id, id)]: v }) : undefined;
        return (
          <section className="card plan" key={c.id}>
            <Line
              name={c.name}
              value={d[key(c.id)] ?? ''}
              limit={t.totalIncomeOre}
              actual={sumUsed(tx)}
              change={change()}
              extra={
                <>
                  <Icon />
                  <button
                    className="link"
                    aria-label={'Rediger ' + c.name}
                    disabled={!!draft}
                    onClick={() => setEditing(c)}
                  >
                    <Pencil />
                  </button>
                </>
              }
            />
            <details>
              <summary>
                <ChevronDown /> {children.length} underkategorier{' '}
                <span className={childTotal(c.id) > amount(d[key(c.id)]) ? 'bad' : ''}>
                  {kr(childTotal(c.id))} fordelt
                </span>
              </summary>
              {children.map((s) => (
                <Line
                  key={s.id}
                  name={s.name}
                  actual={sumUsed(tx.filter((t) => sub(t).toLowerCase() === s.name.toLowerCase()))}
                  limit={amount(d[key(c.id)])}
                  value={d[key(c.id, s.id)] ?? ''}
                  change={change(s.id)}
                />
              ))}
              {!children.length && <p>Legg til underkategorier i Innstillinger.</p>}
            </details>
          </section>
        );
      })}
      <CategorySheet open={!!editing} editing={editing} onClose={() => setEditing(undefined)} />
    </>
  );
}
