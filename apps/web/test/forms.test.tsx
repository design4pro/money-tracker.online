import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountDto, CategoryDto, TransactionDto } from '@mt/shared';

const { apiSend } = vi.hoisted(() => ({ apiSend: vi.fn() }));
vi.mock('~/lib/api-client', () => ({ apiSend }));

import { AccountForm } from '~/components/account-form';
import { BaseCurrencyForm } from '~/components/base-currency-form';
import { CategoriesPanel } from '~/components/categories-panel';
import { TransactionForm } from '~/components/transaction-form';

const currencies = [
  { code: 'USD', name: 'US Dollar' },
  { code: 'EUR', name: 'Euro' },
];
const account = { id: 'a1', name: 'Wallet' } as AccountDto;
const transaction = {
  id: 't1',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  amount: '12.5',
  time: '2026-01-10T12:00:00.000Z',
  note: 'Coffee',
} as TransactionDto;

const category = (over: Partial<CategoryDto>): CategoryDto => ({
  id: 'c1',
  name: 'Food',
  color: '#ff0000',
  type: 'custom',
  archived: false,
  parentId: null,
  ...over,
});
const categories = [
  category({}),
  category({ id: 'c2', name: 'Old', archived: true }),
  category({ id: 'c3', name: 'Transfer', type: 'internal' }),
];

beforeEach(() => vi.clearAllMocks());

describe('AccountForm', () => {
  it('posts the account and reports success', async () => {
    apiSend.mockResolvedValue({});
    const onCreated = vi.fn();
    render(<AccountForm currencies={currencies} onCreated={onCreated} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Savings');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.type(screen.getByLabelText('Opening balance'), '500');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/accounts', {
      name: 'Savings',
      currencyCode: 'EUR',
      initialBalance: '500',
    });
    expect(onCreated).toHaveBeenCalled();
  });

  it('defaults an empty opening balance to 0 and announces errors without calling onCreated', async () => {
    apiSend.mockRejectedValue(new Error('unknown currency'));
    const onCreated = vi.fn();
    render(<AccountForm currencies={currencies} onCreated={onCreated} />);
    await userEvent.type(screen.getByLabelText('Name'), 'X');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/accounts', expect.objectContaining({ initialBalance: '0' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('unknown currency');
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe('TransactionForm', () => {
  it('creates a transaction on the chosen account and day', async () => {
    apiSend.mockResolvedValue({});
    const onDone = vi.fn();
    render(<TransactionForm accounts={[account]} categories={categories} onDone={onDone} />);
    await userEvent.type(screen.getByLabelText('Amount'), '9.99');
    await userEvent.type(screen.getByLabelText('Note'), 'Lunch');
    await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(apiSend).toHaveBeenCalledWith(
      'POST',
      '/api/transactions',
      expect.objectContaining({ accountId: 'a1', type: 'expense', amount: '9.99', note: 'Lunch' }),
    );
    expect(onDone).toHaveBeenCalled();
  });

  it('edits with only the changed fields and focuses the amount', async () => {
    apiSend.mockResolvedValue({});
    const onDone = vi.fn();
    render(<TransactionForm accounts={[account]} categories={categories} transaction={transaction} onDone={onDone} />);
    expect(screen.getByLabelText('Amount')).toHaveFocus();
    expect(screen.getByLabelText('Account')).toHaveValue('Wallet');
    await userEvent.clear(screen.getByLabelText('Amount'));
    await userEvent.type(screen.getByLabelText('Amount'), '20');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', { amount: '20' });
    expect(onDone).toHaveBeenCalled();
  });

  it('sends nothing when an edit changes nothing, and cancel is offered', async () => {
    const onDone = vi.fn();
    const onCancel = vi.fn();
    render(
      <TransactionForm
        accounts={[account]}
        categories={categories}
        transaction={transaction}
        onDone={onDone}
        onCancel={onCancel}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('TransactionForm categories', () => {
  it('offers only active custom categories and sends the chosen one', async () => {
    apiSend.mockResolvedValue({});
    render(<TransactionForm accounts={[account]} categories={categories} onDone={vi.fn()} />);
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toContain('Food');
    expect(options).not.toContain('Old');
    expect(options).not.toContain('Transfer');
    await userEvent.type(screen.getByLabelText('Amount'), '5');
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'Food');
    await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions', expect.objectContaining({ categoryId: 'c1' }));
  });

  it('keeps an archived category selectable on the transaction that uses it, and can clear it', async () => {
    apiSend.mockResolvedValue({});
    render(
      <TransactionForm
        accounts={[account]}
        categories={categories}
        transaction={{ ...transaction, categoryId: 'c2' }}
        onDone={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('Category')).toHaveValue('c2');
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'No category');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', { categoryId: null });
  });
});

describe('BaseCurrencyForm', () => {
  it('saves the chosen currency and confirms politely', async () => {
    apiSend.mockResolvedValue({});
    const onSaved = vi.fn();
    render(<BaseCurrencyForm currencies={currencies} baseCurrencyCode={null} onSaved={onSaved} />);
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/settings', { baseCurrencyCode: 'EUR' });
    expect(onSaved).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
  });
});

describe('CategoriesPanel', () => {
  it('adds a category, archives and restores, and leaves internal ones alone', async () => {
    apiSend.mockResolvedValue({});
    const onChanged = vi.fn();
    render(<CategoriesPanel categories={categories} onChanged={onChanged} />);

    await userEvent.type(screen.getByLabelText('Name'), 'Travel');
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/categories', { name: 'Travel', color: '#3b82f6' });

    await userEvent.click(screen.getByRole('button', { name: 'Archive category Food' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/categories/c1', { archived: true });
    await userEvent.click(screen.getByRole('button', { name: 'Restore category Old' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/categories/c2', { archived: false });
    expect(screen.queryByRole('button', { name: /Transfer/ })).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(3);
  });
});
