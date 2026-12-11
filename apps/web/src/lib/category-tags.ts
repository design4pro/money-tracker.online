/** The API refuses more tags than this on a transaction or as a category's default tags. */
export const MAX_TAGS = 20;

/**
 * The tags ticked in the transaction form, split by who ticked them, so that changing the category takes back only
 * what the previous category ticked.
 */
export interface TagSelection {
  /** Ticked by hand, or already on the transaction or template the form started from. These always stay. */
  user: string[];
  /** Ticked by the picked category and not by the user. */
  auto: string[];
}

export const tagSelection = (tagIds: string[]): TagSelection => ({ user: tagIds, auto: [] });

export const selectedTagIds = ({ user, auto }: TagSelection): string[] => [...user, ...auto];

/** Swaps the previous category's ticks for the new one's; `defaultTagIds` is empty for no category. */
export function pickCategory({ user }: TagSelection, defaultTagIds: string[]): TagSelection {
  return { user, auto: defaultTagIds.filter((id) => !user.includes(id)) };
}

export function toggleTag({ user, auto }: TagSelection, tagId: string, checked: boolean): TagSelection {
  const others = (ids: string[]) => ids.filter((id) => id !== tagId);
  return { user: checked ? [...others(user), tagId] : others(user), auto: others(auto) };
}
