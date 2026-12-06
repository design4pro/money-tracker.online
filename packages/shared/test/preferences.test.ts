import { describe, expect, it } from 'vitest';

import {
  cleanPreferences,
  jsonBytes,
  MAX_DASHBOARD_WIDGETS,
  MAX_WATCHED_CATEGORIES,
  PREFERENCE_DEFAULTS,
  PREFERENCE_KEYS,
  PREFERENCES_MAX_BYTES,
  preferencesPatch,
  readPreferences,
} from '../src/preferences';

const slugs = (count: number) => Array.from({ length: count }, (_, i) => `w-${i}`);
const ids = (count: number, length = 5) => Array.from({ length: count }, (_, i) => String(i).padStart(length, 'x'));

describe('preferencesPatch', () => {
  const parse = (value: unknown) => preferencesPatch.safeParse(value);

  it('accepts 1 and 20 ids, null and an empty patch', () => {
    expect(parse({ watchedCategoryIds: ['a'] }).success).toBe(true);
    expect(parse({ watchedCategoryIds: ids(MAX_WATCHED_CATEGORIES) }).success).toBe(true);
    expect(parse({ watchedCategoryIds: null }).success).toBe(true);
    expect(parse({}).success).toBe(true);
  });

  it('keeps the order of the ids', () => {
    expect(preferencesPatch.parse({ watchedCategoryIds: ['b', 'a', 'c'] })).toEqual({
      watchedCategoryIds: ['b', 'a', 'c'],
    });
  });

  it.each([
    ['an empty list', { watchedCategoryIds: [] }],
    ['21 ids', { watchedCategoryIds: ids(21) }],
    ['a duplicate', { watchedCategoryIds: ['a', 'b', 'a'] }],
    ['an empty id', { watchedCategoryIds: [''] }],
    ['a 65-character id', { watchedCategoryIds: ['x'.repeat(65)] }],
    ['a non-string id', { watchedCategoryIds: [1] }],
    ['an unknown key', { somethingElse: true }],
    ['an unknown key beside a known one', { watchedCategoryIds: ['a'], somethingElse: 1 }],
  ])('refuses %s', (_name, value) => {
    expect(parse(value).success).toBe(false);
  });

  it('accepts a 64-character id', () => {
    expect(parse({ watchedCategoryIds: ['x'.repeat(64)] }).success).toBe(true);
  });
});

describe('preferencesPatch dashboardLayout', () => {
  const parse = (value: unknown) => preferencesPatch.safeParse({ dashboardLayout: value });
  const layout = { order: ['net-worth', 'cash-flow'], hidden: ['cash-flow'] };

  it('accepts a layout, empty lists, 32 ids, a 40-character id and null', () => {
    expect(parse(layout).success).toBe(true);
    expect(parse({ order: [], hidden: [] }).success).toBe(true);
    expect(parse({ order: slugs(MAX_DASHBOARD_WIDGETS), hidden: [] }).success).toBe(true);
    expect(parse({ order: ['a'.repeat(40)], hidden: [] }).success).toBe(true);
    expect(parse(null).success).toBe(true);
  });

  it('keeps the order of the ids', () => {
    expect(parse({ order: ['b', 'a'], hidden: ['c'] }).data).toEqual({
      dashboardLayout: { order: ['b', 'a'], hidden: ['c'] },
    });
  });

  it.each([
    ['a missing hidden', { order: ['a'] }],
    ['a missing order', { hidden: ['a'] }],
    ['an extra field', { order: ['a'], hidden: [], extra: 1 }],
    ['an id with capitals', { order: ['Net Worth'], hidden: [] }],
    ['an id of 41 characters', { order: ['a'.repeat(41)], hidden: [] }],
    ['an id with a double hyphen', { order: ['a--b'], hidden: [] }],
    ['an empty id', { order: [''], hidden: [] }],
    ['a repeated id in order', { order: ['a', 'a'], hidden: [] }],
    ['a repeated id in hidden', { order: [], hidden: ['a', 'a'] }],
    ['33 ids in order', { order: slugs(33), hidden: [] }],
    ['33 ids in hidden', { order: [], hidden: slugs(33) }],
    ['a string', 'net-worth'],
    ['an array', ['a']],
  ])('refuses %s', (_name, value) => {
    expect(parse(value).success).toBe(false);
  });
});

