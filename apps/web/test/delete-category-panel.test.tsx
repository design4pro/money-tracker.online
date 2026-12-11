import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CategoryDto } from '@mt/shared';

import { DeleteCategoryPanel } from '../src/components/delete-category-panel';

const category = (id: string, name: string): CategoryDto => ({
  id,
  name,
  type: 'custom',
  parentId: null,
  color: '#336699',
  archived: false,
});

/** Holds every request open so a test can answer them in any order. */
function heldRequests() {
  const answers = new Map<string, (response: Response) => void>();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => new Promise<Response>((resolve) => answers.set(url, resolve))),
  );
  return async (id: string, body: unknown, status = 200) => {
    await act(async () => answers.get(`/api/categories/${id}/transaction-count`)!(Response.json(body, { status })));
  };
}

function panel(shown: CategoryDto) {
  return <DeleteCategoryPanel category={shown} categories={[shown]} onDone={() => {}} onCancel={() => {}} />;
}

describe('DeleteCategoryPanel transaction count', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('ignores the count of a category it no longer shows', async () => {
    const answer = heldRequests();
    const { rerender } = render(panel(category('a', 'Food')));
    rerender(panel(category('b', 'Travel')));

    await answer('b', { count: 2 });
    await answer('a', { count: 5 });

    expect(screen.getByText('Move 2 transactions to')).toBeInTheDocument();
  });

  it('ignores the failure of a category it no longer shows', async () => {
    const answer = heldRequests();
    const { rerender } = render(panel(category('a', 'Food')));
    rerender(panel(category('b', 'Travel')));

    await answer('b', { count: 2 });
    await answer('a', { message: 'Category not found.' }, 404);

    expect(screen.queryByText('Category not found.')).not.toBeInTheDocument();
  });
});
