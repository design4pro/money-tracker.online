import { Archive, ArchiveRestore, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CategoryForm } from '~/components/category-form';
import { DeleteCategoryPanel } from '~/components/delete-category-panel';
import { FormError } from '~/components/form-error';
import { RowActions } from '~/components/row-actions';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { apiSend } from '~/lib/api-client';

import { orderTree } from '@mt/shared';
import type { CategoryDto, TagDto } from '@mt/shared';

/** Indentation per nesting level, in rem. */
const INDENT_REM = 1.25;

/**
 * Add / edit / delete form above the category tree. Archiving hides a category from the transaction form and is
 * reversible; deleting asks where its transactions go.
 */
export function CategoriesPanel({
  categories,
  tags,
  onChanged,
}: {
  categories: CategoryDto[];
  tags?: TagDto[];
  onChanged: () => void | Promise<void>;
}) {
  const [editing, setEditing] = useState<CategoryDto | null>(null);
  const [deleting, setDeleting] = useState<CategoryDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const table = useRef<HTMLTableElement>(null);
  const returnTo = useRef<string | null>(null);

  // Closing the edit form removes the focused control, so focus goes back to the row's "Edit" (WCAG 2.4.3).
  useEffect(() => {
    if (editing || !returnTo.current) return;
    table.current?.querySelector<HTMLElement>(`[data-category="${returnTo.current}"] button`)?.focus();
    returnTo.current = null;
  }, [editing]);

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
          tags={tags}
          category={editing}
          onDone={() => {
            returnTo.current = editing.id;
            return done();
          }}
          onCancel={() => {
            returnTo.current = editing.id;
            setEditing(null);
          }}
        />
      ) : (
        <CategoryForm categories={categories} tags={tags} onDone={done} />
      )}
      <FormError message={error} />
      {categories.length === 0 ? (
        <p className="text-muted-foreground">No categories yet.</p>
      ) : (
        <Table ref={table} aria-label="Categories" className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col">Name</TableHead>
              <TableHead scope="col" className="w-32 max-sm:hidden">
                Color
              </TableHead>
              <TableHead scope="col" className="w-24">
                Status
              </TableHead>
              <TableHead scope="col" className="w-22">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orderTree(categories).map(({ item: category, depth }) => (
              <TableRow key={category.id} data-category={category.id}>
                <TableCell
                  className="truncate"
                  title={category.name}
                  style={{ paddingLeft: `${0.5 + (depth - 1) * INDENT_REM}rem` }}
                >
                  {/* Below 640px the color column is hidden and its swatch moves next to the name. */}
                  <span
                    aria-hidden="true"
                    className="mr-2 inline-block size-3 rounded-full border align-middle sm:hidden"
                    style={{ backgroundColor: category.color }}
                  />
                  {category.name}
                  {category.parentId && (
                    <span className="sr-only"> (subcategory of {names.get(category.parentId)})</span>
                  )}
                </TableCell>
                <TableCell className="max-sm:hidden">
                  {/* The hex value is printed too, so the color is not the only carrier of information. */}
                  <span
                    aria-hidden="true"
                    className="mr-2 inline-block size-3 rounded-full border align-middle"
                    style={{ backgroundColor: category.color }}
                  />
                  {category.color}
                </TableCell>
                <TableCell>{category.archived ? 'Archived' : 'Active'}</TableCell>
                <TableCell className="py-1">
                  {category.type === 'custom' && (
                    <RowActions
                      name={`category ${category.name}`}
                      primary={{
                        label: 'Edit',
                        icon: Pencil,
                        onSelect: () => {
                          setDeleting(null);
                          setEditing(category);
                        },
                      }}
                      items={[
                        {
                          label: category.archived ? 'Restore' : 'Archive',
                          icon: category.archived ? ArchiveRestore : Archive,
                          disabled: pending,
                          onSelect: () => void toggleArchived(category),
                        },
                        {
                          label: 'Delete',
                          icon: Trash2,
                          destructive: true,
                          onSelect: () => {
                            setEditing(null);
                            setDeleting(category);
                          },
                        },
                      ]}
                    />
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
