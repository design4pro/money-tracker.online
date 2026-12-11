import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NewTransactionProvider, useNewTransaction } from '~/components/new-transaction-dialog';
import { ApiError } from '~/lib/api-client';

import type { AccountDto, CategoryDto, PayeeDto, TagDto, TransactionTemplateDto } from '@mt/shared';

import { renderPage } from './render-page';

const apiSend = vi.fn();
vi.mock('~/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/lib/api-client')>()),
  apiSend: (...args: unknown[]) => apiSend(...args),
}));

const accounts = [
  { id: 'wallet', name: 'Wallet', currencyCode: 'USD' },
  { id: 'bank', name: 'Bank', currencyCode: 'USD' },
] as AccountDto[];
const categories = [{ id: 'food', name: 'Food', type: 'custom', archived: false }] as CategoryDto[];
const payees = [{ id: 'shop', name: 'Corner Shop' }] as PayeeDto[];
const tags = [
  { id: 'trip', name: 'Trip' },
  { id: 'work', name: 'Work' },
] as TagDto[];
const coffee: TransactionTemplateDto = {
  id: 't1',
  name: 'Coffee run',
  type: 'income',
  accountId: 'bank',
  amount: '3.5',
  categoryId: 'food',
  payeeId: 'shop',
  note: 'Flat white',
  tagIds: ['trip'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function Opener() {
  const open = useNewTransaction();
  return <button onClick={open}>Open dialog</button>;
}

async function openDialog(templates: TransactionTemplateDto[]) {
  await renderPage(
    <div data-testid="page">
      <NewTransactionProvider
        accounts={accounts}
        categories={categories}
        tags={tags}
        payees={payees}
        currencies={[]}
        templates={templates}
      >
        <Opener />
      </NewTransactionProvider>
    </div>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Open dialog' }));
  return { user, dialog: await screen.findByRole('dialog', { name: 'New transaction' }) };
}

async function apply(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: /^Templates/ }));
  await user.click(await screen.findByRole('menuitem', { name }));
}

beforeEach(() => apiSend.mockReset().mockResolvedValue({}));

describe('the Templates menu of the New transaction dialog', () => {
  it('explains an empty menu', async () => {
    const { user } = await openDialog([]);
    await user.click(screen.getByRole('button', { name: /^Templates/ }));
    expect(await screen.findByText('No templates yet. Fill the form and choose Save as template.')).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: /^Update/ })).toBeNull();
  });

  it('fills every field from the picked template and announces it', async () => {
    const { user, dialog } = await openDialog([coffee]);
    await user.type(within(dialog).getByLabelText('Note'), 'left over');
    await apply(user, 'Coffee run');

    expect(within(dialog).getByLabelText('Account')).toHaveValue('bank');
    expect(within(dialog).getByLabelText('Type')).toHaveValue('income');
    expect(within(dialog).getByLabelText('Amount')).toHaveValue('3.5');
    expect(within(dialog).getByLabelText('Category')).toHaveValue('food');
    expect(within(dialog).getByLabelText('Payee')).toHaveValue('shop');
    expect(within(dialog).getByLabelText('Note')).toHaveValue('Flat white');
    expect(within(dialog).getByRole('checkbox', { name: 'Trip' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'Work' })).not.toBeChecked();
    expect(within(dialog).getByRole('status')).toHaveTextContent('Template "Coffee run" applied.');
    expect(within(dialog).getByRole('button', { name: /^Templates/ })).toHaveTextContent('Coffee run');
    await waitFor(() => expect(within(dialog).getByLabelText('Amount')).toHaveFocus());
  });

  it('saves the current fields as a new template under the name typed', async () => {
    const { user, dialog } = await openDialog([]);
    await user.selectOptions(within(dialog).getByLabelText('Account'), 'bank');
    await user.type(within(dialog).getByLabelText('Amount'), ' 4.50 ');
    await user.type(within(dialog).getByLabelText('Note'), 'Flat white');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Work' }));
    await user.click(screen.getByRole('button', { name: /^Templates/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Save as template…' }));

    const saving = await screen.findByRole('dialog', { name: 'Save as template' });
    apiSend.mockResolvedValueOnce({ ...coffee, id: 't9', name: 'Morning' });
    await user.type(within(saving).getByLabelText('Name'), 'Morning');
    await user.click(within(saving).getByRole('button', { name: 'Save template' }));

    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transaction-templates', {
      name: 'Morning',
      type: 'expense',
      accountId: 'bank',
      amount: '4.50',
      categoryId: null,
      payeeId: null,
      note: 'Flat white',
      tagIds: ['work'],
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Save as template' })).toBeNull());
    expect(within(dialog).getByLabelText('Amount')).toHaveValue(' 4.50 ');
  });

  it('shows the refusal of a name that is taken', async () => {
    const { user } = await openDialog([]);
    await user.click(screen.getByRole('button', { name: /^Templates/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Save as template…' }));
    const saving = await screen.findByRole('dialog', { name: 'Save as template' });
    apiSend.mockRejectedValueOnce(new ApiError('Request failed (409)', 409, 'template_name_taken'));
    await user.type(within(saving).getByLabelText('Name'), 'Coffee run');
    await user.click(within(saving).getByRole('button', { name: 'Save template' }));
    expect(await within(saving).findByRole('alert')).toHaveTextContent('A template with this name already exists.');
  });

  it('updates the applied template with the current fields', async () => {
    const { user, dialog } = await openDialog([coffee]);
    await apply(user, 'Coffee run');
    await user.clear(within(dialog).getByLabelText('Amount'));
    await user.type(within(dialog).getByLabelText('Amount'), '4');
    await user.click(screen.getByRole('button', { name: /^Templates/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Update "Coffee run"' }));

    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transaction-templates/t1', {
      type: 'income',
      accountId: 'bank',
      amount: '4',
      categoryId: 'food',
      payeeId: 'shop',
      note: 'Flat white',
      tagIds: ['trip'],
    });
    expect(await within(dialog).findByText('Template "Coffee run" updated.')).toBeVisible();
  });
});
