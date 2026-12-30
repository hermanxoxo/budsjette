import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { openRecoverySession, parseRecoveryLink } from '@/lib/sync/passwordRecovery';
import { Button, Field, TextInput } from '@/ui/primitives';

/** Keeps recovery separate from normal budget loading and synchronization. */
export function PasswordRecoveryGate({ children }: { children: ReactNode }) {
  const [link] = useState(() => parseRecoveryLink(window.location.hash));
  const [done, setDone] = useState(false);
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [error, setError] = useState<string | null>(link.kind === 'invalid' ? 'Lenken er ugyldig eller har utløpt. Be om en ny.' : null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const session = useRef<Promise<SupabaseClient> | null>(null);

  useEffect(() => {
    if (link.kind === 'none') return;
    // Do not leave credentials in the address bar or browser history.
    window.history.replaceState(null, '', window.location.pathname);
    if (link.kind !== 'recovery') return;
    let active = true;
    session.current ??= openRecoverySession(link);
    session.current.then((value) => {
      if (active) setClient(value);
    }).catch(() => {
      if (active) setError('Lenken er ugyldig eller har utløpt. Be om en ny.');
    });
    return () => { active = false; };
  }, [link]);

  if (link.kind === 'none') return <>{children}</>;

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="text-xl font-semibold text-ink">{done ? 'Passordet er oppdatert' : 'Velg nytt passord'}</h1>
      {done ? (
        <>
          <p className="text-sm text-muted">Logg inn med det nye passordet. Kontoen og føringene dine er beholdt.</p>
          <Button onClick={() => window.location.reload()} fullWidth>Gå til Budsjette</Button>
        </>
      ) : (
        <>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {!client && !error && <p className="text-sm text-muted">Kontrollerer lenken …</p>}
          {client && (
            <form className="space-y-3" onSubmit={async (event) => {
              event.preventDefault();
              if (password.length < 8) { setError('Bruk minst 8 tegn.'); return; }
              if (password !== confirm) { setError('Passordene må være like.'); return; }
              setBusy(true);
              setError(null);
              try {
                const { error: updateError } = await client.auth.updateUser({ password });
                if (updateError) throw updateError;
                setPassword('');
                setConfirm('');
                setDone(true);
              } catch {
                setError('Kunne ikke oppdatere passordet. Sjekk passordkravene eller be om en ny lenke.');
              } finally {
                setBusy(false);
              }
            }}>
              <Field label="Nytt passord" htmlFor="recovery-password">
                <TextInput id="recovery-password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} />
              </Field>
              <Field label="Bekreft nytt passord" htmlFor="recovery-confirm">
                <TextInput id="recovery-confirm" type="password" autoComplete="new-password" required minLength={8} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
              </Field>
              <Button type="submit" loading={busy} fullWidth>Oppdater passord</Button>
            </form>
          )}
          <Button variant="secondary" onClick={() => window.location.reload()} disabled={busy} fullWidth>Tilbake til Budsjette</Button>
        </>
      )}
    </main>
  );
}
