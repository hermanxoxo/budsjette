import { useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { AppData, Transaction, BudgetPeriod } from '@/types';
import { signedAmount } from '@/lib/calc';
import { formatOre as kr } from '@/lib/money';
import { coreCategories, csv, description, displayName, kinds, sub } from './model';
import { EntryRows } from './Overview';

export function Filters({
  data,
  cat,
  child,
  change,
}: {
  data: AppData;
  cat: string;
  child: string;
  change: (c: string, s: string) => void;
}) {
  const names = new Set(
    data.transactions
      .filter((t) => !cat || t.categoryId === cat)
      .map(sub)
      .filter(Boolean),
  );
  return (
    <>
      <select aria-label="Kategori" value={cat} onChange={(e) => change(e.target.value, '')}>
        <option value="">Alle kategorier</option>
        {coreCategories(data).map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <select aria-label="Underkategori" value={child} onChange={(e) => change(cat, e.target.value)}>
        <option value="">Alle underkategorier</option>
        {[...names]
          .sort((a, b) => a.localeCompare(b, 'nb'))
          .map((s) => (
            <option key={s}>{s}</option>
          ))}
      </select>
    </>
  );
}

export function Ledger({
  data,
  p,
  edit,
  copy,
}: {
  data: AppData;
  p: BudgetPeriod;
  edit: (t: Transaction) => void;
  copy: (t: Transaction) => void;
}) {
  const [term, q] = useState(''),
    [cat, c] = useState(''),
    [child, s] = useState(''),
    [start, a] = useState(''),
    [end, b] = useState(''),
    [sort, order] = useState('new'),
    [all, setAll] = useState(false);
  const rows = data.transactions
    .filter(
      (t) =>
        (all || t.periodId === p.id) &&
        (!cat || t.categoryId === cat) &&
        (!child || sub(t) === child) &&
        t.date >= start &&
        (!end || t.date <= end) &&
        [displayName(t, data.categories), description(t), sub(t), t.date, kinds[t.kind], t.amountOre / 100]
          .join(' ')
          .toLowerCase()
          .includes(term.toLowerCase().trim()),
    )
    .sort((a, b) =>
      sort === 'amount'
        ? b.amountOre - a.amountOre
        : sort === 'old'
          ? a.date.localeCompare(b.date)
          : b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
    );
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv(rows, data)], { type: 'text/csv;charset=utf-8' }));
    link.download = 'budsjette-' + (all ? 'alle' : p.index) + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <>
      <section className="card filters">
        <label className="search">
          <Search />
          <input
            type="search"
            placeholder="Søk etter føringer"
            aria-label="Søk etter føringer"
            value={term}
            onChange={(e) => q(e.target.value)}
          />
        </label>
        <select
          aria-label="Velg periodeutvalg"
          value={all ? 'all' : 'current'}
          onChange={(e) => setAll(e.target.value === 'all')}
        >
          <option value="current">Periode {p.index}</option>
          <option value="all">Alle perioder</option>
        </select>
        <Filters
          data={data}
          cat={cat}
          child={child}
          change={(v, w) => {
            c(v);
            s(w);
          }}
        />
        <label>
          Fra dato
          <input type="date" value={start} onChange={(e) => a(e.target.value)} />
        </label>
        <label>
          Til dato
          <input type="date" value={end} onChange={(e) => b(e.target.value)} />
        </label>
        <select aria-label="Sortering" value={sort} onChange={(e) => order(e.target.value)}>
          <option value="new">Nyeste først</option>
          <option value="old">Eldste først</option>
          <option value="amount">Største beløp</option>
        </select>
        <button className="soft" onClick={download}>
          <Download />
          Eksporter CSV
        </button>
      </section>
      <section className="card">
        <div className="row">
          <h2>{rows.length} føringer</h2>
          <b>{kr(rows.reduce((n, t) => n + signedAmount(t), 0))}</b>
        </div>
        <EntryRows data={data} rows={rows} edit={edit} copy={copy} />
      </section>
    </>
  );
}
