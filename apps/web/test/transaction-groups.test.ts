import { describe, expect, it } from 'vitest';
import { ApiError } from '~/lib/api-client';
import { filterGroups, groupRefusalMessage, sortGroups } from '~/lib/transaction-groups';

import type { TransactionGroupDto } from '@mt/shared';

function group(
  id: string,
  name: string,
  over: Partial<TransactionGroupDto> & { net?: string } = {},
): TransactionGroupDto {
  const { net = '0', ...rest } = over;
  return {
    id,
    name,
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    dateFrom: '2026-01-01',
    dateTo: '2026-01-10',
    summary: { count: 2, income: '0', expense: '0', net, transfers: '0' },
    ...rest,
  };
}

const trip = group('a', 'Lisbon trip', {
  note: 'Summer flights',
  net: '-1200.50',
  dateFrom: '2026-06-01',
  dateTo: '2026-06-10',
});
const flat = group('b', 'Flat renovation', { note: null, net: '-9.99', dateFrom: '2026-02-01', dateTo: '2026-03-01' });
const gift = group('c', 'birthday gift', { net: '-10.10', dateFrom: '2026-04-01', dateTo: '2026-04-01' });
const empty = group('d', 'Zebra', { net: '0', dateFrom: null, dateTo: null, createdAt: '2026-05-05T10:00:00.000Z' });
const all = [trip, flat, gift, empty];
const ids = (groups: TransactionGroupDto[]) => groups.map((g) => g.id);

describe('filterGroups', () => {
  it('keeps everything for a blank query', () => {
    expect(ids(filterGroups(all, '  '))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('matches the name or the note, ignoring case and surrounding spaces', () => {
    expect(ids(filterGroups(all, ' LISBON '))).toEqual(['a']);
    expect(ids(filterGroups(all, 'flights'))).toEqual(['a']);
    expect(ids(filterGroups(all, 'BIRTHDAY'))).toEqual(['c']);
    expect(ids(filterGroups(all, 'nothing like it'))).toEqual([]);
  });
});

describe('sortGroups', () => {
  it.each([
    ['newest', ['a', 'd', 'c', 'b']],
    ['oldest', ['b', 'c', 'd', 'a']],
    ['name-asc', ['c', 'b', 'a', 'd']],
    ['name-desc', ['d', 'a', 'b', 'c']],
    ['net-desc', ['d', 'b', 'c', 'a']],
    ['net-asc', ['a', 'c', 'b', 'd']],
  ] as const)('orders by %s', (sort, expected) => {
    expect(ids(sortGroups(all, sort))).toEqual(expected);
  });

  it('compares nets as decimals, not as text or floats', () => {
    const small = group('x', 'x', { net: '9.5' });
    const big = group('y', 'y', { net: '10.25' });
    const tiny = group('z', 'z', { net: '0.1' });
    expect(ids(sortGroups([small, big, tiny], 'net-desc'))).toEqual(['y', 'x', 'z']);
    expect(ids(sortGroups([tiny, group('w', 'w', { net: '0.3' })], 'net-desc'))).toEqual(['w', 'z']);
  });

  it('does not change the list it is given', () => {
    const copy = [...all];
    sortGroups(all, 'name-asc');
    expect(all).toEqual(copy);
  });
});

describe('groupRefusalMessage', () => {
  const refusal = (code: string, body: Record<string, unknown> = {}) =>
    new ApiError(`Request failed (422)`, 422, code, { error: code, ...body });

  it('names the groups a transaction is already in', () => {
    const error = refusal('already_in_group', {
      groups: [
        { id: '1', name: 'Trip' },
        { id: '2', name: 'Flat' },
      ],
    });
    expect(groupRefusalMessage(error)).toBe('Already in another group: Trip, Flat. Remove them from it first.');
  });

  it('explains the size limits', () => {
    expect(groupRefusalMessage(refusal('group_too_small'))).toBe('A group needs at least 2 transactions.');
    expect(groupRefusalMessage(refusal('group_too_large', { maxSize: 500, count: 503 }))).toBe(
      'A group holds at most 500 transactions; this would make 503.',
    );
  });

  it('explains missing transactions and members', () => {
    expect(groupRefusalMessage(refusal('transactions_not_found'))).toMatch(/no longer available/);
    expect(groupRefusalMessage(refusal('not_in_group'))).toMatch(/not in this group/);
  });

  it('falls back to the error text, then to a generic line', () => {
    expect(groupRefusalMessage(new Error('Boom'))).toBe('Boom');
    expect(groupRefusalMessage('x')).toBe('Something went wrong. Try again.');
  });
});
