import { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  LineChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import type { AppData, BudgetPeriod, Transaction } from '@/types';
import { formatOre as kr, formatOreCompact } from '@/lib/money';
import { formatDayFull } from '@/lib/date';
import { sortPeriods } from '@/lib/periods';
import { Filters } from './Ledger';
import { EntryRows } from './Overview';
import { coreCategories } from './model';
import { stats, sub, displayName } from './model';

const colors = ['#168777', '#7770d8', '#da873d', '#4096ca'];
const tip = { background: 'rgb(var(--c-surface))', border: '1px solid rgb(var(--c-line))', borderRadius: 14 };
export default function Insights({
  data,
  p,
  edit,
  guest,
}: {
  data: AppData;
  p: BudgetPeriod;
  edit: (t: Transaction) => void;
  guest: boolean;
}) {
  const [cat, c] = useState(''),
    [child, s] = useState(''),
    [focus, setFocus] = useState('');
  const rows = data.transactions.filter(
    (t) => (!cat || cat === t.categoryId) && (!child || child === sub(t)),
  );
  const selected = rows.filter((t) => t.periodId === p.id);
  const t = stats(p, selected);
  const filtered = !!(cat || child);
  const periods = sortPeriods(data.periods).filter((a) => a.startDate <= p.startDate);
  const history = periods.map((period) => {
    const sample = stats(period, rows);
    return {
      name: 'P' + period.index,
      Forbruk: sample.expenseOre,
      Sparing: sample.savingOre,
      Gjeld: sample.debtOre,
      Inntekter: sample.totalIncomeOre - (filtered ? sample.salaryOre : 0),
    };
  });
  const before = history.at(-2);
  const names = new Map<string, { name: string; Plan: number; Forbruk: number }>();
  const group = (name: string) => {
    if (!names.has(name)) names.set(name, { name, Plan: 0, Forbruk: 0 });
    return names.get(name)!;
  };
  if (!guest)
    for (const a of p.allocations) {
      const category = coreCategories(data).find((k) => k.id === a.categoryId);
      if (!category || category.kind !== 'expense' || (cat && cat !== category.id)) continue;
      if (!cat && !child) group(category.name).Plan += a.amountOre;
      else
        for (const [id, value] of Object.entries(a.children ?? {})) {
          const name = data.subcategories.find((k) => k.id === id)?.name;
          if (name && (!child || child === name)) group(name).Plan += value;
        }
    }
  const expenses = selected.filter((t) => t.kind === 'expense').sort((a, b) => b.amountOre - a.amountOre);
  for (const tx of expenses)
    group(cat || child ? sub(tx) || 'Uten underkategori' : displayName(tx, data.categories)).Forbruk +=
      tx.amountOre;
  const chart = [...names.values()].filter((d) => d.Plan || d.Forbruk).sort((a, b) => b.Forbruk - a.Forbruk);
  const series = ['Forbruk', 'Inntekter', 'Sparing', 'Gjeld'];
  return (
    <>
      <section className="card filters">
        <Filters
          data={data}
          cat={cat}
          child={child}
          change={(v, w) => {
            c(v);
            s(w);
          }}
        />
        <select aria-label="Vis utvikling" value={focus} onChange={(e) => setFocus(e.target.value)}>
          <option value="">Alle nøkkeltall</option>
          {series.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </section>
      {!selected.length && <p className="empty">Ingen registreringer i denne perioden</p>}
      <section className="metrics">
        <div className="card">
          <small>Forbruk per dag</small>
          <b>{kr(Math.round(t.daily))}</b>
        </div>
        <div className="card">
          <small>Forbruk mot forrige periode</small>
          <b>{before ? kr(t.expenseOre - before.Forbruk, { signed: true }) : '–'}</b>
        </div>
        <div className="card">
          <small>Forbruk i perioden</small>
          <b>{kr(t.expenseOre)}</b>
        </div>
      </section>
      {!filtered && p.status === 'active' && (
        <section className="card">
          <h2>
            {t.forecast === null ? 'Prognose ved neste lønning' : kr(t.forecast) + ' igjen ved neste lønning'}
          </h2>
          <p>
            {t.forecast === null
              ? 'Registrer en fremtidig lønningsdato under Innstillinger for å se prognosen.'
              : 'Anslag frem til ' +
                formatDayFull(p.plannedPayday!) +
                ', basert på gjennomsnittlig daglig forbruk og allerede bokførte beløp.'}
          </p>
        </section>
      )}
      <section className="card chart">
        <h2>Utvikling over tid</h2>
        <p>
          {filtered ? 'Utvalgte føringer uten fast nettolønn' : 'Alle perioder til og med periode ' + p.index}{' '}
          · Trykk på diagrammet for beløp
        </p>
        <ResponsiveContainer width="100%" height={295}>
          <LineChart data={history} margin={{ left: 0, right: 15, top: 15 }}>
            <CartesianGrid vertical={false} stroke="rgb(var(--c-line))" />
            <XAxis dataKey="name" />
            <YAxis tickFormatter={(n) => formatOreCompact(n)} width={78} />
            <Tooltip contentStyle={tip} formatter={(n) => kr(Number(n))} />
            <Legend />
            {series.map((n, i) =>
              !focus || focus === n ? (
                <Line key={n} type="monotone" dataKey={n} stroke={colors[i]} strokeWidth={3} dot={{ r: 4 }} />
              ) : null,
            )}
          </LineChart>
        </ResponsiveContainer>
      </section>
      <section className="card chart">
        <h2>
          {guest ? 'Forbruk' : 'Plan og forbruk'} per {cat || child ? 'underkategori' : 'kategori'}
        </h2>
        <p>Velg en kategori for å se underkategoriene. Sparing og gjeld er utelatt.</p>
        {chart.length > 0 && (
          <ResponsiveContainer width="100%" height={Math.max(190, chart.length * 54 + 50)}>
            <BarChart layout="vertical" data={chart} margin={{ left: 6, right: 16, top: 12 }}>
              <XAxis type="number" tickFormatter={(n) => formatOreCompact(n)} />
              <YAxis type="category" width={110} dataKey="name" interval={0} />
              <Tooltip contentStyle={tip} formatter={(n) => kr(Number(n))} />
              <Legend />
              {!guest && <Bar dataKey="Plan" fill="#9aabdf" radius={4} />}
              <Bar dataKey="Forbruk" fill={colors[0]} radius={4} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </section>
      <section className="card">
        <h2>Største enkeltutgifter</h2>
        <EntryRows rows={expenses.slice(0, 5)} data={data} edit={edit} />
      </section>
    </>
  );
}
