import { describe, expect, test } from 'vitest';
import { defaultScanRange, withoutLinked } from '~/lib/transfer-suggestions';

import type { TransactionDto, TransferSuggestionsDto } from '@mt/shared';

const tx = (id: string) => ({ id }) as TransactionDto;
const item = (expense: string, ...incomes: string[]) => ({
  expense: tx(expense),
  matches: incomes.map((id) => ({ transaction: tx(id), confidence: 80 })),
});
/** Each item as `expense: income income`, to compare a page at a glance. */
const shape = ({ items }: TransferSuggestionsDto) =>
  items.map(({ expense, matches }) => `${expense.id}: ${matches.map((m) => m.transaction.id).join(' ')}`);

describe('defaultScanRange', () => {
  test('covers 90 UTC days ending today, both ends included', () => {
    expect(defaultScanRange(new Date('2026-04-10T23:30:00Z'))).toEqual({ from: '2026-01-11', to: '2026-04-10' });
  });
});

describe('withoutLinked', () => {
  test('drops the linked expense and takes the linked income out of every other expense', () => {
    const page = { total: 3, items: [item('e1', 'i1', 'i2'), item('e2', 'i1', 'i3'), item('e3', 'i3')] };
    expect(shape(withoutLinked(page, 'e1', 'i1'))).toEqual(['e2: i3', 'e3: i3']);
  });

  test('drops an expense left with no match, and counts every dropped one off the total', () => {
    const page = { total: 7, items: [item('e1', 'i1'), item('e2', 'i1'), item('e3', 'i3')] };
    const rest = withoutLinked(page, 'e1', 'i1');
    expect(shape(rest)).toEqual(['e3: i3']);
    expect(rest.total).toBe(5);
  });
});
