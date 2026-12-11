import { describe, expect, it } from 'vitest';
import { pickCategory, selectedTagIds, tagSelection, toggleTag } from '~/lib/category-tags';

const sorted = (ids: string[]) => [...ids].sort();

describe('category default tags', () => {
  it("ticks the picked category's default tags", () => {
    const picked = pickCategory(tagSelection([]), ['food', 'work']);
    expect(sorted(selectedTagIds(picked))).toEqual(['food', 'work']);
  });

  it("switching unticks only the previous category's tags and ticks the new ones", () => {
    const first = pickCategory(tagSelection(['own']), ['food', 'work']);
    const second = pickCategory(first, ['trip', 'work']);
    expect(sorted(selectedTagIds(second))).toEqual(['own', 'trip', 'work']);
  });

  it('clearing the category unticks what it ticked', () => {
    const picked = pickCategory(tagSelection(['own']), ['food']);
    expect(selectedTagIds(pickCategory(picked, []))).toEqual(['own']);
  });

  it('keeps a hand-ticked tag that is also a default, whether ticked before or after the category', () => {
    const before = pickCategory(toggleTag(tagSelection([]), 'food', true), ['food']);
    expect(selectedTagIds(before)).toEqual(['food']);
    expect(selectedTagIds(pickCategory(before, []))).toEqual(['food']);

    // Unticked and ticked again by hand, so it is now the user's.
    const unticked = toggleTag(pickCategory(tagSelection([]), ['food']), 'food', false);
    expect(selectedTagIds(unticked)).toEqual([]);
    const after = toggleTag(unticked, 'food', true);
    expect(selectedTagIds(pickCategory(after, []))).toEqual(['food']);
  });
});
