import { describe, expect, it } from 'vitest';

import { allocateRefAmount } from '../src/lib/stats';

const parts = (...amounts: string[]) => amounts.map((amount) => ({ categoryId: null, amount }));

describe('allocateRefAmount', () => {
  it('shares in proportion to the amounts', () => {
    expect(allocateRefAmount('50', '100', parts('60', '40'))).toEqual(['30', '20']);
  });

  it('gives the rounding remainder to the last part so the shares add up exactly', () => {
    expect(allocateRefAmount('10', '30', parts('10', '10', '10'))).toEqual(['3.33', '3.33', '3.34']);
  });

  it('keeps more decimals when the base amount has them', () => {
    expect(allocateRefAmount('1.0005', '3', parts('1', '2'))).toEqual(['0.3335', '0.667']);
  });
});
