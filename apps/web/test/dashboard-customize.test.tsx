import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiSend, toastError } = vi.hoisted(() => ({ apiSend: vi.fn(), toastError: vi.fn() }));
vi.mock('~/lib/api-client', () => ({ apiSend }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

import { DashboardCustomize } from '~/components/dashboard/dashboard-customize';
import { move, resolveLayout, setVisible, toPreference, type ResolvedLayout } from '~/lib/dashboard-layout';

import { renderPage } from './render-page';

beforeEach(() => {
  apiSend.mockReset();
  apiSend.mockResolvedValue({});
  toastError.mockReset();
});

async function open(layout: ResolvedLayout = resolveLayout(null), stored = false) {
  const user = userEvent.setup();
  const view = await renderPage(
    <div data-testid="page">
      <DashboardCustomize layout={layout} stored={stored} />
    </div>,
  );
  const invalidate = vi.spyOn(view.router, 'invalidate').mockResolvedValue(undefined);
  const trigger = screen.getByRole('button', { name: 'Customize' });
  await user.click(trigger);
  const sheet = await screen.findByRole('dialog', { name: 'Customize dashboard' });
  return { user, sheet, trigger, invalidate };
}

describe('DashboardCustomize', () => {
  it('opens a sheet listing every widget, switched on, with the description', async () => {
    const { sheet } = await open();
    expect(within(sheet).getByText('Choose which widgets show and in what order.')).toBeInTheDocument();
    const list = within(sheet).getByRole('list', { name: 'Widgets' });
    const switches = within(list).getAllByRole('switch');
    expect(switches).toHaveLength(13);
    for (const toggle of switches) expect(toggle).toBeChecked();
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual([
      'Net worth',
      'Latest transactions',
      'Cash flow',
      'Expenses structure',
      'Categories watchlist',
      'Recurring',
      'Budget',
      'Goals',
      'Credit utilization',
      'FIRE progress',
      'Balance trend',
      'Trackers',
      'Assets and liabilities',
    ]);
    expect(within(list).getByRole('switch', { name: 'Net worth' })).toBeInTheDocument();
  });

  it('disables the move that is not possible in the first and last rows', async () => {
    const { sheet } = await open();
    expect(within(sheet).getByRole('button', { name: 'Move Net worth up' })).toBeDisabled();
    expect(within(sheet).getByRole('button', { name: 'Move Net worth down' })).toBeEnabled();
    expect(within(sheet).getByRole('button', { name: 'Move Assets and liabilities down' })).toBeDisabled();
    expect(within(sheet).getByRole('button', { name: 'Move Assets and liabilities up' })).toBeEnabled();
  });

  it('moves a row up twice keeping focus on the pressed button, then on the other one at the top', async () => {
    const { user, sheet } = await open();
    const items = () =>
      within(sheet)
        .getAllByRole('listitem')
        .map((row) => row.textContent);
    await user.click(within(sheet).getByRole('button', { name: 'Move Cash flow up' }));
    expect(items().slice(0, 3)).toEqual(['Net worth', 'Cash flow', 'Latest transactions']);
    expect(within(sheet).getByRole('button', { name: 'Move Cash flow up' })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(items().slice(0, 2)).toEqual(['Cash flow', 'Net worth']);
    expect(within(sheet).getByRole('button', { name: 'Move Cash flow up' })).toBeDisabled();
    expect(within(sheet).getByRole('button', { name: 'Move Cash flow down' })).toHaveFocus();
  });

  it('moves a row down to the bottom and focuses its up button there', async () => {
    const { user, sheet } = await open(move(resolveLayout(null), 'assets-liabilities', -1));
    await user.click(within(sheet).getByRole('button', { name: 'Move Assets and liabilities down' }));
    expect(within(sheet).getByRole('button', { name: 'Move Assets and liabilities down' })).toBeDisabled();
    expect(within(sheet).getByRole('button', { name: 'Move Assets and liabilities up' })).toHaveFocus();
  });

  it('says where the row went in a polite live region', async () => {
    const { user, sheet } = await open();
    await user.click(within(sheet).getByRole('button', { name: 'Move Cash flow up' }));
    const status = within(sheet).getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Cash flow moved to position 2 of 13.');
  });

  it('toggles a switch with Space and does not show the word Hidden in its name', async () => {
    const { user, sheet } = await open();
    const toggle = within(sheet).getByRole('switch', { name: 'Budget' });
    toggle.focus();
    await user.keyboard(' ');
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleName('Budget');
    await user.keyboard(' ');
    expect(toggle).toBeChecked();
  });

  describe('Save', () => {
    it('is disabled with its reason while nothing changed', async () => {
      const { sheet } = await open();
      const save = within(sheet).getByRole('button', { name: 'Save' });
      expect(save).toBeDisabled();
      expect(save).toHaveAccessibleDescription('Change the layout to save.');
    });

    it('is disabled with its reason when every widget is off', async () => {
      const { user, sheet } = await open();
      for (const toggle of within(sheet).getAllByRole('switch')) await user.click(toggle);
      const save = within(sheet).getByRole('button', { name: 'Save' });
      expect(save).toBeDisabled();
      expect(save).toHaveAccessibleDescription('Turn on at least one widget to save.');
    });

    it('is enabled, with no reason, for a change', async () => {
      const { user, sheet } = await open();
      await user.click(within(sheet).getByRole('switch', { name: 'Budget' }));
      const save = within(sheet).getByRole('button', { name: 'Save' });
      expect(save).toBeEnabled();
      expect(save).not.toHaveAttribute('aria-describedby');
    });

    it('stores the draft, reloads the data and closes the sheet', async () => {
      const { user, sheet, invalidate, trigger } = await open();
      await user.click(within(sheet).getByRole('switch', { name: 'Budget' }));
      await user.click(within(sheet).getByRole('button', { name: 'Move Cash flow up' }));
      await user.click(within(sheet).getByRole('button', { name: 'Save' }));
      const expected = toPreference(setVisible(move(resolveLayout(null), 'cash-flow', -1), 'budget', false));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/settings/preferences', { dashboardLayout: expected });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(invalidate).toHaveBeenCalled();
      expect(trigger).toHaveFocus();
    });

    it('keeps the sheet and the draft and shows a toast when the call fails', async () => {
      apiSend.mockRejectedValue(new Error('boom'));
      const { user, sheet, invalidate } = await open();
      await user.click(within(sheet).getByRole('switch', { name: 'Budget' }));
      await user.click(within(sheet).getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not save the dashboard layout. Try again.'));
      expect(screen.getByRole('dialog', { name: 'Customize dashboard' })).toBeInTheDocument();
      expect(within(sheet).getByRole('switch', { name: 'Budget' })).not.toBeChecked();
      expect(invalidate).not.toHaveBeenCalled();
    });
  });

  describe('closing', () => {
    it('discards the draft on Cancel and returns focus to Customize', async () => {
      const { user, sheet, trigger } = await open();
      await user.click(within(sheet).getByRole('switch', { name: 'Budget' }));
      await user.click(within(sheet).getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(trigger).toHaveFocus();
      expect(apiSend).not.toHaveBeenCalled();

      await user.click(trigger);
      expect(within(await screen.findByRole('dialog')).getByRole('switch', { name: 'Budget' })).toBeChecked();
    });

    it('discards the draft on Escape and returns focus to Customize', async () => {
      const { user, sheet, trigger } = await open();
      await user.click(within(sheet).getByRole('button', { name: 'Move Goals up' }));
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(trigger).toHaveFocus();
      await user.click(trigger);
      const list = within(await screen.findByRole('dialog')).getByRole('list', { name: 'Widgets' });
      expect(within(list).getAllByRole('listitem')[7]).toHaveTextContent('Goals');
    });
  });

  describe('Reset to default', () => {
    it('is not there while no layout is stored', async () => {
      const { sheet } = await open();
      expect(within(sheet).queryByRole('button', { name: 'Reset to default' })).toBeNull();
    });

    it('stores null at once, reloads the data and closes the sheet', async () => {
      const layout = setVisible(resolveLayout(null), 'budget', false);
      const { user, sheet, invalidate } = await open(layout, true);
      expect(within(sheet).getByRole('switch', { name: 'Budget' })).not.toBeChecked();
      await user.click(within(sheet).getByRole('button', { name: 'Reset to default' }));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/settings/preferences', { dashboardLayout: null });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(invalidate).toHaveBeenCalled();
    });

    it('shows the toast and keeps the sheet when the call fails', async () => {
      apiSend.mockRejectedValue(new Error('boom'));
      const { user, sheet } = await open(setVisible(resolveLayout(null), 'budget', false), true);
      await user.click(within(sheet).getByRole('button', { name: 'Reset to default' }));
      await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not save the dashboard layout. Try again.'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });
});
