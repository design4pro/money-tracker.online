import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { ApiError, apiGet, apiSend } from '~/lib/api-client';

import { categoryPath, orderTree } from '@mt/shared';
import type { CategoryDto } from '@mt/shared';

interface Props {
  category: CategoryDto;
  categories: CategoryDto[];
  onDone: () => void | Promise<void>;
  onCancel: () => void;
}

/** Asks where the category's transactions should go before deleting it. */
export function DeleteCategoryPanel({ category, categories, onDone, onCancel }: Props) {
  const id = useId();
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasChildren = categories.some((c) => c.parentId === category.id);

  useEffect(() => {
    let stale = false;
    heading.current?.focus();
    apiGet<{ count: number }>(`/api/categories/${category.id}/transaction-count`).then(
      (result) => {
        if (!stale) setCount(result.count);
      },
      (e: unknown) => {
        if (!stale) setError(e instanceof Error ? e.message : 'Could not load the number of transactions.');
      },
    );
    return () => {
      stale = true;
    };
  }, [category.id]);

  const replacements = orderTree(categories.filter((c) => c.type === 'custom' && c.id !== category.id));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const replaceWith = String(new FormData(event.currentTarget).get('replaceWith') ?? '');
    setError(null);
    setPending(true);
    try {
      await apiSend('DELETE', `/api/categories/${category.id}${replaceWith ? `?replaceWith=${replaceWith}` : ''}`);
      await onDone();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg" tabIndex={-1} ref={heading}>
          Delete category {category.name}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {hasChildren ? (
          <div className="grid gap-4">
            <p>This category has subcategories. Move or delete them first.</p>
            <Button variant="outline" onClick={onCancel} className="justify-self-start">
              Close
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
            {count === null ? (
              <p role="status">Checking transactions...</p>
            ) : count === 0 ? (
              <p>No transactions use this category.</p>
            ) : (
              <Field>
                <FieldLabel htmlFor={`${id}-replace`}>
                  Move {count} {count === 1 ? 'transaction' : 'transactions'} to
                </FieldLabel>
                <NativeSelect id={`${id}-replace`} name="replaceWith" defaultValue="none">
                  <NativeSelectOption value="none">No category</NativeSelectOption>
                  {replacements.map(({ item }) => (
                    <NativeSelectOption key={item.id} value={item.id}>
                      {categoryPath(item.id, categories)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            )}
            <FormError message={error} />
            <div className="flex gap-2">
              <Button type="submit" variant="destructive" disabled={pending || count === null}>
                Delete category
              </Button>
              <Button type="button" variant="outline" onClick={onCancel}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
