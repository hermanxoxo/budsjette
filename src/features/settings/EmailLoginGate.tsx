import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getClient } from '@/lib/sync/cloud';
import { Button } from '@/ui/primitives';

async function finishLogin(code: string) {
  const client = await getClient();
  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !data.session) throw new Error('Innlogging feilet');
}

export function EmailLoginGate({ children }: { children: ReactNode }) {
  const [code] = useState(() => new URLSearchParams(window.location.search).get('code'));
  const [status, setStatus] = useState<'waiting' | 'failed' | 'done'>('waiting');
  const pending = useRef<Promise<void>>();

  useEffect(() => {
    if (code === null) return;
    window.history.replaceState(null, '', window.location.pathname);
    pending.current ??= finishLogin(code);
    let active = true;
    pending.current.then(
      () => { if (active) setStatus('done'); },
      () => { if (active) setStatus('failed'); },
    );
    return () => { active = false; };
  }, [code]);

  if (code === null || status === 'done') return <>{children}</>;
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center gap-4 px-6">
      {status === 'waiting' ? <p role="status">Logger inn …</p> : (
        <>
          <p role="alert">Lenken kunne ikke brukes. Be om en ny lenke og åpne den i samme nettleser som du bestilte den fra.</p>
          <Button onClick={() => window.location.reload()}>Tilbake til Budsjette</Button>
        </>
      )}
    </main>
  );
}
