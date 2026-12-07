import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import {
  buildFirePlan,
  FIRE_DEFAULTS,
  fireSeedMonths,
  realAnnualReturn,
  resolveFireAssumptions,
  type FireDto,
  type FireFlowMonth,
  type ResolvedFireAssumptions,
} from '../src/fire';

const TODAY = '2026-12-06';

/** One flow row per month of the seed window of TODAY (2025-12 to 2026-11); `inactive` leading months have none. */
function window(rows: { income: string; expense: string }[]): FireFlowMonth[] {
  const months = fireSeedMonths(TODAY);
  return rows.map((row, i) => ({ month: months[months.length - rows.length + i]!, ...row }));
}

/** Twelve months: `income` each, and `expenses` listed one per month (they sum to the year's spending). */
const year = (income: string, expenses: string[]) => window(expenses.map((expense) => ({ income, expense })));
/** 40 000 of expenses over the year: four months of 4 000 and eight of 3 000. */
const FORTY_THOUSAND = [...Array(4).fill('4000'), ...Array(8).fill('3000')] as string[];

const assume = (overrides: Partial<ResolvedFireAssumptions> = {}): ResolvedFireAssumptions => ({
  ...FIRE_DEFAULTS,
  ...overrides,
});

const plan = (input: {
  assets?: string;
  liabilities?: string;
  months?: FireFlowMonth[];
  assumptions?: Partial<ResolvedFireAssumptions>;
}): FireDto =>
  buildFirePlan({
    assets: input.assets ?? '0',
    liabilities: input.liabilities ?? '0',
    months: input.months ?? year('3333.33', FORTY_THOUSAND),
    assumptions: assume(input.assumptions),
    today: TODAY,
  });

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

describe('realAnnualReturn', () => {
  it('is (1 + return) / (1 + inflation) - 1, here 8 % over 3 % = 4.854 %', () => {
    expect(realAnnualReturn(8, 3) * 100).toBeCloseTo(4.854, 3);
    expect(realAnnualReturn(3, 3)).toBe(0);
    expect(realAnnualReturn(0, 3)).toBeLessThan(0);
  });
});

describe('fireSeedMonths', () => {
  it('lists the 12 complete months before the current one, oldest first', () => {
    const months = fireSeedMonths('2026-12-06');
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2025-12');
    expect(months.at(-1)).toBe('2026-11');
    expect(fireSeedMonths('2026-01-31')[11]).toBe('2025-12');
  });
});

describe('buildFirePlan targets', () => {
  it('sets the FIRE number to a year of spending over the withdrawal rate: 40 000 at 4 % is 1 000 000', () => {
    const regular = plan({ assets: '100000' });
    expect(regular.annualSpending).toBe('40000');
    expect(regular.target).toBe('1000000');
  });

  it('takes 70 % of it for lean and 150 % for fat', () => {
    expect(plan({ assets: '1', assumptions: { targetType: 'lean' } }).target).toBe('700000');
    expect(plan({ assets: '1', assumptions: { targetType: 'fat' } }).target).toBe('1500000');
  });

  it('follows the withdrawal rate', () => {
    expect(plan({ assets: '1', assumptions: { withdrawalRatePct: 5 } }).target).toBe('800000');
  });
});

