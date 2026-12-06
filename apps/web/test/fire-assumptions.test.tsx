import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiSend, toastError } = vi.hoisted(() => ({ apiSend: vi.fn(), toastError: vi.fn() }));
vi.mock('~/lib/api-client', () => ({ apiSend }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

import { FireAssumptionsSheet } from '~/components/dashboard/fire-assumptions';

import { FIRE_DEFAULTS, type ResolvedFireAssumptions } from '@mt/shared/fire';

import { renderPage } from './render-page';

beforeEach(() => {
  apiSend.mockReset();
  apiSend.mockResolvedValue({});
  toastError.mockReset();
});

async function open(assumptions: ResolvedFireAssumptions = FIRE_DEFAULTS) {
  const user = userEvent.setup();
  const view = await renderPage(
    <div data-testid="page">
      <FireAssumptionsSheet assumptions={assumptions} />
    </div>,
  );
  const invalidate = vi.spyOn(view.router, 'invalidate').mockResolvedValue(undefined);
  await user.click(screen.getByRole('button', { name: 'Assumptions' }));
  const sheet = await screen.findByRole('dialog', { name: 'FIRE assumptions' });
  return { user, sheet, invalidate };
}

async function type(user: ReturnType<typeof userEvent.setup>, field: HTMLElement, text: string) {
  await user.clear(field);
  if (text) await user.type(field, text);
}

describe('FireAssumptionsSheet', () => {
  it('shows the five fields with the current values and no Reset while they are the defaults', async () => {
    const { sheet } = await open();
    expect(within(sheet).getByLabelText('Withdrawal rate (%)')).toHaveValue('4');
    expect(within(sheet).getByLabelText('Expected return (%)')).toHaveValue('8');
    expect(within(sheet).getByLabelText('Inflation (%)')).toHaveValue('3');
    expect(within(sheet).getByLabelText('Birth year')).toHaveValue('');
    expect(within(sheet).getByRole('radio', { name: 'Regular' })).toBeChecked();
    expect(within(sheet).queryByRole('button', { name: 'Reset to default' })).not.toBeInTheDocument();
  });

  it('saves the fields as the fire preference, closes and reloads the page data', async () => {
    const { user, sheet, invalidate } = await open();
    await type(user, within(sheet).getByLabelText('Withdrawal rate (%)'), '3.5');
    await user.click(within(sheet).getByRole('radio', { name: 'Fat' }));
    await type(user, within(sheet).getByLabelText('Birth year'), '1990');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/settings/preferences', {
      fire: {
        targetType: 'fat',
        withdrawalRatePct: 3.5,
        expectedReturnPct: 8,
        inflationPct: 3,
        birthYear: 1990,
      },
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('refuses a value out of range, names the field and sends nothing', async () => {
    const { user, sheet } = await open();
    await type(user, within(sheet).getByLabelText('Withdrawal rate (%)'), '12');
    await type(user, within(sheet).getByLabelText('Birth year'), '3000');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(within(sheet).getByLabelText('Withdrawal rate (%)')).toBeInvalid();
    expect(within(sheet).getByText('Enter a rate from 1 to 10.')).toBeInTheDocument();
    expect(within(sheet).getByText('Enter a year from 1900 to 2100, or leave it empty.')).toBeInTheDocument();
    expect(apiSend).not.toHaveBeenCalled();
  });

  it('Reset to default stores null and appears only for changed assumptions', async () => {
    const { user, sheet, invalidate } = await open({ ...FIRE_DEFAULTS, withdrawalRatePct: 5 });
    expect(within(sheet).getByLabelText('Withdrawal rate (%)')).toHaveValue('5');
    await user.click(within(sheet).getByRole('button', { name: 'Reset to default' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/settings/preferences', { fire: null });
  });

  it('keeps the sheet and shows a toast when saving fails', async () => {
    apiSend.mockRejectedValueOnce(new Error('boom'));
    const { user, sheet } = await open();
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not save the FIRE assumptions. Try again.'));
    expect(screen.getByRole('dialog', { name: 'FIRE assumptions' })).toBeInTheDocument();
  });

  it('Cancel throws the draft away', async () => {
    const { user, sheet } = await open();
    await type(user, within(sheet).getByLabelText('Inflation (%)'), '9');
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Assumptions' }));
    expect(await screen.findByLabelText('Inflation (%)')).toHaveValue('3');
    expect(apiSend).not.toHaveBeenCalled();
  });
});
