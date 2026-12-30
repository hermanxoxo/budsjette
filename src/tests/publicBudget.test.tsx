/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { AppStoreProvider } from '@/state/AppStore';
import { createInitialData } from '@/lib/storage';
import { BudgetSummary, type SharedBudget } from '@/features/budget/PublicBudget';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sync/cloud', () => ({ getClient: async () => ({ rpc }) }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('viser redigering av aktiv periode og lar alle velge historikk', async () => {
  const budget: SharedBudget = {
    revision: 1,
    categories: [{ id: 'food', name: 'Mat', kind: 'expense' }],
    subcategories: [],
    periods: [
      {
        id: 'a',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        netSalaryOre: 90000,
        allocations: [],
        status: 'closed',
      },
      {
        id: 'b',
        startDate: '2026-02-01',
        endDate: '2026-02-28',
        netSalaryOre: 70000,
        allocations: [],
        status: 'active',
      },
    ],
    transactions: [
      { id: 't', periodId: 'b', kind: 'expense', amountOre: 10000, categoryId: 'food', date: '2026-02-10' },
    ],
  };
  const user = userEvent.setup();
  const refresh = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  rpc.mockResolvedValue({ error: null });
  render(
    <AppStoreProvider initialData={createInitialData()}>
      <BudgetSummary budget={budget} refresh={refresh} />
    </AppStoreProvider>,
  );
  expect(screen.getByText('600 kr')).toBeTruthy();
  expect(screen.getAllByText('Mat')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Registrer ny utgift' })).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  await user.click(screen.getByRole('button', { name: /Mat/ }));
  const amount = screen.getByLabelText('Beløp i kroner');
  await user.clear(amount);
  await user.type(amount, '75,50');
  await user.click(screen.getByRole('button', { name: 'Lagre' }));
  expect(rpc).toHaveBeenCalledWith(
    'edit_shared_budget',
    expect.objectContaining({
      expected: 1,
      operation: 'edit',
      entry_id: 't',
      amount: 7550,
      period_id: 'b',
    }),
  );
  expect(refresh).toHaveBeenCalledOnce();
  await user.selectOptions(screen.getByRole('combobox'), 'a');
  expect(screen.getAllByText('Mat').length).toBeGreaterThan(0);
  expect(screen.getByText('Ingen føringer å vise.')).toBeTruthy();
});