describe('buildFirePlan seed', () => {
  it('needs 3 months: 2 months give needs-spending with no target', () => {
    const result = plan({
      assets: '50000',
      months: window([
        { income: '3000', expense: '2000' },
        { income: '3000', expense: '2000' },
      ]),
    });
    expect(result).toMatchObject({
      status: 'needs-spending',
      monthsUsed: 2,
      target: null,
      annualSpending: null,
      eta: null,
    });
    expect(result.milestones).toEqual([]);
    expect(result.saved).toBe('50000');
  });

  it('starts at the first month with any income or expense', () => {
    const quiet = Array(9).fill({ income: '0', expense: '0' }) as { income: string; expense: string }[];
    const active = Array(3).fill({ income: '3000', expense: '2000' }) as { income: string; expense: string }[];
    const result = plan({ assets: '1000', months: window([...quiet, ...active]) });
    expect(result.monthsUsed).toBe(3);
    expect(result.annualSpending).toBe('24000');
    expect(result.monthlyContribution).toBe('1000');
  });

  it('ignores the current month and months outside the window', () => {
    const months = [
      ...year('3000', Array(12).fill('2000') as string[]),
      { month: '2026-12', income: '0', expense: '999999' },
      { month: '2025-11', income: '0', expense: '999999' },
    ];
    expect(plan({ assets: '1', months }).annualSpending).toBe('24000');
  });

  it('gives needs-spending when the average expense is not above 0', () => {
    const result = plan({ assets: '1000', months: year('3000', Array(12).fill('0') as string[]) });
    expect(result.status).toBe('needs-spending');
    expect(result.annualSpending).toBeNull();
  });

  it('gives no-data when there is nothing saved, owed or earned', () => {
    expect(plan({ months: [] })).toMatchObject({ status: 'no-data', saved: '0', monthsUsed: 0 });
  });

  it('averages the net into the monthly contribution', () => {
    expect(plan({ assets: '1', months: year('5000', Array(12).fill('4000') as string[]) }).monthlyContribution).toBe(
      '1000',
    );
  });

  it('clamps a negative mean net to a contribution of 0 and warns', () => {
    const result = plan({ assets: '1', months: year('1000', Array(12).fill('2000') as string[]) });
    expect(result.monthlyContribution).toBe('0');
    expect(result.warnings).toContain('contribution-clamped');
  });

  it('warns when the return is not above inflation', () => {
    expect(plan({ assets: '1', assumptions: { expectedReturnPct: 3, inflationPct: 3 } }).warnings).toContain(
      'return-below-inflation',
    );
    expect(plan({ assets: '1' }).warnings).not.toContain('return-below-inflation');
  });
});

describe('buildFirePlan progress', () => {
  it('floors the progress to 0.1 % and caps it at 99.9 % below the target', () => {
    expect(plan({ assets: '123456' }).progressPct).toBe(12.3);
    const near = plan({ assets: '999999.99' });
    expect(near.status).not.toBe('reached');
    expect(near.progressPct).toBe(99.9);
  });

  it('shows 100 at the target and is reached, with the monthly income it supports', () => {
    const at = plan({ assets: '1000000' });
    expect(at).toMatchObject({ status: 'reached', progressPct: 100, eta: null, nextMilestone: null });
    expect(at.reached).toEqual({ monthlyIncome: '3333.33333333' });
    expect(plan({ assets: '1200000' })).toMatchObject({ status: 'reached', progressPct: 120 });
    expect(plan({ assets: '1200000' }).reached).toEqual({ monthlyIncome: '4000' });
  });

  it('counts a negative net worth as 0 progress, with the debt kept fixed', () => {
    const result = plan({ assets: '0', liabilities: '20000' });
    expect(result.saved).toBe('-20000');
    expect(result.progressPct).toBe(0);
  });
});

