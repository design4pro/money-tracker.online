import { describe, expect, it } from 'vitest';

import { lineForCategory, MONTH_PATTERN, monthBounds, type CategoryNode } from '../src';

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
