import type { SupabaseClient } from '@supabase/supabase-js';

export type RecoveryLink =
  | { kind: 'none' }
  | { kind: 'invalid' }
  | { kind: 'recovery'; accessToken: string; refreshToken: string };

/** Supabase redirects recovery links with tokens in the URL fragment. */
export function parseRecoveryLink(hash: string): RecoveryLink {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (params.get('type') !== 'recovery') {
    if (params.has('error_code') && params.has('error')) return { kind: 'invalid' };
    return { kind: 'none' };
  }
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (!accessToken || !refreshToken || params.has('error')) return { kind: 'invalid' };
  return { kind: 'recovery', accessToken, refreshToken };
}

/** Recovery must not start the normal sync provider or replace its saved session. */
export async function openRecoverySession(link: Extract<RecoveryLink, { kind: 'recovery' }>): Promise<SupabaseClient> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) throw new Error('Synkronisering er ikke satt opp.');
  const { createClient } = await import('@supabase/supabase-js');
  const client = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: 'budsjette.recovery',
    },
  });
  const { data, error } = await client.auth.setSession({
    access_token: link.accessToken,
    refresh_token: link.refreshToken,
  });
  if (error || !data.session || !data.user) throw new Error('Lenken er ugyldig eller har utløpt.');
  return client;
}
