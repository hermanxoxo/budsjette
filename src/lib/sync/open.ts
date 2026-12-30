import type { AppData, ThemePreference } from '@/types';
import { createInitialData, StorageWriteError, type StorageAdapter } from '@/lib/storage';
import { stableStringify } from './merge';

export const isOpen =
  import.meta.env.VITE_PUBLIC_BUDGET === 'true' &&
  !!import.meta.env.VITE_SUPABASE_URL &&
  !!import.meta.env.VITE_SUPABASE_ANON_KEY;
const THEME_KEY = 'budsjette.theme';
export function publicFields({
  categories,
  subcategories,
  transactions,
  periods,
  recurring,
  favorites,
}: AppData) {
  return { categories, subcategories, transactions, periods, recurring, favorites };
}
type Fields = ReturnType<typeof publicFields>;
type Snapshot = { revision: number; budget: Fields; expanded: boolean };
type Call = (expected?: number, changes?: Fields) => Promise<Snapshot>;
async function request(expected?: number, changes?: Fields): Promise<Snapshot> {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url + '/rest/v1/rpc/open_budget', {
      method: 'POST',
      cache: 'no-store',
      signal: controller.signal,
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected, changes }),
    });
    const result = await response.json();
    if (!response.ok) {
      if (result.message === 'revision_conflict')
        throw new StorageWriteError(
          'En annen enhet har lagret først. Endringene dine er ikke lagret. Last inn på nytt og gjenta endringen.',
        );
      throw new StorageWriteError(
        'Fikk ikke lagret i fellesbudsjettet. Kontroller nettforbindelsen og prøv igjen.',
      );
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}

export class OpenStorage implements StorageAdapter {
  readonly label = 'Åpent fellesbudsjett';
  private revision = 0;
  private base = '';
  private queue = Promise.resolve();
  private saving = 0;
  private theme: ThemePreference = 'light';
  constructor(private call: Call = request) {}
  private decode(snapshot: Snapshot) {
    const data = { ...createInitialData(), ...snapshot.budget };
    data.settings = { ...data.settings, onboarded: true, theme: this.theme, categoryPack: 1 };
    return data;
  }
  private accept(snapshot: Snapshot) {
    const data = this.decode(snapshot);
    this.revision = snapshot.revision;
    this.base = stableStringify(publicFields(data));
    return data;
  }
  async load() {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') this.theme = saved;
    }
    return this.accept(await this.call());
  }
  async poll(current: () => AppData) {
    const clean = () => !this.saving && this.base === stableStringify(publicFields(current()));
    if (!clean()) return;
    const snapshot = await this.call();
    if (snapshot.revision > this.revision && clean()) return this.accept(snapshot);
  }
  save(data: AppData) {
    this.theme = data.settings.theme;
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_KEY, this.theme);
    } catch {
      // Utseende er en lokal preferanse og skal ikke hindre synkronisering av budsjettet.
    }
    const fields = publicFields(data);
    const serialized = stableStringify(fields);
    this.saving++;
    const action = this.queue
      .then(async () => {
        if (!this.revision || serialized === this.base) return;
        const snapshot = await this.call(this.revision, fields);
        this.revision = snapshot.revision;
        this.base = serialized;
      })
      .finally(() => {
        this.saving--;
      });
    this.queue = action.catch(() => {});
    return action;
  }
  async clear() {
    throw new StorageWriteError('Fellesbudsjettet kan ikke nullstilles.');
  }
}
