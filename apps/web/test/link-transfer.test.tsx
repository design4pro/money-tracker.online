import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiSend = vi.fn();
vi.mock('~/lib/api-client', () => ({ apiSend: (...args: unknown[]) => apiSend(...args) }));

import { BulkActions } from '~/components/bulk-actions';

import type { TransactionDto } from '@mt/shared';

const row = (id: string, overrides: Partial<TransactionDto> = {}): TransactionDto => ({
  id,
  accountId: 'wallet',
  currencyCode: 'USD',
  categoryId: null,
  type: 'expense',
  amount: '30',
  refAmount: '30',
  note: null,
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

const sent = row('out');
const received = row('in', { accountId: 'savings', type: 'income' });

function setup(rows: TransactionDto[], { trashed = false, onDone = vi.fn() } = {}) {
  render(<BulkActions ids={rows.map((r) => r.id)} rows={rows} trashed={trashed} categories={[]} onDone={onDone} />);
  return { onDone };
}

const linkButton = () => screen.queryByRole('button', { name: 'Link as transfer' });

describe('Link as transfer in the bulk bar', () => {
  beforeEach(() => {
    apiSend.mockReset();
  });

  it('links the expense to the income, whichever was ticked first, then reloads', async () => {
    apiSend.mockResolvedValue({ transferId: 't1' });
    const { onDone } = setup([received, sent]);
    await userEvent.click(linkButton()!);
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transfers/link', { expenseId: 'out', incomeId: 'in' });
    expect(onDone).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('Linked as a transfer.');
  });

  it.each([
    ['one row', [sent]],
    ['three rows', [sent, received, row('third')]],
  ])('is not offered for %s', (_, rows) => {
    setup(rows);
    expect(linkButton()).not.toBeInTheDocument();
  });

  it('is not offered in the trash', () => {
    setup([sent, received], { trashed: true });
    expect(linkButton()).not.toBeInTheDocument();
  });

  it.each([
    ['Pick one expense and one income', [sent, row('x', { accountId: 'savings' })]],
    ['Pick transactions on two different accounts', [sent, { ...received, accountId: 'wallet' }]],
    ['Planned transactions cannot be linked', [sent, { ...received, isPlanned: true }]],
    [
      'Split transactions cannot be linked',
      [{ ...sent, splits: [{ id: 's', categoryId: null, amount: '30', refAmount: '30', note: null }] }, received],
    ],
    ['One of them is already a transfer', [sent, { ...received, transferId: 't0' }]],
  ])('is disabled with the reason "%s"', (reason, rows) => {
    setup(rows);
    expect(linkButton()).toBeDisabled();
    expect(linkButton()).toHaveAccessibleDescription(reason);
    expect(screen.getByText(reason)).toBeVisible();
  });

  it.each(['transaction not found', 'one of them is already a transfer'])(
    'shows the server refusal "%s" and keeps the selection',
    async (refusal) => {
      apiSend.mockRejectedValue(new Error(refusal));
      const { onDone } = setup([sent, received]);
      await userEvent.click(linkButton()!);
      expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
      expect(onDone).not.toHaveBeenCalled();
    },
  );
});
