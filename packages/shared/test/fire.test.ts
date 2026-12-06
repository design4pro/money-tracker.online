import { describe, expect, it } from 'vitest';

import { FIRE_DEFAULTS, resolveFireAssumptions } from '../src/fire';

describe('resolveFireAssumptions', () => {
  it('fills every default for null and for an empty object', () => {
    const defaults = {
      withdrawalRatePct: 4,
      expectedReturnPct: 8,
      inflationPct: 3,
      targetType: 'regular',
      birthYear: null,
    };
    expect(FIRE_DEFAULTS).toEqual(defaults);
    expect(resolveFireAssumptions(null)).toEqual(defaults);
    expect(resolveFireAssumptions(undefined)).toEqual(defaults);
    expect(resolveFireAssumptions({})).toEqual(defaults);
  });

  it('keeps the fields that are set and defaults the rest', () => {
    expect(resolveFireAssumptions({ withdrawalRatePct: 3.5, birthYear: 1990 })).toEqual({
      withdrawalRatePct: 3.5,
      expectedReturnPct: 8,
      inflationPct: 3,
      targetType: 'regular',
      birthYear: 1990,
    });
  });

  it('keeps a zero inflation instead of defaulting it', () => {
    expect(resolveFireAssumptions({ inflationPct: 0 }).inflationPct).toBe(0);
  });
});
