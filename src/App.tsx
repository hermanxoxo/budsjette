import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useAppStore } from '@/state/AppStore';
import { useCloudSync } from '@/state/CloudSync';
import { PublicBudget } from '@/features/budget/PublicBudget';
import { Workspace } from '@/features/finance/Workspace';
import { extendCategories } from '@/features/finance/model';
import { Onboarding } from '@/features/onboarding/Onboarding';
import { Button, LoadingState } from '@/ui/primitives';
export function App() {
  const sync = useCloudSync();
  const { data, dispatch, status, error } = useAppStore();
  const guest = import.meta.env.VITE_PUBLIC_BUDGET === 'true' && sync.configured && !sync.email;
  useEffect(() => {
    if (!guest && status === 'ready' && data.settings.onboarded && !data.settings.categoryPack)
      dispatch({ type: 'extendCategories', ...extendCategories(data) });
  }, [data, guest, status, dispatch]);
  if (guest) return <PublicBudget />;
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
          {error ?? 'Noe gikk galt.'} En kopi av de lagrede dataene er tatt vare på i nettleseren, slik at
          ingenting er tapt. Prøv å laste siden på nytt.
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
