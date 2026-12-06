import { describe, expect, it } from 'vitest';

import {
  cleanPreferences,
  jsonBytes,
  MAX_WATCHED_CATEGORIES,
  PREFERENCE_DEFAULTS,
  PREFERENCE_KEYS,
  PREFERENCES_MAX_BYTES,
  preferencesPatch,
  readPreferences,
} from '../src/preferences';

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

describe('readPreferences', () => {
  it.each([null, undefined, '', 'not json', '[]', '"text"', '12', 'null'])('gives the defaults for %j', (stored) => {
    expect(readPreferences(stored)).toEqual(PREFERENCE_DEFAULTS);
  });

  it('keeps a valid key and defaults an invalid one', () => {
    expect(readPreferences(JSON.stringify({ watchedCategoryIds: ['a', 'b'] }))).toEqual({
      watchedCategoryIds: ['a', 'b'],
    });
    expect(readPreferences(JSON.stringify({ watchedCategoryIds: [] }))).toEqual(PREFERENCE_DEFAULTS);
    expect(readPreferences(JSON.stringify({ watchedCategoryIds: 'a', unknown: 1 }))).toEqual(PREFERENCE_DEFAULTS);
  });

  it('defaults the watchlist to the server top categories', () => {
    expect(PREFERENCE_DEFAULTS.watchedCategoryIds).toBeNull();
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
