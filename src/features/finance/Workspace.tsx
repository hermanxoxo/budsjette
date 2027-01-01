import { OpenStorage } from '@/lib/sync/open';
import { lazy, Suspense, useState, useEffect } from 'react';
import {
  LayoutDashboard,
  ChartPie,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Settings2,
  Plus,
  ChevronDown,
  WalletCards,
} from 'lucide-react';
import type { AppData, Transaction, BudgetPeriod } from '@/types';
import { useAppStore } from '@/state/AppStore';
import { useCloudSync } from '@/state/CloudSync';
import { sortPeriods, findActivePeriod } from '@/lib/periods';
import { isoDateInTimeZone, today } from '@/lib/date';
import { TransactionSheet } from '@/features/transactions/TransactionSheet';
import { Overview } from './Overview';
import { Plan } from './Plan';
import { Ledger } from './Ledger';
import { Manage } from './Manage';
import { periodText } from './model';
import { announcePendingPaymentsChanged, applePayRequest, getApplePayToken, updateAppBadge, type ApplePayDraft, type ApplePaySuggestion } from '@/features/applepay/client';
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
  const { saveError, adapter, flush } = useAppStore();
  const sync = useCloudSync();
  const guest = !!sharedEdit;
  const [selection, setSelection] = useState('');
  const [page, go] = useState(Math.max(0, paths.indexOf(location.hash.slice(2))));
  const [editor, setEditor] = useState<Editor>();
  const [paymentDraft, setPaymentDraft] = useState<{ draft: ApplePayDraft; suggestion: ApplePaySuggestion | null }>();
  const [applePayConfirmError, setApplePayConfirmError] = useState('');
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
  const confirmDraft = async (id: string, categoryId: string, subcategoryName: string | null) => {
    const token = getApplePayToken();
    if (!token) throw new Error('Apple Pay-tokenet mangler på denne enheten.');
    await applePayRequest(token, 'confirm', { id, categoryId, subcategoryName });
    const result = await applePayRequest<{ pending: number }>(token, 'status');
    updateAppBadge(result.pending);
    announcePendingPaymentsChanged();
    setApplePayConfirmError('');
    setPaymentDraft(undefined);
  };
  const openPaymentDraft = async (draft: ApplePayDraft) => {
    const token = getApplePayToken();
    if (!token) return;
    try {
      const result = await applePayRequest<{ draft: ApplePayDraft; suggestion: ApplePaySuggestion | null }>(token, 'get_draft', { id: draft.id });
      const existing = data.transactions.find((transaction) => transaction.sourceDraftId === draft.id);
      if (existing) {
        await flush();
        if (existing.categoryId) await confirmDraft(draft.id, existing.categoryId, existing.subcategoryName);
        return;
      }
      setPaymentDraft(result);
    } catch {
      // A draft can be dismissed or confirmed from another device while this screen is open.
    }
  };
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('applePayDraft');
    if (!id) return;
    history.replaceState(null, '', `${location.pathname}#/oversikt`);
    void openPaymentDraft({ id, merchant: '', card_label: null, amount_minor: 0, occurred_at: '', is_simulated: false, status: 'pending', created_at: '' });
  }, []);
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
  const status =
    guest || adapter instanceof OpenStorage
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
            {p && (
              <button className="primary add" aria-label="Registrer ny utgift" onClick={() => form()}>
                <Plus />
                <span>Ny føring</span>
              </button>
            )}
          </div>
        </header>
        {saveError && (
          <div className="card">
            <p role="alert">{saveError}</p>
            <button className="link" onClick={() => window.location.reload()}>
              Last inn lagret versjon
            </button>
          </div>
        )}
        {!guest && sync.error && <p role="alert">{sync.error}</p>}
        {applePayConfirmError && <p className="card text-sm text-danger" role="alert">{applePayConfirmError}</p>}
        {p && page === 0 && <Overview data={data} p={p} rows={rows} edit={edit} open={open} openPaymentDraft={(draft) => void openPaymentDraft(draft)} />}
        {p && page === 1 && (
          <Plan
            key={p.id}
            data={data}
            p={p}
            rows={rows}
            dirty={setDirty}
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
      {paymentDraft && p && (
        <TransactionSheet
          open
          onClose={() => setPaymentDraft(undefined)}
          defaultKind="expense"
          defaultDate={dateInLocalTime(paymentDraft.draft.occurred_at)}
          defaultCategoryId={data.categories.some((category) => category.id === paymentDraft.suggestion?.category_id && !category.archived)
            ? paymentDraft.suggestion?.category_id : undefined}
          defaultSubcategoryName={data.subcategories.some((subcategory) =>
            subcategory.categoryId === paymentDraft.suggestion?.category_id &&
            subcategory.name === paymentDraft.suggestion?.subcategory_name &&
            !subcategory.archived)
            ? paymentDraft.suggestion?.subcategory_name : null}
          initialAmountOre={paymentDraft.draft.amount_minor}
          initialNote={paymentDraft.draft.merchant}
          sourceDraftId={paymentDraft.draft.id}
          isSimulated={paymentDraft.draft.is_simulated}
          onSimulationClose={() => {
            const token = getApplePayToken();
            if (token) void applePayRequest<{ pending: number }>(token, 'dismiss', { id: paymentDraft.draft.id })
              .then((result) => { updateAppBadge(result.pending); announcePendingPaymentsChanged(); }).catch(() => undefined);
          }}
          onDraftSaved={(id, categoryId, subcategoryName) => {
            if (!categoryId) return;
            window.setTimeout(() => {
              void flush().then(() => confirmDraft(id, categoryId, subcategoryName)).catch(() => {
                setApplePayConfirmError('Apple Pay-bekreftelsen feilet. Kontroller Føringer før du prøver igjen; samme utkast kan ikke lagres dobbelt.');
              });
            }, 0);
          }}
        />
      )}
    </div>
  );
}

function dateInLocalTime(value: string): string {
  return isoDateInTimeZone(value) ?? today();
}
