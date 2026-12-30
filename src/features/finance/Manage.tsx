import { OpenStorage } from '@/lib/sync/open';
import { buildExport, downloadTextFile, exportFileName } from '@/lib/transfer';
import { useState } from 'react';
import { CalendarPlus, ChevronRight, Plus, Repeat2 } from 'lucide-react';
import type { AppData, BudgetCategory, BudgetPeriod, RecurringTransaction } from '@/types';
import { formatDayFull, today, addDays } from '@/lib/date';
import { formatOre, parseAmountToOre } from '@/lib/money';
import { coreCategories } from './model';
import { iconFor } from '@/lib/icons';
import { findActivePeriod, sortPeriods } from '@/lib/periods';
import { pendingOccurrences, intervalLabel } from '@/lib/recurring';
import { useAppStore } from '@/state/AppStore';
import { useCloudSync } from '@/state/CloudSync';
import { Sheet } from '@/ui/Sheet';
import { CategorySheet } from '@/features/budget/CategorySheet';
import { RecurringSheet } from '@/features/budget/RecurringSheet';
import { SettingsSheet } from '@/features/settings/Settings';
import { SyncPanel } from '@/features/settings/SyncPanel';
import { periodText } from './model';

function PeriodForm({
  p,
  data,
  done,
  close,
}: {
  p?: BudgetPeriod;
  data: AppData;
  done: () => void;
  close: () => void;
}) {
  const { dispatch } = useAppStore();
  const active = findActivePeriod(data.periods);
  const sorted = sortPeriods(data.periods);
  const index = p ? sorted.findIndex((x) => x.id === p.id) : sorted.length;
  const before = sorted[index - 1],
    after = sorted[index + 1];
  const earliest = data.transactions.map((t) => t.date).sort()[0];
  const [start, setStart] = useState(
    p?.startDate ?? (active && active.startDate >= today() ? addDays(active.startDate, 1) : today()),
  );
  const [pay, setPay] = useState(p?.plannedPayday ?? '');
  const [salary, setSalary] = useState(String((p?.netSalaryOre ?? active?.netSalaryOre ?? 0) / 100));
  const [copy, setCopy] = useState(true);
  const ore = parseAmountToOre(salary);
  const invalid =
    !start ||
    ore === null ||
    ore < 0 ||
    ore > 99999999999 ||
    !!(before && start <= before.startDate) ||
    !!(after && start >= after.startDate) ||
    !!(!before && earliest && start > earliest) ||
    !!(!after && pay && pay <= start);
  return (
    <Sheet open title={p ? 'Rediger periode ' + p.index : 'Ny lønnsperiode'} onClose={close}>
      <form
        className="finance form"
        onSubmit={(e) => {
          e.preventDefault();
          if (invalid || ore === null) return;
          if (p)
            dispatch({
              type: 'setPeriodStartDate',
              periodId: p.id,
              startDate: start,
              salary: ore,
              plannedPayday: after ? undefined : pay || undefined,
            });
          else
            dispatch({
              type: 'startNewPeriod',
              input: {
                startDate: start,
                netSalaryOre: ore,
                allocations: copy && active ? structuredClone(active.allocations) : [],
                plannedPayday: pay || undefined,
              },
            });
          done();
        }}
      >
        <label>
          Startdato
          <input
            type="date"
            required
            value={start}
            onChange={(e) => setStart(e.target.value)}
            min={before ? addDays(before.startDate, 1) : undefined}
            max={after ? addDays(after.startDate, -1) : undefined}
          />
        </label>
        {before && start && (
          <p>
            Periode {before.index} avsluttes {formatDayFull(addDays(start, -1))}. Føringer følger datoen sin.
          </p>
        )}
        <label>
          Nettolønn i kroner
          <input required inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} />
        </label>
        {!after && (
          <>
            <label>
              Neste lønningsdato (valgfritt)
              <input type="date" value={pay} onChange={(e) => setPay(e.target.value)} />
            </label>
            <p>Brukes bare til prognoser. Du starter selv neste periode.</p>
          </>
        )}
        {!p && active && (
          <label className="row">
            <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
            Kopier budsjettet fra periode {active.index}
          </label>
        )}
        {invalid && (
          <p className="bad">Kontroller lønn og datoer. Ingen føringer kan ligge før første periode.</p>
        )}
        <button className="primary" disabled={invalid}>
          {p ? 'Lagre periode' : 'Opprett periode ' + ((active?.index ?? 0) + 1)}
        </button>
      </form>
    </Sheet>
  );
}

