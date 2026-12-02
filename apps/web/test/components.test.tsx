import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AccountDto, TransactionDto } from '@mt/shared';

const { signIn, signUp } = vi.hoisted(() => ({ signIn: vi.fn(), signUp: vi.fn() }));
vi.mock('~/lib/auth-client', () => ({ authClient: { signIn: { email: signIn }, signUp: { email: signUp } } }));
// The server function module imports `cloudflare:workers`, which only exists in a Worker.
vi.mock('~/server/api', () => ({ listTransactionsFn: vi.fn() }));

import { AccountsTable } from '~/components/accounts-table';
import { LoginForm } from '~/components/login-form';
import { TransactionsTable } from '~/components/transactions-table';

const account: AccountDto = {
  id: 'a1',
  name: 'Checking',
  category: 'general',
  status: 'active',
  currencyCode: 'USD',
  initialBalance: '0',
  currentBalance: '100.5',
  refCurrentBalance: '100.5',
  excludeFromStats: false,
};
const tx = (over: Partial<TransactionDto>): TransactionDto => ({
  id: 't1',
  accountId: 'a1',
  categoryId: null,
  currencyCode: 'USD',
  amount: '12.5',
  refAmount: '12.5',
  type: 'expense',
  time: '2026-01-02T00:00:00.000Z',
  note: 'Coffee',
  isPlanned: false,
  transferId: null,
  tagIds: [],
  payeeId: null,
  ...over,
});

describe('LoginForm', () => {
  beforeEach(() => vi.clearAllMocks());

  it('signs in and calls onSuccess', async () => {
    signIn.mockResolvedValue({ error: null });
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(signIn).toHaveBeenCalledWith({ email: 'a@b.co', password: 'password123' });
    expect(onSuccess).toHaveBeenCalled();
  });

  it('announces an error and does not call onSuccess', async () => {
    signIn.mockResolvedValue({ error: { message: 'Invalid email or password' } });
    const onSuccess = vi.fn();
    render(<LoginForm onSuccess={onSuccess} />);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('switches to sign-up and sends the name', async () => {
    signUp.mockResolvedValue({ error: null });
    render(<LoginForm onSuccess={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /create one/i }));
    await userEvent.type(screen.getByLabelText('Name'), 'Ada');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(signUp).toHaveBeenCalledWith({ email: 'a@b.co', password: 'password123', name: 'Ada' });
  });
});

describe('AccountsTable', () => {
  it('lists accounts with formatted balances', () => {
    render(<AccountsTable accounts={[account]} />);
    expect(screen.getByRole('cell', { name: 'Checking' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: /100\.50/ })).toBeInTheDocument();
  });
  it('shows an empty state', () => {
    render(<AccountsTable accounts={[]} />);
    expect(screen.getByText('No accounts yet.')).toBeInTheDocument();
  });
});

describe('TransactionsTable', () => {
  it('shows expenses as negative with the account name', () => {
    render(
      <TransactionsTable accounts={[account]} categories={[]} initialPage={{ items: [tx({})], nextCursor: null }} />,
    );
    expect(screen.getByRole('cell', { name: 'Checking' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: /^-.*12\.50/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('appends the next page and hides the button at the end', async () => {
    const loadPage = vi
      .fn()
      .mockResolvedValue({ items: [tx({ id: 't2', note: 'Rent', type: 'income' })], nextCursor: null });
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        filters={{ accountId: 'a1' }}
        initialPage={{ items: [tx({})], nextCursor: '1:t1' }}
        loadPage={loadPage}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(loadPage).toHaveBeenCalledWith({ accountId: 'a1', cursor: '1:t1' });
    expect(await screen.findByRole('cell', { name: 'Rent' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });
});

describe('TransactionsTable actions', () => {
  it('shows the category and a Trash button, and reports the clicked row', async () => {
    const onTrash = vi.fn();
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[{ id: 'c1', name: 'Food', color: '#000000', type: 'custom', archived: false, parentId: null }]}
        initialPage={{ items: [tx({ categoryId: 'c1' })], nextCursor: null }}
        onTrash={onTrash}
      />,
    );
    expect(screen.getByRole('cell', { name: 'Food' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Trash transaction Coffee' }));
    expect(onTrash).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
    expect(screen.queryByRole('button', { name: /Edit|Restore/ })).not.toBeInTheDocument();
  });

  it('loads further pages from the trash and offers Restore', async () => {
    const loadPage = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        filters={{ trashed: true }}
        initialPage={{ items: [tx({})], nextCursor: 'x' }}
        onRestore={vi.fn()}
        loadPage={loadPage}
        emptyText="The trash is empty."
      />,
    );
    expect(screen.getByRole('button', { name: 'Restore transaction Coffee' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(loadPage).toHaveBeenCalledWith({ trashed: true, cursor: 'x' });
  });
});

describe('TransactionsTable selection', () => {
  const selectionFor = (selected: string[]) => ({
    selected: new Set(selected),
    onToggle: vi.fn(),
    onToggleAll: vi.fn(),
  });

  it('ticks single rows and all rows of the page', async () => {
    const selection = selectionFor([]);
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        initialPage={{ items: [tx({}), tx({ id: 't2', note: 'Rent' })], nextCursor: null }}
        selection={selection}
      />,
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select transaction Rent' }));
    expect(selection.onToggle).toHaveBeenCalledWith('t2');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all transactions on this page' }));
    expect(selection.onToggleAll).toHaveBeenCalledWith(['t1', 't2'], true);
  });

  it('shows ticked rows as checked, and the header as checked once every row is', () => {
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        initialPage={{ items: [tx({})], nextCursor: null }}
        selection={selectionFor(['t1'])}
      />,
    );
    expect(screen.getByRole('checkbox', { name: 'Select transaction Coffee' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select all transactions on this page' })).toBeChecked();
  });
});

describe('AccountsTable actions', () => {
  it('shows the status and reports the clicked action with its account', async () => {
    const onAction = vi.fn();
    render(<AccountsTable accounts={[{ ...account, status: 'archived' }]} onAction={onAction} />);
    expect(screen.getByRole('cell', { name: 'Archived' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Archive account/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Unarchive account Checking' }));
    expect(onAction).toHaveBeenCalledWith('unarchive', expect.objectContaining({ id: 'a1' }));
  });

  it('shows no action buttons without a handler', () => {
    render(<AccountsTable accounts={[account]} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('TransactionsTable transfer legs', () => {
  it('marks transfer legs, offers no edit or bulk selection, and still trashes them', async () => {
    const onTrash = vi.fn();
    render(
      <TransactionsTable
        accounts={[account]}
        categories={[]}
        initialPage={{ items: [tx({ transferId: 'tr1', note: null })], nextCursor: null }}
        onEdit={vi.fn()}
        onTrash={onTrash}
        selection={{ selected: new Set(), onToggle: vi.fn(), onToggleAll: vi.fn() }}
      />,
    );
    expect(screen.getByText('Transfer')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit transaction/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Select transaction/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Trash transaction/ }));
    expect(onTrash).toHaveBeenCalledWith(expect.objectContaining({ transferId: 'tr1' }));
  });
});
