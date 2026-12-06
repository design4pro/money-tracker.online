import { describe, expect, it } from 'vitest';

import type { CategoryDto } from '@mt/shared';

import { canSave, inTreeOrder, pickerTree, toggle } from '~/lib/watchlist-picker';

const category = (id: string, overrides: Partial<CategoryDto> = {}): CategoryDto => ({
  id,
  name: id,
  color: '#000000',
  type: 'custom',
  archived: false,
  parentId: null,
  ...overrides,
});

const ids = (count: number) => Array.from({ length: count }, (_, i) => `c${i}`);

describe('pickerTree', () => {
  it('lists the categories parents first with their depth, and leaves out archived and internal ones', () => {
    const tree = pickerTree(
      [
        category('cafe', { parentId: 'food' }),
        category('old', { archived: true }),
        category('transfer', { type: 'internal' }),
        category('food'),
        category('fun'),
      ],
      [],
    );
    expect(tree.map(({ item, depth }) => [item.id, depth])).toEqual([
      ['food', 1],
      ['cafe', 2],
      ['fun', 1],
    ]);
  });

  it('keeps a watched archived or internal category in place, so it can be unticked', () => {
    const tree = pickerTree(
      [category('a'), category('old', { archived: true }), category('transfer', { type: 'internal' })],
      ['old', 'transfer'],
    );
    expect(tree.map(({ item }) => item.id)).toEqual(['a', 'old', 'transfer']);
  });

  it('ignores a watched id that is not a category any more', () => {
    expect(pickerTree([category('a')], ['gone']).map(({ item }) => item.id)).toEqual(['a']);
  });
});

describe('toggle', () => {
  it('ticks and unticks an id', () => {
    expect(toggle(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggle(['a', 'b'], 'a')).toEqual(['b']);
  });

  it('refuses a 21st category and still unticks at 20', () => {
    const twenty = ids(20);
    expect(toggle(twenty, 'extra')).toEqual(twenty);
    expect(toggle(twenty, 'c3')).toHaveLength(19);
  });
});

describe('inTreeOrder', () => {
  it('orders the ticked ids as the tree lists them', () => {
    const tree = pickerTree([category('a'), category('b'), category('c', { parentId: 'a' })], []);
    expect(inTreeOrder(['b', 'c', 'a'], tree)).toEqual(['a', 'c', 'b']);
  });
});

describe('canSave', () => {
  it('is false when nothing changed, whatever the order', () => {
    expect(canSave(['a', 'b'], ['b', 'a'])).toBe(false);
  });

  it('is false when nothing is ticked', () => {
    expect(canSave(['a'], [])).toBe(false);
    expect(canSave([], [])).toBe(false);
  });

  it('is true after a change', () => {
    expect(canSave(['a'], ['a', 'b'])).toBe(true);
    expect(canSave(['a', 'b'], ['b'])).toBe(true);
    expect(canSave(['a'], ['b'])).toBe(true);
  });
});
