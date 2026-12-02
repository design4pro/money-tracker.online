/** Categories form a forest: a category has at most one parent and the tree is at most this many levels deep. */
export const MAX_CATEGORY_DEPTH = 3;

export interface CategoryNode {
  id: string;
  parentId: string | null;
  type: 'custom' | 'internal';
}

function byId<T extends CategoryNode>(nodes: readonly T[]): Map<string, T> {
  return new Map(nodes.map((node) => [node.id, node]));
}

/** Ancestors from the nearest parent up to the root. Stops on a cycle, so corrupt data cannot loop forever. */
export function ancestorIds(id: string, nodes: readonly CategoryNode[]): string[] {
  const lookup = byId(nodes);
  const result: string[] = [];
  const seen = new Set([id]);
  let parentId = lookup.get(id)?.parentId ?? null;
  while (parentId && !seen.has(parentId)) {
    result.push(parentId);
    seen.add(parentId);
    parentId = lookup.get(parentId)?.parentId ?? null;
  }
  return result;
}

/** Every category below `id`, at any depth. */
export function descendantIds(id: string, nodes: readonly CategoryNode[]): string[] {
  const result: string[] = [];
  const seen = new Set([id]);
  let level = [id];
  while (level.length > 0) {
    const parents = new Set(level);
    level = nodes.filter((n) => n.parentId && parents.has(n.parentId) && !seen.has(n.id)).map((n) => n.id);
    level.forEach((child) => seen.add(child));
    result.push(...level);
  }
  return result;
}

/** Number of levels of the subtree rooted at `id`: 1 for a leaf. */
function subtreeHeight(id: string, nodes: readonly CategoryNode[]): number {
  let height = 1;
  let level = new Set([id]);
  const seen = new Set([id]);
  for (;;) {
    const children = nodes.filter((n) => n.parentId && level.has(n.parentId) && !seen.has(n.id));
    if (children.length === 0) return height;
    height += 1;
    level = new Set(children.map((c) => c.id));
    level.forEach((child) => seen.add(child));
  }
}

/**
 * Why `parentId` cannot be the parent of `categoryId` (or of a category that does not exist yet when it is omitted),
 * or null when it can.
 */
export function parentProblem(p: {
  nodes: readonly CategoryNode[];
  parentId: string;
  categoryId?: string;
}): string | null {
  const parent = byId(p.nodes).get(p.parentId);
  if (!parent) return 'parent category not found';
  if (parent.type === 'internal') return 'internal categories cannot have subcategories';
  if (p.categoryId) {
    if (parent.id === p.categoryId) return 'a category cannot be its own parent';
    if (ancestorIds(parent.id, p.nodes).includes(p.categoryId)) {
      return 'a category cannot be moved under its own subcategory';
    }
  }
  const parentDepth = ancestorIds(parent.id, p.nodes).length + 1;
  const ownHeight = p.categoryId ? subtreeHeight(p.categoryId, p.nodes) : 1;
  if (parentDepth + ownHeight > MAX_CATEGORY_DEPTH) {
    return `categories can be nested at most ${MAX_CATEGORY_DEPTH} levels deep`;
  }
  return null;
}

/** Categories that may become the parent of `categoryId` (or of a new category when omitted). */
export function parentOptions<T extends CategoryNode>(nodes: readonly T[], categoryId?: string): T[] {
  return nodes.filter((n) => !parentProblem({ nodes, parentId: n.id, categoryId }));
}

/** Depth-first order with the depth of each row (1 = root); siblings keep the order of `items`. */
export function orderTree<T extends CategoryNode>(items: readonly T[]): { item: T; depth: number }[] {
  const ids = new Set(items.map((i) => i.id));
  const children = new Map<string | null, T[]>();
  for (const item of items) {
    // A category whose parent is missing from the list is shown as a root rather than dropped.
    const key = item.parentId && ids.has(item.parentId) ? item.parentId : null;
    children.set(key, [...(children.get(key) ?? []), item]);
  }
  const result: { item: T; depth: number }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const item of children.get(parent) ?? []) {
      result.push({ item, depth });
      visit(item.id, depth + 1);
    }
  };
  visit(null, 1);
  return result;
}

/** "Food / Groceries": the names of a category and its ancestors, root first. */
export function categoryPath(id: string, nodes: readonly (CategoryNode & { name: string })[]): string {
  const lookup = byId(nodes);
  return [...ancestorIds(id, nodes).reverse(), id].map((part) => lookup.get(part)?.name ?? part).join(' / ');
}
