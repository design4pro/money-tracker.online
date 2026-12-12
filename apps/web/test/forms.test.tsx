import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  AccountDto,
  BaseCurrencyChangeDto,
  BudgetDto,
  CategoryDto,
  TransactionDto,
  TransferDto,
} from '@mt/shared';

const { apiSend, apiGet } = vi.hoisted(() => ({ apiSend: vi.fn(), apiGet: vi.fn() }));
vi.mock('~/lib/api-client', () => ({
  apiSend,
  apiGet,
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      readonly status: number,
      readonly code?: string,
      readonly body?: unknown,
    ) {
      super(message);
    }
  },
}));

// The runtime zone cannot be switched reliably inside a worker, so tests run in UTC and pick another zone through this seam.
const zone = vi.hoisted(() => ({ current: 'UTC' }));
vi.mock('~/lib/local-date', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/lib/local-date')>();
  return { ...actual, localToday: (timeZone?: string) => actual.localToday(timeZone ?? zone.current) };
});

const invalidate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return { ...actual, useRouter: () => ({ invalidate }) };
});

import { AccountForm } from '~/components/account-form';
import { DeleteAccountPanel, EditAccountPanel } from '~/components/account-panels';
import { BaseCurrencyChangeProvider } from '~/components/base-currency-change';
import { BaseCurrencyForm } from '~/components/base-currency-form';
import { BudgetView } from '~/components/budget-view';
import { BulkActions } from '~/components/bulk-actions';
import { CategoriesPanel } from '~/components/categories-panel';
import { DeleteCategoryPanel } from '~/components/delete-category-panel';
import { DeleteUserForm } from '~/components/delete-user-form';
import { useEditTransfer } from '~/components/edit-transfer-dialog';
import { FormError } from '~/components/form-error';
import { GoalsPanel } from '~/components/goals-panel';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { ImportExportPanel } from '~/components/import-export-panel';
import { PayeesPanel } from '~/components/payees-panel';
import { RecurringPanel } from '~/components/recurring-panel';
import { RestoreBackupForm } from '~/components/restore-backup-form';
import { SplitsEditor } from '~/components/splits-editor';
import { TagsPanel } from '~/components/tags-panel';
import { TransactionForm } from '~/components/transaction-form';
import { TransferForm } from '~/components/transfer-form';
import { ApiError } from '~/lib/api-client';
import { localToday } from '~/lib/local-date';
import { addDays } from '~/lib/upcoming';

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
  tagIds: [],
  splits: [],
} as unknown as TransactionDto;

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
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Savings');
    await userEvent.type(screen.getByLabelText('Opening balance'), '500');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/accounts', {
      name: 'Savings',
      category: 'saving',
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
    expect(apiSend).toHaveBeenCalledWith(
      'POST',
      '/api/accounts',
      expect.objectContaining({ initialBalance: '0', category: 'general' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('unknown currency');
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe('AccountForm credit limit', () => {
  it('shows the field for credit cards and overdrafts only, labelled with the chosen currency, and sends it', async () => {
    apiSend.mockResolvedValue({});
    render(<AccountForm currencies={currencies} onCreated={vi.fn()} />);
    expect(screen.queryByLabelText(/Credit limit/)).toBeNull();
    await userEvent.type(screen.getByLabelText('Name'), 'Visa');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Overdraft');
    expect(screen.getByLabelText('Credit limit (USD)')).toHaveAccessibleDescription('0 means no limit.');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    await userEvent.type(screen.getByLabelText('Credit limit (USD)'), '2500.50');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/accounts', {
      name: 'Visa',
      category: 'credit-card',
      currencyCode: 'USD',
      initialBalance: '0',
      creditLimit: '2500.5',
    });
  });

  it('names the currency picked in the form', async () => {
    render(<AccountForm currencies={[...currencies, { code: 'EUR', name: 'Euro' }]} onCreated={vi.fn()} />);
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    expect(screen.getByLabelText('Credit limit (EUR)')).toBeInTheDocument();
  });

  it('sends 0 for an empty limit and nothing once the type has no limit', async () => {
    apiSend.mockResolvedValue({});
    render(<AccountForm currencies={currencies} onCreated={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Card');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/accounts', expect.objectContaining({ creditLimit: '0' }));

    await userEvent.type(screen.getByLabelText('Name'), 'Cash');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    await userEvent.type(screen.getByLabelText('Credit limit (USD)'), '100');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Cash');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(apiSend.mock.lastCall?.[2]).not.toHaveProperty('creditLimit');
  });

  it('refuses a negative or non-numeric limit under the field, focused, without calling the API', async () => {
    const onCreated = vi.fn();
    render(<AccountForm currencies={currencies} onCreated={onCreated} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Card');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    const field = screen.getByLabelText('Credit limit (USD)');
    for (const typed of ['-5', 'lots']) {
      await userEvent.clear(field);
      await userEvent.type(field, typed);
      await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Enter 0 or more, such as 1500.00.');
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAccessibleDescription('Enter 0 or more, such as 1500.00.');
      expect(field).toHaveFocus();
    }
    expect(apiSend).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();

    await userEvent.type(field, '0');
    expect(field).not.toHaveAttribute('aria-invalid');
    expect(field).toHaveAccessibleDescription('0 means no limit.');
  });

  it('puts a missing exchange rate for the opening balance in plain words', async () => {
    apiSend.mockRejectedValueOnce(
      new ApiError('no exchange rate EUR/PLN on or before 2026-12-04; send refAmount', 422),
    );
    render(<AccountForm currencies={currencies} onCreated={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Card');
    await userEvent.type(screen.getByLabelText('Opening balance'), '250');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'There is no EUR to PLN exchange rate yet, so the opening balance cannot be saved. Try again tomorrow.',
    );
  });

  it('puts a missing exchange rate for the limit of a new account in plain words', async () => {
    apiSend.mockRejectedValueOnce(
      new ApiError('no exchange rate EUR/PLN on or before 2026-12-04; send refCreditLimit', 422),
    );
    render(<AccountForm currencies={currencies} onCreated={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Card');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    await userEvent.type(screen.getByLabelText('Credit limit (USD)'), '1000');
    await userEvent.click(screen.getByRole('button', { name: 'Add account' }));
    expect(apiSend).toHaveBeenLastCalledWith(
      'POST',
      '/api/accounts',
      expect.objectContaining({ initialBalance: '0', creditLimit: '1000' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'There is no EUR to PLN exchange rate yet, so the credit limit cannot be saved. Try again tomorrow.',
    );
  });
});

describe('EditAccountPanel credit limit', () => {
  const card: AccountDto = {
    id: 'a1',
    name: 'Visa',
    category: 'credit-card',
    status: 'active',
    currencyCode: 'USD',
    initialBalance: '0',
    currentBalance: '-200',
    refCurrentBalance: '-200',
    creditLimit: '1000',
    refCreditLimit: '1000',
    excludeFromStats: false,
  };
  const metadata = { name: 'Visa', category: 'credit-card', excludeFromStats: false };

  it('starts at the currency precision and sends the limit only when it changed', async () => {
    apiSend.mockResolvedValue({});
    const onDone = vi.fn();
    render(<EditAccountPanel account={card} onDone={onDone} onCancel={vi.fn()} />);
    const field = screen.getByLabelText('Credit limit (USD)');
    expect(field).toHaveValue('1000.00');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenLastCalledWith('PATCH', '/api/accounts/a1', metadata);

    await userEvent.clear(field);
    await userEvent.type(field, '1500');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenLastCalledWith('PATCH', '/api/accounts/a1', { ...metadata, creditLimit: '1500' });
    expect(onDone).toHaveBeenCalledTimes(2);
  });

  it('sends a cleared limit as 0 and refuses a negative one under the field', async () => {
    apiSend.mockResolvedValue({});
    render(<EditAccountPanel account={card} onDone={vi.fn()} onCancel={vi.fn()} />);
    const field = screen.getByLabelText('Credit limit (USD)');
    await userEvent.clear(field);
    await userEvent.type(field, '-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter 0 or more, such as 1500.00.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();
    expect(apiSend).not.toHaveBeenCalled();

    await userEvent.clear(field);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenLastCalledWith('PATCH', '/api/accounts/a1', { ...metadata, creditLimit: '0' });
  });

  it('puts a missing exchange rate for the limit in plain words', async () => {
    apiSend.mockRejectedValueOnce(new ApiError('no exchange rate USD/PLN on or before 2026-12-04', 422));
    const onDone = vi.fn();
    render(<EditAccountPanel account={card} onDone={onDone} onCancel={vi.fn()} />);
    await userEvent.clear(screen.getByLabelText('Credit limit (USD)'));
    await userEvent.type(screen.getByLabelText('Credit limit (USD)'), '2000');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'There is no USD to PLN exchange rate yet, so the credit limit cannot be saved. Try again tomorrow.',
    );
    expect(onDone).not.toHaveBeenCalled();
  });

  it('keeps a typed limit when the type changes away and back', async () => {
    render(<EditAccountPanel account={card} onDone={vi.fn()} onCancel={vi.fn()} />);
    await userEvent.clear(screen.getByLabelText('Credit limit (USD)'));
    await userEvent.type(screen.getByLabelText('Credit limit (USD)'), '12000');
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Savings');
    expect(screen.queryByRole('textbox', { name: 'Credit limit (USD)' })).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    expect(screen.getByLabelText('Credit limit (USD)')).toHaveValue('12000');
  });

  it('shows the limit of another type as text with a note, and makes it editable on a type with a limit', async () => {
    apiSend.mockResolvedValue({});
    render(<EditAccountPanel account={{ ...card, category: 'general' }} onDone={vi.fn()} onCancel={vi.fn()} />);
    const limit = screen.getByRole('group', { name: 'Credit limit (USD)' });
    expect(limit).toHaveAccessibleDescription('Change it on a Credit card or Overdraft.');
    expect(within(limit).queryByRole('textbox')).toBeNull();
    expect(within(limit).getByText('USD 1,000.00')).toHaveAttribute('data-slot', 'money');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend.mock.lastCall?.[2]).not.toHaveProperty('creditLimit');

    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Overdraft');
    expect(screen.getByLabelText('Credit limit (USD)')).toHaveValue('1000.00');
  });

  it('masks the read-only limit while amounts are hidden', () => {
    render(
      <HideAmountsProvider initialHidden>
        <EditAccountPanel account={{ ...card, category: 'general' }} onDone={vi.fn()} onCancel={vi.fn()} />
      </HideAmountsProvider>,
    );
    const limit = screen.getByRole('group', { name: 'Credit limit (USD)' });
    expect(limit).toHaveTextContent('••••amount hidden');
    expect(limit).not.toHaveTextContent('1,000');
  });

  it('has no field on another type without a limit', async () => {
    render(
      <EditAccountPanel
        account={{ ...card, category: 'general', creditLimit: '0', refCreditLimit: '0' }}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('group', { name: /Credit limit/ })).toBeNull();
    expect(screen.queryByLabelText(/Credit limit/)).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Account type'), 'Credit card');
    expect(screen.getByLabelText('Credit limit (USD)')).toHaveValue('');
  });
});

describe('TransactionForm tags', () => {
  const tags = [
    { id: 't1', name: 'Trip', color: '#ff0000', usage: 0 },
    { id: 't2', name: 'Work', color: '#00ff00', usage: 0 },
  ];
  beforeEach(() => vi.clearAllMocks());

  it('hides the field without tags and puts the ticked tags on a new transaction', async () => {
    apiSend.mockResolvedValue({ id: 'new1' });
    const { unmount } = render(<TransactionForm accounts={[account]} categories={categories} onDone={vi.fn()} />);
    expect(screen.queryByRole('group', { name: 'Tags' })).not.toBeInTheDocument();
    unmount();

    render(<TransactionForm accounts={[account]} categories={categories} tags={tags} onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Amount'), '5');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(apiSend).toHaveBeenCalledTimes(1);
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions', expect.objectContaining({ tagIds: ['t2'] }));
  });

  describe('category default tags', () => {
    const tagged = [category({ defaultTagIds: ['t1'] }), category({ id: 'c4', name: 'Office', defaultTagIds: ['t2'] })];
    const box = (name: string) => screen.getByRole('checkbox', { name });
    const pick = (value: string) => userEvent.selectOptions(screen.getByLabelText('Category'), value);

    it('ticks, swaps and unticks them as the category changes on a new transaction', async () => {
      apiSend.mockResolvedValue({ id: 'new1' });
      render(<TransactionForm accounts={[account]} categories={tagged} tags={tags} onDone={vi.fn()} />);
      await pick('c1');
      expect(box('Trip')).toBeChecked();
      expect(box('Work')).not.toBeChecked();
      await pick('c4');
      expect(box('Trip')).not.toBeChecked();
      expect(box('Work')).toBeChecked();
      await pick('');
      expect(box('Work')).not.toBeChecked();

      await pick('c4');
      await userEvent.type(screen.getByLabelText('Amount'), '5');
      await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
      expect(apiSend).toHaveBeenCalledWith(
        'POST',
        '/api/transactions',
        expect.objectContaining({ categoryId: 'c4', tagIds: ['t2'] }),
      );
      // The form is empty again, so the next category starts from no ticks.
      expect(box('Work')).not.toBeChecked();
    });

    it('refuses more than 20 tags in plain words, without a request, and moves focus to them', async () => {
      apiSend.mockResolvedValue({ id: 'new1' });
      const many = Array.from({ length: 22 }, (_, i) => ({ ...tags[0]!, id: `m${i}`, name: `Tag ${i}` }));
      const defaults = [category({ defaultTagIds: many.slice(17).map((tag) => tag.id) })];
      render(<TransactionForm accounts={[account]} categories={defaults} tags={many} onDone={vi.fn()} />);
      for (const tag of many.slice(0, 17)) await userEvent.click(box(tag.name));
      await pick('c1');
      await userEvent.type(screen.getByLabelText('Amount'), '5');
      const add = () => userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
      await add();

      expect(apiSend).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('A transaction can have up to 20 tags. Untick 2.');
      const group = screen.getByRole('group', { name: 'Tags' });
      expect(group).toHaveFocus();
      expect(group).toHaveAccessibleDescription('A transaction can have up to 20 tags. Untick 2.');

      await userEvent.click(box('Tag 0'));
      expect(screen.getByRole('alert')).toHaveTextContent('Untick 1.');
      await userEvent.click(box('Tag 1'));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await add();
      expect(apiSend).toHaveBeenCalledTimes(1);
    });

    it('keeps the tags already on an edited transaction', async () => {
      apiSend.mockResolvedValue({});
      render(
        <TransactionForm
          accounts={[account]}
          categories={tagged}
          tags={tags}
          transaction={{ ...transaction, categoryId: 'c1', tagIds: ['t1'] }}
          onDone={vi.fn()}
        />,
      );
      await pick('c4');
      expect(box('Trip')).toBeChecked();
      expect(box('Work')).toBeChecked();
      await pick('');
      expect(box('Trip')).toBeChecked();
      expect(box('Work')).not.toBeChecked();
      await pick('c4');
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', {
        categoryId: 'c4',
        tagIds: ['t1', 't2'],
      });
    });
  });

  describe('with payees and tags', () => {
    const payees = [
      { id: 'p1', name: 'Shop', usage: 0, aliases: [] },
      { id: 'p2', name: 'Cafe', usage: 0, aliases: [] },
    ];
    const labelled = { ...transaction, payeeId: null } as unknown as TransactionDto;
    const renderForm = (props: Partial<React.ComponentProps<typeof TransactionForm>> = {}) =>
      render(
        <TransactionForm
          accounts={[account]}
          categories={categories}
          tags={tags}
          payees={payees}
          onDone={vi.fn()}
          {...props}
        />,
      );

    it('creates with payee and tags in exactly one POST', async () => {
      apiSend.mockResolvedValue({ id: 'new1' });
      renderForm();
      await userEvent.type(screen.getByLabelText('Amount'), '5');
      await userEvent.selectOptions(screen.getByLabelText('Payee'), 'p2');
      await userEvent.click(screen.getByRole('checkbox', { name: 'Trip' }));
      await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
      expect(apiSend).toHaveBeenCalledTimes(1);
      expect(apiSend).toHaveBeenCalledWith(
        'POST',
        '/api/transactions',
        expect.objectContaining({ payeeId: 'p2', tagIds: ['t1'] }),
      );
    });

    it('edits amount, payee and tags in exactly one PATCH', async () => {
      apiSend.mockResolvedValue({});
      renderForm({ transaction: labelled });
      await userEvent.clear(screen.getByLabelText('Amount'));
      await userEvent.type(screen.getByLabelText('Amount'), '20');
      await userEvent.selectOptions(screen.getByLabelText('Payee'), 'p1');
      await userEvent.click(screen.getByRole('checkbox', { name: 'Work' }));
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(apiSend).toHaveBeenCalledTimes(1);
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', {
        amount: '20',
        payeeId: 'p1',
        tagIds: ['t2'],
      });
    });

    it('makes no call for an unchanged edit', async () => {
      renderForm({ transaction: labelled });
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(apiSend).not.toHaveBeenCalled();
    });

    it('shows the error of a rejected POST and keeps the form filled', async () => {
      apiSend.mockRejectedValue(new Error('unknown payee'));
      renderForm();
      await userEvent.type(screen.getByLabelText('Amount'), '5');
      await userEvent.click(screen.getByRole('checkbox', { name: 'Trip' }));
      await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
      expect(await screen.findByText('unknown payee')).toBeInTheDocument();
      expect(screen.getByLabelText('Amount')).toHaveValue('5');
      expect(screen.getByRole('checkbox', { name: 'Trip' })).toBeChecked();
      expect(apiSend).toHaveBeenCalledTimes(1);
    });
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
    expect(screen.getByLabelText('Account')).toHaveValue('a1');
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

describe('TransactionForm planned and excluded toggles', () => {
  const real = { ...transaction, isPlanned: false, excludeFromStats: false } as TransactionDto;
  const planned = { ...real, isPlanned: true, time: '2026-06-20T12:00:00.000Z' } as TransactionDto;
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
    apiSend.mockResolvedValue({});
  });
  afterEach(() => vi.useRealTimers());

  it('offers both toggles off on a new transaction and sends them only when turned on', async () => {
    render(<TransactionForm accounts={[account]} categories={categories} onDone={vi.fn()} />);
    expect(screen.getByRole('switch', { name: 'Planned' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Exclude from statistics' })).not.toBeChecked();
    await userEvent.type(screen.getByLabelText('Amount'), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(apiSend.mock.calls[0]?.[2]).not.toHaveProperty('isPlanned');
    expect(apiSend.mock.calls[0]?.[2]).not.toHaveProperty('excludeFromStats');

    await userEvent.clear(screen.getByLabelText('Amount'));
    await userEvent.type(screen.getByLabelText('Amount'), '7');
    await userEvent.click(screen.getByRole('switch', { name: 'Planned' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Exclude from statistics' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(apiSend).toHaveBeenLastCalledWith(
      'POST',
      '/api/transactions',
      expect.objectContaining({ amount: '7', isPlanned: true, excludeFromStats: true }),
    );
    // After saving form starts again with both off.
    expect(screen.getByRole('switch', { name: 'Planned' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Exclude from statistics' })).not.toBeChecked();
  });

  it('shows neither toggle on a transfer', () => {
    render(
      <TransferForm
        accounts={[account, { ...account, id: 'a2', name: 'Other' }]}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByRole('switch', { name: 'Planned' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Exclude from statistics' })).not.toBeInTheDocument();
  });

  it('never offers the planned switch on a real transaction and round-trips the exclusion', async () => {
    render(<TransactionForm accounts={[account]} categories={categories} transaction={real} onDone={vi.fn()} />);
    expect(screen.queryByRole('switch', { name: 'Planned' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Exclude from statistics' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', { excludeFromStats: true });
  });

  it('shows an excluded transaction checked and clears the flag', async () => {
    const excluded = { ...real, excludeFromStats: true } as TransactionDto;
    render(<TransactionForm accounts={[account]} categories={categories} transaction={excluded} onDone={vi.fn()} />);
    expect(screen.getByRole('checkbox', { name: 'Exclude from statistics' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Exclude from statistics' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', { excludeFromStats: false });
  });

  it('confirms a planned transaction with a future date at the current time', async () => {
    render(<TransactionForm accounts={[account]} categories={categories} transaction={planned} onDone={vi.fn()} />);
    expect(screen.getByRole('switch', { name: 'Planned' })).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('switch', { name: 'Planned' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', {
      isPlanned: false,
      time: '2026-06-15T12:00:00.000Z',
    });
  });

  it('confirms on the local calendar day, stored as noon UTC, near local midnight outside UTC', async () => {
    zone.current = 'Europe/Warsaw';
    try {
      // 00:30 on 15 June in Warsaw is still 14 June in UTC.
      vi.setSystemTime(new Date('2026-06-14T22:30:00.000Z'));
      render(<TransactionForm accounts={[account]} categories={categories} transaction={planned} onDone={vi.fn()} />);
      await userEvent.click(screen.getByRole('switch', { name: 'Planned' }));
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', {
        isPlanned: false,
        time: '2026-06-15T12:00:00.000Z',
      });
    } finally {
      zone.current = 'UTC';
    }
  });

  it('keeps the date of a planned transaction in the past when confirming it', async () => {
    const overdue = { ...planned, time: '2026-06-10T12:00:00.000Z' } as TransactionDto;
    render(<TransactionForm accounts={[account]} categories={categories} transaction={overdue} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('switch', { name: 'Planned' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', { isPlanned: false });
  });
});

describe('TransactionForm moving to another account', () => {
  const other = { id: 'a2', name: 'Euro', currencyCode: 'EUR' } as AccountDto;
  const wallet = { ...account, currencyCode: 'USD' } as AccountDto;
  const usd = { ...transaction, currencyCode: 'USD' } as TransactionDto;

  it('sends the new account and warns when its currency differs', async () => {
    apiSend.mockResolvedValue({});
    render(<TransactionForm accounts={[wallet, other]} categories={[]} transaction={usd} onDone={vi.fn()} />);
    expect(screen.queryByText(/Enter the amount in that currency/)).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Account'), 'Euro');
    expect(screen.getByText('This account uses EUR. Enter the amount in that currency.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Amount'));
    await userEvent.type(screen.getByLabelText('Amount'), '11');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transactions/t1', { amount: '11', accountId: 'a2' });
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
  const change = (
    state: BaseCurrencyChangeDto['state'],
    extra: Partial<BaseCurrencyChangeDto> = {},
  ): BaseCurrencyChangeDto => ({
    state,
    baseCurrencyCode: 'EUR',
    startedAt: '2026-12-06T10:00:00.000Z',
    accountsDone: 0,
    accountsTotal: 2,
    skipped: 0,
    ...extra,
  });
  const renderForm = (code: string | null, initial: BaseCurrencyChangeDto | null = null) =>
    render(
      <BaseCurrencyChangeProvider initial={initial}>
        <BaseCurrencyForm currencies={currencies} baseCurrencyCode={code} />
      </BaseCurrencyChangeProvider>,
    );

  beforeEach(() => invalidate.mockReset());

  it('saves the chosen currency, confirms politely and refreshes the page data', async () => {
    apiSend.mockResolvedValue(change('done'));
    renderForm(null);
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/settings', { baseCurrencyCode: 'EUR' });
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('shows the progress of a change that runs in the background and says nothing else', async () => {
    apiSend.mockResolvedValue(change('running', { accountsDone: 1 }));
    renderForm('USD');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Converting accounts to EUR: 1 of 2')).toBeInTheDocument();
    const bar = screen.getByRole('progressbar', { name: 'Converting accounts to EUR' });
    expect(bar).toHaveAttribute('aria-valuetext', '1 of 2');
    expect(screen.getByRole('status')).toHaveTextContent('Converting accounts to EUR.');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('stays pending until the API has answered', async () => {
    let finish: (value: unknown) => void = () => {};
    apiSend.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderForm('USD');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    finish(change('done'));
    await screen.findByRole('status');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('warns when values had no exchange rate', async () => {
    apiSend.mockResolvedValue(change('done', { skipped: 3 }));
    renderForm('USD');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        '3 values had no exchange rate for their day and keep their previous base-currency value.',
      ),
    ).toBeInTheDocument();
  });

  it('asks before clearing budget amounts and resends with the confirmation', async () => {
    apiSend
      .mockRejectedValueOnce(new ApiError('conflict', 409, 'base_currency_locked_by_budget', { count: 4 }))
      .mockResolvedValueOnce(change('done'));
    renderForm('USD');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(
      'Changing the base currency clears all 4 budget amounts. Budget lines and their categories are kept.',
    );
    expect(invalidate).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change base currency' }));
    expect(apiSend).toHaveBeenLastCalledWith('PUT', '/api/settings', {
      baseCurrencyCode: 'EUR',
      clearBudgetAmounts: true,
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
  });

  it('sends nothing more when the confirmation is cancelled', async () => {
    apiSend.mockRejectedValueOnce(new ApiError('conflict', 409, 'base_currency_locked_by_budget', { count: 1 }));
    renderForm('USD');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(apiSend).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says what stopped a failed change in words and retries it with the same currency', async () => {
    apiSend.mockResolvedValueOnce(change('running'));
    renderForm('EUR', change('failed', { accountsDone: 1, error: 'revalue_failed' }));
    expect(
      screen.getByText(/stopped at 1 of 2\. Something went wrong while converting your accounts\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/revalue_failed/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/settings', { baseCurrencyCode: 'EUR' });
  });

  it('shows a refusal that is not about budgets', async () => {
    apiSend.mockRejectedValueOnce(new ApiError('Request failed (500)', 500));
    renderForm('USD');
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Request failed (500)')).toBeInTheDocument();
  });
});

describe('CategoriesPanel', () => {
  const tree = [
    category({ id: 'p', name: 'Food' }),
    category({ id: 'k', name: 'Groceries', parentId: 'p' }),
    category({ id: 'x', name: 'Transfer', type: 'internal' }),
    category({ id: 'o', name: 'Old', archived: true }),
  ];

  describe('default tags', () => {
    const tags = [
      { id: 't1', name: 'Trip', color: '#ff0000', usage: 0 },
      { id: 't2', name: 'Work', color: '#00ff00', usage: 0 },
    ];
    const picker = () => screen.getByRole('group', { name: 'Default tags' });
    const box = (name: string) => within(picker()).getByRole('checkbox', { name });

    it('adds a category with the ticked tags and clears the picker', async () => {
      apiSend.mockResolvedValue({});
      render(<CategoriesPanel categories={tree} tags={tags} onChanged={vi.fn()} />);
      await userEvent.type(screen.getByLabelText('Name'), 'Travel');
      await userEvent.click(box('Trip'));
      await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
      expect(apiSend).toHaveBeenCalledWith('POST', '/api/categories', {
        name: 'Travel',
        color: '#3b82f6',
        parentId: null,
        tagIds: ['t1'],
      });
      expect(box('Trip')).not.toBeChecked();
    });

    it("edits a category's tags, sends nothing when they stay, and returns focus to its row", async () => {
      apiSend.mockResolvedValue({});
      const food = [category({ defaultTagIds: ['t1'] })];
      render(<CategoriesPanel categories={food} tags={tags} onChanged={vi.fn()} />);
      const edit = () => userEvent.click(screen.getByRole('button', { name: 'Edit category Food' }));
      const save = () => userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

      await edit();
      expect(box('Trip')).toBeChecked();
      await save();
      expect(apiSend).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Edit category Food' })).toHaveFocus();

      await edit();
      await userEvent.click(box('Trip'));
      await save();
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/categories/c1', { tagIds: [] });

      await edit();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('button', { name: 'Edit category Food' })).toHaveFocus();
    });

    it('stops at 20 ticked tags and says why', async () => {
      const many = Array.from({ length: 21 }, (_, i) => ({ ...tags[0]!, id: `m${i}`, name: `Tag ${i}` }));
      const full = [category({ defaultTagIds: many.slice(0, 19).map((tag) => tag.id) })];
      render(<CategoriesPanel categories={full} tags={many} onChanged={vi.fn()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Edit category Food' }));
      const edited = screen.getAllByRole('group', { name: 'Default tags' })[0]!;
      const tick = (name: string) => within(edited).getByRole('checkbox', { name });
      expect(tick('Tag 20')).toBeEnabled();

      await userEvent.click(tick('Tag 19'));
      expect(tick('Tag 20')).toBeDisabled();
      expect(tick('Tag 19')).toBeEnabled();
      expect(edited).toHaveAccessibleDescription(/20 tags are ticked, the most allowed\. Untick one to pick another\./);

      await userEvent.click(tick('Tag 0'));
      expect(tick('Tag 20')).toBeEnabled();
      expect(edited).not.toHaveAccessibleDescription(/the most allowed/);
    });

    it('has no picker without tags', () => {
      render(<CategoriesPanel categories={tree} onChanged={vi.fn()} />);
      expect(screen.queryByRole('group', { name: 'Default tags' })).not.toBeInTheDocument();
    });
  });

  it('adds a category under a parent, archives and restores, and leaves internal ones alone', async () => {
    apiSend.mockResolvedValue({});
    const onChanged = vi.fn();
    render(<CategoriesPanel categories={tree} onChanged={onChanged} />);

    await userEvent.type(screen.getByLabelText('Name'), 'Travel');
    await userEvent.selectOptions(screen.getByLabelText('Parent category'), 'Food');
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/categories', {
      name: 'Travel',
      color: '#3b82f6',
      parentId: 'p',
    });

    await userEvent.click(screen.getByRole('button', { name: 'More actions for category Food' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/categories/p', { archived: true });
    await userEvent.click(screen.getByRole('button', { name: 'More actions for category Old' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Restore' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/categories/o', { archived: false });
    expect(screen.queryByRole('button', { name: /Transfer/ })).not.toBeInTheDocument();
  });

  it('marks subcategories for assistive technology and offers only valid parents when editing', async () => {
    render(<CategoriesPanel categories={tree} onChanged={vi.fn()} />);
    expect(screen.getByText('(subcategory of Food)')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Edit category Food' }));
    const options = screen.getAllByRole('option', { hidden: false }).map((o) => o.textContent);
    expect(screen.getByLabelText('Name')).toHaveValue('Food');
    // Food cannot move under itself or under its own subcategory.
    expect(options).not.toContain('Food');
    expect(options).not.toContain('Food / Groceries');
  });

  it('sends only the changed fields when editing', async () => {
    apiSend.mockResolvedValue({});
    render(<CategoriesPanel categories={tree} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit category Groceries' }));
    await userEvent.clear(screen.getByLabelText('Name'));
    await userEvent.type(screen.getByLabelText('Name'), 'Supermarket');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/categories/k', { name: 'Supermarket' });
  });
});

describe('DeleteCategoryPanel', () => {
  const tree = [
    category({ id: 'a', name: 'Dining' }),
    category({ id: 'b', name: 'Other' }),
    category({ id: 'c', name: 'Parent' }),
    category({ id: 'd', name: 'Child', parentId: 'c' }),
  ];

  it('asks where the transactions go and deletes with the chosen replacement', async () => {
    apiGet.mockResolvedValue({ count: 3 });
    apiSend.mockResolvedValue(null);
    const onDone = vi.fn();
    render(<DeleteCategoryPanel category={tree[0]!} categories={tree} onDone={onDone} onCancel={vi.fn()} />);

    expect(await screen.findByLabelText('Move 3 transactions to')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Move 3 transactions to'), 'Other');
    await userEvent.click(screen.getByRole('button', { name: 'Delete category' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/categories/a?replaceWith=b');
    expect(onDone).toHaveBeenCalled();
  });

  it('deletes straight away when nothing uses the category, and refuses one with subcategories', async () => {
    apiGet.mockResolvedValue({ count: 0 });
    apiSend.mockResolvedValue(null);
    const { unmount } = render(
      <DeleteCategoryPanel category={tree[1]!} categories={tree} onDone={vi.fn()} onCancel={vi.fn()} />,
    );
    expect(await screen.findByText('No transactions use this category.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete category' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/categories/b');
    unmount();

    render(<DeleteCategoryPanel category={tree[2]!} categories={tree} onDone={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText(/has subcategories/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete category' })).not.toBeInTheDocument();
  });
});

describe('BulkActions', () => {
  it('sets a category on the selected rows and reports skipped ones politely', async () => {
    apiSend.mockResolvedValue({ processed: 2, skipped: ['x'] });
    const onDone = vi.fn();
    render(<BulkActions ids={['a', 'b', 'x']} categories={categories} onDone={onDone} />);
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Category'), 'Food');
    await userEvent.click(screen.getByRole('button', { name: 'Set category' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions/bulk-update', {
      ids: ['a', 'b', 'x'],
      categoryId: 'c1',
    });
    expect(onDone).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('2 changed, 1 skipped.');
  });

  it('sets the typed note on the selected rows', async () => {
    apiSend.mockResolvedValue({ processed: 2, skipped: [] });
    render(<BulkActions ids={['a', 'b']} categories={[]} onDone={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Set note' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Note'), 'Holiday');
    await userEvent.click(screen.getByRole('button', { name: 'Set note' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions/bulk-update', { ids: ['a', 'b'], note: 'Holiday' });
  });

  it('clears the note with null, whatever is typed', async () => {
    apiSend.mockResolvedValue({ processed: 1, skipped: [] });
    render(<BulkActions ids={['a']} categories={[]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear note' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions/bulk-update', { ids: ['a'], note: null });
  });

  it('excludes the selected rows from statistics and includes them again', async () => {
    apiSend.mockResolvedValue({ processed: 1, skipped: [] });
    render(<BulkActions ids={['a']} categories={[]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Exclude from statistics' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/transactions/bulk-update', {
      ids: ['a'],
      excludeFromStats: true,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Include in statistics' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/transactions/bulk-update', {
      ids: ['a'],
      excludeFromStats: false,
    });
  });

  it('says why rows were skipped', async () => {
    apiSend.mockResolvedValue({ processed: 1, skipped: ['x'] });
    render(<BulkActions ids={['a', 'x']} categories={[]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear note' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      '1 changed, 1 skipped. Transfers are changed from the transfer itself.',
    );
  });

  it('trashes the selection', async () => {
    apiSend.mockResolvedValue({ processed: 1, skipped: [] });
    render(<BulkActions ids={['a']} categories={[]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Trash selected' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions/bulk-trash', { ids: ['a'] });
  });

  it('needs a second confirmation before deleting from the trash for good', async () => {
    apiSend.mockResolvedValue({ processed: 2, skipped: [] });
    render(<BulkActions ids={['a', 'b']} trashed categories={[]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    expect(apiSend).not.toHaveBeenCalled();
    expect(screen.getByText(/cannot be undone/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Restore selected' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions/bulk-delete', { ids: ['a', 'b'] });
  });

  it('shows the error and keeps the selection when the request fails', async () => {
    apiSend.mockRejectedValue(new Error('boom'));
    const onDone = vi.fn();
    render(<BulkActions ids={['a']} trashed categories={[]} onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Restore selected' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('DeleteAccountPanel', () => {
  const account = {
    id: 'a1',
    name: 'Wallet',
    category: 'general' as const,
    status: 'active' as const,
    currencyCode: 'USD',
    initialBalance: '0',
    currentBalance: '0',
    refCurrentBalance: '0',
    creditLimit: '0',
    refCreditLimit: '0',
    excludeFromStats: false,
  };

  it('explains that an account with transactions is archived instead', async () => {
    apiSend.mockRejectedValueOnce(new ApiError('Request failed (409)', 409));
    const onDone = vi.fn();
    render(<DeleteAccountPanel account={account} onDone={onDone} onCancel={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Archive it instead');
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('TransferForm', () => {
  const acc = (id: string, name: string, currencyCode: string): AccountDto => ({
    id,
    name,
    category: 'general',
    status: 'active',
    currencyCode,
    initialBalance: '0',
    currentBalance: '0',
    refCurrentBalance: '0',
    creditLimit: '0',
    refCreditLimit: '0',
    excludeFromStats: false,
  });

  beforeEach(() => vi.clearAllMocks());

  it('sends the same amount for accounts in one currency', async () => {
    apiSend.mockResolvedValue({});
    render(
      <TransferForm
        accounts={[acc('a', 'Wallet', 'USD'), acc('b', 'Savings', 'USD')]}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText(/Amount received/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Amount sent/), '25');
    await userEvent.click(screen.getByRole('button', { name: 'Transfer' }));
    expect(apiSend).toHaveBeenCalledWith(
      'POST',
      '/api/transfers',
      expect.objectContaining({ fromAccountId: 'a', toAccountId: 'b', fromAmount: '25', toAmount: '25' }),
    );
  });

  it('asks for the received amount when the currencies differ', async () => {
    apiSend.mockResolvedValue({});
    render(
      <TransferForm
        accounts={[acc('a', 'Wallet', 'USD'), acc('b', 'Zloty', 'PLN')]}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    await userEvent.type(screen.getByLabelText(/Amount sent/), '100');
    await userEvent.type(screen.getByLabelText(/Amount received \(PLN\)/), '400');
    await userEvent.click(screen.getByRole('button', { name: 'Transfer' }));
    expect(apiSend).toHaveBeenCalledWith(
      'POST',
      '/api/transfers',
      expect.objectContaining({ fromAmount: '100', toAmount: '400' }),
    );
  });

  it('clears the received amount when the target currency changes and keeps it when it does not', async () => {
    apiSend.mockResolvedValue({});
    const onDone = vi.fn();
    render(
      <TransferForm
        accounts={[
          acc('a', 'Wallet', 'USD'),
          acc('e', 'Euro', 'EUR'),
          acc('p', 'Zloty', 'PLN'),
          acc('q', 'Bank', 'PLN'),
        ]}
        onDone={onDone}
        onCancel={vi.fn()}
      />,
    );
    await userEvent.type(screen.getByLabelText(/Amount sent/), '100');
    await userEvent.type(screen.getByLabelText(/Amount received \(EUR\)/), '80');

    await userEvent.selectOptions(screen.getByLabelText('To account'), 'p');
    const received = screen.getByLabelText(/Amount received \(PLN\)/);
    expect(received).toHaveValue('');
    expect(received).toBeRequired();
    await userEvent.click(screen.getByRole('button', { name: 'Transfer' }));
    expect(apiSend).not.toHaveBeenCalled();

    await userEvent.type(received, '400');
    await userEvent.selectOptions(screen.getByLabelText('To account'), 'q');
    expect(screen.getByLabelText(/Amount received \(PLN\)/)).toHaveValue('400');
    await userEvent.click(screen.getByRole('button', { name: 'Transfer' }));
    expect(apiSend).toHaveBeenCalledWith(
      'POST',
      '/api/transfers',
      expect.objectContaining({ toAccountId: 'q', fromAmount: '100', toAmount: '400' }),
    );
    expect(onDone).toHaveBeenCalled();
  });

  it('shows the server error and stays open', async () => {
    apiSend.mockRejectedValue(new Error('a transfer needs two different accounts'));
    const onDone = vi.fn();
    render(
      <TransferForm
        accounts={[acc('a', 'Wallet', 'USD'), acc('b', 'Savings', 'USD')]}
        onDone={onDone}
        onCancel={vi.fn()}
      />,
    );
    await userEvent.type(screen.getByLabelText(/Amount sent/), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Transfer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('two different accounts');
    expect(onDone).not.toHaveBeenCalled();
  });

  describe('editing', () => {
    const transfer: TransferDto = {
      transferId: 'tr1',
      fromTransactionId: 'l1',
      toTransactionId: 'l2',
      fromAccountId: 'b',
      toAccountId: 'c',
      fromCurrencyCode: 'USD',
      toCurrencyCode: 'USD',
      fromAmount: '30',
      toAmount: '30',
      refAmount: '30',
      time: '2026-01-10T08:15:00.000Z',
      note: 'Rainy day',
      trashed: false,
    };
    const accounts = [acc('a', 'Wallet', 'USD'), acc('b', 'Savings', 'USD'), acc('c', 'Cash', 'USD')];

    it('starts with the transfer and saves both legs with PATCH', async () => {
      apiSend.mockResolvedValue({});
      const onDone = vi.fn();
      render(<TransferForm accounts={accounts} transfer={transfer} onDone={onDone} onCancel={vi.fn()} />);
      expect(screen.getByLabelText('From account')).toHaveValue('b');
      expect(screen.getByLabelText('To account')).toHaveValue('c');
      expect(screen.getByLabelText('Transfer date')).toHaveValue('2026-01-10');
      // Amounts start at the currency's precision: the stored 30 shows as 30.00.
      expect(screen.getByLabelText(/Amount sent/)).toHaveValue('30.00');
      expect(screen.getByLabelText('Transfer note')).toHaveValue('Rainy day');
      expect(screen.queryByLabelText(/Amount received/)).not.toBeInTheDocument();

      await userEvent.selectOptions(screen.getByLabelText('To account'), 'a');
      await userEvent.clear(screen.getByLabelText(/Amount sent/));
      await userEvent.type(screen.getByLabelText(/Amount sent/), '45');
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transfers/tr1', {
        fromAccountId: 'b',
        toAccountId: 'a',
        fromAmount: '45',
        toAmount: '45',
      });
      expect(onDone).toHaveBeenCalled();
      expect(screen.getByLabelText(/Amount sent/)).toHaveValue('45');
    });

    it('sends the time and the note only when they changed, so each leg keeps its own', async () => {
      apiSend.mockResolvedValue({});
      render(<TransferForm accounts={accounts} transfer={transfer} onDone={vi.fn()} onCancel={vi.fn()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend.mock.calls[0]![2]).not.toHaveProperty('time');
      expect(apiSend.mock.calls[0]![2]).not.toHaveProperty('note');

      const date = screen.getByLabelText('Transfer date');
      await userEvent.clear(date);
      await userEvent.type(date, '2026-02-03');
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend.mock.calls[1]![2]).toMatchObject({ time: '2026-02-03T12:00:00.000Z' });
      expect(apiSend.mock.calls[1]![2]).not.toHaveProperty('note');

      const note = screen.getByLabelText('Transfer note');
      await userEvent.clear(note);
      await userEvent.type(note, '  Emergency fund ');
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend.mock.calls[2]![2]).toMatchObject({ note: 'Emergency fund' });
    });

    it('shows the received amount only for two currencies', async () => {
      apiSend.mockResolvedValue({});
      render(
        <TransferForm
          accounts={[acc('a', 'Wallet', 'USD'), acc('p', 'Zloty', 'PLN')]}
          transfer={{ ...transfer, fromAccountId: 'a', toAccountId: 'p', toCurrencyCode: 'PLN', toAmount: '108' }}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.getByLabelText(/Amount received \(PLN\)/)).toHaveValue('108.00');
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).toHaveBeenCalledWith(
        'PATCH',
        '/api/transfers/tr1',
        expect.objectContaining({ fromAmount: '30.00', toAmount: '108.00' }),
      );
    });

    it('asks for the received amount, empty and required, when a one-currency transfer moves to another currency', async () => {
      apiSend.mockResolvedValue({});
      const onDone = vi.fn();
      render(
        <TransferForm
          accounts={[...accounts, acc('p', 'Zloty', 'PLN')]}
          transfer={transfer}
          onDone={onDone}
          onCancel={vi.fn()}
        />,
      );
      await userEvent.selectOptions(screen.getByLabelText('To account'), 'p');
      const received = screen.getByLabelText(/Amount received \(PLN\)/);
      // The stored 30 is in USD, so it is not offered as the PLN amount.
      expect(received).toHaveValue('');
      expect(received).toBeRequired();

      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).not.toHaveBeenCalled();
      expect(onDone).not.toHaveBeenCalled();

      await userEvent.type(received, '108.5');
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transfers/tr1', {
        fromAccountId: 'b',
        toAccountId: 'p',
        fromAmount: '30.00',
        toAmount: '108.5',
      });
      expect(onDone).toHaveBeenCalled();
    });

    it('clears the received amount when the target moves to another currency and keeps it within one', async () => {
      apiSend.mockResolvedValue({});
      const onDone = vi.fn();
      render(
        <TransferForm
          accounts={[
            acc('a', 'Wallet', 'USD'),
            acc('p', 'Zloty', 'PLN'),
            acc('q', 'Bank', 'PLN'),
            acc('e', 'Euro', 'EUR'),
          ]}
          transfer={{ ...transfer, fromAccountId: 'a', toAccountId: 'p', toCurrencyCode: 'PLN', toAmount: '108' }}
          onDone={onDone}
          onCancel={vi.fn()}
        />,
      );
      const stored = screen.getByLabelText(/Amount received \(PLN\)/);
      await userEvent.clear(stored);
      await userEvent.type(stored, '110');
      await userEvent.selectOptions(screen.getByLabelText('To account'), 'q');
      expect(screen.getByLabelText(/Amount received \(PLN\)/)).toHaveValue('110');

      await userEvent.selectOptions(screen.getByLabelText('To account'), 'e');
      const received = screen.getByLabelText(/Amount received \(EUR\)/);
      // The 110 is in PLN, so it is not offered as the EUR amount.
      expect(received).toHaveValue('');
      expect(received).toBeRequired();
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).not.toHaveBeenCalled();

      await userEvent.type(received, '25');
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transfers/tr1', {
        fromAccountId: 'a',
        toAccountId: 'e',
        fromAmount: '30.00',
        toAmount: '25',
      });
      expect(onDone).toHaveBeenCalled();
    });

    it('drops the received amount when a two-currency transfer moves into one currency', async () => {
      apiSend.mockResolvedValue({});
      render(
        <TransferForm
          accounts={[acc('a', 'Wallet', 'USD'), acc('p', 'Zloty', 'PLN'), acc('c', 'Cash', 'USD')]}
          transfer={{ ...transfer, fromAccountId: 'a', toAccountId: 'p', toCurrencyCode: 'PLN', toAmount: '108' }}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      await userEvent.selectOptions(screen.getByLabelText('To account'), 'c');
      expect(screen.queryByLabelText(/Amount received/)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).toHaveBeenCalledWith(
        'PATCH',
        '/api/transfers/tr1',
        expect.objectContaining({ toAccountId: 'c', fromAmount: '30.00', toAmount: '30.00' }),
      );
    });

    it('focuses the first field, clears an empty note to null and cancels without saving', async () => {
      apiSend.mockResolvedValue({});
      const onCancel = vi.fn();
      render(<TransferForm accounts={accounts} transfer={transfer} onDone={vi.fn()} onCancel={onCancel} />);
      expect(screen.getByLabelText('From account')).toHaveFocus();

      await userEvent.clear(screen.getByLabelText('Transfer note'));
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/transfers/tr1', expect.objectContaining({ note: null }));

      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onCancel).toHaveBeenCalledOnce();
      expect(apiSend).toHaveBeenCalledOnce();
    });

    it('keeps the dialog content and shows the API error when the save fails', async () => {
      apiSend.mockRejectedValue(new Error('no exchange rate GBP/PLN on or before 2026-01-10; send refAmount'));
      const onDone = vi.fn();
      render(<TransferForm accounts={accounts} transfer={transfer} onDone={onDone} onCancel={vi.fn()} />);
      await userEvent.clear(screen.getByLabelText(/Amount sent/));
      await userEvent.type(screen.getByLabelText(/Amount sent/), '45');
      await userEvent.click(screen.getByRole('button', { name: 'Save transfer' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('send refAmount');
      expect(onDone).not.toHaveBeenCalled();
      expect(screen.getByLabelText(/Amount sent/)).toHaveValue('45');
      expect(screen.getByRole('button', { name: 'Save transfer' })).toBeEnabled();
    });
  });
});

describe('TagsPanel', () => {
  const tags = [{ id: 't1', name: 'Trip', color: '#ff0000', usage: 2 }];
  beforeEach(() => vi.clearAllMocks());

  it('adds a tag with its color and says when the name is taken', async () => {
    apiSend.mockRejectedValueOnce(new ApiError('Request failed (409)', 409));
    const onChanged = vi.fn();
    render(<TagsPanel tags={tags} onChanged={onChanged} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Trip');
    await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/tags', { name: 'Trip', color: '#6b7280' });
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('renames through the same form and asks twice before deleting', async () => {
    apiSend.mockResolvedValue({});
    const onChanged = vi.fn();
    render(<TagsPanel tags={tags} onChanged={onChanged} />);
    await userEvent.click(screen.getByRole('button', { name: 'Rename tag Trip' }));
    expect(screen.getByLabelText('Name')).toHaveFocus();
    await userEvent.clear(screen.getByLabelText('Name'));
    await userEvent.type(screen.getByLabelText('Name'), 'Holiday');
    await userEvent.click(screen.getByRole('button', { name: 'Save tag' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/tags/t1', { name: 'Holiday', color: '#ff0000' });

    await userEvent.click(screen.getByRole('button', { name: 'Delete tag Trip' }));
    expect(apiSend).not.toHaveBeenCalledWith('DELETE', expect.anything());
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete tag Trip' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/tags/t1');
  });
});

describe('payees', () => {
  const payees = [{ id: 'p1', name: 'Shop', aliases: ['SHOP 1'], usage: 2 }];
  beforeEach(() => vi.clearAllMocks());

  it('adds a payee with its aliases split on commas and newlines', async () => {
    apiSend.mockResolvedValue({});
    render(<PayeesPanel payees={[]} onChanged={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Shop');
    await userEvent.type(screen.getByLabelText('Aliases'), 'A, B , ,A');
    await userEvent.click(screen.getByRole('button', { name: 'Add payee' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/payees', { name: 'Shop', aliases: ['A', 'B'] });
  });

  it('renames only when the name changed and always replaces the aliases', async () => {
    apiSend.mockResolvedValue({});
    render(<PayeesPanel payees={payees} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit payee Shop' }));
    await userEvent.clear(screen.getByLabelText('Aliases'));
    await userEvent.type(screen.getByLabelText('Aliases'), 'X');
    await userEvent.click(screen.getByRole('button', { name: 'Save payee' }));
    expect(apiSend).toHaveBeenCalledTimes(1);
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/payees/p1/aliases', { aliases: ['X'] });
  });

  it('shows a clear message when the name or an alias is taken', async () => {
    apiSend.mockRejectedValue(new ApiError('conflict', 409));
    render(<PayeesPanel payees={[]} onChanged={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Shop');
    await userEvent.click(screen.getByRole('button', { name: 'Add payee' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
  });

  it('asks for confirmation before deleting', async () => {
    apiSend.mockResolvedValue(undefined);
    render(<PayeesPanel payees={payees} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for payee Shop' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(apiSend).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete payee' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/payees/p1');
  });

  it('sets the chosen payee on a new transaction', async () => {
    apiSend.mockResolvedValue({ id: 'new1' });
    render(<TransactionForm accounts={[account]} categories={categories} payees={payees} onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Amount'), '5');
    await userEvent.selectOptions(screen.getByLabelText('Payee'), 'p1');
    await userEvent.click(screen.getByRole('button', { name: 'Add transaction' }));
    expect(apiSend).toHaveBeenCalledTimes(1);
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transactions', expect.objectContaining({ payeeId: 'p1' }));
  });
});

describe('BudgetView', () => {
  const budget: BudgetDto = {
    month: '2026-01',
    currencyCode: 'USD',
    lines: [
      {
        id: 'l1',
        name: 'Groceries',
        categoryIds: ['c1'],
        carry: 'none' as const,
        groupId: null,
        note: null,
        assigned: '100',
        carriedIn: '0',
        spent: '130',
        remaining: '-30',
      },
    ],
    groups: [],
    note: null,
    pace: { day: 0, days: 30, daysLeft: 30, spentPercent: null, expectedPercent: null, basis: 'elapsed', state: null },
    unbudgeted: '7',
    totals: { assigned: '100', carriedIn: '0', spent: '130', remaining: '-30' },
  };
  const cats: CategoryDto[] = [{ ...categories[0]!, id: 'c1', name: 'Food', parentId: null, type: 'custom' }];
  beforeEach(() => vi.clearAllMocks());

  it('shows totals, flags an overspent line in words and the spending outside any line', () => {
    render(<BudgetView budget={budget} categories={cats} onChanged={vi.fn()} />);
    const row = screen.getByRole('row', { name: /Groceries/ });
    expect(row).toHaveTextContent('overspent');
    expect(row).toHaveTextContent('Food');
    expect(screen.getByRole('row', { name: /Total/ })).toBeInTheDocument();
    expect(screen.getByText(/Not in any line/)).toHaveTextContent('USD 7.00');
  });

  it('assigns an amount for the shown month', async () => {
    apiSend.mockResolvedValue({});
    const onChanged = vi.fn();
    render(<BudgetView budget={budget} categories={cats} onChanged={onChanged} />);
    const input = screen.getByLabelText('Assigned for Groceries');
    await userEvent.clear(input);
    await userEvent.type(input, '150.5');
    await userEvent.click(screen.getByRole('button', { name: 'Set Groceries' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/budget/lines/l1/assignments/2026-01', { amount: '150.5' });
    expect(onChanged).toHaveBeenCalled();
  });

  it('shows at rest the digits the Assigned field holds, extra decimals included, and sends them on Set', async () => {
    apiSend.mockResolvedValue({});
    const exact = {
      ...budget,
      currencyCode: 'PLN',
      lines: [{ ...budget.lines[0]!, assigned: '1400.125' }],
    };
    render(<BudgetView budget={exact} categories={cats} onChanged={vi.fn()} />);
    const input = screen.getByLabelText<HTMLInputElement>('Assigned for Groceries');
    // At rest the figure after the field covers it; focused, the field shows its own text.
    const atRest = input.nextElementSibling?.textContent;
    expect(atRest).toBe('1,400.125');
    await userEvent.click(input);
    expect(input).toHaveValue('1400.125');
    expect(atRest?.replaceAll(',', '')).toBe(input.value);
    await userEvent.click(screen.getByRole('button', { name: 'Set Groceries' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/budget/lines/l1/assignments/2026-01', { amount: '1400.125' });
  });

  it('adds a line with the ticked categories and explains a category conflict', async () => {
    apiSend.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError('conflict', 409));
    render(<BudgetView budget={budget} categories={cats} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    await userEvent.type(screen.getByLabelText('Line name'), 'Treats');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Food' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/budget/lines', {
      name: 'Treats',
      categoryIds: ['c1'],
      carry: 'none',
    });

    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    await userEvent.type(screen.getByLabelText('Line name'), 'Again');
    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('one line only');
  });

  it('sends the chosen carry mode and shows what a line carried in', async () => {
    apiSend.mockResolvedValue({});
    const carrying = { ...budget, lines: [{ ...budget.lines[0]!, carry: 'floor' as const, carriedIn: '25' }] };
    render(<BudgetView budget={carrying} categories={cats} onChanged={vi.fn()} />);
    expect(screen.getByRole('row', { name: /Groceries/ })).toHaveTextContent('USD 25.00');

    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    await userEvent.type(screen.getByLabelText('Line name'), 'Fun');
    await userEvent.selectOptions(screen.getByLabelText('Carry over to the next month'), 'signed');
    await userEvent.click(screen.getByRole('button', { name: 'Add line' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/budget/lines', {
      name: 'Fun',
      categoryIds: [],
      carry: 'signed',
    });
  });

  it('copies the assignments of the previous month and reports how many', async () => {
    apiSend.mockResolvedValue({ copied: 2 });
    render(<BudgetView budget={budget} categories={cats} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Copy previous month' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/budget/copy', { from: '2025-12', to: '2026-01' });
    expect(await screen.findByRole('status')).toHaveTextContent('Copied 2 assignments.');
  });

  it('asks for confirmation before deleting a line', async () => {
    apiSend.mockResolvedValue(undefined);
    render(<BudgetView budget={budget} categories={cats} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for line Groceries' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(apiSend).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete line' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/budget/lines/l1');
  });
});

describe('GoalsPanel', () => {
  const account = { id: 'a1', name: 'Wallet', currencyCode: 'USD' } as AccountDto;
  const goal = {
    id: 'g1',
    name: 'Holiday',
    currencyCode: 'USD',
    targetAmount: '1000',
    targetDate: '2027-12-31',
    status: 'active' as const,
    accounts: [{ accountId: 'a1', sharePercent: '50', fixedAmount: null, backed: '125', rateMissing: false }],
    backed: '125',
    remaining: '875',
    percent: 12,
    progress: 'in_progress' as const,
    monthlyNeeded: '73.00',
  };
  beforeEach(() => vi.clearAllMocks());

  it('asks for an account first when there is none', () => {
    render(<GoalsPanel goals={[]} accounts={[]} onChanged={vi.fn()} />);
    expect(screen.getByText(/Add an account first/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add goal' })).not.toBeInTheDocument();
  });

  it('creates a goal in the currency of an account', async () => {
    apiSend.mockResolvedValue({});
    render(<GoalsPanel goals={[]} accounts={[account]} onChanged={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Goal name'), 'Car');
    await userEvent.type(screen.getByLabelText('Target amount'), '5000');
    await userEvent.click(screen.getByRole('button', { name: 'Add goal' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/goals', {
      name: 'Car',
      targetAmount: '5000',
      targetDate: null,
      currencyCode: account.currencyCode,
    });
  });

  it('shows progress in numbers and words, not colour alone', () => {
    render(<GoalsPanel goals={[goal]} accounts={[account]} onChanged={vi.fn()} />);
    expect(screen.getByRole('progressbar', { name: 'Progress of Holiday' })).toHaveAttribute('aria-valuenow', '12');
    // The status words, the target date and the monthly amount are a line each.
    const status = screen.getByText('In progress');
    expect(status.nextElementSibling).toHaveTextContent(/^Target .+$/);
    expect(status.nextElementSibling?.nextElementSibling).toHaveTextContent(/^Needed each month: USD .+$/);
    expect(screen.getByText(/12%/)).toBeInTheDocument();
  });

  it('saves the accounts that back a goal and explains an over-capacity share', async () => {
    apiSend.mockResolvedValueOnce({}).mockRejectedValueOnce(new ApiError('conflict', 409, 'share_over_capacity'));
    render(<GoalsPanel goals={[{ ...goal, accounts: [] }]} accounts={[account]} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Accounts of Holiday' }));
    await userEvent.selectOptions(screen.getByLabelText(`How ${account.name} backs Holiday`), 'fixed');
    await userEvent.type(screen.getByLabelText(`Value for ${account.name}`), '300');
    await userEvent.click(screen.getByRole('button', { name: 'Save accounts' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/goals/g1/accounts', {
      accounts: [{ accountId: account.id, fixedAmount: '300' }],
    });

    await userEvent.click(screen.getByRole('button', { name: 'Accounts of Holiday' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save accounts' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('more than 100%');
  });

  it('offers accounts in other currencies and says when one has no exchange rate yet', async () => {
    apiSend.mockResolvedValue({});
    const euro = { id: 'a2', name: 'Euro savings', currencyCode: 'EUR' } as AccountDto;
    const linked = {
      ...goal,
      accounts: [{ accountId: 'a2', sharePercent: null, fixedAmount: '50', backed: '0', rateMissing: true }],
    };
    render(<GoalsPanel goals={[linked]} accounts={[account, euro]} onChanged={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('No exchange rate is stored yet for Euro savings');

    await userEvent.click(screen.getByRole('button', { name: 'Accounts of Holiday' }));
    expect(within(screen.getByRole('form', { name: 'Accounts of Holiday' })).getByText('EUR')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save accounts' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/goals/g1/accounts', {
      accounts: [{ accountId: 'a2', fixedAmount: '50' }],
    });
  });

  it('changes the status and asks for a second click before deleting', async () => {
    apiSend.mockResolvedValue({});
    render(<GoalsPanel goals={[goal]} accounts={[account]} onChanged={vi.fn()} />);
    await userEvent.selectOptions(screen.getByLabelText('Status of Holiday'), 'paused');
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/goals/g1', { status: 'paused' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete goal Holiday' }));
    expect(apiSend).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete goal Holiday' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/goals/g1');
  });
});

describe('RecurringPanel', () => {
  const account = { id: 'a1', name: 'Wallet', currencyCode: 'USD' } as AccountDto;
  const rule = {
    id: 'r1',
    name: 'Rent',
    accountId: 'a1',
    categoryId: null,
    type: 'expense' as const,
    amount: '800',
    refAmount: '800',
    note: null,
    unit: 'month' as const,
    interval: 1,
    startDate: '2026-01-01',
    endDate: null,
    nextDate: '2026-02-01',
    autoRecord: false,
    status: 'active' as const,
    paymentCount: 0,
    variableAmount: false,
    currencyCode: 'USD',
    occurrenceTotal: null,
    kind: 'subscription' as const,
  };
  beforeEach(() => {
    vi.clearAllMocks();
    // No suggested recurring payments.
    apiGet.mockResolvedValue([]);
  });

  it('asks for an account first when there is none', () => {
    render(<RecurringPanel rules={[]} accounts={[]} categories={[]} onChanged={vi.fn()} />);
    expect(screen.getByText(/Add an account first/)).toBeInTheDocument();
  });

  it('creates a rule with the schedule from the form', async () => {
    apiSend.mockResolvedValue({});
    render(<RecurringPanel rules={[]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    await userEvent.type(screen.getByLabelText('Payment name'), 'Gym');
    await userEvent.type(screen.getByLabelText('Payment amount'), '29.99');
    await userEvent.clear(screen.getByLabelText('Repeat every'));
    await userEvent.type(screen.getByLabelText('Repeat every'), '2');
    await userEvent.selectOptions(screen.getByLabelText('Repeat unit'), 'week');
    await userEvent.click(screen.getByLabelText('Record automatically when due'));
    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    expect(apiSend).toHaveBeenCalledWith(
      'POST',
      '/api/recurring',
      expect.objectContaining({
        name: 'Gym',
        amount: '29.99',
        accountId: 'a1',
        type: 'expense',
        unit: 'week',
        interval: 2,
        autoRecord: true,
        categoryId: null,
        endDate: null,
      }),
    );
  });

  it('shows the schedule and flags an overdue payment in words', () => {
    render(<RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    const row = within(screen.getByRole('table', { name: 'Recurring payments' })).getByRole('row', { name: /Rent/ });
    expect(row).toHaveTextContent('Every month');
    expect(row).toHaveTextContent('1 Feb 2026');
    expect(row).toHaveTextContent('overdue');
  });

  it('leaves overdue labels out of the server render and adds them after hydration without a mismatch', async () => {
    const panel = (
      <RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={vi.fn()} loadedOn="2026-01-15" />
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(panel);
    document.body.appendChild(container);
    expect(container).not.toHaveTextContent('overdue');
    // The upcoming list is placed by the load day until the local date is known.
    expect(within(container).getByRole('table', { name: 'Upcoming recurring payments' })).toHaveTextContent(
      '1 Feb 2026',
    );
    const onRecoverableError = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(container, panel, { onRecoverableError });
      });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      expect(within(container).getByRole('row', { name: /Rent.*Every month/ })).toHaveTextContent('overdue');
    } finally {
      act(() => root?.unmount());
      consoleError.mockRestore();
      container.remove();
    }
  });

  it('labels dates two days before the load day overdue on the server and later ones after hydration', async () => {
    // The load day is the UTC date; every time zone's local date is that day, the day before or the day after.
    const loadedOn = new Date().toISOString().slice(0, 10);
    const old = { ...rule, id: 'r-old', name: 'Gym', nextDate: addDays(loadedOn, -2) };
    const edge = { ...rule, id: 'r-edge', name: 'Phone', nextDate: addDays(loadedOn, -1) };
    const panel = (
      <RecurringPanel
        rules={[old, edge]}
        accounts={[account]}
        categories={[]}
        onChanged={vi.fn()}
        loadedOn={loadedOn}
      />
    );
    const container = document.createElement('div');
    container.innerHTML = renderToString(panel);
    document.body.appendChild(container);
    const upcomingRow = (date: string) =>
      within(container)
        .getByRole('table', { name: 'Upcoming recurring payments' })
        .querySelector(`time[datetime="${date}"]`)!
        .closest('tr')!;
    const ruleRow = (name: RegExp) =>
      within(within(container).getByRole('table', { name: 'Recurring payments' })).getByRole('row', { name });
    const onRecoverableError = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      expect(upcomingRow(old.nextDate)).toHaveTextContent('overdue');
      expect(ruleRow(/Gym/)).toHaveTextContent('overdue');
      expect(upcomingRow(edge.nextDate)).not.toHaveTextContent('overdue');
      expect(ruleRow(/Phone/)).not.toHaveTextContent('overdue');
      await act(async () => {
        root = hydrateRoot(container, panel, { onRecoverableError });
      });
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(consoleError).not.toHaveBeenCalled();
      expect(upcomingRow(old.nextDate)).toHaveTextContent('overdue');
      // After hydration the day before the load day is overdue only where the local date has moved past it.
      const edgeOverdue = edge.nextDate < localToday();
      expect(upcomingRow(edge.nextDate).textContent?.includes('overdue')).toBe(edgeOverdue);
      expect(ruleRow(/Phone/).textContent?.includes('overdue')).toBe(edgeOverdue);
    } finally {
      act(() => root?.unmount());
      consoleError.mockRestore();
      container.remove();
    }
  });

  it('lists the upcoming occurrences, longer with a wider horizon, and says when nothing is due', async () => {
    const monthly = { ...rule, nextDate: '2099-01-31', startDate: '2099-01-31' };
    const { rerender } = render(
      <RecurringPanel rules={[monthly]} accounts={[account]} categories={[]} onChanged={vi.fn()} />,
    );
    expect(screen.getByText('Nothing is due in the next 30 days.')).toBeInTheDocument();

    rerender(<RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    const upcoming = screen.getByRole('table', { name: 'Upcoming recurring payments' });
    expect(within(upcoming).getAllByRole('row').length).toBeGreaterThan(1);
    expect(within(upcoming).getAllByRole('row')[1]).toHaveTextContent('overdue');

    const before = within(upcoming).getAllByRole('row').length;
    await userEvent.selectOptions(screen.getByLabelText('Show the next'), '365');
    expect(
      within(screen.getByRole('table', { name: 'Upcoming recurring payments' })).getAllByRole('row').length,
    ).toBeGreaterThan(before);
  });

  it('records, skips and pauses through the API', async () => {
    apiSend.mockResolvedValue({});
    render(<RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Record recurring payment Rent' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/recurring/r1/record');
    await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Rent' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Skip next' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/recurring/r1/skip');
    await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Rent' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Pause' }));
    expect(apiSend).toHaveBeenLastCalledWith('PATCH', '/api/recurring/r1', { status: 'paused' });
  });

  it('offers no record or skip once the rule has ended', () => {
    render(
      <RecurringPanel rules={[{ ...rule, nextDate: null }]} accounts={[account]} categories={[]} onChanged={vi.fn()} />,
    );
    expect(
      within(screen.getByRole('table', { name: 'Recurring payments' })).getByRole('row', { name: /Rent/ }),
    ).toHaveTextContent('Ended');
    expect(screen.queryByRole('button', { name: 'Record recurring payment Rent' })).not.toBeInTheDocument();
  });

  it('edits only the amount, name, kind, end date and automation of an existing rule', async () => {
    apiSend.mockResolvedValue({});
    render(<RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Rent' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByLabelText('Repeat unit')).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('Payment amount'));
    await userEvent.type(screen.getByLabelText('Payment amount'), '850');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(apiSend).toHaveBeenCalledWith('PATCH', '/api/recurring/r1', {
      name: 'Rent',
      kind: 'subscription',
      amount: '850',
      variableAmount: false,
      endDate: null,
      autoRecord: false,
    });
  });

  it('asks for confirmation before deleting', async () => {
    apiSend.mockResolvedValue(undefined);
    render(<RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Rent' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(apiSend).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Delete recurring payment' }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/recurring/r1');
  });
});

describe('ImportExportPanel', () => {
  const batch = { id: 'b1', createdAt: '2026-01-10T12:00:00.000Z', rowCount: 3, active: 3 };
  const file = (text: string) => new File([text], 'transactions.csv', { type: 'text/csv' });
  beforeEach(() => vi.clearAllMocks());

  it('links the export download', () => {
    render(<ImportExportPanel batches={[]} onChanged={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'Download transactions CSV' })).toHaveAttribute(
      'href',
      '/api/export/transactions.csv',
    );
    expect(screen.getByText('No imports yet.')).toBeInTheDocument();
  });

  it('checks the file first and imports it only after the check', async () => {
    apiSend.mockResolvedValueOnce({ rows: 2, imported: 0 }).mockResolvedValueOnce({ rows: 2, imported: 2 });
    const onChanged = vi.fn();
    render(<ImportExportPanel batches={[]} onChanged={onChanged} />);
    expect(screen.getByRole('button', { name: 'Check file' })).toBeDisabled();

    await userEvent.upload(screen.getByLabelText('CSV file'), file('date,account\n'));
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/import/transactions', {
      csv: 'date,account\n',
      dryRun: true,
      mapping: {},
    });
    expect(await screen.findByRole('status')).toHaveTextContent('2 transactions are ready');

    await userEvent.click(screen.getByRole('button', { name: 'Import 2 transactions' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/import/transactions', {
      csv: 'date,account\n',
      dryRun: false,
      mapping: {},
    });
    expect(await screen.findByText('Imported 2 transactions.')).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it('lists the problems of a refused file and does not offer the import', async () => {
    const problems = [
      { row: 3, message: 'unknown account "X"' },
      { row: 5, message: 'amount "-1" must be a positive decimal with a dot' },
    ];
    apiSend.mockRejectedValue(new ApiError('Request failed (422)', 422, 'invalid_csv', { problems }));
    render(<ImportExportPanel batches={[]} onChanged={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('CSV file'), file('x'));
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Row 3: unknown account "X"');
    expect(alert).toHaveTextContent('2 problems');
    expect(screen.queryByRole('button', { name: /^Import \d/ })).not.toBeInTheDocument();
  });

  it('offers a column for each field after a refusal and sends the chosen mapping', async () => {
    const headers = ['Day', 'Wallet name', 'Kind', 'Sum'];
    const problems = [{ row: 1, message: 'missing columns: date, account, type, amount' }];
    apiSend
      .mockRejectedValueOnce(
        new ApiError('Request failed (422)', 422, 'invalid_csv', { problems, headers, mapping: {} }),
      )
      .mockResolvedValueOnce({
        rows: 1,
        imported: 0,
        newPayees: 1,
        newTags: 2,
        headers,
        mapping: { date: 'Day', account: 'Wallet name', type: 'Kind', amount: 'Sum' },
      });
    render(<ImportExportPanel batches={[]} onChanged={vi.fn()} />);
    await userEvent.upload(screen.getByLabelText('CSV file'), file('x'));
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    await screen.findByRole('alert');

    await userEvent.selectOptions(screen.getByLabelText('date (required)'), 'Day');
    await userEvent.selectOptions(screen.getByLabelText('account (required)'), 'Wallet name');
    await userEvent.selectOptions(screen.getByLabelText('type (required)'), 'Kind');
    await userEvent.selectOptions(screen.getByLabelText('amount (required)'), 'Sum');
    await userEvent.click(screen.getByRole('button', { name: 'Check file' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/import/transactions', {
      csv: 'x',
      dryRun: true,
      mapping: { date: 'Day', account: 'Wallet name', type: 'Kind', amount: 'Sum' },
    });
    expect(await screen.findByRole('status')).toHaveTextContent('creating 1 new payees and 2 new tags');
    // Changing a column asks for a new check before the import.
    await userEvent.selectOptions(screen.getByLabelText('amount (required)'), 'Kind');
    expect(screen.getByRole('button', { name: 'Check file' })).toBeInTheDocument();
  });

  it('undoes an earlier import and has nothing to undo once it is all in the trash', async () => {
    apiSend.mockResolvedValue({ trashed: 3 });
    const { rerender } = render(<ImportExportPanel batches={[batch]} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /^Undo import of 3 transactions/ }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/import/batches/b1/undo');
    rerender(<ImportExportPanel batches={[{ ...batch, active: 0 }]} onChanged={vi.fn()} />);
    const undone = screen.getByRole('button', { name: /^Undone: import of 3 transactions/ });
    expect(undone).toBeDisabled();
    expect(undone).toHaveTextContent('Undone');
  });
});

describe('SplitsEditor', () => {
  const twoCategories = [category({}), category({ id: 'c4', name: 'Home' })];
  const open = (over: Partial<TransactionDto> = {}, onDone = vi.fn()) =>
    render(
      <SplitsEditor
        transaction={{ ...transaction, currencyCode: 'USD', amount: '10', ...over }}
        categories={twoCategories}
        onDone={onDone}
      />,
    );

  it('starts with the whole amount in the first part and saves only when the parts add up', async () => {
    apiSend.mockResolvedValue({});
    const onDone = vi.fn();
    const user = userEvent.setup();
    open({}, onDone);

    const save = screen.getByRole('button', { name: 'Save split' });
    expect(screen.getByLabelText('Amount of part 1')).toHaveValue('10');

    await user.clear(screen.getByLabelText('Amount of part 1'));
    await user.type(screen.getByLabelText('Amount of part 1'), '4');
    expect(save).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Left to assign');
    await user.type(screen.getByLabelText('Amount of part 2'), '6');
    await user.selectOptions(screen.getByLabelText('Category of part 2'), 'c4');
    expect(screen.getByRole('status')).toHaveTextContent('The parts add up to the amount.');

    await user.click(save);
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/transactions/t1/splits', {
      splits: [
        { categoryId: null, amount: '4', note: null },
        { categoryId: 'c4', amount: '6', note: null },
      ],
    });
    expect(onDone).toHaveBeenCalled();
  });

  it('adds a part with the remainder, removes parts down to two and removes an existing split', async () => {
    apiSend.mockResolvedValue({});
    const user = userEvent.setup();
    open({
      splits: [
        { id: 's1', categoryId: 'c1', amount: '7', note: null },
        { id: 's2', categoryId: null, amount: '2', note: 'tip' },
      ],
    });
    expect(screen.queryByRole('button', { name: /Remove part/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Add part' }));
    expect(screen.getByLabelText('Amount of part 3')).toHaveValue('1');
    await user.click(screen.getByRole('button', { name: 'Remove part 3' }));
    expect(screen.queryByLabelText('Amount of part 3')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Remove split' }));
    expect(apiSend).toHaveBeenCalledWith('PUT', '/api/transactions/t1/splits', { splits: [] });
  });

  it('shows the server refusal', async () => {
    apiSend.mockRejectedValue(new ApiError('boom', 422, 'splits_total_mismatch'));
    const user = userEvent.setup();
    open({
      splits: [
        { id: 's1', categoryId: null, amount: '5', note: null },
        { id: 's2', categoryId: null, amount: '5', note: null },
      ],
    });
    await user.click(screen.getByRole('button', { name: 'Save split' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('must add up');
  });
});

describe('DeleteUserForm', () => {
  it('sends the typed email and reports success only after the server accepts it', async () => {
    apiSend.mockResolvedValue(undefined);
    const onDeleted = vi.fn();
    const user = userEvent.setup();
    render(<DeleteUserForm email="me@example.com" onDeleted={onDeleted} />);
    const submit = screen.getByRole('button', { name: 'Delete my account and data' });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText('Type me@example.com to confirm'), 'me@example.com');
    await user.click(submit);
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/account/delete', { confirmEmail: 'me@example.com' });
    expect(onDeleted).toHaveBeenCalled();
  });

  it('explains a wrong address and does not report the account as deleted', async () => {
    apiSend.mockRejectedValue(new ApiError('nope', 422, 'email_mismatch'));
    const onDeleted = vi.fn();
    const user = userEvent.setup();
    render(<DeleteUserForm email="me@example.com" onDeleted={onDeleted} />);
    await user.type(screen.getByLabelText(/Type me@example.com/), 'other@example.com');
    await user.click(screen.getByRole('button', { name: 'Delete my account and data' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not the email address');
    expect(onDeleted).not.toHaveBeenCalled();
  });
});

describe('RestoreBackupForm', () => {
  const file = (text: string) => new File([text], 'backup.json', { type: 'application/json' });

  it('sends the parsed file and confirms the restore', async () => {
    apiSend.mockResolvedValue({ restored: true });
    const onRestored = vi.fn();
    const user = userEvent.setup();
    render(<RestoreBackupForm onRestored={onRestored} />);
    await user.upload(
      screen.getByLabelText('Backup file'),
      file('{"format":"money-tracker-backup","version":1,"data":{}}'),
    );
    await user.click(screen.getByRole('button', { name: 'Restore backup' }));
    // The file is read asynchronously before it is sent.
    await waitFor(() =>
      expect(apiSend).toHaveBeenCalledWith('POST', '/api/import/backup', {
        format: 'money-tracker-backup',
        version: 1,
        data: {},
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('Backup restored.');
    expect(onRestored).toHaveBeenCalled();
  });

  it('explains a file that is not JSON and an account that already has data', async () => {
    const user = userEvent.setup();
    render(<RestoreBackupForm onRestored={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Restore backup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose a backup file first.');

    await user.upload(screen.getByLabelText('Backup file'), file('not json'));
    await user.click(screen.getByRole('button', { name: 'Restore backup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('not a valid backup');
    expect(apiSend).not.toHaveBeenCalled();

    apiSend.mockRejectedValue(new ApiError('conflict', 409, 'account_not_empty'));
    await user.upload(screen.getByLabelText('Backup file'), file('{}'));
    await user.click(screen.getByRole('button', { name: 'Restore backup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('without accounts and transactions');
  });
});

describe('useEditTransfer', () => {
  const accounts = [
    { id: 'a', name: 'Wallet', currencyCode: 'USD' },
    { id: 'b', name: 'Savings', currencyCode: 'EUR' },
  ] as AccountDto[];
  const transfer: TransferDto = {
    transferId: 'tr1',
    fromTransactionId: 'l1',
    toTransactionId: 'l2',
    fromAccountId: 'a',
    toAccountId: 'b',
    fromCurrencyCode: 'USD',
    toCurrencyCode: 'EUR',
    fromAmount: '30',
    toAmount: '27.5',
    refAmount: '30',
    time: '2026-01-10T08:15:00.000Z',
    note: 'Rainy day',
    trashed: false,
  };

  /** A page in small: an Edit button, the error line above the list, and the dialog. */
  function Page({ crossCurrency = true }: { crossCurrency?: boolean }) {
    const [error, setError] = useState<string | null>(null);
    const editor = useEditTransfer({ accounts, onDone: vi.fn(), onError: setError });
    return (
      <>
        <button onClick={() => void editor.open('tr1', crossCurrency)}>Edit</button>
        <FormError message={error} />
        {editor.dialog}
      </>
    );
  }

  /** Holds the request for the transfer until the test answers it. */
  function holdRequest() {
    const held: { resolve: (value: TransferDto) => void; reject: (error: Error) => void } = {
      resolve: () => {},
      reject: () => {},
    };
    apiGet.mockReturnValue(
      new Promise<TransferDto>((resolve, reject) => {
        held.resolve = resolve;
        held.reject = reject;
      }),
    );
    return held;
  }

  beforeEach(() => vi.clearAllMocks());

  it('opens at once with a placeholder the size of the form, then shows the form', async () => {
    const held = holdRequest();
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit transfer' });
    expect(within(dialog).getByRole('status')).toHaveTextContent('Loading transfer…');
    // A two-currency transfer has six fields, "Amount received" included.
    expect(dialog.querySelectorAll('[data-slot="skeleton-field"]')).toHaveLength(6);
    expect(apiGet).toHaveBeenCalledWith('/api/transfers/tr1');
    await act(async () => held.resolve(transfer));
    expect(within(dialog).getByLabelText('Amount received (EUR)')).toHaveValue('27.50');
    expect(within(dialog).queryByRole('status')).not.toBeInTheDocument();
  });

  it('gives a one-currency transfer a five-field placeholder', async () => {
    holdRequest();
    render(<Page crossCurrency={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit transfer' });
    expect(dialog.querySelectorAll('[data-slot="skeleton-field"]')).toHaveLength(5);
  });

  it('stays closed when the dialog is closed before the transfer arrives', async () => {
    const held = holdRequest();
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit transfer' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await act(async () => held.resolve(transfer));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('closes the dialog when loading fails and shows the error on the page', async () => {
    const held = holdRequest();
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Edit transfer' })).toBeInTheDocument();
    await act(async () => held.reject(new Error('Transfer not found')));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('Transfer not found');
    // Focus goes back to what opened the dialog.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus());
  });

  it('drops a late failure after the dialog was closed', async () => {
    const held = holdRequest();
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await userEvent.keyboard('{Escape}');
    await act(async () => held.reject(new Error('Transfer not found')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
