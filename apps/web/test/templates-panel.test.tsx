import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplatesPanel } from '~/components/templates-panel';
import { ApiError } from '~/lib/api-client';

import type { AccountDto, CategoryDto, TransactionTemplateDto } from '@mt/shared';

import { renderPage } from './render-page';

const apiSend = vi.fn();
vi.mock('~/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/lib/api-client')>()),
  apiSend: (...args: unknown[]) => apiSend(...args),
}));

const accounts = [{ id: 'bank', name: 'Bank', currencyCode: 'USD' }] as AccountDto[];
const categories = [{ id: 'food', name: 'Food', type: 'custom', archived: false }] as CategoryDto[];
const coffee: TransactionTemplateDto = {
  id: 't1',
  name: 'Coffee run',
  type: 'expense',
  accountId: 'bank',
  amount: '3.5',
  categoryId: 'food',
  payeeId: null,
  note: null,
  tagIds: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const bare: TransactionTemplateDto = {
  ...coffee,
  id: 't2',
  name: 'Rent',
  accountId: null,
  amount: null,
  categoryId: null,
};

const onChanged = vi.fn();
async function show(templates: TransactionTemplateDto[]) {
  await renderPage(
    <div data-testid="page">
      <TemplatesPanel templates={templates} accounts={accounts} categories={categories} onChanged={onChanged} />
    </div>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  apiSend.mockReset().mockResolvedValue({});
  onChanged.mockReset();
});

describe('TemplatesPanel', () => {
  it('says when there are no templates', async () => {
    await show([]);
    expect(screen.getByText('No templates yet. Save one from the New transaction dialog.')).toBeVisible();
  });

  it('lists name, account, amount and category', async () => {
    await show([coffee, bare]);
    const row = screen.getByRole('row', { name: /Coffee run/ });
    expect(within(row).getAllByText('Bank').length).toBeGreaterThan(0);
    expect(row).toHaveTextContent('3.50');
    expect(within(row).getAllByText('Food').length).toBeGreaterThan(0);
    expect(screen.getByRole('row', { name: /Rent/ })).toHaveTextContent('Not set');
  });

  it('renames a template', async () => {
    const user = await show([coffee]);
    await user.click(screen.getByRole('button', { name: 'Rename template Coffee run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename template' });
    const name = within(dialog).getByLabelText('Name');
    expect(name).toHaveValue('Coffee run');
    await user.clear(name);
    await user.type(name, 'Morning coffee');
    await user.click(within(dialog).getByRole('button', { name: 'Rename template' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transaction-templates/t1', { name: 'Morning coffee' });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('shows the refusal of a name that is taken', async () => {
    const user = await show([coffee]);
    await user.click(screen.getByRole('button', { name: 'Rename template Coffee run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename template' });
    apiSend.mockRejectedValueOnce(new ApiError('Request failed (409)', 409, 'template_name_taken'));
    await user.type(within(dialog).getByLabelText('Name'), ' 2');
    await user.click(within(dialog).getByRole('button', { name: 'Rename template' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A template with this name already exists.');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('deletes a template after confirming', async () => {
    const user = await show([coffee]);
    await user.click(screen.getByRole('button', { name: 'More actions for template Coffee run' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete template "Coffee run"?' });
    expect(dialog).toHaveTextContent('Transactions made from it stay as they are.');
    await user.click(within(dialog).getByRole('button', { name: 'Delete template' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/transaction-templates/t1');
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});
