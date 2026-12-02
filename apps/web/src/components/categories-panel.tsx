import { useState } from 'react';
import { CategoryForm } from '~/components/category-form';
import { DeleteCategoryPanel } from '~/components/delete-category-panel';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { apiSend } from '~/lib/api-client';

import { orderTree } from '@mt/shared';
import type { CategoryDto } from '@mt/shared';

/** Indentation per nesting level, in rem. */
const INDENT_REM = 1.25;

/**
 * Add / edit / delete form above the category tree. Archiving hides a category from the transaction form and is
 * reversible; deleting asks where its transactions go.
 */
export function CategoriesPanel({
  categories,
  onChanged,
}: {
  categories: CategoryDto[];
  onChanged: () => void | Promise<void>;
}) {
  const [editing, setEditing] = useState<CategoryDto | null>(null);
  const [deleting, setDeleting] = useState<CategoryDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const names = new Map(categories.map((c) => [c.id, c.name]));

  const done = async () => {
    setEditing(null);
    setDeleting(null);
    await onChanged();
  };

  async function toggleArchived(category: CategoryDto) {
    setError(null);
    setPending(true);
    try {
      await apiSend('PATCH', `/api/categories/${category.id}`, { archived: !category.archived });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {deleting ? (
        <DeleteCategoryPanel
          key={deleting.id}
          category={deleting}
          categories={categories}
          onDone={done}
          onCancel={() => setDeleting(null)}
        />
      ) : editing ? (
        <CategoryForm
          key={editing.id}
          categories={categories}
          category={editing}
          onDone={done}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <CategoryForm categories={categories} onDone={done} />
      )}
      <FormError message={error} />
      {categories.length === 0 ? (
        <p className="text-muted-foreground">No categories yet.</p>
      ) : (
        <Table aria-label="Categories">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col">Color</TableHead>
              <TableHead scope="col">Status</TableHead>
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orderTree(categories).map(({ item: category, depth }) => (
              <TableRow key={category.id}>
                <TableCell style={{ paddingLeft: `${1 + (depth - 1) * INDENT_REM}rem` }}>
                  {category.name}
                  {category.parentId && (
                    <span className="sr-only"> (subcategory of {names.get(category.parentId)})</span>
                  )}
                </TableCell>
                <TableCell>
                  {/* The hex value is printed too, so the color is not the only carrier of information. */}
                  <span
                    aria-hidden="true"
                    className="mr-2 inline-block size-3 rounded-full border align-middle"
                    style={{ backgroundColor: category.color }}
                  />
                  {category.color}
                </TableCell>
                <TableCell>{category.archived ? 'Archived' : 'Active'}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {category.type === 'custom' && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Edit category ${category.name}`}
                        onClick={() => {
                          setDeleting(null);
                          setEditing(category);
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        aria-label={`${category.archived ? 'Restore' : 'Archive'} category ${category.name}`}
                        onClick={() => toggleArchived(category)}
                      >
                        {category.archived ? 'Restore' : 'Archive'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete category ${category.name}`}
                        onClick={() => {
                          setEditing(null);
                          setDeleting(category);
                        }}
                      >
                        Delete
                      </Button>
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
