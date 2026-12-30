/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { BudgetSummary, type SharedBudget } from '@/features/budget/PublicBudget';

afterEach(cleanup);

it('viser aktiv periode uten redigeringsfelt og lar leseren velge historikk', async () => {
  const budget: SharedBudget = {
    categories: [{ id: 'food', name: 'Mat' }],
    periods: [
      { id: 'a', startDate: '2026-01-01', endDate: '2026-01-31', netSalaryOre: 90000, allocations: [], status: 'closed' },
      { id: 'b', startDate: '2026-02-01', endDate: '2026-02-28', netSalaryOre: 70000, allocations: [], status: 'active' },
    ],
    transactions: [
      { periodId: 'b', kind: 'expense', amountOre: 10000, categoryId: 'food', date: '2026-02-10' },
    ],
  };
  const user = userEvent.setup();
  render(<BudgetSummary budget={budget} />);
  expect(screen.getByText('600 kr')).toBeTruthy();
  expect(screen.getAllByText('Mat')).toHaveLength(2);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  await user.selectOptions(screen.getByRole('combobox'), 'a');
  expect(screen.queryByText('Mat')).toBeNull();
  expect(screen.getByText('Ingen føringer i perioden.')).toBeTruthy();
});
