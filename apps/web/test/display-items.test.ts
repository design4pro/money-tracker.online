import { describe, expect, it } from 'vitest';
import { displayItems, showsGroupRows } from '~/lib/display-items';

import type { TransactionDto, TransactionGroupDto } from '@mt/shared';

const tx = (id: string, over: Partial<TransactionDto> = {}): TransactionDto => ({
  id,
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
  originalAmount: null,
  originalCurrencyCode: null,
  transferCurrencyCode: null,
  tagIds: [],
  splits: [],
  groupId: null,
  refund: null,
  payeeId: null,
  recurringId: null,
  occurrenceDate: null,
  ...over,
});

const group = (id: string, count = 2, net = '-20'): TransactionGroupDto => ({
  id,
  name: id,
  note: null,
  createdAt: '2026-03-01T00:00:00.000Z',
  dateFrom: '2026-03-01T00:00:00.000Z',
  dateTo: '2026-03-02T00:00:00.000Z',
  summary: { count, income: '0', expense: '20', net, transfers: '0' },
});

describe('displayItems', () => {
  it('makes one group item of a group’s members, placed at the newest, and keeps the others in order', () => {
    const trip = group('trip');
    // Newest first, as the list is.
    const [a, hotel, b, train, c] = [
      tx('a'),
      tx('hotel', { groupId: 'trip' }),
      tx('b'),
      tx('train', { groupId: 'trip' }),
      tx('c'),
    ];
    expect(displayItems([a, hotel, b, train, c], [trip])).toEqual([
      { kind: 'transaction', transaction: a },
      { kind: 'group', group: trip, members: [hotel, train] },
      { kind: 'transaction', transaction: b },
      { kind: 'transaction', transaction: c },
    ]);
  });

  it('keeps two groups apart', () => {
    const rows = [
      tx('1', { groupId: 'x' }),
      tx('2', { groupId: 'y' }),
      tx('3', { groupId: 'x' }),
      tx('4', { groupId: 'y' }),
    ];
    expect(
      displayItems(rows, [group('y'), group('x')]).map(
        (item) => item.kind === 'group' && [item.group.id, item.members.map((m) => m.id)],
      ),
    ).toEqual([
      ['x', ['1', '3']],
      ['y', ['2', '4']],
    ]);
  });

  it('keeps a transfer that is in no group as one item', () => {
    const sent = tx('sent', { transferId: 'tr1' });
    const received = tx('received', { transferId: 'tr1', type: 'income' });
    expect(displayItems([received, sent], [group('trip')])).toEqual([
      { kind: 'transfer', id: 'tr1', time: received.time, from: sent, to: received },
    ]);
  });

  it('puts the legs of a transfer that is a member into the group', () => {
    const trip = group('trip');
    const received = tx('received', { transferId: 'tr1', type: 'income', groupId: 'trip' });
    const sent = tx('sent', { transferId: 'tr1', groupId: 'trip' });
    expect(displayItems([received, sent], [trip])).toEqual([{ kind: 'group', group: trip, members: [received, sent] }]);
  });

  it('takes the count and the net from the groups list, not from the members on the page', () => {
    const [item] = displayItems([tx('hotel', { groupId: 'trip' })], [group('trip', 40, '-1234.56')]);
    if (item?.kind !== 'group') throw new Error('expected a group');
    expect(item.members).toHaveLength(1);
    expect([item.group.summary.count, item.group.summary.net]).toEqual([40, '-1234.56']);
  });

  it('shows a member on its own when its group is not in the list', () => {
    const hotel = tx('hotel', { groupId: 'trip' });
    expect(displayItems([hotel], [])).toEqual([{ kind: 'transaction', transaction: hotel }]);
  });
});

describe('showsGroupRows', () => {
  it('shows group rows with no filter or only a date range', () => {
    expect(showsGroupRows({})).toBe(true);
    expect(showsGroupRows({ from: '2026-03-01' })).toBe(true);
    expect(showsGroupRows({ from: '2026-03-01', to: '2026-03-31', categoryId: undefined })).toBe(true);
  });

  it.each([
    { accountId: 'a1' },
    { type: 'expense' as const },
    { categoryId: 'c1' },
    { minAmount: '1' },
    { maxAmount: '9' },
    { q: 'hotel' },
    { tagId: 't1' },
    { payeeId: 'p1' },
    { trackerId: 'k1' },
    { isPlanned: false },
    { groupId: 'trip' },
    { trashed: true },
    { from: '2026-03-01', q: 'hotel' },
  ])('shows every member under %o', (filters) => {
    expect(showsGroupRows(filters)).toBe(false);
  });
});
