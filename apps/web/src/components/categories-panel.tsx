import { useId, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { apiSend } from '~/lib/api-client';

import type { CategoryDto } from '@mt/shared';

const DEFAULT_COLOR = '#3b82f6';

/** Add form plus the list. Archiving hides a category from the transaction form and is reversible. */
export function CategoriesPanel({
  categories,
  onChanged,
}: {
  categories: CategoryDto[];
  onChanged: () => void | Promise<void>;
}) {
  const id = useId();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    setPending(true);
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      await apiSend('POST', '/api/categories', { name: String(data.get('name')), color: String(data.get('color')) });
      form.reset();
    });
  }

  return (
    <>
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-lg">Add category</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-2">
              <Label htmlFor={`${id}-name`}>Name</Label>
              <Input id={`${id}-name`} name="name" required maxLength={255} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${id}-color`}>Color</Label>
              <Input id={`${id}-color`} name="color" type="color" defaultValue={DEFAULT_COLOR} className="p-1" />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={pending}>
                Add category
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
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
            {categories.map((category) => (
              <TableRow key={category.id}>
                <TableCell>{category.name}</TableCell>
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
                <TableCell>
                  {category.type === 'custom' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      aria-label={`${category.archived ? 'Restore' : 'Archive'} category ${category.name}`}
                      onClick={() =>
                        run(() => apiSend('PATCH', `/api/categories/${category.id}`, { archived: !category.archived }))
                      }
                    >
                      {category.archived ? 'Restore' : 'Archive'}
                    </Button>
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
