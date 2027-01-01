import { useCallback, useEffect, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { formatDayFull, isoDateInTimeZone } from '@/lib/date';
import { formatOre } from '@/lib/money';
import { APPLE_PAY_PENDING_EVENT, applePayRequest, getApplePayToken, updateAppBadge, type ApplePayDraft } from './client';

export function PendingPayments({ onOpen }: { onOpen: (draft: ApplePayDraft) => void }) {
  const [token] = useState(getApplePayToken);
  const [drafts, setDrafts] = useState<ApplePayDraft[]>([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const localDate = (value: string) => {
    const norwayDate = isoDateInTimeZone(value);
    return norwayDate ? formatDayFull(norwayDate) : 'Ukjent dato';
  };

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const result = await applePayRequest<{ drafts: ApplePayDraft[] }>(token, 'list');
      setDrafts(result.drafts);
      setError('');
      updateAppBadge(result.drafts.length);
    } catch {
      setError('Ubekreftede betalinger kunne ikke lastes.');
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    const onChanged = () => void refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(APPLE_PAY_PENDING_EVENT, onChanged);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener(APPLE_PAY_PENDING_EVENT, onChanged); };
  }, [refresh, token]);

  const dismiss = async (draft: ApplePayDraft) => {
    setBusyId(draft.id);
    try {
      await applePayRequest(token, 'dismiss', { id: draft.id });
      await refresh();
    } catch {
      setError('Betalingsutkastet kunne ikke avvises.');
    } finally {
      setBusyId('');
    }
  };

  if (!token || (!drafts.length && !error)) return null;
  return (
    <section className="card" aria-labelledby="pending-payments-heading">
      <div className="row">
        <h2 id="pending-payments-heading" className="flex items-center gap-2"><BellRing className="h-4 w-4 text-accent" />Ubekreftede betalinger</h2>
        {drafts.length > 0 && <span className="badge">{drafts.length}</span>}
      </div>
      {error && <p className="mt-2 text-xs text-danger" role="alert">{error}</p>}
      {drafts.map((draft) => (
        <div key={draft.id} className="row listing gap-3">
          <button className="min-w-0 flex-1 text-left" onClick={() => onOpen(draft)}>
            <strong className="block truncate text-sm text-ink">{draft.merchant}{draft.is_simulated ? ' · Test' : ''}</strong>
            <small className="text-muted">{localDate(draft.occurred_at)}</small>
          </button>
          <button className="font-semibold tabular-nums text-ink" onClick={() => onOpen(draft)}>{formatOre(draft.amount_minor)}</button>
          <button className="soft !min-h-9 !px-2" disabled={busyId === draft.id} onClick={() => void dismiss(draft)} aria-label={'Avvis ' + draft.merchant} title="Avvis betaling">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </section>
  );
}
