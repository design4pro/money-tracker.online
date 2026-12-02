import { describe, expect, it } from 'vitest';

import {
  ancestorIds,
  categoryPath,
  descendantIds,
  orderTree,
  parentOptions,
  parentProblem,
  type CategoryNode,
} from '../src/category-tree';

const node = (id: string, parentId: string | null = null, type: CategoryNode['type'] = 'custom') => ({
  id,
  parentId,
  type,
  name: id.toUpperCase(),
});
// a > b > c, plus a lone root d and an internal root x
const nodes = [node('a'), node('b', 'a'), node('c', 'b'), node('d'), node('x', null, 'internal')];

describe('hierarchy lookups', () => {
  it('lists ancestors nearest first and descendants at any depth', () => {
    expect(ancestorIds('c', nodes)).toEqual(['b', 'a']);
    expect(descendantIds('a', nodes).sort()).toEqual(['b', 'c']);
    expect(descendantIds('d', nodes)).toEqual([]);
  });

  it('survives a cycle in corrupt data', () => {
    const cyclic = [node('p', 'q'), node('q', 'p')];
    expect(ancestorIds('p', cyclic)).toEqual(['q']);
    expect(descendantIds('p', cyclic)).toEqual(['q']);
  });
});

describe('parentProblem', () => {
  it('accepts a root as a parent of a new category and a leaf as a parent of a moved one', () => {
    expect(parentProblem({ nodes, parentId: 'd' })).toBeNull();
    expect(parentProblem({ nodes, parentId: 'd', categoryId: 'b' })).toBeNull();
  });

  it('rejects unknown, internal, self and own-subtree parents', () => {
    expect(parentProblem({ nodes, parentId: 'nope' })).toMatch(/not found/);
    expect(parentProblem({ nodes, parentId: 'x' })).toMatch(/internal/);
    expect(parentProblem({ nodes, parentId: 'a', categoryId: 'a' })).toMatch(/own parent/);
    expect(parentProblem({ nodes, parentId: 'c', categoryId: 'a' })).toMatch(/own subcategory/);
  });

  it('limits the depth, counting the whole moved subtree', () => {
    expect(parentProblem({ nodes, parentId: 'c' })).toMatch(/at most 3/); // a new child of c would be level 4
    expect(parentProblem({ nodes, parentId: 'b', categoryId: 'd' })).toBeNull(); // d under b is level 3
    expect(parentProblem({ nodes, parentId: 'd', categoryId: 'a' })).toMatch(/at most 3/); // a's subtree is 3 levels
  });
});

describe('parentOptions', () => {
  it('offers only valid parents', () => {
    expect(parentOptions(nodes).map((n) => n.id)).toEqual(['a', 'b', 'd']);
    expect(parentOptions(nodes, 'a').map((n) => n.id)).toEqual([]);
    expect(parentOptions(nodes, 'd').map((n) => n.id)).toEqual(['a', 'b']);
  });
});

describe('orderTree and categoryPath', () => {
  it('orders depth first with depths and keeps orphans visible', () => {
    const items = [node('c', 'b'), node('d'), node('b', 'a'), node('a'), node('orphan', 'missing')];
    expect(orderTree(items).map((r) => `${r.depth}${r.item.id}`)).toEqual(['1d', '1a', '2b', '3c', '1orphan']);
  });

  it('joins names root first', () => {
    expect(categoryPath('c', nodes)).toBe('A / B / C');
    expect(categoryPath('d', nodes)).toBe('D');
  });
});
