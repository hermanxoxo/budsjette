import { lazy, Suspense, useState, useEffect } from 'react';
import {
  LayoutDashboard,
  ChartPie,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Settings2,
  Plus,
  ChevronDown,
  Moon,
  Sun,
  WalletCards,
} from 'lucide-react';
import type { AppData, Transaction, BudgetPeriod } from '@/types';
import { useAppStore } from '@/state/AppStore';
import { useCloudSync } from '@/state/CloudSync';
import { sortPeriods, findActivePeriod } from '@/lib/periods';
import { today } from '@/lib/date';
import { TransactionSheet } from '@/features/transactions/TransactionSheet';
import { Overview } from './Overview';
import { Plan } from './Plan';
import { Ledger } from './Ledger';
import { Manage } from './Manage';
import { periodText } from './model';
import './finance.css';

const Insights = lazy(() => import('./Insights'));
const tabs = ['Oversikt', 'Budsjett', 'Føringer', 'Innsikt', 'Innstillinger'];
const paths = ['oversikt', 'budsjett', 'historikk', 'analyse', 'innstillinger'];
const icons = [LayoutDashboard, ChartPie, ArrowLeftRight, ChartNoAxesCombined, Settings2];
export interface Editor {
  period: BudgetPeriod;
  entry?: Transaction;
  duplicate?: Transaction;
  salary?: boolean;
}
export function Workspace({ data, sharedEdit }: { data: AppData; sharedEdit?: (form: Editor) => void }) {
  const { resolvedTheme, setTheme, saveError } = useAppStore();
  const sync = useCloudSync();
  const guest = !!sharedEdit;
  const [selection, setSelection] = useState('');
  const [page, go] = useState(Math.max(0, paths.indexOf(location.hash.slice(2))));
  const [editor, setEditor] = useState<Editor>();
  const [dirty, setDirty] = useState(false);
  const periods = sortPeriods(data.periods).reverse();
  const p = periods.find((x) => x.id === selection) ?? findActivePeriod(periods) ?? periods[0];
  const rows = data.transactions
    .filter((t) => t.periodId === p?.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  function open(i: number, id?: string) {
    if (dirty && (i !== page || id !== undefined) && !window.confirm('Forkaste budsjettendringene?')) return;
    if (i !== page || id !== undefined) setDirty(false);
    if (id !== undefined) setSelection(id);
    go(i);
    history.replaceState(null, '', '#/' + paths[i]);
    document.documentElement.scrollTop = 0;
  }
  function form(options: Partial<Editor> = {}) {
    const period = periods.find((x) => x.id === options.entry?.periodId) ?? p;
    if (!period) {
      open(4);
      return;
    }
    const args = { period, ...options };
    if (sharedEdit) sharedEdit(args);
    else setEditor(args);
  }
  const edit = (entry: Transaction) => form({ entry });
  useEffect(() => {
    if (p && location.hash === '#/ny') {
      form();
      history.replaceState(null, '', '#/oversikt');
    }
  }, [p?.id]);
  useEffect(() => {
    if (!dirty) return;
    const prevent = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);
  const current = p ? page : 4;
  const status = guest
    ? 'Fellesbudsjett'
    : sync.email
      ? sync.status === 'synced'
        ? 'Synkronisert'
        : sync.status === 'error'
          ? 'Synkfeil'
          : sync.status === 'offline'
            ? 'Frakoblet'
            : 'Synkroniserer …'
      : 'På denne enheten';
  return (
    <div className="finance shell">
      <aside>
        <div className="brand">
          <WalletCards />
          Budsjette
        </div>
        <nav aria-label="Hovedmeny">
          {tabs.map((label, i) => {
            const Icon = icons[i];
            return (
              <button key={label} aria-current={current === i ? 'page' : undefined} onClick={() => open(i)}>
                <Icon />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
        <div className="sidefoot">
          <i />
          {status}
        </div>
      </aside>
      <main>
        <header>
          <div>
            <h1>{current === 0 ? 'Min økonomi' : tabs[current]}</h1>
            {p && (
              <label className="period">
                <span>{periodText(p)}</span>
                <ChevronDown />
                <select aria-label="Lønnsperiode" value={p.id} onChange={(e) => open(page, e.target.value)}>
                  {periods.map((a) => (
                    <option key={a.id} value={a.id}>
                      {periodText(a)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="actions">
            <button
              className="theme"
              aria-label="Bytt tema"
              onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
            >
              {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
            </button>
            {p && (
              <button className="primary add" aria-label="Registrer ny utgift" onClick={() => form()}>
                <Plus />
                <span>Ny føring</span>
              </button>
            )}
          </div>
        </header>
        {saveError && <p role="alert">{saveError}</p>}
        {!guest && sync.error && <p role="alert">{sync.error}</p>}
        {p && page === 0 && <Overview data={data} p={p} rows={rows} edit={edit} open={open} guest={guest} />}
        {p && page === 1 && (
          <Plan
            key={p.id}
            data={data}
            p={p}
            rows={rows}
            dirty={setDirty}
            guest={guest}
            login={() => open(4)}
          />
        )}
        {p && page === 2 && (
          <Ledger key={p.id} data={data} p={p} edit={edit} copy={(duplicate) => form({ duplicate })} />
        )}
        {p && page === 3 && (
          <Suspense fallback={<p>Henter diagrammene …</p>}>
            <Insights data={data} p={p} guest={guest} edit={edit} />
          </Suspense>
        )}
        {current === 4 && (
          <Manage
            data={data}
            guest={guest}
            p={p}
            select={(id) => open(0, id)}
            salary={() => form({ salary: true })}
          />
        )}
      </main>
      {editor && (
        <TransactionSheet
          open
          onClose={() => setEditor(undefined)}
          editing={editor.entry}
          duplicate={editor.duplicate}
          defaultKind={editor.duplicate?.kind}
          defaultDate={
            editor.period.status === 'active'
              ? today() < editor.period.startDate
                ? editor.period.startDate
                : today()
              : editor.period.endDate
          }
        />
      )}
    </div>
  );
}
