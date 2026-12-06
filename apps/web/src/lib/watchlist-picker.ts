import { orderTree, type CategoryDto } from '@mt/shared';
import { MAX_WATCHED_CATEGORIES } from '@mt/shared/preferences';

/**
 * The categories the picker offers, parents first with their depth: the unarchived, non-internal ones, plus any
 * watched category the tree would not offer (archived or internal), kept in place so it can be unticked.
 */
export function pickerTree(categories: readonly CategoryDto[], watchedIds: readonly string[]) {
  const watched = new Set(watchedIds);
  return orderTree(
    categories.filter((category) => watched.has(category.id) || (!category.archived && category.type !== 'internal')),
  );
}

/** Ticks or unticks `id`; a category past {@link MAX_WATCHED_CATEGORIES} is refused and the list stays as it was. */
export function toggle(ticked: readonly string[], id: string): string[] {
  if (ticked.includes(id)) return ticked.filter((tickedId) => tickedId !== id);
  return ticked.length >= MAX_WATCHED_CATEGORIES ? [...ticked] : [...ticked, id];
}

/** The ticked ids in the order the tree lists them, which is the order the watchlist stores and shows. */
export function inTreeOrder(ticked: readonly string[], tree: ReturnType<typeof pickerTree>): string[] {
  const wanted = new Set(ticked);
  return tree.map(({ item }) => item.id).filter((id) => wanted.has(id));
}

/** Save is for a different set of categories, and at least one: an empty watchlist is a reset, not a choice. */
export function canSave(opening: readonly string[], ticked: readonly string[]): boolean {
  if (ticked.length === 0) return false;
  const before = new Set(opening);
  return ticked.length !== before.size || ticked.some((id) => !before.has(id));
}
