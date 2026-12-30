/** @vitest-environment jsdom */
import { StrictMode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmailLoginGate } from '@/features/settings/EmailLoginGate';

const exchange = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sync/cloud', () => ({
  getClient: async () => ({ auth: { exchangeCodeForSession: exchange } }),
}));

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  exchange.mockReset();
});

it('utveksler koden én gang før synk starter og fjerner den fra adressen', async () => {
  window.history.replaceState(null, '', '/budsjette/?code=test');
  exchange.mockResolvedValue({ data: { session: {} } });
  render(<EmailLoginGate>Budsjett</EmailLoginGate>, { wrapper: StrictMode });
  expect(screen.queryByText('Budsjett')).toBeNull();
  await screen.findByText('Budsjett');
  expect(exchange).toHaveBeenCalledTimes(1);
  expect(exchange).toHaveBeenCalledWith('test');
  expect(window.location.search).toBe('');
  expect(window.location.pathname).toBe('/budsjette/');
});

it('starter ikke synk når lenken ikke virker', async () => {
  window.history.replaceState(null, '', '/?code=expired');
  exchange.mockResolvedValue({ error: new Error('expired') });
  render(<EmailLoginGate>Budsjett</EmailLoginGate>);
  await screen.findByRole('alert');
  expect(screen.queryByText('Budsjett')).toBeNull();
});