describe('preferencesPatch fire', () => {
  const parse = (value: unknown) => preferencesPatch.safeParse({ fire: value });

  it('accepts every field at both bounds, a partial object, an empty object and null', () => {
    expect(
      parse({ withdrawalRatePct: 1, expectedReturnPct: -10, inflationPct: 0, targetType: 'lean', birthYear: 1900 })
        .success,
    ).toBe(true);
    expect(
      parse({ withdrawalRatePct: 10, expectedReturnPct: 30, inflationPct: 30, targetType: 'fat', birthYear: 2100 })
        .success,
    ).toBe(true);
    expect(parse({ withdrawalRatePct: 3.5 }).data).toEqual({ fire: { withdrawalRatePct: 3.5 } });
    expect(parse({}).success).toBe(true);
    expect(parse(null).success).toBe(true);
  });

  it.each([
    ['a withdrawal rate under 1', { withdrawalRatePct: 0.9 }],
    ['a withdrawal rate over 10', { withdrawalRatePct: 10.1 }],
    ['a return under -10', { expectedReturnPct: -10.1 }],
    ['a return over 30', { expectedReturnPct: 30.1 }],
    ['an inflation under 0', { inflationPct: -0.1 }],
    ['an inflation over 30', { inflationPct: 30.1 }],
    ['an unknown target type', { targetType: 'barista' }],
    ['a birth year before 1900', { birthYear: 1899 }],
    ['a birth year after 2100', { birthYear: 2101 }],
    ['a fractional birth year', { birthYear: 1990.5 }],
    ['a numeric string', { withdrawalRatePct: '4' }],
    ['not a number', { withdrawalRatePct: Number.NaN }],
    ['an unknown field', { withdrawalRatePct: 4, spendingOverride: 1000 }],
    ['an array', [4]],
  ])('refuses %s', (_name, value) => {
    expect(parse(value).success).toBe(false);
  });
});

describe('readPreferences', () => {
  it.each([null, undefined, '', 'not json', '[]', '"text"', '12', 'null'])('gives the defaults for %j', (stored) => {
    expect(readPreferences(stored)).toEqual(PREFERENCE_DEFAULTS);
  });

  it('keeps a valid key and defaults an invalid one', () => {
    expect(readPreferences(JSON.stringify({ watchedCategoryIds: ['a', 'b'] }))).toEqual({
      ...PREFERENCE_DEFAULTS,
      watchedCategoryIds: ['a', 'b'],
    });
    expect(readPreferences(JSON.stringify({ watchedCategoryIds: [] }))).toEqual(PREFERENCE_DEFAULTS);
    expect(readPreferences(JSON.stringify({ watchedCategoryIds: 'a', unknown: 1 }))).toEqual(PREFERENCE_DEFAULTS);
  });

  it('defaults the watchlist to the server top categories', () => {
    expect(PREFERENCE_DEFAULTS.watchedCategoryIds).toBeNull();
  });

  it('defaults the dashboard layout to null, the default layout', () => {
    expect(PREFERENCE_DEFAULTS.dashboardLayout).toBeNull();
  });

  it('reads a corrupt dashboardLayout as null and keeps the watchlist', () => {
    const stored = JSON.stringify({ watchedCategoryIds: ['a'], dashboardLayout: { order: ['A'], hidden: [] } });
    expect(readPreferences(stored)).toEqual({ watchedCategoryIds: ['a'], dashboardLayout: null, fire: null });
  });

  it('defaults fire to null, the default assumptions', () => {
    expect(PREFERENCE_DEFAULTS.fire).toBeNull();
  });

  it('reads a bad stored fire as null and keeps the other keys', () => {
    const stored = JSON.stringify({ watchedCategoryIds: ['a'], fire: { withdrawalRatePct: 50 } });
    expect(readPreferences(stored)).toEqual({ ...PREFERENCE_DEFAULTS, watchedCategoryIds: ['a'], fire: null });
  });

  it('keeps a valid stored fire', () => {
    const fire = { withdrawalRatePct: 3.5, targetType: 'lean' };
    expect(readPreferences(JSON.stringify({ fire }))).toEqual({ ...PREFERENCE_DEFAULTS, fire });
  });

  it('keeps a valid dashboardLayout', () => {
    const dashboardLayout = { order: ['b', 'a'], hidden: ['a'] };
    expect(readPreferences(JSON.stringify({ dashboardLayout }))).toEqual({ ...PREFERENCE_DEFAULTS, dashboardLayout });
  });
});

