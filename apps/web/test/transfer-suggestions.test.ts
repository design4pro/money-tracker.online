import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  defaultScanRange,
  pairKey,
  withMoreMatches,
  withoutDismissed,
  withoutLinked,
} from '~/lib/transfer-suggestions';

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
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  test('covers 90 days ending on the given day, both ends included', () => {
    expect(defaultScanRange('2026-04-10')).toEqual({ from: '2026-01-11', to: '2026-04-10' });
  });

  // A transaction entered now is saved on the user's own day, which east of UTC can be ahead of the UTC one.
  test("ends on the user's day while UTC is still on the day before", () => {
    vi.stubEnv('TZ', 'Pacific/Kiritimati');
    vi.useFakeTimers({ now: new Date('2026-04-09T22:30:00Z') });
    expect(defaultScanRange()).toEqual({ from: '2026-01-11', to: '2026-04-10' });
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

describe('withMoreMatches', () => {
  const page = { total: 3, items: [item('e1', 'i1', 'i2'), item('e2', 'i1')] };

  test('adds the new matches to their expense, after the ones it has', () => {
    const more = withMoreMatches(page, item('e1', 'i2', 'i3'));
    expect(shape(more)).toEqual(['e1: i1 i2 i3', 'e2: i1']);
    expect(more.total).toBe(3);
  });

  test('changes nothing for an expense that is not loaded', () => {
    expect(withMoreMatches(page, item('e9', 'i9'))).toEqual(page);
  });
});

describe('withoutDismissed', () => {
  const page = { total: 5, items: [item('e1', 'i1', 'i2'), item('e2', 'i1'), item('e3', 'i3')] };

  test('hides the dismissed pair only, not the same income under another expense', () => {
    expect(shape(withoutDismissed(page, new Set([pairKey('e1', 'i1')])))).toEqual(['e1: i2', 'e2: i1', 'e3: i3']);
  });

  test('drops an expense whose last match is dismissed, and counts it off the total', () => {
    const rest = withoutDismissed(page, new Set([pairKey('e2', 'i1'), pairKey('e3', 'i3')]));
    expect(shape(rest)).toEqual(['e1: i1 i2']);
    expect(rest.total).toBe(3);
  });

  test('shows everything again once nothing is dismissed', () => {
    expect(withoutDismissed(page, new Set())).toEqual(page);
  });
});
