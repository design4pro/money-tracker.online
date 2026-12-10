import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import { wholePercentChange } from '../src';

describe('wholePercentChange', () => {
  it.each([
    ['150', '100', 50],
    ['70', '100', -30],
    ['100', '100', 0],
    ['100.5', '100', 1],
    ['100.45', '100', 0],
    ['99.5', '100', -1],
    // Against the size of the earlier figure, so paying off debt is a rise.
    ['-50', '-200', 75],
    ['100', '-100', 200],
    ['100', '0', null],
    ['0', '0', null],
  ])('to %s from %s is %s', (current, previous, percent) => {
    expect(wholePercentChange(new Big(current), new Big(previous))).toBe(percent);
  });
});
