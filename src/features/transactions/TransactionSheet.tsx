import { OpenStorage } from '@/lib/sync/open';
import { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, Banknote, Receipt, Star, Trash2 } from 'lucide-react';
import type { ISODate, Ore, Transaction, TransactionKind } from '@/types';
import { addDays, formatDay, formatRange, today } from '@/lib/date';
import { formatOre } from '@/lib/money';
import { findPeriodForDate } from '@/lib/periods';
import { suggestAmount } from '@/lib/suggestions';
import { useAppStore } from '@/state/AppStore';
import { Sheet, ConfirmDialog } from '@/ui/Sheet';
import { AmountInput, DateInput, QuickDates } from '@/ui/inputs';
import { Badge, Button, Field, Segmented, cx } from '@/ui/primitives';
import { useToast } from '@/ui/Toast';
import { CategoryPicker } from './CategoryPicker';
import { coreCategories } from '@/features/finance/model';

const KIND_OPTIONS: { value: TransactionKind; label: string; icon: typeof Receipt }[] = [
  { value: 'expense', label: 'Utgift', icon: Receipt },
  { value: 'income', label: 'Inntekt', icon: Banknote },
];

export interface TransactionSheetProps {
  open: boolean;
  onClose: () => void;
  /** Transaksjon som redigeres. Utelates ved ny registrering. */
  editing?: Transaction | null;
  duplicate?: Transaction;
  defaultKind?: TransactionKind;
  defaultCategoryId?: string | null;
  defaultSubcategoryName?: string | null;
  defaultDate?: ISODate;
  initialAmountOre?: Ore;
  initialNote?: string;
  sourceDraftId?: string;
  isSimulated?: boolean;
  onDraftSaved?: (draftId: string, categoryId: string | null, subcategoryName: string | null) => void;
  onSimulationClose?: () => void;
}

