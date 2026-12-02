import Big from 'big.js';

import { monthsFromTo, type BudgetCarryMode } from '@mt/shared';

/** What a month's leftover (assigned plus carried in minus spent) passes on to the next month. */
export function carryOver(mode: BudgetCarryMode, leftover: Big): Big {
  if (mode === 'none') return new Big(0);
  return mode === 'floor' && leftover.lt(0) ? new Big(0) : leftover;
}

/**
 * What a line carries into `month`. The chain starts at the line's first assignment; spending before it is
 * ignored, because nothing was planned for those months.
 */
export function carriedInto(
  mode: BudgetCarryMode,
  month: string,
  assigned: ReadonlyMap<string, Big>,
  spent: ReadonlyMap<string, Big>,
): Big {
  if (mode === 'none') return new Big(0);
  const first = [...assigned.keys()].sort()[0];
  let carry = new Big(0);
  if (!first) return carry;
  for (const m of monthsFromTo(first, month).slice(0, -1)) {
    const leftover = (assigned.get(m) ?? new Big(0)).plus(carry).minus(spent.get(m) ?? new Big(0));
    carry = carryOver(mode, leftover);
  }
  return carry;
}
