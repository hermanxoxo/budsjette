import { useEffect, useState } from 'react';
import { BellRing, CircleCheck, KeyRound, LoaderCircle, Send, ShieldCheck, Smartphone } from 'lucide-react';
import { applePayPublicKey, applePayRequest, getApplePayToken, saveApplePayToken, applicationServerKey, type ApplePayDiagnostics } from './client';

interface Status { enabled: boolean; subscriptions: number; pending: number; diagnostics: ApplePayDiagnostics | null }

function timeLabel(value: string | null): string {
  if (!value) return '–';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '–';
  return new Intl.DateTimeFormat('nb-NO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Oslo' }).format(date);
}

function statusLabel(status: string | null): string {
  const labels: Record<string, string> = {
    accepted: 'Mottatt – utkast opprettet',
    duplicate: 'Mulig duplikat – eksisterende utkast beholdt',
    rejected: 'Forespørselen ble avvist',
    disabled: 'Innlesing var slått av',
    simulated: 'Simulert betaling mottatt',
    push_failed: 'Utkast opprettet – push forsøkes på nytt',
    sent: 'Sendt',
    partial: 'Delvis sendt – nytt forsøk planlagt',
    failed: 'Kunne ikke sendes – nytt forsøk planlagt',
    queued: 'Venter på pushforsøk',
    sending: 'Push sendes',
  };
  return status ? labels[status] ?? status : 'Ingen forespørsel registrert';
}

function errorLabel(code: string | null): string {
  const labels: Record<string, string> = {
    merchant_missing: 'Butikknavn manglet', merchant_invalid: 'Butikknavnet kunne ikke brukes',
    amount_missing: 'Beløp manglet', invalid_amount: 'Beløpet kunne ikke tolkes',
    unsupported_currency: 'Valuta støttes ikke', invalid_date: 'Dato eller tidssone var ugyldig',
    invalid_json: 'JSON-formatet var ugyldig', integration_disabled: 'Apple Pay-innlesing var slått av',
    no_push_subscription: 'Ingen push-enhet var registrert', push_delivery_failed: 'Push-tjenesten avviste varselet',
    push_service_error: 'Push-tjenesten svarte ikke', internal_error: 'Intern feil',
  };
  return code ? labels[code] ?? code : 'Ingen';
}

function noticeLabel(code: string | null): string {
  const labels: Record<string, string> = {
    currency_assumed_nok: 'Wallet sendte ikke valuta; beløpet ble tolket som NOK',
    date_from_server_time: 'Dato manglet; mottakstid ble brukt',
  };
  return code ? labels[code] ?? code : 'Ingen';
}