describe('cleanPreferences', () => {
  it('keeps the known keys that parse and drops the rest', () => {
    expect(cleanPreferences({ watchedCategoryIds: ['a'], other: 1 })).toEqual({ watchedCategoryIds: ['a'] });
    expect(cleanPreferences({ watchedCategoryIds: ['a', 'a'] })).toEqual({});
  });

  it.each([
    ['a string', 'text'],
    ['an array', [1]],
    ['null', null],
    ['a number', 3],
  ])('gives {} for %s', (_name, value) => {
    expect(cleanPreferences(value)).toEqual({});
  });

  it('gives {} for an object over the size limit', () => {
    const big = { watchedCategoryIds: ['a'], padding: 'x'.repeat(PREFERENCES_MAX_BYTES) };
    expect(jsonBytes(big)).toBeGreaterThan(PREFERENCES_MAX_BYTES);
    expect(cleanPreferences(big)).toEqual({});
  });
});

describe('the stored document size', () => {
  // One entry per key: the largest value the key's schema accepts, multi-byte characters included. A new key in
  // PREFERENCE_KEYS fails the first test until it adds its own worst case here.
  const WORST_CASE: Record<keyof typeof PREFERENCE_KEYS, unknown> = {
    watchedCategoryIds: Array.from(
      { length: MAX_WATCHED_CATEGORIES },
      (_, i) => `${String(i).padStart(2, '0')}${'€'.repeat(62)}`,
    ),
    dashboardLayout: {
      order: Array.from({ length: MAX_DASHBOARD_WIDGETS }, (_, i) => `${String(i).padStart(2, '0')}${'a'.repeat(38)}`),
      hidden: Array.from({ length: MAX_DASHBOARD_WIDGETS }, (_, i) => `${String(i).padStart(2, '0')}${'b'.repeat(38)}`),
    },
    fire: {
      withdrawalRatePct: 10,
      expectedReturnPct: -9.123456789012345,
      inflationPct: 30,
      targetType: 'regular',
      birthYear: 2100,
    },
  };

  it('has a worst case for every key, and each one is accepted', () => {
    expect(Object.keys(WORST_CASE).sort()).toEqual(Object.keys(PREFERENCE_KEYS).sort());
    for (const [key, schema] of Object.entries(PREFERENCE_KEYS)) {
      expect(schema.safeParse(WORST_CASE[key as keyof typeof WORST_CASE]).success).toBe(true);
    }
  });

  it('keeps every key at its largest under the size limit', () => {
    expect(jsonBytes(WORST_CASE)).toBeLessThan(PREFERENCES_MAX_BYTES);
    expect(cleanPreferences(WORST_CASE)).toEqual(WORST_CASE);
  });
});

describe('jsonBytes', () => {
  it('counts UTF-8 bytes of the JSON text', () => {
    expect(jsonBytes('a')).toBe(3);
    expect(jsonBytes('€')).toBe(5);
  });
});
