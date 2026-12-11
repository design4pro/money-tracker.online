import Big from 'big.js';
import { ApiError } from '~/lib/api-client';
import { formatCount, formatDate } from '~/lib/format';

import type { TransactionGroupDto } from '@mt/shared';

export type GroupSort = 'newest' | 'oldest' | 'name-asc' | 'name-desc' | 'net-desc' | 'net-asc';

export const GROUP_SORTS: { value: GroupSort; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name-asc', label: 'Name A to Z' },
  { value: 'name-desc', label: 'Name Z to A' },
  { value: 'net-desc', label: 'Net, high to low' },
  { value: 'net-asc', label: 'Net, low to high' },
];

/** "1 transaction", "12 transactions". */
export const groupCountText = (count: number) =>
  `${formatCount(count)} ${count === 1 ? 'transaction' : 'transactions'}`;

/** The first and last day of the live members; one day when they are the same, nothing without a live member. */
export function groupDatesText(group: TransactionGroupDto): string {
  if (!group.dateFrom || !group.dateTo) return '–';
  const from = formatDate(group.dateFrom);
  const to = formatDate(group.dateTo);
  return from === to ? from : `${from} – ${to}`;
}

/** The groups whose name or note contains the query, ignoring case and surrounding spaces. */
export function filterGroups(groups: TransactionGroupDto[], query: string): TransactionGroupDto[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return groups;
  return groups.filter((group) => `${group.name}\n${group.note ?? ''}`.toLowerCase().includes(needle));
}

/** The day a group counts from: its last transaction, or the day it was made while it has no live member. */
const lastDay = (group: TransactionGroupDto) => (group.dateTo ?? group.createdAt).slice(0, 10);

const byName = (a: TransactionGroupDto, b: TransactionGroupDto) =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

const byNet = (a: TransactionGroupDto, b: TransactionGroupDto) => new Big(a.summary.net).cmp(b.summary.net);

/** A sorted copy. Nets are decimal strings, compared with big.js. Ties keep the order the API gave. */
export function sortGroups(groups: TransactionGroupDto[], sort: GroupSort): TransactionGroupDto[] {
  const order: Record<GroupSort, (a: TransactionGroupDto, b: TransactionGroupDto) => number> = {
    newest: (a, b) => lastDay(b).localeCompare(lastDay(a)),
    oldest: (a, b) => lastDay(a).localeCompare(lastDay(b)),
    'name-asc': byName,
    'name-desc': (a, b) => byName(b, a),
    'net-desc': (a, b) => byNet(b, a),
    'net-asc': byNet,
  };
  return [...groups].sort(order[sort]);
}

/** Says why a group request was refused, in words for the form; other errors keep their own text. */
export function groupRefusalMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const body = (error.body ?? {}) as { groups?: { name: string }[]; maxSize?: number; count?: number };
    switch (error.code) {
      case 'already_in_group':
        return `Already in another group: ${(body.groups ?? []).map((g) => g.name).join(', ')}. Remove them from it first.`;
      case 'group_too_small':
        return 'A group needs at least 2 transactions.';
      case 'group_too_large':
        return `A group holds at most ${body.maxSize} transactions; this would make ${body.count}.`;
      case 'transactions_not_found':
        return 'Some of these transactions are no longer available. Reload the list and try again.';
      case 'not_in_group':
        return 'Some of these transactions are not in this group.';
    }
  }
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}
