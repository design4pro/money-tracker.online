import { describe, expect, it } from 'vitest';

import { lineForCategory, MONTH_PATTERN, monthBounds, monthsEndingAt, type CategoryNode } from '../src';

const node = (id: string, parentId: string | null = null): CategoryNode => ({ id, parentId, type: 'custom' });
const tree = [node('food'), node('cafe', 'food'), node('latte', 'cafe'), node('fun')];

describe('monthBounds', () => {
  it('spans a UTC month, end exclusive', () => {
    const { start, end } = monthBounds('2026-02');
    expect(start.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });

  it('rolls over the year', () => {
    expect(monthBounds('2026-12').end.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('MONTH_PATTERN', () => {
  it.each(['2026-01', '2026-12'])('accepts %s', (month) => expect(MONTH_PATTERN.test(month)).toBe(true));
  it.each(['2026-1', '2026-13', '2026-00', '26-01', '2026-01-01'])('rejects %s', (month) =>
    expect(MONTH_PATTERN.test(month)).toBe(false),
  );
});

describe('lineForCategory', () => {
  const lines = new Map([
    ['food', 'groceries'],
    ['cafe', 'eating-out'],
  ]);

  it('takes the nearest line on the way up, starting at the category itself', () => {
    expect(lineForCategory('food', tree, lines)).toBe('groceries');
    expect(lineForCategory('cafe', tree, lines)).toBe('eating-out');
    expect(lineForCategory('latte', tree, lines)).toBe('eating-out');
  });

  it('is null without a claiming line or a category', () => {
    expect(lineForCategory('fun', tree, lines)).toBeNull();
    expect(lineForCategory(null, tree, lines)).toBeNull();
  });
});

describe('monthsEndingAt', () => {
  it('lists the months oldest first, ending at the given one', () => {
    expect(monthsEndingAt('2026-03', 3)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(monthsEndingAt('2026-03', 1)).toEqual(['2026-03']);
  });

  it('crosses a year boundary in both directions', () => {
    expect(monthsEndingAt('2026-02', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
    expect(monthsEndingAt('2026-12', 2)).toEqual(['2026-11', '2026-12']);
  });
});
