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
  excludeFromStats: false,
  transferId: null,
  transferCurrencyCode: null,
  tagIds: [],
  splits: [],
  groupId: null,
  payeeId: null,
  recurringId: null,
  occurrenceDate: null,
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

  it('keeps each leg of a transfer between currencies as it is, amount, currency and base amount', () => {
    const out = tx({
      id: 'out',
      transferId: 'fx',
      accountId: 'holiday',
      currencyCode: 'EUR',
      amount: '100',
      refAmount: '430',
      transferCurrencyCode: 'PLN',
    });
    const into = tx({
      id: 'in',
      transferId: 'fx',
      type: 'income',
      accountId: 'main',
      currencyCode: 'PLN',
      amount: '430',
      refAmount: '430',
      transferCurrencyCode: 'EUR',
    });
    const [item] = latestItems([out, into], 5);
    expect(item).toEqual({ kind: 'transfer', id: 'fx', time: out.time, from: out, to: into });
    if (item?.kind !== 'transfer') throw new Error('expected a transfer');
    expect([item.from?.currencyCode, item.from?.amount, item.from?.refAmount]).toEqual(['EUR', '100', '430']);
    expect([item.to?.currencyCode, item.to?.amount]).toEqual(['PLN', '430']);
  });

  it('keeps two transfers apart, each with its own legs', () => {
    const a1 = tx({ id: 'a1', transferId: 'a', type: 'expense' });
    const b1 = tx({ id: 'b1', transferId: 'b', type: 'expense' });
    const a2 = tx({ id: 'a2', transferId: 'a', type: 'income' });
    const b2 = tx({ id: 'b2', transferId: 'b', type: 'income' });
    expect(latestItems([a1, b1, a2, b2], 5)).toEqual([
      { kind: 'transfer', id: 'a', time: a1.time, from: a1, to: a2 },
      { kind: 'transfer', id: 'b', time: b1.time, from: b1, to: b2 },
    ]);
  });

  it('gives no items for no transactions or a count of 0', () => {
    expect(latestItems([], 5)).toEqual([]);
    expect(latestItems([tx({})], 0)).toEqual([]);
  });
});
