import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  ChartNoAxesCombined,
  Gauge,
  Landmark,
  PiggyBank,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { AppData, BudgetPeriod, Transaction } from '@/types';
import { formatOre as kr } from '@/lib/money';
import { formatDayFull } from '@/lib/date';
import { signedAmount } from '@/lib/calc';
import { iconFor } from '@/lib/icons';
import { displayName, description, kinds, sub, stats } from './model';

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
  guest,
}: {
  data: AppData;
  p: BudgetPeriod;
  rows: Transaction[];
  open: (i: number) => void;
  edit: (t: Transaction) => void;
  guest: boolean;
}) {
  const t = stats(p, rows);
  const items: [string, string, LucideIcon][] = [
    ['Nettolønn', kr(t.salaryOre), Banknote],
    ['Ekstrainntekter', kr(t.extraIncomeOre), ArrowDownLeft],
    ['Totalt forbruk', kr(t.expenseOre), ArrowUpRight],
    ['Sparing', kr(t.savingOre), PiggyBank],
    ['Gjeldsbetaling', kr(t.debtOre), Landmark],
    ['Budsjettavvik', guest ? 'Privat' : kr(t.deviation, { signed: true }), Gauge],
  ];
  const parts = [
    ['Forbruk', t.expenseOre, '#48c6aa'],
    ['Sparing', t.savingOre, '#8795ff'],
    ['Gjeld', t.debtOre, '#f4b66b'],
  ] as const;
  const top = data.categories
    .map((c) => ({
      c,
      value: rows
        .filter((r) => r.categoryId === c.id && r.kind === 'expense')
        .reduce((s, r) => s + r.amountOre, 0),
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 5);
  return (
    <>
      <section className="hero">
        <div>
          <span className="caps">
            <Wallet /> Igjen å bruke
          </span>
          <strong>{kr(t.availableOre)}</strong>
          <p>Av {kr(t.totalIncomeOre)} i inntekt inkl. justeringer</p>
        </div>
        <div className="heroSide">
          <span>
            <ChartNoAxesCombined /> Spareandel{' '}
            <b>{t.share.toLocaleString('nb-NO', { maximumFractionDigits: 1 })} %</b>
          </span>
          <div className="rail">
            {parts.map(([name, n, col]) => (
              <i
                key={name}
                style={{
                  background: col,
                  width: (100 * n) / Math.max(t.totalIncomeOre, t.totalOutOre, 1) + '%',
                }}
              />
            ))}
          </div>
          <div className="keys">
            {parts.map(([name, , col]) => (
              <span key={name}>
                <i style={{ background: col }} />
                {name}
              </span>
            ))}
          </div>
        </div>
      </section>
      <div className="metrics">
        {items.map(([label, value, Icon]) => (
          <div className="card" key={label}>
            <span>
              <Icon />
              {label}
            </span>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <div className="pair">
        <section className="card">
          <div className="row">
            <h2>Siste føringer</h2>
            <button className="link" onClick={() => open(2)}>
              Vis alle
            </button>
          </div>
          <EntryRows data={data} rows={rows.slice(0, 5)} edit={edit} />
        </section>
        <section className="card">
          <div className="row">
            <h2>Hvor går pengene?</h2>
            <button className="link" onClick={() => open(3)}>
              Se innsikt
            </button>
          </div>
          <p>Fordeling av ordinært forbruk</p>
          {!top.length && <p className="empty">Ingen utgifter ennå.</p>}
          {top.map(({ c, value }) => (
            <div key={c.id} className="rank">
              <div className="row">
                <span>{c.name}</span>
                <b>{kr(value)}</b>
              </div>
              <div className="rail">
                <i style={{ width: (100 * value) / t.expenseOre + '%' }} />
              </div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
