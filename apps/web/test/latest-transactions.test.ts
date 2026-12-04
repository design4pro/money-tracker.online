import { describe, expect, it } from 'vitest';
import { latestItems } from '~/lib/latest-transactions';

import type { TransactionDto } from '@mt/shared';

const tx = (over: Partial<TransactionDto>): TransactionDto => ({
  id: 't1',
  accountId: 'a1',
  categoryId: null,
  currencyCode: 'USD',
  amount: '10',
  refAmount: '10',
  type: 'expense',
  time: '2026-03-02T12:00:00.000Z',
  note: null,
  isPlanned: false,
  transferId: null,
  transferCurrencyCode: null,
  tagIds: [],
  splits: [],
  payeeId: null,
  ...over,
});

const sent = tx({ id: 'sent', transferId: 'tr1', type: 'expense', accountId: 'wallet' });
const received = tx({ id: 'received', transferId: 'tr1', type: 'income', accountId: 'savings' });

describe('latestItems', () => {
  it('merges the two legs of a transfer into one item, at the first leg', () => {
    const coffee = tx({ id: 'coffee' });
    const rent = tx({ id: 'rent' });
    const items = latestItems([coffee, received, rent, sent], 5);
    expect(items).toEqual([
      { kind: 'transaction', transaction: coffee },
      { kind: 'transfer', id: 'tr1', time: received.time, from: sent, to: received },
      { kind: 'transaction', transaction: rent },
    ]);
  });

  it('keeps a transfer leg whose other leg is not listed, with only its own side', () => {
    expect(latestItems([sent], 5)).toEqual([{ kind: 'transfer', id: 'tr1', time: sent.time, from: sent, to: null }]);
    expect(latestItems([received], 5)).toEqual([
      { kind: 'transfer', id: 'tr1', time: received.time, from: null, to: received },
    ]);
  });

  it('caps the items after merging', () => {
    const rows = [tx({ id: '1' }), sent, received, tx({ id: '2' }), tx({ id: '3' }), tx({ id: '4' })];
    const items = latestItems(rows, 5);
    expect(items).toHaveLength(5);
    expect(items.map((item) => (item.kind === 'transfer' ? item.id : item.transaction.id))).toEqual([
      '1',
      'tr1',
      '2',
      '3',
      '4',
    ]);
  });

  it('keeps the order it is given', () => {
    const rows = [tx({ id: 'c' }), tx({ id: 'a' }), tx({ id: 'b' })];
    expect(latestItems(rows, 2).map((item) => item.kind === 'transaction' && item.transaction.id)).toEqual(['c', 'a']);
  });
});