describe('buildFirePlan projection', () => {
  // 12 000 a year at 4 % = 300 000; no contribution (income = expense).
  const flat = year('1000', Array(12).fill('1000') as string[]);

  it('grows the assets at the real return, month by month: 100 000 reaches 300 000 in 279 months', () => {
    const result = plan({ assets: '100000', months: flat });
    expect(result.target).toBe('300000');
    expect(result.status).toBe('ready');
    expect(result.eta).toMatchObject({ months: 279, years: 23, remainingMonths: 3 });
  });

  it('dates the milestones and the ETA from today', () => {
    const result = plan({ assets: '100000', months: flat });
    expect(result.eta?.date).toBe('2050-03');
    expect(result.milestones.map((m) => m.pct)).toEqual([25, 50, 75, 100]);
    expect(result.milestones.map((m) => m.amount)).toEqual(['75000', '150000', '225000', '300000']);
    expect(result.milestones[0]).toMatchObject({ reached: true, hitMonth: 0 });
    expect(result.nextMilestone).toMatchObject({ pct: 50, reached: false });
    expect(result.nextMilestone!.hitMonth).toBeGreaterThan(0);
    expect(result.nextMilestone!.hitMonth).toBeLessThan(279);
  });

  it('keeps the liabilities fixed: the assets must cover the target plus the debt', () => {
    // 12 000 a year at 4 % = 300 000; 2 000 a month saved; return equals inflation, so no growth.
    const result = plan({
      assets: '0',
      liabilities: '20000',
      months: year('3000', Array(12).fill('1000') as string[]),
      assumptions: { expectedReturnPct: 3, inflationPct: 3 },
    });
    expect(result.eta).toMatchObject({ months: 160, years: 13, remainingMonths: 4 });
    expect(result.milestones[0]).toMatchObject({ amount: '75000', hitMonth: 48 });
  });

  it('adds the age at FIRE only with a birth year, floored', () => {
    const base = {
      assets: '0',
      liabilities: '20000',
      months: year('3000', Array(12).fill('1000') as string[]),
    };
    const flatReturn = { expectedReturnPct: 3, inflationPct: 3 };
    expect(plan({ ...base, assumptions: flatReturn }).eta?.age).toBeNull();
    expect(plan({ ...base, assumptions: { ...flatReturn, birthYear: 1990 } }).eta).toMatchObject({
      date: '2040-04',
      age: 49,
    });
  });
});

describe('buildFirePlan unreachable', () => {
  const stuck = year('1000', Array(12).fill('1000') as string[]);

  it('is unreachable with no contribution and a return that does not beat inflation', () => {
    const result = plan({ assets: '100000', months: stuck, assumptions: { expectedReturnPct: 3, inflationPct: 3 } });
    expect(result).toMatchObject({ status: 'unreachable', eta: null, reached: null });
    expect(result.milestones.at(-1)!.hitMonth).toBeNull();
  });

  it('shows the contribution that reaches the target in 240 months: zero real return is a straight line', () => {
    const result = plan({ assets: '100000', months: stuck, assumptions: { expectedReturnPct: 3, inflationPct: 3 } });
    // (300 000 - 100 000) / 240
    expect(result.unreachable?.requiredMonthlyContribution).toBe('833.33333333');
  });

  it('solves the annuity for a negative real return', () => {
    const result = plan({
      assets: '100000',
      months: year('1000', Array(12).fill('1000') as string[]),
      assumptions: { expectedReturnPct: 0, inflationPct: 3, targetType: 'regular', withdrawalRatePct: 4 },
    });
    // Independent check: future value of 100 000 and the answer paid monthly for 240 months is the target.
    const g = Math.pow(1 + realAnnualReturn(0, 3), 1 / 12);
    const required = Number(result.unreachable!.requiredMonthlyContribution);
    const future = 100000 * Math.pow(g, 240) + (required * (Math.pow(g, 240) - 1)) / (g - 1);
    expect(result.status).toBe('unreachable');
    expect(future).toBeCloseTo(300000, 2);
  });
});

describe('buildFirePlan amounts', () => {
  it('returns every amount as a decimal string that round-trips through Big', () => {
    const result = plan({ assets: '123456.78', liabilities: '1234.5', assumptions: { withdrawalRatePct: 3.7 } });
    const amounts = [
      result.saved,
      result.target!,
      result.annualSpending!,
      result.monthlyContribution,
      ...result.milestones.map((m) => m.amount),
    ];
    for (const amount of amounts) {
      expect(typeof amount).toBe('string');
      expect(new Big(amount).toFixed()).toBe(amount);
    }
  });

  it('does not lose cents on large amounts', () => {
    const result = plan({ assets: '9007199254740993.01' });
    expect(result.saved).toBe('9007199254740993.01');
  });
});