export function TransactionSheet({
  open,
  onClose,
  editing,
  duplicate,
  defaultKind = 'expense',
  defaultCategoryId,
  defaultSubcategoryName,
  defaultDate,
  initialAmountOre,
  initialNote,
  sourceDraftId,
  isSimulated = false,
  onDraftSaved,
  onSimulationClose,
}: TransactionSheetProps) {
  const { data, dispatch, adapter } = useAppStore();
  const toast = useToast();
  const ids = useId();

  const categories = useMemo(() => coreCategories(data), [data.categories]);
  const expenseCategories = useMemo(
    () => categories.filter((c) => !c.archived || editing?.categoryId === c.id),
    [categories, editing?.categoryId],
  );

  const [amountOre, setAmountOre] = useState<Ore | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subcategory, setSubcategory] = useState('');
  const [date, setDate] = useState<ISODate>(today());
  const [note, setNote] = useState('');
  const [sharedDescription, setSharedDescription] = useState('');
  const [sharedSubcategory, setSharedSubcategory] = useState('');
  const [kind, setKind] = useState<TransactionKind>(defaultKind);
  const [submitted, setSubmitted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  /* Fyll skjemaet når arket åpnes. */
  useEffect(() => {
    if (!open) return;
    setSubmitted(false);
    if (editing) {
      setAmountOre(editing.amountOre);
      setCategoryId(editing.categoryId);
      setSubcategory(editing.subcategoryName ?? '');
      setSharedSubcategory(editing.sharedSubcategory ?? '');
      setDate(editing.date);
      setNote(editing.note ?? '');
      setSharedDescription(editing.sharedDescription ?? '');
      setKind(editing.kind);
    } else {
      setAmountOre(duplicate?.amountOre ?? initialAmountOre ?? null);
      // Forhåndsvelg sist brukte kategori, men lås ingenting.
      setCategoryId(
        duplicate?.categoryId ??
          defaultCategoryId ??
            (expenseCategories.some((c) => c.id === data.settings.lastUsed?.categoryId)
            ? data.settings.lastUsed?.categoryId
            : null) ??
          null,
      );
      setSubcategory(duplicate?.subcategoryName ?? duplicate?.sharedSubcategory ?? defaultSubcategoryName ?? '');
      setDate(defaultDate ?? today());
      setNote(duplicate?.note ?? duplicate?.sharedDescription ?? initialNote ?? '');
      setKind(defaultKind);
    }
  }, [open, editing, duplicate, defaultCategoryId, defaultSubcategoryName, defaultDate, defaultKind, initialAmountOre, initialNote, data.settings.lastUsed, expenseCategories]);

  const selectedCategory = categories.find((c) => c.id === categoryId);

  /* Transaksjonstypen følger kategorien til brukeren eventuelt overstyrer den. */
  useEffect(() => {
    if (kind === 'income') return;
    if (!selectedCategory) return;
    setKind(selectedCategory.kind);
  }, [selectedCategory, kind]);

  const suggestedAmountOre = useMemo(
    () => (editing ? null : suggestAmount(data.transactions, categoryId, subcategory)),
    [data.transactions, categoryId, subcategory, editing],
  );

  const targetPeriod = findPeriodForDate(data.periods, date);
  const needsCategory = kind === 'expense' || kind === 'saving' || kind === 'debt';

  const amountError =
    submitted && (amountOre === null || amountOre <= 0)
      ? 'Skriv inn et beløp større enn 0.'
      : submitted && amountOre !== null && amountOre > 100_000_000
        ? 'Beløpet virker urimelig stort. Sjekk at det stemmer.'
        : undefined;
  const categoryError = submitted && needsCategory && !categoryId ? 'Velg en hovedkategori.' : undefined;

  const canSave =
    !!targetPeriod && amountOre !== null && amountOre > 0 && (!needsCategory || Boolean(categoryId));

  const handleSave = () => {
    setSubmitted(true);
    if (isSimulated) {
      toast.success('Simulering lukket. Ingen føring ble lagret.');
      onSimulationClose?.();
      onClose();
      return;
    }
    if (!canSave || amountOre === null) return;

    if (!data.periods.length) {
      toast.error('Du må starte en lønnsperiode før du kan registrere.');
      return;
    }

    const payload = {
      kind,
      amountOre,
      categoryId: needsCategory ? categoryId : (categoryId ?? null),
      subcategoryName: subcategory.trim() || null,
      date,
      note: note.trim(),
      sourceDraftId,
    };

    if (editing) {
      dispatch({
        type: 'updateTransaction',
        id: editing.id,
        patch: {
          ...payload,
          ...(editing.sharedDescription !== undefined ? { sharedDescription: sharedDescription.trim() } : {}),
          ...(editing.sharedSubcategory !== undefined ? { sharedSubcategory: sharedSubcategory.trim() } : {}),
        },
      });
      toast.success('Endringene er lagret.');
    } else {
      dispatch({ type: 'addTransaction', input: payload });
      toast.success(`${formatOre(amountOre)} registrert.`);
      if (sourceDraftId) onDraftSaved?.(sourceDraftId, categoryId, subcategory.trim() || null);
    }
    onClose();
  };

  const handleDelete = () => {
    if (!editing) return;
    const removed = editing;
    dispatch({ type: 'deleteTransaction', id: removed.id });
    setConfirmDelete(false);
    onClose();
    toast.show('Transaksjonen er slettet.', {
      tone: 'success',
      action: {
        label: 'Angre',
        onClick: () =>
          dispatch({
            type: 'addTransaction',
            input: {
              kind: removed.kind,
              amountOre: removed.amountOre,
              categoryId: removed.categoryId,
              subcategoryName: removed.subcategoryName,
              date: removed.date,
              note: removed.note,
              sharedDescription: removed.sharedDescription,
              sharedSubcategory: removed.sharedSubcategory,
            },
          }),
      },
    });
  };

  const saveAsFavorite = () => {
    if (!amountOre && !subcategory.trim()) return;
    dispatch({
      type: 'addFavorite',
      favorite: {
        label: subcategory.trim() || selectedCategory?.name || 'Favoritt',
        amountOre: amountOre ?? null,
        kind,
        categoryId,
        subcategoryName: subcategory.trim() || null,
      },
    });
    toast.success('Lagt til som favoritt.');
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={editing ? 'Rediger registrering' : isSimulated ? 'Simulert Apple Pay-kjøp' : 'Ny registrering'}
        description={
          isSimulated
            ? 'Testdata – Lagre lukker testen uten å påvirke budsjettet.'
            : targetPeriod
            ? `Føres på periode ${targetPeriod.index} · ${targetPeriod.startDate.split('-').reverse().join('.')}`
            : 'Datoen ligger utenfor lønnsperiodene dine'
        }
        footer={
          <div className="flex gap-2">
            {editing && (
              <Button
                variant="secondary"
                size="lg"
                icon={Trash2}
                aria-label="Slett transaksjon"
                onClick={() => setConfirmDelete(true)}
                className="!px-4 text-danger"
              >
                <span className="sr-only sm:not-sr-only">Slett</span>
              </Button>
            )}
            <Button size="lg" fullWidth onClick={handleSave} disabled={!isSimulated && submitted && !canSave}>
              {editing ? 'Lagre endringer' : isSimulated ? 'Lukk simulering' : 'Lagre'}
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          <Field label="Type">
            <Segmented
              options={KIND_OPTIONS.map((o) => ({ value: o.value, label: o.label, icon: o.icon }))}
              value={kind === 'income' ? 'income' : 'expense'}
              onChange={(value) => {
                if (value === 'income') {
                  setKind('income');
                  setCategoryId(null);
                  setSubcategory('');
                } else {
                  setKind('expense');
                  if (!expenseCategories.some((c) => c.id === categoryId)) {
                    setCategoryId(null);
                    setSubcategory('');
                  }
                }
              }}
              size="sm"
              label="Type registrering"
            />
          </Field>

          {/* Beløp */}
          <div>
            <div
              className={cx(
                'rounded-2xl border px-4 py-5 transition',
                amountError ? 'border-danger/50 bg-danger/5' : 'border-line bg-surface2',
              )}
            >
              <AmountInput
                id={`${ids}-amount`}
                valueOre={amountOre}
                onChange={(ore) => setAmountOre(ore)}
                autoFocus={!editing}
                error={Boolean(amountError)}
                aria-label="Beløp i kroner"
              />
            </div>
            {amountError && (
              <p className="mt-1.5 text-xs text-danger" role="alert">
                {amountError}
              </p>
            )}
            {!amountError && suggestedAmountOre && amountOre === null && (
              <button
                type="button"
                onClick={() => setAmountOre(suggestedAmountOre)}
                className="mt-2 w-full rounded-xl bg-accent/8 px-3 py-2 text-xs text-accent transition active:scale-[0.99]"
              >
                Du pleier å bruke {formatOre(suggestedAmountOre)} her – trykk for å fylle inn
              </button>
            )}
          </div>

          {/* Favoritter */}
          {!editing && data.favorites.length > 0 && (
            <div>
              <p className="label-base">Hurtigvalg</p>
              <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
                {data.favorites.map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => {
                      if (fav.amountOre) setAmountOre(fav.amountOre);
                      setCategoryId(fav.categoryId);
                      setSubcategory(fav.subcategoryName ?? '');
                      setKind(fav.kind);
                    }}
                    className="chip shrink-0"
                  >
                    <Star className="h-3.5 w-3.5 text-warning" aria-hidden />
                    {fav.label}
                    {fav.amountOre ? (
                      <span className="text-faint">{formatOre(fav.amountOre, { unit: false })}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Type */}
          {/* Hovedkategori */}
          {needsCategory && <Field label="Hovedkategori" error={categoryError}>
            <CategoryPicker
              categories={expenseCategories}
              value={categoryId}
              onChange={(id) => {
                if (categoryId !== id) setSubcategory('');
                setCategoryId(id);
                if (id) {
                  const category = categories.find((c) => c.id === id);
                  if (category) setKind(category.kind);
                }
              }}
            />
          </Field>}

          {/* Underkategori */}
      {needsCategory && categoryId && (
        <Field label="Underkategori (valgfritt)" htmlFor={`${ids}-sub`}>
          <SubcategorySelect subcategories={data.subcategories} categoryId={categoryId}
            value={subcategory} onChange={setSubcategory}/>
        </Field>
      )}

          {/* Dato */}
          <Field label="Dato" htmlFor={`${ids}-date`}>
            <div className="space-y-2">
              <QuickDates
                value={date}
                onChange={setDate}
                options={[
                  { label: 'I dag', date: today() },
                  { label: 'I går', date: addDays(today(), -1) },
                  { label: formatDay(addDays(today(), -2)), date: addDays(today(), -2) },
                ]}
              />
              <DateInput id={`${ids}-date`} value={date} onChange={setDate} label="Dato" />
            </div>
          </Field>

          {targetPeriod?.status === 'closed' && (
            <div className="flex gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-ink">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              <p>
                Datoen hører til en avsluttet periode (
                {formatRange(targetPeriod.startDate, targetPeriod.endDate)}). Registreringen blir lagt til der
                og endrer historikken for den perioden.
              </p>
            </div>
          )}
          {!targetPeriod && data.periods.length > 0 && (
            <div className="flex gap-2.5 rounded-xl border border-line bg-surface2 p-3 text-xs text-muted">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              <p>Datoen ligger utenfor periodene dine. Velg en dato innenfor en periode.</p>
            </div>
          )}

          {/* Notat */}
          {editing?.sharedSubcategory !== undefined && (
            <Field label="Offentlig underkategori" htmlFor={`${ids}-public-sub`}>
              <input
                id={`${ids}-public-sub`}
                className="w-full rounded-xl bg-surface2 p-3"
                maxLength={70}
                value={sharedSubcategory}
                onChange={(e) => setSharedSubcategory(e.target.value)}
              />
            </Field>
          )}
          {editing?.sharedDescription !== undefined && (
            <Field label="Beskrivelse" htmlFor={`${ids}-shared`}>
              <input
                id={`${ids}-shared`}
                className="w-full rounded-xl bg-surface2 p-3"
                maxLength={200}
                value={sharedDescription}
                onChange={(e) => setSharedDescription(e.target.value)}
              />
            </Field>
          )}
          <Field
            label={
              adapter instanceof OpenStorage
                ? 'Beskrivelse (valgfritt)'
                : 'Beskrivelse (valgfritt)'
            }
            htmlFor={`${ids}-note`}
          >
            <textarea
              id={`${ids}-note`}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={280}
              placeholder="F.eks. «ukehandel» eller «delt med Kari»"
              className="input-base resize-none"
            />
          </Field>

          {!editing && (amountOre || subcategory.trim()) && (
            <button
              type="button"
              onClick={saveAsFavorite}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line py-2.5 text-xs text-muted transition hover:text-ink"
            >
              <Star className="h-3.5 w-3.5" aria-hidden />
              Lagre som favoritt for raskere registrering
            </button>
          )}

          {editing && (
            <p className="text-center text-[0.7rem] text-faint">
              Registrert {formatDay(editing.createdAt.slice(0, 10))}
              {editing.recurringId ? ' · fra fast utgift' : ''}
            </p>
          )}
        </div>
      </Sheet>

      <ConfirmDialog
        open={confirmDelete}
        title="Slette registreringen?"
        message={
          editing ? (
            <>
              {formatOre(editing.amountOre)} · {editing.subcategoryName ?? 'uten underkategori'} ·{' '}
              {formatDay(editing.date)}. Du kan angre rett etterpå.
            </>
          ) : undefined
        }
        confirmLabel="Slett"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

function SubcategorySelect({subcategories,categoryId,value,onChange}:{
 subcategories:import('@/types').Subcategory[];categoryId:string;value:string;onChange:(value:string)=>void
}){
 const options=[...new Map(subcategories.filter(s=>s.categoryId===categoryId&&(!s.archived||s.name.trim().toLocaleLowerCase('nb')===value.trim().toLocaleLowerCase('nb'))).map(s=>[s.name.trim().toLocaleLowerCase('nb'),s.name])).values()];
 const selected=options.some(name=>name.toLocaleLowerCase('nb')===value.trim().toLocaleLowerCase('nb'))?value:'';
 return <select aria-label="Underkategori" value={selected} onChange={event=>onChange(event.target.value)}
   className="input-base h-12 w-full">
   <option value="">Velg underkategori</option>
   {options.map(name=><option key={name} value={name}>{name}</option>)}
 </select>
}

/** Liten etikett som viser transaksjonstype der det er relevant. */
export function KindBadge({ kind }: { kind: TransactionKind }) {
  if (kind === 'expense') return null;
  const map = {
    saving: { label: 'Sparing', tone: 'positive' as const },
    debt: { label: 'Gjeld', tone: 'warning' as const },
    income: { label: 'Inntekt', tone: 'accent' as const },
    adjustment: { label: 'Justering', tone: 'neutral' as const },
  };
  const item = map[kind as keyof typeof map];
  return <Badge tone={item.tone}>{item.label}</Badge>;
}
