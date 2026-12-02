import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import { carriedInto, carryOver } from '../src/lib/budget-carry';

const map = (entries: Record<string, string>) => new Map(Object.entries(entries).map(([k, v]) => [k, new Big(v)]));

describe('carryOver', () => {
  it('passes nothing, only a surplus, or a surplus and an overspend', () => {
    expect(carryOver('none', new Big(5)).toFixed()).toBe('0');
    expect(carryOver('floor', new Big(5)).toFixed()).toBe('5');
    expect(carryOver('floor', new Big(-5)).toFixed()).toBe('0');
    expect(carryOver('signed', new Big(-5)).toFixed()).toBe('-5');
  });
});

describe('carriedInto', () => {
  const assigned = map({ '2026-01': '100', '2026-02': '100' });
  const spent = map({ '2026-01': '70', '2026-02': '150', '2025-12': '999' });

  it('is zero without a carry mode, before the first assignment and without assignments', () => {
    expect(carriedInto('none', '2026-03', assigned, spent).toFixed()).toBe('0');
    expect(carriedInto('signed', '2026-01', assigned, spent).toFixed()).toBe('0');
    expect(carriedInto('signed', '2026-03', new Map(), spent).toFixed()).toBe('0');
  });

  it('chains the leftovers month by month', () => {
    // January: 100 - 70 = 30. February: 100 + 30 - 150 = -20.
    expect(carriedInto('signed', '2026-02', assigned, spent).toFixed()).toBe('30');
    expect(carriedInto('signed', '2026-03', assigned, spent).toFixed()).toBe('-20');
    expect(carriedInto('floor', '2026-03', assigned, spent).toFixed()).toBe('0');
  });

  it('keeps a carry through months without an assignment', () => {
    expect(carriedInto('floor', '2026-05', map({ '2026-01': '100' }), map({ '2026-01': '40' })).toFixed()).toBe('60');
  });
});