export function ApplePaySettings() {
  const [token, setToken] = useState(getApplePayToken);
  const [draftToken, setDraftToken] = useState(getApplePayToken);
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = async (current = token) => {
    if (!current) { setStatus(null); return; }
    const next = await applePayRequest<Status>(current, 'status');
    setStatus(next);
  };

  useEffect(() => {
    if (!token) return;
    void refresh(token).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Kunne ikke lese integrasjonen.'));
  }, [token]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('');
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Noe gikk galt.'); }
    finally { setBusy(false); }
  };

  const enablePush = () => run(async () => {
    if (!token) throw new Error('Lagre integrasjonstokenet først.');
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      throw new Error('Denne nettleseren støtter ikke PWA-varsler.');
    }
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isIOS && !standalone) throw new Error('Legg Budsjette til Hjem-skjermen og åpne appikonet før du aktiverer varsler.');
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Varslingstillatelse ble ikke gitt.');
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const publicKey = await applePayPublicKey();
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) as BufferSource });
    }
    await applePayRequest(token, 'subscribe', { subscription: subscription.toJSON() });
    await refresh(token);
    setMessage('Pushvarsler er aktivert på denne enheten. Apple Pay-innlesing er fortsatt av.');
  });

  const activateIntegration = () => run(async () => {
    if (!token) throw new Error('Lagre integrasjonstokenet først.');
    if (!status?.subscriptions) throw new Error('Aktiver push på iPhone og test varselet før du slår på innlesing.');
    await applePayRequest(token, 'set_enabled', { enabled: true });
    await refresh(token);
    setMessage('Apple Pay-innlesing er aktiv. Nye kjøp blir fortsatt bare utkast.');
  });

  const deactivateIntegration = () => run(async () => {
    await applePayRequest(token, 'set_enabled', { enabled: false });
    await refresh(token);
    setMessage('Apple Pay-innlesing er slått av. Eksisterende utkast er bevart.');
  });

  const disable = () => run(async () => {
    if (!token) return;
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await applePayRequest(token, 'unsubscribe', { endpoint: subscription.endpoint });
      await subscription.unsubscribe();
    }
    await refresh(token);
    setMessage('Push er slått av på denne enheten. Apple Pay-innlesing styres separat.');
  });

  const testPush = () => run(async () => {
    const result = await applePayRequest<{ sent: number }>(token, 'test_push');
    if (!result.sent) throw new Error('Ingen aktiv push-enhet funnet. Aktiver varsler på iPhone først.');
    await refresh(token);
    setMessage('Testvarsel sendt.');
  });

  const simulate = () => run(async () => {
    const result = await applePayRequest<{ push: { sent: number } }>(token, 'simulate', {
      amount: 123.45,
      merchant: 'Simulert testkjøp',
      card: 'Testkort',
      date: new Date().toISOString(),
    });
    setMessage(result.push.sent ? 'Simulert kjøp og pushvarsel sendt. Det påvirker ikke budsjettet.' : 'Simulert utkast opprettet. Aktiver push på iPhone for å teste varselet.');
    await refresh(token);
  });

  return (
    <section className="card" aria-labelledby="apple-pay-heading">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><BellRing className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 id="apple-pay-heading">Apple Pay og varsler</h2>
          <p className="mt-1 text-sm text-muted">Kjøp lagres som private utkast og påvirker ikke budsjettet før du trykker Lagre.</p>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-line bg-surface2 p-3 text-xs leading-relaxed text-muted">
        <div className="flex items-center gap-2 font-medium text-ink"><ShieldCheck className="h-4 w-4 text-positive" /> Privat integrasjon</div>
        <p className="mt-1">Utkast, pushabonnement og butikkforslag ligger i tabeller uten tilgang for anon/authenticated. Edge Functionen krever integrasjonstoken.</p>
        <a className="mt-2 inline-flex min-h-9 items-center font-medium text-accent underline-offset-4 hover:underline" href="https://github.com/hermanxoxo/budsjette/blob/main/supabase/apple-pay-setup.md" target="_blank" rel="noreferrer">
          Veiledning for Apple Snarveier og push
        </a>
      </div>

      <label className="mt-4 block text-sm font-medium text-ink" htmlFor="apple-pay-token">Integrasjonstoken</label>
      <div className="mt-1 flex gap-2">
        <input id="apple-pay-token" type="password" autoComplete="off" spellCheck={false} value={draftToken} onChange={(event) => setDraftToken(event.target.value)} placeholder="Lim inn token fra lokal terminal" className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink" />
        <button className="soft" disabled={busy || !draftToken.trim()} onClick={() => {
          saveApplePayToken(draftToken); setToken(draftToken.trim()); setMessage('Token lagret bare på denne enheten.'); setError('');
        }}><KeyRound className="h-4 w-4" />Lagre</button>
      </div>

      {status && <p className="mt-3 flex items-center gap-2 text-xs text-muted"><CircleCheck className="h-4 w-4 text-positive" />{status.enabled ? 'Aktiv' : 'Av'} · {status.subscriptions} pushenhet(er) · {status.pending} ubekreftet(e) betaling(er)</p>}
      {status?.diagnostics && (
        <div className="mt-4 rounded-xl border border-line bg-surface2 p-3 text-xs" aria-label="Apple Pay-diagnostikk">
          <p className="font-semibold text-ink">Siste diagnostikk</p>
          <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div><dt className="text-muted">Siste forespørsel · norsk tid</dt><dd className="mt-0.5 text-ink">{timeLabel(status.diagnostics.lastIngestAt)}</dd></div>
            <div><dt className="text-muted">Status</dt><dd className="mt-0.5 text-ink">{statusLabel(status.diagnostics.lastIngestStatus)}</dd></div>
            <div><dt className="text-muted">Siste pushforsøk</dt><dd className="mt-0.5 text-ink">{timeLabel(status.diagnostics.lastPushAt)} · {status.diagnostics.lastPushAttempts} forsøk</dd></div>
            <div><dt className="text-muted">Pushstatus</dt><dd className="mt-0.5 text-ink">{statusLabel(status.diagnostics.lastPushStatus)}</dd></div>
            <div><dt className="text-muted">Eventuell feil</dt><dd className="mt-0.5 text-ink">{errorLabel(status.diagnostics.lastIngestErrorCode ?? status.diagnostics.lastPushErrorCode)}</dd></div>
            <div><dt className="text-muted">Merknad</dt><dd className="mt-0.5 text-ink">{noticeLabel(status.diagnostics.lastIngestNoticeCode)}</dd></div>
            {status.diagnostics.lastIngestRequestId && <div><dt className="text-muted">Diagnostikk-ID</dt><dd className="mt-0.5 break-all font-mono text-ink">{status.diagnostics.lastIngestRequestId}</dd></div>}
          </dl>
          <p className="mt-2 text-muted">Diagnostikken lagrer status og feilkode, ikke beløp, butikk, kort eller rå forespørsel.</p>
        </div>
      )}
      {!status && !error && token && <p className="mt-3 text-xs text-muted">Kontrollerer integrasjonen …</p>}
      {error && <p role="alert" className="mt-3 text-xs text-danger">{error}</p>}
      {message && <p role="status" className="mt-3 text-xs text-positive">{message}</p>}

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button className="primary justify-center" disabled={busy || !token} onClick={enablePush}>
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />}
          Aktiver push på denne enheten
        </button>
        <button className="soft justify-center" disabled={busy || !token || !status?.subscriptions} onClick={testPush}>
          <Send className="h-4 w-4" />Test varsel
        </button>
        <button className="soft justify-center" disabled={busy || !token} onClick={simulate}>
          Simuler Apple Pay-kjøp
        </button>
        <button className="soft justify-center" disabled={busy || !status?.subscriptions} onClick={disable}>
          Slå av pushvarsler
        </button>
        {!status?.enabled ? (
          <button className="primary justify-center sm:col-span-2" disabled={busy || !token || !status?.subscriptions} onClick={activateIntegration}>
            Aktiver Apple Pay-innlesing etter test
          </button>
        ) : (
          <button className="soft justify-center sm:col-span-2" disabled={busy || !token} onClick={deactivateIntegration}>
            Slå av Apple Pay-innlesing
          </button>
        )}
      </div>
    </section>
  );
}
