import { describe, expect, it } from 'vitest';

import { categoryMonthlyQuery, spendingByCategoryQuery } from '../src/category-spending';

const currentMonth = new Date().toISOString().slice(0, 7);

describe('spendingByCategoryQuery', () => {
  it('defaults to the current UTC month and rejects a malformed one', () => {
    expect(spendingByCategoryQuery.parse({}).month).toBe(currentMonth);
    expect(spendingByCategoryQuery.parse({ month: '2026-03' }).month).toBe('2026-03');
    expect(spendingByCategoryQuery.safeParse({ month: '2026-13' }).success).toBe(false);
    expect(spendingByCategoryQuery.safeParse({ month: '2026-1' }).success).toBe(false);
  });
});

describe('categoryMonthlyQuery', () => {
  const parse = (query: Record<string, string>) => categoryMonthlyQuery.safeParse(query);

  it('defaults to six months ending now', () => {
    expect(categoryMonthlyQuery.parse({})).toEqual({ month: currentMonth, months: 6 });
  });

  it('keeps months between 2 and 24', () => {
    expect(parse({ months: '2' }).success).toBe(true);
    expect(parse({ months: '24' }).success).toBe(true);
    expect(parse({ months: '1' }).success).toBe(false);
    expect(parse({ months: '25' }).success).toBe(false);
    expect(parse({ months: '2.5' }).success).toBe(false);
  });
});
