import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();
const apiSend = vi.fn();
vi.mock('~/lib/api-client', () => ({
  apiGet: (...args: unknown[]) => apiGet(...args),
  apiSend: (...args: unknown[]) => apiSend(...args),
}));
vi.mock('~/server/api', () => ({ listTransactionsFn: vi.fn() }));

import { FindTransferPairDialog } from '~/components/find-transfer-pair-dialog';
import { TransactionsTable } from '~/components/transactions-table';

import type { AccountDto, TransactionDto } from '@mt/shared';

const row = (id: string, overrides: Partial<TransactionDto> = {}): TransactionDto => ({
  id,
  accountId: 'wallet',
  currencyCode: 'USD',
  categoryId: null,
  type: 'expense',
  amount: '30',
  refAmount: '30',
  note: id,
  time: '2026-03-01T12:00:00.000Z',
  transferId: null,
  originalAmount: null,
  originalCurrencyCode: null,
  transferCurrencyCode: null,
  payeeId: null,
  isPlanned: false,
  excludeFromStats: false,
  tagIds: [],
  splits: [],
  groupId: null,
  refund: null,
  recurringId: null,
  occurrenceDate: null,
  ...overrides,
});

const accounts = [
  { id: 'wallet', name: 'Wallet' },
  { id: 'savings', name: 'Savings' },
] as AccountDto[];

describe('Find transfer pair in a row’s actions', () => {
  it('is offered on a row that is not a transfer leg, and hands that row over', async () => {
    const onFindPair = vi.fn();
    const sent = row('Rent');
    render(
      <TransactionsTable
        accounts={accounts}
        categories={[]}
        initialPage={{ items: [sent], nextCursor: null }}
        onFindPair={onFindPair}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'More actions for transaction Rent' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Find transfer pair…' }));
    expect(onFindPair).toHaveBeenCalledWith(sent);
  });

  it('is not offered on a transfer leg', async () => {
    render(
      <TransactionsTable
        accounts={accounts}
        categories={[]}
        initialPage={{ items: [row('Moved', { transferId: 't1' })], nextCursor: null }}
        onFindPair={vi.fn()}
        onTrash={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /^More actions for transfer Moved/ }));
    expect(await screen.findByRole('menuitem', { name: 'Move to trash' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Find transfer pair…' })).not.toBeInTheDocument();
  });
});

const income = (id: string, overrides: Partial<TransactionDto> = {}) =>
  row(id, { accountId: 'savings', type: 'income', ...overrides });

function openDialog(source: TransactionDto, onLinked = vi.fn()) {
  render(<FindTransferPairDialog transaction={source} accounts={accounts} onClose={vi.fn()} onLinked={onLinked} />);
  return { onLinked, dialog: screen.getByRole('dialog', { name: 'Find transfer pair' }) };
}

describe('Find transfer pair dialog', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiSend.mockReset();
  });

  it('lists the recommendations in the API’s order, each with its date, account, amount and note', async () => {
    apiGet.mockResolvedValue([
      income('Second by name', { amount: '29', time: '2026-03-04T12:00:00.000Z' }),
      income('First by name', { note: null }),
    ]);
    openDialog(row('Rent'));
    const items = within(await screen.findByRole('list', { name: 'Transfer suggestions' })).getAllByRole('listitem');
    expect(apiGet).toHaveBeenCalledWith('/api/transfers/recommendations?transactionId=Rent');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent(/Second by name.*4 Mar 2026.*Savings/);
    expect(items[0]).toHaveTextContent(/\+USD\s29\.00/);
    expect(items[1]).toHaveTextContent('No note');
  });

  it.each([
    ['an expense', row('source'), income('other'), { expenseId: 'source', incomeId: 'other' }],
    ['an income', income('source'), row('other'), { expenseId: 'other', incomeId: 'source' }],
  ])('links %s with the picked candidate', async (_, source, candidate, body) => {
    apiGet.mockResolvedValue([candidate]);
    apiSend.mockResolvedValue({ transferId: 't1' });
    const { onLinked } = openDialog(source);
    await userEvent.click(await screen.findByRole('button', { name: /^Link other/ }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transfers/link', body);
    expect(onLinked).toHaveBeenCalled();
  });

  it('shows the refusal and keeps the candidates', async () => {
    apiGet.mockResolvedValue([income('other')]);
    apiSend.mockRejectedValue(new Error('one of them is already a transfer'));
    const { onLinked } = openDialog(row('source'));
    await userEvent.click(await screen.findByRole('button', { name: /^Link other/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('one of them is already a transfer');
    expect(screen.getByRole('button', { name: /^Link other/ })).toBeVisible();
    expect(onLinked).not.toHaveBeenCalled();
  });

  it('says so when there is no candidate', async () => {
    apiGet.mockResolvedValue([]);
    openDialog(row('source'));
    expect(await screen.findByText(/No transfer suggestions/)).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Transfer suggestions' })).not.toBeInTheDocument();
  });

  it('shows an error when the request fails, and not the empty state', async () => {
    apiGet.mockRejectedValue(new Error('Request failed (500)'));
    openDialog(row('source'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Request failed (500)');
    expect(screen.queryByText(/No transfer suggestions/)).not.toBeInTheDocument();
  });
});
