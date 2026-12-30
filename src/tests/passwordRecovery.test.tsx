/** @vitest-environment jsdom */
import { StrictMode } from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseRecoveryLink } from '@/lib/sync/passwordRecovery';
import { PasswordRecoveryGate } from '@/features/settings/PasswordRecoveryGate';

const mocks = vi.hoisted(() => ({ open: vi.fn(), update: vi.fn() }));
vi.mock('@/lib/sync/passwordRecovery', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/sync/passwordRecovery')>(),
  openRecoverySession: mocks.open,
}));
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  vi.clearAllMocks();
});

describe('password recovery', () => {
  it('ignores normal app routes and rejects incomplete recovery links', () => {
    expect(parseRecoveryLink('#/innstillinger')).toEqual({ kind: 'none' });
    expect(parseRecoveryLink('#type=recovery&access_token=a')).toEqual({ kind: 'invalid' });
    expect(parseRecoveryLink('#error=access_denied&error_code=otp_expired')).toEqual({ kind: 'invalid' });
  });

  it('does not mount the budget app and updates a password only after user submission', async () => {
    window.location.hash = 'type=recovery&access_token=fake-access&refresh_token=fake-refresh';
    mocks.open.mockResolvedValue({ auth: { updateUser: mocks.update } });
    mocks.update.mockResolvedValue({ error: null });
    const user = userEvent.setup();
    render(<PasswordRecoveryGate><div>Budget app</div></PasswordRecoveryGate>, { wrapper: StrictMode });
    expect(screen.queryByText('Budget app')).toBeNull();
    await screen.findByLabelText('Nytt passord', { exact: true });
    expect(window.location.hash).toBe('');
    expect(mocks.open).toHaveBeenCalledTimes(1);
    expect(mocks.update).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Nytt passord', { exact: true }), 'my-test-password');
    await user.type(screen.getByLabelText('Bekreft nytt passord'), 'my-test-password');
    await user.click(screen.getByRole('button', { name: 'Oppdater passord' }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ password: 'my-test-password' }));
    expect(await screen.findByRole('heading', { name: 'Passordet er oppdatert' })).toBeTruthy();
  });
});
