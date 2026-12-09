import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationsPanel } from '~/components/automations-panel';
import { ApiError } from '~/lib/api-client';

import type { AccountDto, CategoryDto, PayeeDto, TagDto, TransactionAutomationDto } from '@mt/shared';

import { renderPage } from './render-page';

const apiSend = vi.fn();
vi.mock('~/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/lib/api-client')>()),
  apiSend: (...args: unknown[]) => apiSend(...args),
}));

const lookups = {
  accounts: [{ id: 'wallet', name: 'Wallet', currencyCode: 'USD' }] as AccountDto[],
  categories: [
    { id: 'car', name: 'Car', type: 'custom', parentId: null, archived: false },
    { id: 'food', name: 'Food', type: 'custom', parentId: null, archived: false },
  ] as CategoryDto[],
  payees: [{ id: 'shop', name: 'Corner Shop' }] as PayeeDto[],
  tags: [{ id: 'trip', name: 'Trip' }] as TagDto[],
};

const fuel: TransactionAutomationDto = {
  id: 'a1',
  name: 'Fuel',
  isEnabled: true,
  position: 0,
  conditions: { match: 'all', items: [{ field: 'note', operator: 'contains_any', value: ['fuel'] }] },
  actions: [{ type: 'set_category', categoryId: 'car' }],
  matchCount: 3,
  lastMatchedAt: '2026-12-05T10:00:00.000Z',
  pausedReason: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const groceries: TransactionAutomationDto = {
  ...fuel,
  id: 'a2',
  name: 'Groceries',
  position: 1,
  conditions: { match: 'all', items: [{ field: 'payee', operator: 'in', value: ['shop'] }] },
  actions: [{ type: 'set_category', categoryId: 'food' }],
  matchCount: 1,
  lastMatchedAt: null,
};
const paused: TransactionAutomationDto = {
  ...groceries,
  id: 'a3',
  name: 'Old rule',
  isEnabled: false,
  pausedReason: {
    kind: 'missing_reference',
    refType: 'category',
    refId: 'x',
    label: 'Gone',
    at: '2026-12-02T00:00:00.000Z',
  },
};

const onChanged = vi.fn();
async function show(automations: TransactionAutomationDto[] | null) {
  await renderPage(
    <div data-testid="page">
      <AutomationsPanel automations={automations} lookups={lookups} onChanged={onChanged} />
    </div>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  apiSend.mockReset().mockResolvedValue({});
  onChanged.mockReset();
});

describe('AutomationsPanel', () => {
  it('says so when the list could not be loaded', async () => {
    await show(null);
    expect(screen.getByText('Automations could not be loaded. Try again in a moment.')).toBeVisible();
  });

  it('says when there are no automations', async () => {
    await show([]);
    expect(screen.getByText('No automations yet. Create one to categorize imported transactions.')).toBeVisible();
  });

  it('lists each automation with what it does and how often it matched', async () => {
    await show([fuel, groceries, paused]);
    const row = screen.getByRole('row', { name: /Fuel/ });
    expect(row).toHaveTextContent('Note contains "fuel" → Category: Car');
    expect(row).toHaveTextContent('Matched 3 times');
    expect(row).toHaveTextContent('Last: 5 Dec 2026');
    expect(screen.getByRole('row', { name: /Groceries/ })).toHaveTextContent('Matched 1 time');
    const old = screen.getByRole('row', { name: /Old rule/ });
    expect(old).toHaveTextContent('Paused');
    expect(old).toHaveTextContent('Its category was deleted. Edit it to pick another.');
    expect(within(old).getByRole('switch')).not.toBeChecked();
  });

  it('turns an automation off', async () => {
    const user = await show([fuel]);
    await user.click(screen.getByRole('switch', { name: 'Enable automation Fuel' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transaction-automations/a1', { isEnabled: false });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('says what was deleted when a paused automation is turned on', async () => {
    apiSend.mockRejectedValue(
      new ApiError('x', 422, 'stale_reference', { error: 'stale_reference', path: 'actions[0]' }),
    );
    const user = await show([paused]);
    await user.click(screen.getByRole('switch', { name: 'Enable automation Old rule' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Its category was deleted. Edit it to pick another.');
  });

  it('moves an automation with the full new order, and not past the ends', async () => {
    const user = await show([fuel, groceries]);
    await user.click(screen.getByRole('button', { name: 'More actions for automation Groceries' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Move up' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/transaction-automations/reorder', { ids: ['a2', 'a1'] });

    await user.click(screen.getByRole('button', { name: 'More actions for automation Fuel' }));
    expect(await screen.findByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('reloads and says so when the order was out of date', async () => {
    apiSend.mockRejectedValue(new ApiError('x', 409, 'reorder_stale'));
    const user = await show([fuel, groceries]);
    await user.click(screen.getByRole('button', { name: 'More actions for automation Groceries' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Move up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The list changed elsewhere. It is up to date now; try again.',
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it('asks before deleting', async () => {
    const user = await show([fuel]);
    await user.click(screen.getByRole('button', { name: 'More actions for automation Fuel' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete automation "Fuel"?' });
    expect(dialog).toHaveTextContent('Transactions it already changed stay as they are.');
    expect(apiSend).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Delete automation' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/transaction-automations/a1');
  });

  it('never calls the API for an invalid form, and marks the rows', async () => {
    const user = await show([]);
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const dialog = await screen.findByRole('dialog', { name: 'New automation' });
    await user.click(within(dialog).getByRole('button', { name: 'Create automation' }));
    expect(within(dialog).getByText('Enter a name.')).toBeVisible();
    expect(within(dialog).getByText('Enter at least one keyword.')).toBeVisible();
    expect(within(dialog).getByText('Pick a category.')).toBeVisible();
    expect(apiSend).not.toHaveBeenCalled();
  });

  it('creates an automation from the editor', async () => {
    const user = await show([]);
    await user.click(screen.getByRole('button', { name: 'New automation' }));
    const dialog = await screen.findByRole('dialog', { name: 'New automation' });
    await user.type(within(dialog).getByLabelText('Name'), 'Fuel');
    await user.type(within(dialog).getByLabelText('Keywords, one per line'), 'fuel');
    await user.selectOptions(within(dialog).getByLabelText('Action 1 category'), 'car');
    await user.click(within(dialog).getByRole('button', { name: 'Create automation' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transaction-automations', {
      name: 'Fuel',
      isEnabled: true,
      conditions: { match: 'all', items: [{ field: 'note', operator: 'contains_any', value: ['fuel'] }] },
      actions: [{ type: 'set_category', categoryId: 'car' }],
    });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('opens an automation unchanged and saves only what the API takes', async () => {
    const user = await show([fuel]);
    await user.click(screen.getByRole('button', { name: 'Edit automation Fuel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit automation' });
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Fuel');
    expect(within(dialog).getByLabelText('Keywords, one per line')).toHaveValue('fuel');
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transaction-automations/a1', {
      name: 'Fuel',
      conditions: fuel.conditions,
      actions: fuel.actions,
    });
  });

  it('marks the row a stale reference names', async () => {
    apiSend.mockRejectedValue(
      new ApiError('x', 422, 'stale_reference', { error: 'stale_reference', path: 'actions[0]' }),
    );
    const user = await show([fuel]);
    await user.click(screen.getByRole('button', { name: 'Edit automation Fuel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit automation' });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    const row = await within(dialog).findByRole('group', { name: 'Action 1' });
    expect(row).toHaveTextContent('Something this row names was deleted. Pick it again.');
  });

  it('turns a fixed paused automation back on when it is saved', async () => {
    const user = await show([paused]);
    await user.click(screen.getByRole('button', { name: 'Edit automation Old rule' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit automation' });
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith(
      'PATCH',
      '/api/transaction-automations/a3',
      expect.objectContaining({ isEnabled: true }),
    );
  });
});