export function Manage({
  data,
  p,
  guest,
  select,
  salary,
}: {
  data: AppData;
  p?: BudgetPeriod;
  guest: boolean;
  select: (id: string) => void;
  salary: () => void;
}) {
  const { dispatch, setTheme, resolvedTheme, adapter } = useAppStore();
  const sync = useCloudSync();
  const [period, setPeriod] = useState<BudgetPeriod | null>();
  const [cat, setCat] = useState<BudgetCategory | null>();
  const [rule, setRule] = useState<RecurringTransaction | null>();
  const [settings, show] = useState(false);
  const due = pendingOccurrences(data.recurring, data.transactions).filter((o) =>
    data.periods.some((p) => p.startDate <= o.dueDate),
  );
  return (
    <>
      <section className="card">
        <div className="row">
          <h2>Perioder</h2>
          {!guest && (
            <button className="primary" onClick={() => setPeriod(null)}>
              <CalendarPlus />
              Ny periode
            </button>
          )}
        </div>
        {sortPeriods(data.periods)
          .reverse()
          .map((item) => (
            <div key={item.id} className="row listing">
              <button className="text-left" onClick={() => select(item.id)}>
                {periodText(item)}
              </button>
              {!guest && (
                <button className="link" onClick={() => setPeriod(item)}>
                  Rediger
                </button>
              )}
            </div>
          ))}
        {guest && (
          <button className="soft" onClick={salary}>
            Endre nettolønn for periode {p?.index}
          </button>
        )}
      </section>
      <section className="card">
        <h2>Apple Pay og varsler</h2>
        <p className="mt-2 text-sm text-muted">
          Apple Pay-proben er aktiv. Testen viser om Snarveier sender beløp, butikknavn og dato.
          Den lagrer ingen betalinger og sender ikke pushvarsel.
        </p>
        <a
          className="soft mt-3 inline-flex min-h-10 items-center"
          href="https://github.com/hermanxoxo/budsjette/blob/main/supabase/apple-pay-probe.md"
          target="_blank"
          rel="noreferrer"
        >
          Oppsett på iPhone
        </a>
      </section>
      {adapter instanceof OpenStorage ? (
        <section className="card">
          <h2>Åpent fellesbudsjett</h2>
          <p>
            Alle med lenken kan se, endre og slette føringer, justere budsjettet og administrere perioder og
            kategorier. Nye beskrivelser er offentlige.
          </p>
          <button
            className="soft"
            onClick={() =>
              downloadTextFile(
                exportFileName('json'),
                JSON.stringify(buildExport(data), null, 2),
                'application/json',
              )
            }
          >
            Last ned budsjettet
          </button>
        </section>
      ) : (
        <section className="card">
          <h2>Konto og brukere</h2>
          <p>
            {guest
              ? 'Alle med lenken kan endre føringer og lønn. Logg inn som eier for å administrere perioder, planer, faste utgifter og kategorier.'
              : sync.configured
                ? 'Føringer og nettolønn er delt. Private notater deles ikke.'
                : 'Budsjettet lagres på denne enheten.'}
          </p>
          {sync.configured && <SyncPanel compact />}
          {!guest && (
            <button className="soft mt-3" onClick={() => show(true)}>
              Konto, sikkerhetskopi og import
            </button>
          )}
        </section>
      )}
      <section className="card row">
        <h2>Utseende</h2>
        <button className="soft" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>
          {resolvedTheme === 'dark' ? 'Lys modus' : 'Mørk modus'}
        </button>
      </section>
      {!guest && (
        <>
          <section className="card">
            <div className="row">
              <h2>Faste utgifter</h2>
              <button className="soft" onClick={() => setRule(null)}>
                <Repeat2 />
                Ny fast utgift
              </button>
            </div>
            {data.recurring.map((r) => (
              <button key={r.id} className="row listing" onClick={() => setRule(r)}>
                <span>
                  {r.name}
                  <small>
                    {intervalLabel(r.interval)} ·{' '}
                    {r.active ? (r.autoPost ? 'Automatisk' : 'Manuelt') : 'Pauset'}
                  </small>
                </span>
                {formatOre(r.amountOre)}
              </button>
            ))}
            {due.map(({ key, rule: r, dueDate }) => (
              <div key={key} className="row listing">
                <span>
                  {r.name} · {formatDayFull(dueDate)}
                </span>
                <button
                  className="link"
                  onClick={() =>
                    dispatch({
                      type: 'addTransactions',
                      inputs: [{ ...r, date: dueDate, recurringId: r.id, occurrenceKey: key }],
                    })
                  }
                >
                  Bokfør
                </button>
                <button
                  className="link"
                  onClick={() => dispatch({ type: 'skipOccurrence', recurringId: r.id, occurrenceKey: key })}
                >
                  Hopp over
                </button>
              </div>
            ))}
          </section>
          <section className="card">
            <div className="row">
              <h2>Kategorier</h2>
              <button onClick={() => setCat(null)} className="soft">
                <Plus />
                Ny kategori
              </button>
            </div>
            {coreCategories(data).map((c) => {
              const Icon = iconFor(c.icon);
              return (
                <button key={c.id} className="row listing" onClick={() => setCat(c)}>
                  <Icon />
                  <span className="fill">
                    {c.name}
                    {c.archived ? ' · Arkivert' : ''}
                  </span>
                  <small>
                    {data.subcategories.filter((s) => s.categoryId === c.id && !s.archived).length}{' '}
                    underkategorier
                  </small>
                  <ChevronRight />
                </button>
              );
            })}
          </section>
          {period !== undefined && (
            <PeriodForm
              p={period ?? undefined}
              data={data}
              close={() => setPeriod(undefined)}
              done={() => {
                select(period?.id ?? '');
                setPeriod(undefined);
              }}
            />
          )}
          <CategorySheet open={cat !== undefined} editing={cat} onClose={() => setCat(undefined)} />
          <RecurringSheet open={rule !== undefined} editing={rule} onClose={() => setRule(undefined)} />
          <SettingsSheet open={settings} onClose={() => show(false)} />
        </>
      )}
    </>
  );
}
