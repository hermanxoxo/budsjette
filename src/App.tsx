import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAppStore } from '@/state/AppStore';
import { OpenStorage } from '@/lib/sync/open';
import { Workspace } from '@/features/finance/Workspace';
import { Onboarding } from '@/features/onboarding/Onboarding';
import { Button, LoadingState } from '@/ui/primitives';
export function App() {
  const { data, status, error, adapter } = useAppStore();
  const open = adapter instanceof OpenStorage;

  if (status === 'loading') {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center">
        <LoadingState label="Henter dataene dine …" />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-danger/10">
          <AlertTriangle className="h-7 w-7 text-danger" aria-hidden />
        </span>
        <h1 className="text-xl text-ink">Kunne ikke lese lagrede data</h1>
        <p className="text-sm leading-relaxed text-muted">
          {open
            ? 'Kunne ikke hente fellesbudsjettet. Sjekk nettet og prøv igjen.'
            : (error ?? 'Noe gikk galt.')}
        </p>
        <Button icon={RefreshCw} onClick={() => window.location.reload()}>
          Last inn på nytt
        </Button>
      </div>
    );
  }

  if (!data.settings.onboarded) return <Onboarding />;
  return <Workspace data={data} />;
}
